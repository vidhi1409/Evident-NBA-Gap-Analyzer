"""Framework versioning, backup/recovery, ERP import, support tickets and access to admin features."""
from __future__ import annotations

import io
import zipfile
from pathlib import Path

from app.config import get_settings

from .conftest import drain, login, wait_processed
from .helpers import C3_TEXT, make_csv, make_pdf


def test_framework_draft_approval_publish_activation_and_history(client, admin, coord):
    listing = client.get("/api/frameworks", headers=admin).json()
    assert listing["activeFrameworkId"] == "fw-2-4"
    current = next(f for f in listing["items"] if f["id"] == "fw-2-4")
    assert current["rawStatus"] == "published" and current["isDemoConfiguration"] is True
    assert current["status"] == "provisional" and current["approvedBy"] is None
    assert current["criteriaCount"] == 9 and sum(c["maxMarks"] for c in current["criteria"]) == 1000
    assert current["subcriteriaCount"] >= 27

    baseline_state = client.get("/api/state", headers=admin).json()
    baseline_snapshots = baseline_state["snapshots"]
    baseline_score = client.get("/api/scoring/current", headers=admin).json()

    # Only admin can create
    assert client.post("/api/frameworks", headers=coord, json={"label": "No", "cloneFromId": "fw-2-4"}).status_code == 403

    # Create draft cloned from active framework
    r = client.post("/api/frameworks", headers=admin, json={
        "label": "Reference Framework v2.5 (draft)", "sarVersion": "SAR 2023 reference extract",
        "effectiveCycle": "2026-27", "effectiveDate": "2026-12-01", "sourceReference": "DEMONSTRATION CONFIGURATION — not official",
        "publicationInfo": "Working draft for impact testing", "notes": "Raise C3 marks to 150 and add a subcriterion", "isDemoConfiguration": True,
    })
    assert r.status_code == 200, r.text
    fw = r.json()["framework"]
    fid = fw["id"]
    assert fw["status"] == "draft" and fw["criteriaCount"] == 9

    # Edit criteria: change C3 max marks 100 -> 150, add subcriterion C3.4, remove nothing
    criteria = fw["criteria"]
    c3 = next(c for c in criteria if c["code"] == "C3")
    c3["maxMarks"] = 150
    c3["subcriteria"].append({"code": "C3.4", "label": "PSO attainment improvement plan", "hint": "Action plan linked to PSO gaps", "requiredEvidence": True})
    r = client.put(f"/api/frameworks/{fid}", headers=admin, json={"criteria": criteria, "notes": "C3 raised to 150 marks"})
    assert r.status_code == 200, r.text
    fw = r.json()["framework"]
    assert fw["totalMarks"] == 1050 and next(c for c in fw["criteria"] if c["code"] == "C3")["maxMarks"] == 150
    # invalid criteria rejected
    bad = [dict(c) for c in criteria]
    bad[0] = {**bad[0], "maxMarks": 0}
    assert client.put(f"/api/frameworks/{fid}", headers=admin, json={"criteria": bad}).status_code == 422

    # Supporting official document upload
    doc = client.post(f"/api/frameworks/{fid}/document", headers=admin, files={"file": ("NBA_framework_draft.pdf", make_pdf("Official framework draft reference"), "application/pdf")})
    assert doc.status_code == 200 and doc.json()["framework"]["documentName"] == "NBA_framework_draft.pdf"

    # Impact preview before publishing
    impact = client.get(f"/api/frameworks/{fid}/impact", headers=admin).json()
    assert impact["baseFrameworkId"] == "fw-2-4" and impact["totalMarksBase"] == 1000 and impact["totalMarksTarget"] == 1050
    changed = next(c for c in impact["changed"] if c["code"] == "C3")
    assert any(ch["field"] == "maxMarks" and ch["from"] == 100 and ch["to"] == 150 for ch in changed["changes"])
    assert any(ch["field"] == "subcriteriaAdded" and "C3.4" in ch["items"] for ch in changed["changes"])
    assert impact["affectedEvidence"]["count"] >= 1
    assert "provisional" in impact["currentEstimate"] and impact["proposedEstimate"]["maxMarks"] == 1050
    assert "not changed" in impact["proposedEstimate"]["note"].lower() or "not changed" in impact["note"].lower()

    # Approval workflow: cannot publish directly from draft; must submit first
    assert client.post(f"/api/frameworks/{fid}/publish", headers=admin).status_code == 409
    assert client.post(f"/api/frameworks/{fid}/activate", headers=admin, json={}).status_code == 409
    r = client.post(f"/api/frameworks/{fid}/submit", headers=admin)
    assert r.status_code == 200 and r.json()["framework"]["rawStatus"] == "pending_approval"
    # cannot edit after submission
    assert client.put(f"/api/frameworks/{fid}", headers=admin, json={"notes": "late edit"}).status_code == 409
    r = client.post(f"/api/frameworks/{fid}/publish", headers=admin)
    assert r.status_code == 200
    pub = r.json()["framework"]
    assert pub["rawStatus"] == "published" and pub["status"] == "provisional"  # still demo config
    assert pub["approvedBy"] == "Meera Iyer" and pub["approvedAt"]
    # publishing does not activate or change current score
    assert client.get("/api/frameworks", headers=admin).json()["activeFrameworkId"] == "fw-2-4"
    assert client.get("/api/scoring/current", headers=admin).json()["marks"] == baseline_score["marks"]

    # Activate: only the current cycle moves; history and snapshots stay
    r = client.post(f"/api/frameworks/{fid}/activate", headers=admin, json={"cycleId": "2025-26"})
    assert r.status_code == 200, r.text
    state = r.json()["state"]
    assert state["activeFrameworkId"] == fid
    assert next(c for c in state["criteria"] if c["id"] == "C3")["maxMarks"] == 150
    assert sum(c["maxMarks"] for c in state["criteria"]) == 1050
    assert state["snapshots"] == baseline_snapshots, "historical snapshots must not change"
    cycles = client.get("/api/frameworks", headers=admin).json()["cycles"]
    assert next(c for c in cycles if c["id"] == "2025-26")["frameworkId"] == fid
    assert next(c for c in cycles if c["id"] == "2024-25")["frameworkId"] == "fw-2-3"
    hist = client.get("/api/scoring/history", headers=admin).json()["items"]
    assert any(h["frameworkId"] == "fw-2-4" for h in hist), "older calculations stay in history"
    new_score = client.get("/api/scoring/current", headers=admin).json()
    assert new_score["frameworkId"] == fid and new_score["maxMarks"] == 1050 and new_score["provisional"] is True

    # Cannot archive active framework; activate old one then archive the new one
    assert client.post(f"/api/frameworks/{fid}/archive", headers=admin).status_code == 409
    assert client.post("/api/frameworks/fw-2-4/activate", headers=admin, json={}).status_code == 200
    r = client.post(f"/api/frameworks/{fid}/archive", headers=admin)
    assert r.status_code == 200 and r.json()["framework"]["rawStatus"] == "archived"
    # audit entries
    actions = [a["action"] for a in client.get("/api/state", headers=admin).json()["audit"]]
    for expected in ("Framework draft created", "Framework submitted for approval", "Framework approved and published", "Framework activated", "Framework archived"):
        assert expected in actions, expected


