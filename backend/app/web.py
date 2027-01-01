"""Serve the built React workspace and FastAPI from one origin in Docker."""
from __future__ import annotations

import os
from pathlib import Path

from fastapi import HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from .config import get_settings
from .database import engine
from .main import app


settings = get_settings()
if settings.environment == "production":
    if settings.is_sqlite or not settings.postgres_schema or not settings.supabase_url or not settings.supabase_storage_key:
        raise RuntimeError("Hosted Evident requires Postgres in an Evident schema and a private Supabase Storage bucket.")
    if len(settings.bootstrap_key) < 24:
        raise RuntimeError("Set EVIDENT_BOOTSTRAP_KEY to protect first-time setup on the public service.")

dist = Path(os.environ.get("EVIDENT_FRONTEND_DIR", "/app/frontend"))
index = dist / "index.html"
if not index.is_file():
    raise RuntimeError("The compiled frontend is missing. Build the application before starting the combined server.")

app.mount("/assets", StaticFiles(directory=dist / "assets"), name="frontend-assets")


@app.get("/api/ready", include_in_schema=False)
def ready():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Database is unavailable.") from exc
    return {"status": "ok"}


@app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
def frontend(path: str):
    if path == "api" or path.startswith("api/"):
        raise HTTPException(status_code=404, detail="API endpoint not found.")
    return FileResponse(index, headers={"Cache-Control": "no-cache"})
