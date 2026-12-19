"""Granular reminders: per-subcriterion gaps, expiry/outdated rules, auto-resolve, dedupe and lead days."""
from __future__ import annotations

from datetime import date, timedelta

from app.config import get_settings
from app.database import SessionLocal
from app.models import Document, Task
from app.services import set_setting

from .conftest import wait_processed
from .helpers import C3_TEXT, make_pdf


def _new_dept(client, admin):
    r = client.post("/api/admin/departments", headers=admin, json={
        "name": "Artificial Intelligence", "shortName": "AI", "hod": "Dr AI Head", "intake": 30,
    })
    assert r.status_code == 200, r.text
    return "AI"


def _effective_today() -> date:
    today = date.today()
    try:
        demo = date.fromisoformat(get_settings().demo_date)
        if demo > today:
            today = demo
    except ValueError:
        pass
    return today


def _reminders(client, admin, dept="AI"):
    r = client.get(f"/api/reminders?departmentId={dept}", headers=admin)
    assert r.status_code == 200, r.text
    return r.json()["items"]


def _upload_verify(client, coord, dept, name, sub_item, *, academic_year="2025-26", text=C3_TEXT):
    r = client.post(
        "/api/evidence/upload", headers=coord,
        files=[("files", (name, make_pdf(text), "application/pdf"))],
        data={"departmentId": dept, "academicYear": academic_year, "category": "Attainment sheet"},
    )
    assert r.status_code == 200, r.text
    entry = r.json()["results"][0]
    assert entry["ok"], entry
    doc_id = entry["docId"]
    wait_processed(client, coord, doc_id)
    r = client.post(f"/api/evidence/{doc_id}/review", headers=coord,
                    json={"decision": "correct", "criterionId": "C3", "subItem": sub_item, "note": "verified"})
    assert r.status_code == 200, r.text
    return doc_id


def _set_doc_fields(doc_id, **fields):
    db = SessionLocal()
    try:
        doc = db.get(Document, doc_id)
        for k, v in fields.items():
            setattr(doc, k, v)
        db.commit()
    finally:
        db.close()


def test_granular_reminders_partial_completion_autoresolve_and_dedupe(client, admin, coord):
    dept = _new_dept(client, admin)
    r = client.post("/api/reminders/generate", headers=admin)
    assert r.status_code == 200, r.text
    items = _reminders(client, admin, dept)

    # Initially: criterion-level reminder plus one per required subcriterion.
    c3_missing = [i for i in items if i["type"] == "missing_document" and i["criterionId"] == "C3" and i["status"] == "open"]
    assert c3_missing, "empty criterion should get a criterion-level reminder"
    subs = [i for i in items if i["type"] == "missing_subcriterion" and i["criterionId"] == "C3" and i["status"] == "open"]
    sub_codes = {i["subCode"] for i in subs}
    assert {"C3.1", "C3.2", "C3.3"} <= sub_codes
    assert all(i["evidenceType"] for i in subs if i["subCode"] == "C3.1")
    assert next(i for i in subs if i["subCode"] == "C3.2")["title"].startswith("Missing mandatory evidence")

    # Dedupe: generating again must not create duplicate open reminders.
    r2 = client.post("/api/reminders/generate", headers=admin).json()
    assert r2["created"] == 0
    open_again = [i for i in _reminders(client, admin, dept)
                  if i["type"] == "missing_subcriterion" and i["criterionId"] == "C3" and i["status"] == "open"]
    assert len(open_again) == len(subs)

    # Verify only C3.1: criterion-level reminder auto-resolves, C3.2/C3.3 remain open.
    _upload_verify(client, coord, dept, "mapping_matrix.pdf", "C3.1 · CO-PO-PSO mapping matrix")
    r3 = client.post("/api/reminders/generate", headers=admin).json()
    assert "created" in r3 and "active" in r3
    items = _reminders(client, admin, dept)
    assert not [i for i in items if i["type"] == "missing_document" and i["criterionId"] == "C3" and i["status"] == "open"]
    still = [i for i in items if i["type"] == "missing_subcriterion" and i["criterionId"] == "C3" and i["status"] == "open"]
    assert {i["subCode"] for i in still} == {"C3.2", "C3.3"}
    # The satisfied subcriterion has no open reminder; if one existed it is resolved.
    assert not [i for i in items if i["subCode"] == "C3.1" and i["status"] == "open"]

    # Verifying C3.2 resolves only that subcriterion reminder.
    _upload_verify(
        client, coord, dept, "co_attainment.docx.pdf", "C3.2 · CO attainment calculations",
        text="CO attainment calculations and course outcomes register for 2025-26 semester 4 with CO PO mapping rationale. " * 3,
    )
    client.post("/api/reminders/generate", headers=admin)
    still = [i for i in _reminders(client, admin, dept)
             if i["type"] == "missing_subcriterion" and i["criterionId"] == "C3" and i["status"] == "open"]
    assert {i["subCode"] for i in still} == {"C3.3"}


