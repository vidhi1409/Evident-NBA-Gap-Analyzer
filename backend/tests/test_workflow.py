"""Connected accreditation workflow: upload -> review -> gap -> score, tasks, reminders and scoring boundaries."""
from __future__ import annotations

from .conftest import drain, login, wait_processed
from .helpers import C3_TEXT, C4_TEXT, make_pdf, make_xlsx

XLSX_ROWS = [
    ["Course Outcomes and Program Outcomes — CO-PO-PSO mapping matrix"],
    ["CO attainment calculations — Semester 4 Computer Engineering 2025-26"],
    ["CO2 attainment 68% (reported 82%) — CO PO attainment matrix"],
    ["PO and PSO attainment summary"],
    ["Course Outcomes, Program Outcomes, CO attainment sheet"],
]


def _metrics(client, headers):
    s = client.get("/api/state", headers=headers).json()
    sc = client.get("/api/scoring/current", headers=headers).json()
    return s, sc


def test_connected_journey_upload_review_gap_resolve_score(client, coord, hod):
    s0, sc0 = _metrics(client, coord)
    assert sc0["readiness"] == 68 and sc0["marks"] == 640 and sc0["maxMarks"] == 1000
    assert sc0["provisional"] is True and "demonstration" in sc0["provisionalReason"].lower()
    assert s0["matrix"]["CSE"]["C3"] == 66
    g1 = next(g for g in s0["gaps"] if g["id"] == "G-001")
    assert g1["status"] == "open"

    # 1. HOD uploads corrected CO-PO workbook
    r = client.post(
        "/api/evidence/upload", headers=hod,
        files=[("files", ("CO_PO_Attainment_Semester_4_Corrected.xlsx", make_xlsx(XLSX_ROWS), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))],
        data={"departmentId": "CSE", "academicYear": "2025-26", "category": "Attainment sheet", "semester": "Semester 4", "evidenceDate": "2026-12-14"},
    )
    assert r.status_code == 200, r.text
    entry = r.json()["results"][0]
    assert entry["ok"]
    doc_id = entry["docId"]
    st = wait_processed(client, hod, doc_id)
    assert st["status"] == "review" and st["criterionId"] == "C3", st
    assert st["qualityStatus"] in ("passed", "needs_attention")

    # 2. Processing auto-linked the corrected upload to matching open gap G-001
    doc = client.get(f"/api/evidence/{doc_id}", headers=coord).json()
    assert doc["supportsGapId"] == "G-001"
    assert len(doc["extractedText"]) > 0

    # 3. Coordinator verifies it in classification review
    r = client.post(f"/api/evidence/{doc_id}/review", headers=coord, json={"decision": "correct", "criterionId": "C3", "subItem": "C3.2 · CO attainment calculations", "note": "CO2 corrected to 68%"})
    assert r.status_code == 200, r.text
    assert r.json()["doc"]["status"] == "verified"

    # 4. Gap still cannot be resolved before an owner is assigned
    r = client.post("/api/gaps/G-001/resolve", headers=coord)
    assert r.status_code == 409 and "owner" in r.json()["detail"].lower()

    # 5. Assign owner, then resolve
    r = client.post("/api/gaps/G-001/assign", headers=coord, json={"assignee": "Rohan Mehta", "dueDate": "2026-12-28"})
    assert r.status_code == 200
    r = client.post("/api/gaps/G-001/resolve", headers=coord)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["scoring"]["marks"] == 660 and body["scoring"]["provisional"] is True

    s1, sc1 = _metrics(client, coord)
    g1 = next(g for g in s1["gaps"] if g["id"] == "G-001")
    assert g1["status"] == "resolved" and g1["assignedTo"] == "Rohan Mehta"
    assert s1["matrix"]["CSE"]["C3"] == 71
    assert sc1["marks"] == 660 and sc1["criterionScores"]["C3"] == 78
    assert sum(1 for d in s1["docs"] if d["status"] == "verified") == 43
    assert sum(1 for g in s1["gaps"] if g["status"] != "resolved") == 17
    c3 = next(b for b in sc1["breakdown"] if b["criterionId"] == "C3")
    assert c3["frameworkId"] == "fw-2-4" and "provisional rule" in c3["rule"].lower()
    assert any(a["gapId"] == "G-001" and a["marks"] == 20 for a in c3["adjustments"])
    assert c3["manualVerificationPending"] in (True, False)

    # resolving twice is rejected and does not double count
    assert client.post("/api/gaps/G-001/resolve", headers=coord).status_code == 409
    assert client.get("/api/scoring/current", headers=coord).json()["marks"] == 660

    # 6. Score calculation history is retained
    hist = client.get("/api/scoring/history", headers=coord).json()["items"]
    assert len(hist) >= 2
    assert any(h["marks"] == 640 for h in hist) and hist[0]["createdBy"] == "Ananya Rao"

    # 7. Audit trail shows the whole journey
    actions = [a["action"] for a in client.get("/api/state", headers=coord).json()["audit"]]
    for expected in ("Evidence uploaded", "Classification corrected", "Gap assigned", "Gap resolved"):
        assert expected in actions, expected

    # 8. Reminder for resolving evidence is generated/resolved through real records
    gen = client.post("/api/reminders/generate", headers=coord)
    assert gen.status_code == 200


