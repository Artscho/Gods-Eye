import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "gods_eye.db"
SEED_PATH = BASE_DIR / "data" / "seed_cameras.json"


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


@contextmanager
def get_connection() -> Iterator[sqlite3.Connection]:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with get_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS cameras (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                city TEXT NOT NULL,
                country TEXT NOT NULL,
                latitude REAL NOT NULL,
                longitude REAL NOT NULL,
                category TEXT NOT NULL DEFAULT 'other',
                stream_type TEXT NOT NULL DEFAULT 'placeholder',
                stream_url TEXT NOT NULL DEFAULT '',
                official_source TEXT NOT NULL DEFAULT '',
                notes TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'unknown',
                last_checked TEXT,
                created_at TEXT NOT NULL
            )
            """
        )

        row = conn.execute("SELECT COUNT(*) AS total FROM cameras").fetchone()
        if row and row["total"] == 0 and SEED_PATH.exists():
            seed_items = json.loads(SEED_PATH.read_text(encoding="utf-8"))
            now = utc_now_iso()
            for item in seed_items:
                stream_type = item.get("stream_type", "placeholder")
                status = "placeholder" if stream_type == "placeholder" else "unknown"
                conn.execute(
                    """
                    INSERT INTO cameras (
                        name, city, country, latitude, longitude,
                        category, stream_type, stream_url, official_source,
                        notes, status, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        item["name"],
                        item["city"],
                        item["country"],
                        float(item["latitude"]),
                        float(item["longitude"]),
                        item.get("category", "other"),
                        stream_type,
                        item.get("stream_url", ""),
                        item.get("official_source", ""),
                        item.get("notes", ""),
                        status,
                        now,
                    ),
                )


def list_cameras(
    category: str | None = None,
    status: str | None = None,
    q: str | None = None,
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []

    if category and category != "all":
        clauses.append("category = ?")
        params.append(category)

    if status and status != "all":
        clauses.append("status = ?")
        params.append(status)

    if q and q.strip():
        like = f"%{q.strip()}%"
        clauses.append("(name LIKE ? OR city LIKE ? OR country LIKE ? OR official_source LIKE ?)")
        params.extend([like, like, like, like])

    sql = "SELECT * FROM cameras"
    if clauses:
        sql += " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY id ASC"

    with get_connection() as conn:
        rows = conn.execute(sql, params).fetchall()
    return [dict(r) for r in rows]


def get_camera(camera_id: int) -> dict[str, Any] | None:
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM cameras WHERE id = ?", (camera_id,)).fetchone()
    return dict(row) if row else None


def create_camera(data: dict[str, Any]) -> dict[str, Any]:
    now = utc_now_iso()
    status = "placeholder" if data["stream_type"] == "placeholder" else "unknown"
    with get_connection() as conn:
        cur = conn.execute(
            """
            INSERT INTO cameras (
                name, city, country, latitude, longitude,
                category, stream_type, stream_url, official_source,
                notes, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                data["name"],
                data["city"],
                data["country"],
                data["latitude"],
                data["longitude"],
                data["category"],
                data["stream_type"],
                data["stream_url"],
                data["official_source"],
                data["notes"],
                status,
                now,
            ),
        )
        new_id = cur.lastrowid
        row = conn.execute("SELECT * FROM cameras WHERE id = ?", (new_id,)).fetchone()
    return dict(row)


def update_camera(camera_id: int, data: dict[str, Any]) -> dict[str, Any] | None:
    existing = get_camera(camera_id)
    if not existing:
        return None

    new_type = data["stream_type"]
    new_url = data["stream_url"]
    if new_type == "placeholder":
        new_status = "placeholder"
        last_checked = None
    elif new_url != existing["stream_url"] or new_type != existing["stream_type"]:
        new_status = "unknown"
        last_checked = None
    else:
        new_status = existing["status"]
        last_checked = existing["last_checked"]

    with get_connection() as conn:
        conn.execute(
            """
            UPDATE cameras
            SET name = ?, city = ?, country = ?, latitude = ?, longitude = ?,
                category = ?, stream_type = ?, stream_url = ?,
                official_source = ?, notes = ?, status = ?, last_checked = ?
            WHERE id = ?
            """,
            (
                data["name"],
                data["city"],
                data["country"],
                data["latitude"],
                data["longitude"],
                data["category"],
                new_type,
                new_url,
                data["official_source"],
                data["notes"],
                new_status,
                last_checked,
                camera_id,
            ),
        )
        row = conn.execute("SELECT * FROM cameras WHERE id = ?", (camera_id,)).fetchone()
    return dict(row) if row else None


def delete_camera(camera_id: int) -> bool:
    with get_connection() as conn:
        cur = conn.execute("DELETE FROM cameras WHERE id = ?", (camera_id,))
    return cur.rowcount > 0


def update_camera_status(camera_id: int, status: str, checked_at: str) -> None:
    with get_connection() as conn:
        conn.execute(
            "UPDATE cameras SET status = ?, last_checked = ? WHERE id = ?",
            (status, checked_at, camera_id),
        )
