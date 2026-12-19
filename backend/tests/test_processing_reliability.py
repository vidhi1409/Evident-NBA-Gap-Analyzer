"""Bulk processing reliability: all formats, partial failures, retries, stale jobs and duplicate retries."""
from __future__ import annotations

import time

from sqlalchemy.exc import OperationalError

from app.database import SessionLocal
from app.models import Document, Job, now_iso
from app.services import documents as docs_service
from app.services.documents import process_next_job, recover_stale_jobs, run_all_jobs

from .conftest import wait_processed
from .helpers import C3_TEXT, C5_TEXT, make_csv, make_docx, make_pdf, make_png, make_xlsx


def _upload(client, headers, files, **extra):
    form = {"departmentId": "CSE", "academicYear": "2025-26", "category": "Other", **extra}
    return client.post("/api/evidence/upload", headers=headers, files=files, data=form)


def test_bulk_all_supported_formats_complete_without_partial_failure_blocking(client, coord):
    files = [
        ("files", ("bulk_attainment.pdf", make_pdf(C3_TEXT + " bulk unique one"), "application/pdf")),
        ("files", ("bulk_faculty.docx", make_docx(C5_TEXT + " bulk unique two"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
        ("files", ("bulk_results.xlsx", make_xlsx([["Student Results 2025-26"], ["Enrolment", "Performance", "Grade"]]), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")),
        ("files", ("bulk_inventory.csv", make_csv("item,lab,quantity\nScope,Lab 1,5\n"), "text/csv")),
        ("files", ("bulk_note.png", make_png(640, 480, "note"), "image/png")),
        ("files", ("bulk_invalid.exe", b"MZ\x90\x00not allowed", "application/octet-stream")),
        ("files", ("bulk_broken.pdf", b"%PDF-1.4 broken body", "application/pdf")),
    ]
    started = time.time()
    r = _upload(client, coord, files)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["summary"]["total"] == 7 and body["summary"]["accepted"] == 6 and body["summary"]["failed"] == 1
    accepted = [x for x in body["results"] if x["ok"]]
    assert len(accepted) == 6
    # Every accepted file must progress through the real queue to human review.
    for item in accepted:
        st = wait_processed(client, coord, item["docId"], timeout=8.0)
        assert st["processingStatus"] == "needs_review", (item["fileName"], st)
        assert st["status"] == "review", (item["fileName"], st)
        detail = client.get(f"/api/evidence/{item['docId']}", headers=coord).json()
        assert detail["processingHistory"], item["fileName"]
    # Broken PDF still gets a real failure finding without interrupting the others.
    broken = next(x for x in accepted if x["fileName"] == "bulk_broken.pdf")
    st_broken = client.get(f"/api/evidence/{broken['docId']}/status", headers=coord).json()
    assert st_broken["qualityStatus"] == "failed"
    assert any(i["code"] == "corrupted_or_unreadable" for i in st_broken["qualityIssues"])
    elapsed = time.time() - started
    assert elapsed < 30, f"bulk processing took unexpectedly long: {elapsed:.1f}s"
    # Retrying/uploading identical bytes again is rejected as a duplicate and creates no second record.
    dup_bytes = make_csv("item,lab,quantity\nUniqueRetryItem,Lab 3,9\n")
    first = _upload(client, coord, [("files", ("dup_retry.csv", dup_bytes, "text/csv"))]).json()["results"][0]
    assert first["ok"]
    again = _upload(client, coord, [("files", ("dup_retry.csv", dup_bytes, "text/csv"))]).json()["results"][0]
    assert again["ok"] is False and again["duplicate"] is True and again["duplicateOf"] == first["docId"]


def test_job_requeues_on_transient_error_and_stale_running_job_recovers(client, coord, monkeypatch):
    db = SessionLocal()
    try:
        job = Job(id="job-retry-test", kind="test_flaky", payload={}, status="queued", attempts=0, created_at=now_iso(), updated_at=now_iso())
        db.add(job)
        db.commit()
        calls = {"n": 0}
        original = docs_service.process_document

        def flaky_process(session, doc_id):
            calls["n"] += 1
            if calls["n"] == 1:
                raise OperationalError("SELECT 1", {}, Exception("database is locked"))
            return original(session, doc_id)

        # The 'test_flaky' kind is not handled by process_next_job; use a real doc job and swap the handler.
        job.kind = "process_document"
        job.payload = {"doc_id": "does-not-exist"}
        db.commit()
        monkeypatch.setattr(docs_service, "process_document", flaky_process)
        run_all_jobs(db)
        db.expire_all()
        job2 = db.get(Job, "job-retry-test")
        assert calls["n"] == 2
        assert job2.status == "done" and job2.attempts == 2 and job2.error is None

        # A crash leaves jobs 'running'. Stale recovery puts them back in the queue.
        stale = Job(id="job-stale-test", kind="generate_reminders", payload={}, status="running", attempts=1,
                    created_at="2026-01-01T00:00:00+00:00", updated_at="2026-01-01T00:00:00+00:00")
        db.add(stale)
        db.commit()
        assert recover_stale_jobs(db, older_than_seconds=60) >= 1
        db.expire_all()
        assert db.get(Job, "job-stale-test").status == "queued"
        # The recovered job is processed successfully by the normal worker path.
        assert process_next_job(db) is True
    finally:
        monkeypatch.undo()
        db.close()