def test_what_if_is_hypothetical_and_does_not_change_current(client, coord):
    before = client.get("/api/scoring/current", headers=coord).json()
    open_gap = next(g for g in client.get("/api/state", headers=coord).json()["gaps"] if g["status"] != "resolved" and g["priority"] in ("critical", "high"))
    r = client.post("/api/scoring/what-if", headers=coord, json={"resolveGapIds": [open_gap["id"]]})
    assert r.status_code == 200, r.text
    w = r.json()
    assert w["kind"] == "what_if" and w["scenarioGapIds"] == [open_gap["id"]]
    assert w["marks"] >= before["marks"]
    assert "hypothetical" in w["note"].lower()
    after = client.get("/api/scoring/current", headers=coord).json()
    assert after["marks"] == before["marks"] and after["readiness"] == before["readiness"]
    hist = client.get("/api/scoring/history", headers=coord).json()["items"]
    assert any(h["kind"] == "what_if" for h in hist)


def test_task_assignment_workflow_and_no_automatic_marks(client, coord, faculty):
    cstate = client.get("/api/state", headers=coord).json()
    gap = next(g for g in cstate["gaps"] if g["departmentId"] == "CSE" and g["status"] != "resolved" and g["id"] != "G-001")
    marks_before = client.get("/api/scoring/current", headers=coord).json()["marks"]

    # validation: assignee from another department is refused
    bad = client.post("/api/tasks", headers=coord, json={"title": "Wrong dept", "departmentId": "CSE", "assigneeId": "u-fac-mech"})
    assert bad.status_code == 422
    # create real task linked to a gap
    r = client.post("/api/tasks", headers=coord, json={
        "title": "Submit missing evidence", "description": "Prepare signed records", "instructions": "Upload the signed PDF",
        "gapId": gap["id"], "departmentId": "CSE", "assigneeId": "u-fac", "priority": "high", "dueDate": "2027-01-15",
    })
    assert r.status_code == 200, r.text
    task = r.json()["task"]
    tid = task["id"]
    assert task["status"] == "assigned" and task["assigneeName"] == "Priya Sharma" and task["criterionId"] == gap["criterionId"]
    assert task["gapId"] == gap["id"]

    # faculty sees task and can comment
    mine = client.get("/api/tasks", headers=faculty).json()["items"]
    assert any(t["id"] == tid for t in mine)
    assert client.post(f"/api/tasks/{tid}/comments", headers=faculty, json={"body": "Working on it"}).status_code == 200
    assert client.post(f"/api/tasks/{tid}/status", headers=faculty, json={"status": "in_progress"}).status_code == 200
    # cannot submit without evidence
    assert client.post(f"/api/tasks/{tid}/status", headers=faculty, json={"status": "submitted"}).status_code == 422
    # upload evidence against task
    ev = client.post(
        f"/api/tasks/{tid}/evidence", headers=faculty,
        files={"file": ("evidence_from_priya.pdf", make_pdf(C3_TEXT), "application/pdf")},
        data={"note": "Signed copy"},
    )
    assert ev.status_code == 200, ev.text
    ev_doc = ev.json()["documentId"]
    wait_processed(client, faculty, ev_doc)
    assert client.post(f"/api/tasks/{tid}/status", headers=faculty, json={"status": "submitted"}).status_code == 200
    # coordinator returns for changes then faculty resubmits
    r = client.post(f"/api/tasks/{tid}/review", headers=coord, json={"decision": "changes_required", "note": "Add signature page"})
    assert r.status_code == 200 and r.json()["task"]["status"] == "changes_required"
    assert client.post(f"/api/tasks/{tid}/comments", headers=faculty, json={"body": "Added"}).status_code == 200
    assert client.post(f"/api/tasks/{tid}/status", headers=faculty, json={"status": "in_progress"}).status_code == 200
    assert client.post(f"/api/tasks/{tid}/status", headers=faculty, json={"status": "submitted"}).status_code == 200
    # approve: task completes, but gap/marks only change if verified evidence and owner exist
    r = client.post(f"/api/tasks/{tid}/review", headers=coord, json={"decision": "approve", "note": "Checked"})
    assert r.status_code == 200, r.text
    done = r.json()
    assert done["task"]["status"] == "completed" and done["task"]["progress"] == 100
    assert done["gapResolved"] is False
    assert "remains open" in (done["task"]["reviewNote"] or "").lower()
    assert client.get("/api/scoring/current", headers=coord).json()["marks"] == marks_before
    st = client.get("/api/state", headers=coord).json()
    assert next(g for g in st["gaps"] if g["id"] == gap["id"])["status"] != "resolved"
    # activity history exists
    detail = client.get(f"/api/tasks/{tid}", headers=coord).json()
    assert len(detail["activity"]) >= 4 and len(detail["evidence"]) == 1 and len(detail["comments"]) == 2

    # reassignment and deadline change
    t2 = client.post("/api/tasks", headers=coord, json={"title": "Reassign me", "departmentId": "CSE", "assigneeId": "u-fac", "dueDate": "2027-01-10"}).json()["task"]
    r = client.patch(f"/api/tasks/{t2['id']}", headers=coord, json={"assigneeId": "u-hod", "dueDate": "2027-01-20", "note": "Reassigned to HOD"})
    assert r.status_code == 200
    upd = r.json()["task"]
    assert upd["assigneeName"] == "Rohan Mehta" and upd["dueDate"] == "2027-01-20"
    acts = [a["action"] for a in upd["activity"]]
    assert "Task reassigned" in acts and "Task deadline changed" in acts
    # faculty no longer sees the reassigned task
    assert client.get(f"/api/tasks/{t2['id']}", headers=faculty).status_code == 403
    # workload overview in list
    listing = client.get("/api/tasks", headers=coord).json()
    assert listing["summary"]["total"] >= 2 and "Rohan Mehta" in listing["summary"]["byAssignee"]


