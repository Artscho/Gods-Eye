import asyncio
import ipaddress
from urllib.parse import urlparse

import httpx

from backend.db import init_db, list_cameras, update_camera_status, utc_now_iso

MAX_CONCURRENCY = 10
REQUEST_TIMEOUT_SEC = 8.0


def is_safe_public_url(url: str) -> bool:
    try:
        parsed = urlparse(url)
    except ValueError:
        return False

    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return False

    host = parsed.hostname.lower().strip(".")
    if host == "localhost" or host.endswith(".local"):
        return False

    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            return False
    except ValueError:
        # Bukan IP literal (nama domain), izinkan pemeriksaan lanjut oleh HTTP client.
        pass

    return True


async def check_single_camera(
    client: httpx.AsyncClient,
    semaphore: asyncio.Semaphore,
    cam: dict,
) -> str:
    cam_id = cam["id"]
    stream_type = cam.get("stream_type", "placeholder")
    url = (cam.get("stream_url") or "").strip()
    checked_at = utc_now_iso()

    if stream_type == "placeholder" or not url:
        update_camera_status(cam_id, "placeholder", checked_at)
        return "placeholder"

    if not is_safe_public_url(url):
        update_camera_status(cam_id, "offline", checked_at)
        return "offline"

    status = "offline"
    async with semaphore:
        try:
            resp = await client.head(url)
            if resp.status_code in (403, 405):
                # Fallback jika server menolak metode HEAD; jangan unduh isi video.
                async with client.stream("GET", url) as stream_resp:
                    if 200 <= stream_resp.status_code < 400:
                        status = "online"
            elif 200 <= resp.status_code < 400:
                status = "online"
        except httpx.HTTPError:
            status = "offline"

    update_camera_status(cam_id, status, checked_at)
    return status


async def run_health_checks() -> dict:
    cameras = list_cameras()
    semaphore = asyncio.Semaphore(MAX_CONCURRENCY)
    headers = {"User-Agent": "GodsEye-PublicCamAggregator/1.0"}

    async with httpx.AsyncClient(
        timeout=REQUEST_TIMEOUT_SEC,
        follow_redirects=True,
        headers=headers,
    ) as client:
        results = await asyncio.gather(
            *(check_single_camera(client, semaphore, cam) for cam in cameras)
        )

    return {
        "checked": len(results),
        "online": results.count("online"),
        "offline": results.count("offline"),
        "placeholder": results.count("placeholder"),
        "checked_at": utc_now_iso(),
    }


def main() -> None:
    init_db()
    summary = asyncio.run(run_health_checks())
    print(summary)


if __name__ == "__main__":
    main()