def test_outdated_expired_and_expiring_reminders(client, admin, coord):
    dept = _new_dept(client, admin)
    today = _effective_today()

    old_doc = _upload_verify(client, coord, dept, "old_year.pdf", "C3.1 · CO-PO-PSO mapping matrix", academic_year="2024-25")
    client.post("/api/reminders/generate", headers=admin)
    items = _reminders(client, admin, dept)
    outdated = [i for i in items if i["type"] == "outdated_academic_year" and i["sourceRecordId"] == old_doc]
    assert len(outdated) == 1 and outdated[0]["status"] == "open"

    # Expired document and a document expiring inside the configured lead window.
    _set_doc_fields(old_doc, expiry_date=(today - timedelta(days=1)).isoformat())
    client.post("/api/reminders/generate", headers=admin)
    expired = [i for i in _reminders(client, admin, dept) if i["type"] == "expired_document" and i["sourceRecordId"] == old_doc]
    assert len(expired) == 1 and expired[0]["status"] == "open"

    _set_doc_fields(old_doc, expiry_date=(today + timedelta(days=5)).isoformat(), academic_year="2025-26")
    client.post("/api/reminders/generate", headers=admin)
    items = _reminders(client, admin, dept)
    expiring = [i for i in items if i["type"] == "expiring_document" and i["sourceRecordId"] == old_doc]
    assert len(expiring) == 1 and expiring[0]["status"] == "open"
    # Outdated year and expired reminders auto-resolve once metadata/validity are fixed.
    assert not [i for i in items if i["type"] == "outdated_academic_year" and i["sourceRecordId"] == old_doc and i["status"] == "open"]
    assert not [i for i in items if i["type"] == "expired_document" and i["sourceRecordId"] == old_doc and i["status"] == "open"]

    # Expiry lead days is configurable.
    db = SessionLocal()
    try:
        set_setting(db, "reminderExpiryLeadDays", 0)
        db.commit()
    finally:
        db.close()
    client.post("/api/reminders/generate", headers=admin)
    assert not [i for i in _reminders(client, admin, dept)
                if i["type"] == "expiring_document" and i["sourceRecordId"] == old_doc and i["status"] == "open"]


def test_task_and_gap_lead_days_preferences(client, admin, coord):
    dept = _new_dept(client, admin)
    prefs = client.get("/api/reminders/preferences", headers=admin).json()
    assert prefs["reminderLeadDays"] is not None and prefs["canEdit"] is True
    assert prefs["emailConfigured"] is False
    # Enabling email without SMTP configuration must be refused, never faked.
    r = client.put("/api/reminders/preferences", headers=admin, json={"emailReminders": True})
    assert r.status_code == 422 and "not configured" in r.json()["detail"]
    assert client.post("/api/reminders/test-email", headers=admin).status_code == 422

    # Lead days 0 -> task due in 2 days has no upcoming task reminder.
    assert client.put("/api/reminders/preferences", headers=admin, json={"reminderLeadDays": 0}).status_code == 200
    due = (date.today() + timedelta(days=2)).isoformat()
    t = client.post("/api/tasks", headers=coord, json={
        "title": "Reminder lead-day probe", "departmentId": dept, "priority": "high", "dueDate": due,
    })
    assert t.status_code == 200, t.text
    task_id = t.json()["task"]["id"]
    client.post("/api/reminders/generate", headers=admin)
    assert not [i for i in _reminders(client, admin, dept) if i["type"] == "task_deadline" and i["sourceRecordId"] == task_id]

    # Lead days 5 -> reminder appears, with due date and medium priority.
    assert client.put("/api/reminders/preferences", headers=admin, json={"reminderLeadDays": 5}).status_code == 200
    client.post("/api/reminders/generate", headers=admin)
    rem = [i for i in _reminders(client, admin, dept) if i["type"] == "task_deadline" and i["sourceRecordId"] == task_id]
    assert len(rem) == 1 and rem[0]["status"] == "open" and rem[0]["dueDate"] == due
    # Completing the task resolves the reminder.
    db = SessionLocal()
    try:
        trow = db.get(Task, task_id)
        trow.status = "completed"
        db.commit()
    finally:
        db.close()
    client.post("/api/reminders/generate", headers=admin)
    assert not [i for i in _reminders(client, admin, dept) if i["type"] == "task_deadline" and i["sourceRecordId"] == task_id and i["status"] == "open"]