def _upload_one(client, headers, name="journey.pdf"):
    r = client.post(
        "/api/evidence/upload", headers=headers,
        files=[("files", (name, make_pdf(C3_TEXT), "application/pdf"))],
        data={"departmentId": "CSE", "academicYear": "2025-26", "category": "Attainment sheet"},
    )
    assert r.status_code == 200, r.text
    doc_id = r.json()["results"][0]["docId"]
    wait_processed(client, headers, doc_id)
    return doc_id


def test_backup_verification_restore_and_audit(client, admin, coord):
    doc_id = _upload_one(client, coord)
    # role guard
    assert client.post("/api/backups", headers=coord).status_code == 403
    info = client.get("/api/backups", headers=admin).json()
    assert info["capabilities"]["dbEngine"] in ("postgresql", "sqlite")
    # real backup
    r = client.post("/api/backups", headers=admin)
    assert r.status_code == 200, r.text
    bk = r.json()["backup"]
    assert bk["status"] == "success" and bk["sizeBytes"] > 0 and len(bk["sha256"]) == 64
    path = get_settings().backup_path / bk["filename"]
    assert path.is_file()
    with zipfile.ZipFile(path) as zf:
        names = zf.namelist()
        assert "manifest.json" in names
        assert ("database/database.sql" in names) if info["capabilities"]["dbEngine"] == "postgresql" else ("database/evident.db" in names)
        assert any(n.startswith("storage/") and doc_id in n for n in names), "uploaded document file must be inside backup"
        assert zf.testzip() is None

    # integrity verification
    v = client.post(f"/api/backups/{bk['id']}/verify", headers=admin)
    assert v.status_code == 200 and v.json()["ok"] is True
    assert all(c["passed"] for c in v.json()["checks"])

    # tampered copy is detected
    tampered = path.with_name("tampered_" + path.name)
    tampered.write_bytes(path.read_bytes() + b"tamper")
    from app.database import SessionLocal
    from app.models import BackupRecord
    db = SessionLocal()
    try:
        rec = db.get(BackupRecord, bk["id"])
        original_path = rec.path
        rec.path = str(tampered)
        db.commit()
    finally:
        db.close()
    bad = client.post(f"/api/backups/{bk['id']}/verify", headers=admin).json()
    assert bad["ok"] is False and any(c["name"] == "checksum" and not c["passed"] for c in bad["checks"])
    db = SessionLocal()
    try:
        rec = db.get(BackupRecord, bk["id"])
        rec.path = original_path
        db.commit()
    finally:
        db.close()
    tampered.unlink(missing_ok=True)

    # Change live data after the backup: setting, new document
    assert client.patch("/api/settings", headers=admin, json={"patch": {"deadline": "2027-01-15"}}).status_code == 200
    extra_id = _upload_one(client, coord, "after_backup.pdf")
    # restore requires explicit confirmation
    assert client.post(f"/api/backups/{bk['id']}/restore", headers=admin, json={"confirm": "yes"}).status_code == 422
    assert client.post(f"/api/backups/{bk['id']}/restore", headers=coord, json={"confirm": "RESTORE"}).status_code == 403
    r = client.post(f"/api/backups/{bk['id']}/restore", headers=admin, json={"confirm": "RESTORE"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["ok"] is True and out["restoredFiles"] >= 1 and out["preRestoreBackupId"]
    # New login after restore (sessions survive because users are restored)
    h2 = login(client, "meera.iyer@demo-polytechnic.edu.in")
    state = client.get("/api/state", headers=h2).json()
    assert state["settings"]["deadline"] == "2026-12-31", "setting must return to backup-time value"
    ids = {d["id"] for d in state["docs"]}
    assert doc_id in ids and extra_id not in ids, "database must be restored to backup time"
    backups = client.get("/api/backups", headers=h2).json()["items"]
    pre = next(b for b in backups if b["id"] == out["preRestoreBackupId"])
    assert pre["backupType"] == "pre_restore" and pre["status"] == "success"
    restored = next(b for b in backups if b["id"] == bk["id"])
    assert restored["restoredAt"] and restored["restoredBy"] == "Meera Iyer"
    actions = [a["action"] for a in state["audit"]]
    assert "Backup restored" in actions
    # Point-in-time recovery restores the database to the backup moment; the backups table keeps the full chronology.
    assert any(n["title"] == "Backup restored" for n in state["notifications"])


def test_erp_connection_and_csv_import_workflow(client, admin, coord):
    assert client.get("/api/erp", headers=hod_headers(client)).status_code == 403
    overview = client.get("/api/erp", headers=admin).json()
    assert len(overview["entitySpecs"]) == 6 and overview["canManage"] is True
    assert {spec["key"] for spec in overview["entitySpecs"]} == set(overview["recordCounts"])
    student_spec = next(spec for spec in overview["entitySpecs"] if spec["key"] == "students")
    assert student_spec["naturalKey"] == "student_id"
    # create CSV connector
    r = client.post("/api/erp/connections", headers=admin, json={"name": "College ERP — CSV export", "kind": "csv", "config": {"note": "nightly export"}})
    assert r.status_code == 200
    conn = r.json()["connection"]
    t = client.post(f"/api/erp/connections/{conn['id']}/test", headers=admin).json()
    assert t["ok"] is True and t["connection"]["status"] == "ready" and "not a live erp" in t["connection"]["lastTestResult"].lower()

    csv_text = (
        "student_id,name,department_code,programme,academic_year,status\n"
        "S1001,Asha Patil,CSE,Diploma in Computer Engineering,2025-26,Active\n"
        "S1002,Ravi Kumar,MECH,Diploma in Mechanical Engineering,2025-26,Active\n"
        "S1003,No Dept,XYZ,Unknown,2025-26,Active\n"
        ",Missing Id,CSE,Diploma,2025-26,Active\n"
        "S1001,Duplicate Row,CSE,Diploma,2025-26,Active\n"
    )
    r = client.post(
        "/api/erp/imports/preview", headers=admin,
        files={"file": ("students_export.csv", make_csv(csv_text), "text/csv")},
        data={"entity": student_spec["key"], "connectionId": conn["id"]},
    )
    assert r.status_code == 200, r.text
    imp = r.json()
    assert imp["totalRows"] == 5 and imp["validRows"] == 2 and imp["errorRows"] == 2 and imp["duplicateRows"] == 1
    assert len(imp["preview"]) == 2 and imp["status"] == "previewed"
    assert any("Department code" in e["errors"][0] for e in imp["errors"])
    assert any(e.get("duplicate") for e in imp["errors"])
    # nothing committed to records yet
    assert client.get("/api/erp/records?entity=students", headers=admin).json()["items"] == []
    # user can review preview and cancel
    # commit
    commit = client.post(f"/api/erp/imports/{imp['id']}/commit", headers=admin)
    assert commit.status_code == 200, commit.text
    assert commit.json()["inserted"] == 2 and commit.json()["invalid"] == 2 and commit.json()["skipped"] == 0
    recs = client.get("/api/erp/records?entity=students", headers=admin).json()["items"]
    assert {r["key"] for r in recs} == {"S1001", "S1002"}
    # second import with existing key -> duplicate, skipped, no silent overwrite
    dup_csv = "student_id,name,department_code,programme,academic_year,status\nS1001,Asha Patil Updated,CSE,Diploma,2025-26,Active\nS1004,New Student,CSE,Diploma,2025-26,Active\n"
    r = client.post("/api/erp/imports/preview", headers=admin, files={"file": ("students_second.csv", make_csv(dup_csv), "text/csv")}, data={"entity": "students"})
    imp2 = r.json()
    assert imp2["validRows"] == 1 and imp2["duplicateRows"] == 1 and imp2["errorRows"] == 0
    c2 = client.post(f"/api/erp/imports/{imp2['id']}/commit", headers=admin).json()
    assert c2["inserted"] == 1 and c2["skipped"] == 0
    rec1 = next(r for r in client.get("/api/erp/records?entity=students", headers=admin).json()["items"] if r["key"] == "S1001")
    assert rec1["data"]["name"] == "Asha Patil", "existing record must not be overwritten"
    # cancel flow
    r = client.post("/api/erp/imports/preview", headers=admin, files={"file": ("third.csv", make_csv(dup_csv), "text/csv")}, data={"entity": "students"})
    cid = r.json()["id"]
    assert client.post(f"/api/erp/imports/{cid}/cancel", headers=admin).json()["import"]["status"] == "cancelled"
    assert client.post(f"/api/erp/imports/{cid}/commit", headers=admin).status_code == 409

    # explicit field mapping
    custom_csv = "Roll No,Full Name,Branch\nS2001,Meera Joshi,CSE\n"
    mapping = {"student_id": "Roll No", "name": "Full Name", "department_code": "Branch"}
    r = client.post("/api/erp/imports/preview", headers=admin, files={"file": ("custom.csv", make_csv(custom_csv), "text/csv")}, data={"entity": "students", "mapping": __import__("json").dumps(mapping)})
    assert r.status_code == 200 and r.json()["validRows"] == 1 and r.json()["preview"][0]["student_id"] == "S2001"
    # invalid file type
    assert client.post("/api/erp/imports/preview", headers=admin, files={"file": ("export.txt", b"hello", "text/plain")}, data={"entity": "students"}).status_code == 422

    # REST connector: secret never returned, unreachable endpoint fails truthfully
    r = client.post("/api/erp/connections", headers=admin, json={"name": "Vendor API (not finalised)", "kind": "rest_api", "config": {"baseUrl": "http://127.0.0.1:9", "healthPath": "health"}, "apiKey": "super-secret-erp-key"})
    assert r.status_code == 200
    api_conn = r.json()["connection"]
    assert api_conn["hasApiKey"] is True and "apiKey" not in api_conn and "secret" not in __import__("json").dumps(api_conn).lower()
    test = client.post(f"/api/erp/connections/{api_conn['id']}/test", headers=admin).json()
    assert test["ok"] is False and test["connection"]["status"] == "error"
    assert "super-secret-erp-key" not in __import__("json").dumps(client.get("/api/erp", headers=admin).json())
    # coordinator can read overview but not create connections
    assert client.post("/api/erp/connections", headers=coord, json={"name": "x", "kind": "csv"}).status_code == 403


def hod_headers(client):
    return login(client, "rohan.mehta@demo-polytechnic.edu.in")


def test_support_tickets_persist_reply_and_resolve(client, admin, coord, hod):
    # create ticket with attachment
    r = client.post(
        "/api/support/tickets", headers=coord,
        files={"attachment": ("screenshot.png", b"\x89PNG\r\n\x1a\n" + b"0" * 40, "image/png")},
        data={"category": "upload", "subject": "Upload stuck at queued", "description": "A PDF stayed queued for several minutes on the upload page.", "priority": "high"},
    )
    assert r.status_code == 200, r.text
    ticket = r.json()["ticket"]
    assert ticket["ticketNo"] == "SUP-0001" and ticket["status"] == "open" and ticket["hasAttachment"] is True
    tid = ticket["id"]
    assert len(ticket["messages"]) == 1
    # validation
    assert client.post("/api/support/tickets", headers=coord, data={"category": "bug", "subject": "no", "description": "short"}).status_code == 422
    # owner sees it in list; another non-admin cannot view it; admin sees all
    assert any(t["id"] == tid for t in client.get("/api/support/tickets", headers=coord).json()["items"])
    assert client.get(f"/api/support/tickets/{tid}", headers=hod).status_code == 403
    assert client.get(f"/api/support/tickets/{tid}/attachment", headers=hod).status_code == 403
    assert client.get(f"/api/support/tickets/{tid}/attachment", headers=coord).status_code == 200
    admin_list = client.get("/api/support/tickets", headers=admin).json()
    assert admin_list["isAdmin"] is True and any(t["id"] == tid for t in admin_list["items"])
    # admin replies -> in_review
    r = client.post(f"/api/support/tickets/{tid}/messages", headers=admin, json={"body": "We checked the worker; please retry the upload."})
    assert r.status_code == 200 and r.json()["ticket"]["status"] == "in_review"
    # user replies
    r = client.post(f"/api/support/tickets/{tid}/messages", headers=coord, json={"body": "Retried and it worked, thank you."})
    assert r.status_code == 200 and len(r.json()["ticket"]["messages"]) == 3
    # only admin can change status
    assert client.patch(f"/api/support/tickets/{tid}", headers=coord, json={"status": "resolved"}).status_code == 403
    r = client.patch(f"/api/support/tickets/{tid}", headers=admin, json={"status": "resolved"})
    assert r.status_code == 200 and r.json()["ticket"]["status"] == "resolved" and r.json()["ticket"]["resolvedAt"]
    # user cannot reply on resolved ticket; admin can
    assert client.post(f"/api/support/tickets/{tid}/messages", headers=coord, json={"body": "One more thing"}).status_code == 409
    assert client.post(f"/api/support/tickets/{tid}/messages", headers=admin, json={"body": "Closing note"}).status_code == 200
    # persists: new listing still shows resolved ticket, audit records it
    listed = client.get("/api/support/tickets?status=resolved", headers=coord).json()["items"]
    assert any(t["id"] == tid for t in listed)
    actions = [a["action"] for a in client.get("/api/state", headers=admin).json()["audit"]]
    for expected in ("Support ticket created", "Support ticket reply", "Support ticket updated"):
        assert expected in actions, expected
    # second ticket gets next number
    r2 = client.post("/api/support/tickets", headers=hod, data={"category": "bug", "subject": "Second ticket", "description": "Checking automatic ticket numbering works."})
    assert r2.json()["ticket"]["ticketNo"] == "SUP-0002"
