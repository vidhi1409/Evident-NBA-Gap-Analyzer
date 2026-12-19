"""Backup hardening: retention policy from settings, failed backup cleanup and restored files."""
from __future__ import annotations

from datetime import datetime, timedelta

from app.config import get_settings
from app.database import SessionLocal
from app.models import AuditEvent, BackupRecord, now_iso
from app.services import engine as engine_service
from app.services.engine import _apply_retention, create_backup

from .conftest import login, wait_processed
from .helpers import make_csv


def _upload_csv(client, headers, name: str, data: bytes) -> str:
    r = client.post(
        "/api/evidence/upload", headers=headers,
        files=[("files", (name, data, "text/csv"))],
        data={"departmentId": "CSE", "academicYear": "2025-26", "category": "Other"},
    )
    assert r.status_code == 200, r.text
    entry = r.json()["results"][0]
    assert entry["ok"], entry
    wait_processed(client, headers, entry["docId"])
    return entry["docId"]


def test_backup_retention_uses_saved_setting_and_removes_old_files(client, admin, coord):
    r = client.patch("/api/backups/settings", headers=admin, json={"backupRetentionDays": 1})
    assert r.status_code == 200
    first = client.post("/api/backups", headers=admin)
    assert first.status_code == 200, first.text
    old = first.json()["backup"]
    second = client.post("/api/backups", headers=admin)
    assert second.status_code == 200
    keep = second.json()["backup"]
    db = SessionLocal()
    try:
        rec = db.get(BackupRecord, old["id"])
        old_path = rec.path
        rec.created_at = (datetime.now().astimezone() - timedelta(days=5)).isoformat(timespec="seconds")
        db.commit()
        _apply_retention(db)
        db.expire_all()
        assert db.get(BackupRecord, old["id"]) is None
        assert not __import__("pathlib").Path(old_path).exists()
        assert db.get(BackupRecord, keep["id"]) is not None
    finally:
        db.close()


def test_failed_backup_cleans_partial_and_records_failure(client, admin, monkeypatch):
    before = len(list(get_settings().backup_path.glob("*.zip.partial")))
    original = engine_service.zipfile.ZipFile

    def broken_zip(*args, **kwargs):
        raise RuntimeError("simulated disk failure while writing backup")

    monkeypatch.setattr(engine_service.zipfile, "ZipFile", broken_zip)
    r = client.post("/api/backups", headers=admin)
    monkeypatch.setattr(engine_service.zipfile, "ZipFile", original)
    assert r.status_code == 500 and "Backup failed" in r.json()["detail"]
    assert len(list(get_settings().backup_path.glob("*.zip.partial"))) == before
    db = SessionLocal()
    try:
        rec = db.query(BackupRecord).order_by(BackupRecord.created_at.desc()).first()
        assert rec.status == "failed" and "FAILED" in rec.note and "simulated disk failure" in rec.note
        assert db.query(AuditEvent).filter(AuditEvent.action == "Backup failed").count() >= 1
    finally:
        db.close()


def test_restore_restores_database_and_uploaded_file_content(client, admin, coord):
    data = make_csv("item,lab,quantity\nRestoreCheck,Lab 9,7\n")
    doc_id = _upload_csv(client, coord, f"restore_check_{now_iso()[:10]}.csv", data)
    bk = client.post("/api/backups", headers=admin).json()["backup"]
    storage = get_settings().storage_path / doc_id
    stored = [p for p in storage.rglob("*") if p.is_file()]
    assert stored, "uploaded file must be in protected storage before restore"
    # Simulate storage damage after the backup: remove the stored file.
    for p in stored:
        p.unlink()
    assert client.get(f"/api/evidence/{doc_id}/file", headers=coord).status_code == 404
    # Unauthorized restore/download attempts are blocked.
    assert client.post(f"/api/backups/{bk['id']}/restore", headers=coord, json={"confirm": "RESTORE"}).status_code == 403
    assert client.get(f"/api/backups/{bk['id']}/download", headers=coord).status_code == 403
    r = client.post(f"/api/backups/{bk['id']}/restore", headers=admin, json={"confirm": "RESTORE"})
    assert r.status_code == 200, r.text
    assert r.json()["ok"] and r.json()["restoredFiles"] >= 1
    h = login(client, "ananya.rao@demo-polytechnic.edu.in")
    file_resp = client.get(f"/api/evidence/{doc_id}/file", headers=h)
    assert file_resp.status_code == 200 and file_resp.content == data
    doc = client.get(f"/api/evidence/{doc_id}", headers=h).json()
    assert doc["fileName"] == stored[0].name or doc["fileName"].startswith("restore_check_")


def test_scheduled_backup_creates_success_record(client, admin):
    db = SessionLocal()
    try:
        actor = __import__("app.models", fromlist=["User"]).User
        from app.models import User
        user = db.query(User).filter(User.email == "meera.iyer@demo-polytechnic.edu.in").first()
        rec = create_backup(db, user, "scheduled", "Scheduled backup regression check")
        assert rec.status == "success" and rec.backup_type == "scheduled"
        assert rec.includes.get("storage") is True
    finally:
        db.close()