def test_reminders_are_generated_from_real_data_and_resolve(client, coord, hod, admin):
    r = client.post("/api/reminders/generate", headers=coord)
    assert r.status_code == 200
    first = r.json()
    assert first["active"] > 0 and first["created"] > 0
    listing = client.get("/api/reminders", headers=coord).json()
    items = listing["items"]
    types = {i["type"] for i in items}
    assert "missing_document" in types
    assert any(i["overdue"] for i in items) or any(t in types for t in ("gap_deadline", "gap_overdue"))
    notif_count = len([n for n in client.get("/api/state", headers=coord).json()["notifications"] if n.get("reminderId")])

    # Running again does not create duplicate open reminders or duplicate notifications
    r2 = client.post("/api/reminders/generate", headers=coord).json()
    assert r2["created"] == 0
    assert len(client.get("/api/reminders", headers=coord).json()["items"]) == len(items)
    notif_count2 = len([n for n in client.get("/api/state", headers=coord).json()["notifications"] if n.get("reminderId")])
    assert notif_count2 == notif_count

    # HOD sees only own department reminders
    hrem = client.get("/api/reminders", headers=hod).json()["items"]
    assert hrem and all(i["departmentId"] == "CSE" for i in hrem)

    # Coordinator assigns a reminder
    rid = next(i["id"] for i in items if i["status"] == "open" and i["departmentId"])
    r = client.patch(f"/api/reminders/{rid}", headers=coord, json={"assigneeId": "u-hod", "priority": "high"})
    assert r.status_code == 200 and r.json()["reminder"]["assigneeName"] == "Rohan Mehta"

    # Resolve a missing-document reminder by uploading and verifying real evidence for that dept/criterion
    missing = next(i for i in items if i["type"] == "missing_document" and i["departmentId"] not in (None, "INST"))
    dept, crit = missing["departmentId"], missing["criterionId"]
    upload = client.post(
        "/api/evidence/upload", headers=coord,
        files=[("files", (f"missing_{dept}_{crit}.pdf", make_pdf(C3_TEXT), "application/pdf"))],
        data={"departmentId": dept, "academicYear": "2025-26", "category": "Attainment sheet"},
    )
    assert upload.status_code == 200, upload.text
    doc_id = upload.json()["results"][0]["docId"]
    wait_processed(client, coord, doc_id)
    r = client.post(f"/api/evidence/{doc_id}/review", headers=coord, json={"decision": "correct", "criterionId": crit, "subItem": f"{crit}.1 Verified evidence"})
    assert r.status_code == 200, r.text
    client.post("/api/reminders/generate", headers=coord)
    after = client.get("/api/reminders", headers=coord).json()["items"]
    resolved = next(i for i in after if i["id"] == missing["id"])
    assert resolved["status"] == "resolved" and resolved["resolvedAt"]
    # notifications record the resolution
    assert any("Reminder resolved" in n["title"] for n in client.get("/api/state", headers=coord).json()["notifications"])

    # preferences: email cannot be enabled without SMTP configuration
    assert client.put("/api/reminders/preferences", headers=coord, json={"emailReminders": True}).status_code == 422
    assert client.put("/api/reminders/preferences", headers=coord, json={"reminderScheduleMinutes": 30, "reminderLeadDays": 5}).status_code == 200
    assert client.put("/api/reminders/preferences", headers=hod, json={"reminderScheduleMinutes": 15}).status_code == 403
    prefs = client.get("/api/reminders/preferences", headers=coord).json()
    assert prefs["reminderScheduleMinutes"] == 30 and prefs["emailConfigured"] is False


def test_task_deadline_creates_overdue_reminder(client, coord, admin):
    from datetime import date, timedelta
    future_due = (date.today() + timedelta(days=5)).isoformat()
    r = client.post("/api/tasks", headers=coord, json={"title": "Overdue test task", "departmentId": "CSE", "assigneeId": "u-fac", "dueDate": future_due, "priority": "high"})
    tid = r.json()["task"]["id"]
    # Use the database directly to simulate an elapsed deadline, since the API refuses past dates
    from app.database import SessionLocal
    from app.models import Task
    db = SessionLocal()
    try:
        t = db.get(Task, tid)
        t.due_date = "2026-12-01"
        db.commit()
    finally:
        db.close()
    client.post("/api/reminders/generate", headers=coord)
    items = client.get("/api/reminders", headers=coord).json()["items"]
    overdue = next((i for i in items if i["type"] == "overdue_task" and i["sourceRecordId"] == tid), None)
    assert overdue is not None and overdue["overdue"] is True and overdue["priority"] == "high"
