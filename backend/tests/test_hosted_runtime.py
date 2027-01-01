"""Regression checks for an ephemeral host backed by a private Storage bucket."""
from __future__ import annotations

import json

import httpx
import pytest

from app.config import Settings, get_settings
from app.services import object_storage
from app.services.documents import read_bytes, save_bytes, storage_path
from app.services.engine import backup_file, create_backup, verify_backup
from app.services.malware import scan_bytes
from app.database import SessionLocal


def test_supabase_url_uses_psycopg_tls_and_session_pooling():
    prefix = "postgresql://postgres.demo:example@aws-0-eu-west-1.pooler.supabase.com"
    settings = Settings(database_url=f"{prefix}:5432/postgres")
    assert settings.database_url.startswith("postgresql+psycopg://")
    assert settings.database_url.endswith("?sslmode=require")
    with pytest.raises(ValueError, match="Session pooler"):
        Settings(database_url=f"{prefix}:6543/postgres")


def test_remote_storage_recovers_after_cache_loss_and_requires_private_bucket(monkeypatch, tmp_path):
    for key, value in {
        "EVIDENT_SUPABASE_URL": "https://storage-test.supabase.co",
        "EVIDENT_SUPABASE_STORAGE_KEY": "sb_secret_test_only",
        "EVIDENT_STORAGE_DIR": str(tmp_path),
    }.items():
        monkeypatch.setenv(key, value)
    get_settings.cache_clear()
    objects = {}
    bucket = {"public": False}

    def handle(request):
        assert request.headers.get("apikey") == "sb_secret_test_only"
        route = request.url.path.removeprefix("/storage/v1/")
        if route.startswith("bucket/"):
            return httpx.Response(200, json=bucket)
        if route.startswith("object/authenticated/"):
            key = route.removeprefix("object/authenticated/evident-private/")
            if key in objects:
                return httpx.Response(200, content=objects[key])
            return httpx.Response(404)
        key = route.removeprefix("object/evident-private/")
        assert request.method == "POST"
        objects[key] = request.read()
        return httpx.Response(200, json={"Key": key})

    try:
        with httpx.Client(transport=httpx.MockTransport(handle)) as client:
            monkeypatch.setattr(object_storage, "_client", client)
            object_storage.ensure_private_bucket()
            key = save_bytes("doc-1", "course.csv", b"course,points\n101,75")
            assert objects[f"evidence/{key}"] == b"course,points\n101,75"
            cached = storage_path(key)
            assert cached and cached.is_file()
            cached.unlink()
            assert read_bytes(key) == b"course,points\n101,75"
            assert read_bytes("../unrelated.csv") is None

            bucket["public"] = True
            with pytest.raises(object_storage.StorageError, match="must be private"):
                object_storage.ensure_private_bucket()
    finally:
        get_settings.cache_clear()


def test_remote_backup_archive_can_be_opened_without_its_local_file(client, monkeypatch):
    monkeypatch.setenv("EVIDENT_SUPABASE_URL", "https://storage-test.supabase.co")
    monkeypatch.setenv("EVIDENT_SUPABASE_STORAGE_KEY", "sb_secret_test_only")
    get_settings.cache_clear()
    objects = {}

    def handle(request):
        key = request.url.path.split("/evident-private/", 1)[1]
        if request.method == "POST":
            objects[key] = request.read()
            return httpx.Response(200)
        return httpx.Response(200, content=objects[key]) if key in objects else httpx.Response(404)

    try:
        with httpx.Client(transport=httpx.MockTransport(handle)) as storage, SessionLocal() as db:
            monkeypatch.setattr(object_storage, "_client", storage)
            backup = create_backup(db, None, "manual")
            assert backup.status == "success", backup.note
            assert backup.path.startswith("supabase:backups/")
            backup_file(backup).unlink()
            assert verify_backup(backup)["ok"]
    finally:
        get_settings.cache_clear()


def test_https_scan_requires_authorization_and_fails_closed(monkeypatch):
    monkeypatch.setenv("EVIDENT_MALWARE_SCAN_ENABLED", "true")
    monkeypatch.setenv("EVIDENT_SCAN_API_URL", "https://scanner.example.org/scan")
    monkeypatch.setenv("EVIDENT_SCAN_API_TOKEN", "test-scanner-token")
    get_settings.cache_clear()
    reply = {"verdict": "clean"}

    def fake_post(url, *, content, headers, timeout):
        assert url == "https://scanner.example.org/scan" and content == b"test document"
        assert headers["Authorization"] == "Bearer test-scanner-token"
        return httpx.Response(200, text=json.dumps(reply), request=httpx.Request("POST", url))

    try:
        monkeypatch.setattr("app.services.malware.httpx.post", fake_post)
        assert scan_bytes(b"test document")[0] == "clean"
        reply["verdict"] = "infected"
        assert scan_bytes(b"test document")[0] == "infected"
        reply["verdict"] = "queued"
        assert scan_bytes(b"test document")[0] == "unavailable"
    finally:
        get_settings.cache_clear()
