from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

from backend.db import (
    BASE_DIR,
    create_camera,
    delete_camera,
    get_camera,
    init_db,
    list_cameras,
    update_camera,
)
from backend.health_check import is_safe_public_url, run_health_checks

CategoryType = Literal["traffic", "weather", "port", "tourism", "other"]
StreamType = Literal["hls", "youtube", "iframe", "snapshot", "placeholder"]

FRONTEND_DIR = BASE_DIR / "frontend"


class CameraPayload(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    city: str = Field(..., min_length=1, max_length=80)
    country: str = Field(..., min_length=1, max_length=80)
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    category: CategoryType = "traffic"
    stream_type: StreamType = "placeholder"
    stream_url: str = Field(default="", max_length=500)
    official_source: str = Field(default="", max_length=200)
    notes: str = Field(default="", max_length=400)

    @model_validator(mode="after")
    def validate_stream_url(self) -> "CameraPayload":
        cleaned = self.stream_url.strip()
        self.stream_url = cleaned
        if self.stream_type != "placeholder":
            if not cleaned or not is_safe_public_url(cleaned):
                raise ValueError(
                    "stream_url wajib berupa URL http/https publik yang valid jika stream_type bukan placeholder."
                )
        return self


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="God's Eye — Public Camera Aggregator",
    version="0.1.0",
    lifespan=lifespan,
)

app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")


@app.get("/")
def serve_index() -> FileResponse:
    return FileResponse(FRONTEND_DIR / "index.html")


@app.get("/api/health")
def api_health() -> dict:
    return {"status": "ok"}


@app.get("/api/cameras")
def api_list_cameras(
    category: str | None = Query(default=None),
    status: str | None = Query(default=None),
    q: str | None = Query(default=None),
) -> list[dict]:
    return list_cameras(category=category, status=status, q=q)


@app.get("/api/cameras/{camera_id}")
def api_get_camera(camera_id: int) -> dict:
    cam = get_camera(camera_id)
    if not cam:
        raise HTTPException(status_code=404, detail="Kamera tidak ditemukan.")
    return cam


@app.post("/api/cameras", status_code=201)
def api_create_camera(payload: CameraPayload) -> dict:
    return create_camera(payload.model_dump())


@app.put("/api/cameras/{camera_id}")
def api_update_camera(camera_id: int, payload: CameraPayload) -> dict:
    updated = update_camera(camera_id, payload.model_dump())
    if not updated:
        raise HTTPException(status_code=404, detail="Kamera tidak ditemukan.")
    return updated


@app.delete("/api/cameras/{camera_id}")
def api_delete_camera(camera_id: int) -> dict:
    if not delete_camera(camera_id):
        raise HTTPException(status_code=404, detail="Kamera tidak ditemukan.")
    return {"deleted": True, "id": camera_id}


@app.post("/api/health-check")
async def api_health_check() -> dict:
    return await run_health_checks()
