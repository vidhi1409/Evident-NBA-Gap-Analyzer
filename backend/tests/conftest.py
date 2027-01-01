"""Test configuration: isolated database, storage and backups.

By default tests use a temporary SQLite database. Set TEST_DATABASE_URL to a dedicated
PostgreSQL database to run the same suite against PostgreSQL, for example:
    TEST_DATABASE_URL=postgresql+psycopg://postgres:@127.0.0.1:55793/evident_test
"""
from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path

import pytest

TMP_ROOT = Path(tempfile.mkdtemp(prefix="evident_tests_"))
os.environ.setdefault("TEST_DATABASE_URL", f"sqlite:///{(TMP_ROOT / 'test.db').as_posix()}")
os.environ["DATABASE_URL"] = os.environ["TEST_DATABASE_URL"]
os.environ["EVIDENT_JWT_SECRET"] = "test-secret-key-that-is-longer-than-thirty-two-bytes"
os.environ["EVIDENT_STORAGE_DIR"] = str(TMP_ROOT / "storage")
os.environ["EVIDENT_BACKUP_DIR"] = str(TMP_ROOT / "backups")
os.environ["EVIDENT_MODEL_DIR"] = str(TMP_ROOT / "models")
os.environ["EVIDENT_SCHEDULER_ENABLED"] = "false"
os.environ["EVIDENT_EMAIL_ENABLED"] = "false"
os.environ["EVIDENT_DEMO_DATE"] = "2026-12-15"
os.environ["EVIDENT_DEMO_ACCOUNTS"] = "true"
# Tests call run_all_jobs()/drain() explicitly. Disable the in-process background worker so a
# thread from one test cannot hold the job lock while the next test resets the database.
os.environ["EVIDENT_SYNC_PROCESSING"] = "1"

from fastapi.testclient import TestClient  # noqa: E402

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import seed_database  # noqa: E402
from app.services.documents import run_all_jobs  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def _prepare_database():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield
    engine.dispose()
    shutil.rmtree(TMP_ROOT, ignore_errors=True)


@pytest.fixture()
def client():
    db = SessionLocal()
    try:
        seed_database(db, force=True)
    finally:
        db.close()
    with TestClient(app) as c:
        yield c


def login(client: TestClient, email: str, password: str = "evident2026") -> dict:
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}


def drain():
    db = SessionLocal()
    try:
        run_all_jobs(db)
    finally:
        db.close()


def wait_processed(client: TestClient, headers: dict, doc_id: str, timeout: float = 10.0) -> dict:
    import time
    final = {"uploading", "queued", "extracting", "ocr", "quality_check", "classifying"}
    deadline = time.time() + timeout
    status = {}
    while time.time() < deadline:
        drain()
        status = client.get(f"/api/evidence/{doc_id}/status", headers=headers).json()
        if status.get("processingStatus") not in final and status.get("status") not in ("processing", "uploading"):
            return status
        time.sleep(0.05)
    return status


AS_COORD = "ananya.rao@demo-polytechnic.edu.in"
AS_HOD = "rohan.mehta@demo-polytechnic.edu.in"
AS_ADMIN = "meera.iyer@demo-polytechnic.edu.in"
AS_FACULTY = "priya.sharma@demo-polytechnic.edu.in"


@pytest.fixture()
def coord(client):
    return login(client, AS_COORD)


@pytest.fixture()
def hod(client):
    return login(client, AS_HOD)


@pytest.fixture()
def admin(client):
    return login(client, AS_ADMIN)


@pytest.fixture()
def faculty(client):
    return login(client, AS_FACULTY)
