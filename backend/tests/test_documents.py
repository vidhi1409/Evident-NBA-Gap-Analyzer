"""Real document upload, extraction, OCR fallback, quality checks, classification, search and review."""
from __future__ import annotations

import io
import zipfile
from pathlib import Path

from app.config import get_settings

from .conftest import drain, login, wait_processed
from .helpers import (
    C3_TEXT, C4_TEXT, C5_TEXT, C6_TEXT, make_blank_pdf, make_csv, make_docx, make_encrypted_pdf, make_image_pdf,
    make_pdf, make_png, make_xlsx,
)


def _upload(client, headers, files, **data):
    form = {"departmentId": "CSE", "academicYear": "2025-26", "category": "Attainment sheet", "semester": "Semester 4", "evidenceDate": "2026-12-10"}
    form.update({k: (str(v) if not isinstance(v, (list, dict)) else __import__("json").dumps(v)) for k, v in data.items()})
    return client.post("/api/evidence/upload", headers=headers, files=files, data=form)


def test_image_signatures_checked_before_storage(client, coord):
    from app.services.documents import sniff_type

    png = make_png(300, 200, "Synthetic image")
    assert sniff_type("scan.png", png) == ("image", "")
    for filename, content in (("scan.png", b"not-an-image"), ("scan.jpg", png), ("scan.JPEG", png)):
        assert sniff_type(filename, content)[0] is None
    assert sniff_type("scan.jpeg", b"\xff\xd8\xff\xe0")[0] == "image"
    response = _upload(client, coord, [("files", ("renamed.png", b"not-an-image", "image/png"))])
    result = response.json()["results"][0]
    assert not result["ok"] and result["docId"] is None
    assert "extension" in result["error"]


def test_bulk_upload_partial_failure_real_storage_and_pipeline(client, coord):
    files = [
        ("files", ("CO_PO_Attainment_Sem4.pdf", make_pdf(C3_TEXT), "application/pdf")),
        ("files", ("Faculty_Records_2026.docx", make_docx(C5_TEXT), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
        ("files", ("Student_Results_2025.xlsx", make_xlsx([["Student Results and Student Performance register 2025-26"], ["Enrolment", "Academic performance", "Progression", "Placement"], ["S1", "Asha", "CSE", "85%", "Placed"]]), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")),
        ("files", ("lab_inventory.csv", make_csv("item,lab,quantity\nDesktop,Computer Lab 1,40\n"), "text/csv")),
        ("files", ("malware.exe", b"MZ\x90\x00binary", "application/octet-stream")),
        ("files", ("broken.pdf", b"%PDF-1.4 this is not a real pdf body", "application/pdf")),
        ("files", ("lowres_scan.png", make_png(300, 200, C3_TEXT[:40]), "image/png")),
    ]
    r = _upload(client, coord, files)
    assert r.status_code == 200, r.text
    body = r.json()
    summary = body["summary"]
    assert summary["total"] == 7 and summary["accepted"] == 6 and summary["failed"] == 1
    bad = next(x for x in body["results"] if x["fileName"] == "malware.exe")
    assert not bad["ok"] and "Unsupported" in bad["error"]
    accepted = [x for x in body["results"] if x["ok"]]
    ids = [x["docId"] for x in accepted]
    assert len(ids) == len(set(ids)) and all(i.startswith("d-") for i in ids)

    # Files really exist in protected storage (not in a public/static folder)
    storage = get_settings().storage_path
    stored = list(storage.rglob("*"))
    stored_files = [p for p in stored if p.is_file()]
    assert len(stored_files) >= 6
    assert any(p.suffix == ".pdf" for p in stored_files)

    # Every accepted file enters pipeline and stops for human review (never auto-verified)
    statuses = {}
    for item in accepted:
        st = wait_processed(client, coord, item["docId"])
        statuses[item["fileName"]] = st
        assert st["status"] in ("review", "rejected"), (item["fileName"], st)
        assert st["status"] != "verified"

    pdf = statuses["CO_PO_Attainment_Sem4.pdf"]
    assert pdf["qualityStatus"] in ("passed", "needs_attention")
    assert pdf["criterionId"] == "C3", pdf
    assert pdf["subItem"].startswith("C3."), pdf
    detail = client.get(f"/api/evidence/{accepted[0]['docId']}", headers=coord).json()
    assert "Course Outcomes" in detail["extractedText"]
    cls = detail["classification"]
    assert cls["method"] == "tfidf_logreg_hybrid_v1"
    assert cls["model_trained"] is True and cls["human_review_required"] is True
    assert cls["calibrated_probability"] is None
    assert "synthetic" in cls["rationale"].lower() and "human reviewer" in cls["rationale"].lower()
    assert cls["ranked_candidates"] and cls["ranked_candidates"][0]["criterion_id"] == "C3"
    assert detail["confidenceKind"] == "model_probability_uncalibrated"
    # The keyword baseline is preserved for comparison and fallback.
    assert detail["classification"]["baseline_top"]["method"] == "rule_based_keyword_baseline_v1"

    docx = statuses["Faculty_Records_2026.docx"]
    assert docx["status"] == "review"
    docx_detail = client.get(f"/api/evidence/{accepted[1]['docId']}", headers=coord).json()
    assert "Faculty qualification" in docx_detail["extractedText"]

    xlsx_detail = client.get(f"/api/evidence/{accepted[2]['docId']}", headers=coord).json()
    assert "Student Results" in xlsx_detail["extractedText"]
    assert xlsx_detail["extractedMeta"]["tables"] >= 1

    csv_detail = client.get(f"/api/evidence/{accepted[3]['docId']}", headers=coord).json()
    assert "Desktop" in csv_detail["extractedText"]

    # Broken PDF -> real inspection reports corrupted file, quality failed, critical issue
    broken = statuses["broken.pdf"]
    assert broken["qualityStatus"] == "failed"
    assert any(i["code"] == "corrupted_or_unreadable" and i["severity"] == "critical" for i in broken["qualityIssues"])
    assert "Recommend" or broken["qualityIssues"][0]["recommendation"]

    # Low-resolution image -> meaningful quality warnings (no fabricated OCR confidence)
    img = statuses["lowres_scan.png"]
    codes = {i["code"] for i in img["qualityIssues"]}
    assert "low_resolution" in codes
    assert img["qualityStatus"] in ("needs_attention", "failed")
    # stored file is retrievable only with auth
    doc_id = accepted[0]["docId"]
    assert client.get(f"/api/evidence/{doc_id}/file", headers=coord).status_code == 200
    assert client.get(f"/api/evidence/{doc_id}/file").status_code == 401


def test_quality_checks_encrypted_blank_and_scanned(client, coord):
    files = [
        ("files", ("encrypted.pdf", make_encrypted_pdf(), "application/pdf")),
        ("files", ("blank.pdf", make_blank_pdf(), "application/pdf")),
        ("files", ("scanned_notes.pdf", make_image_pdf(), "application/pdf")),
    ]
    r = _upload(client, coord, files, category="Other")
    assert r.status_code == 200
    results = {x["fileName"]: x for x in r.json()["results"]}
    enc = wait_processed(client, coord, results["encrypted.pdf"]["docId"])
    assert enc["qualityStatus"] == "failed"
    assert any(i["code"] == "encrypted" for i in enc["qualityIssues"])
    blank = wait_processed(client, coord, results["blank.pdf"]["docId"])
    assert blank["qualityStatus"] in ("failed", "needs_attention")
    assert any(i["code"] in ("blank_pages", "no_text") for i in blank["qualityIssues"])
    scan = wait_processed(client, coord, results["scanned_notes.pdf"]["docId"])
    codes = {i["code"] for i in scan["qualityIssues"]}
    import shutil
    if shutil.which("tesseract") is None:
        assert "ocr_unavailable_or_failed" in codes or "no_text" in codes
    assert scan["qualityStatus"] in ("needs_attention", "failed")
    assert scan["status"] == "review"


def test_duplicate_detection_and_new_version(client, coord):
    csv_bytes = make_csv("item,lab,quantity\nPrinter,Lab 2,2\n")
    first = _upload(client, coord, [("files", ("inventory.csv", csv_bytes, "text/csv"))])
    assert first.json()["results"][0]["ok"]
    doc_id = first.json()["results"][0]["docId"]
    wait_processed(client, coord, doc_id)
    # same content again -> duplicate rejected
    dup = _upload(client, coord, [("files", ("inventory_copy.csv", csv_bytes, "text/csv"))])
    res = dup.json()["results"][0]
    assert res["ok"] is False and res["duplicate"] is True and res["duplicateOf"] == doc_id
    # allowDuplicate -> new version plus conflict group
    again = _upload(client, coord, [("files", ("inventory_copy.csv", csv_bytes, "text/csv"))], allowDuplicate=True)
    assert again.json()["results"][0]["ok"]
    new_id = again.json()["results"][0]["docId"]
    st = wait_processed(client, coord, new_id)
    new_doc = client.get(f"/api/evidence/{new_id}", headers=coord).json()
    assert new_doc["version"] == 2 and new_doc["replacesDocId"] == doc_id
    state = client.get("/api/state", headers=coord).json()
    assert any(cg["type"] == "duplicate" and new_id in cg["docIds"] for cg in state["conflictGroups"])
    assert any(i["code"] == "duplicate_content" for i in st["qualityIssues"])


def test_replacement_history_and_reprocessing(client, coord):
    first = _upload(client, coord, [("files", ("scan_page.png", make_png(320, 220, "blurry note"), "image/png"))], category="Other")
    doc_id = first.json()["results"][0]["docId"]
    wait_processed(client, coord, doc_id)
    rep = client.post(
        f"/api/evidence/{doc_id}/replace", headers=coord,
        files={"file": ("scan_page_clear.pdf", make_pdf(C3_TEXT), "application/pdf")},
        data={"note": "Uploaded clearer digital copy"},
    )
    assert rep.status_code == 200, rep.text
    assert rep.json()["doc"]["version"] == 2
    wait_processed(client, coord, doc_id)
    versions = client.get(f"/api/evidence/{doc_id}/versions", headers=coord).json()["items"]
    assert len(versions) == 2
    assert versions[0]["version"] == 2 and "clearer" in versions[0]["note"]
    assert versions[1]["version"] == 1 and versions[1]["sha256"] != versions[0]["sha256"]
    doc = client.get(f"/api/evidence/{doc_id}", headers=coord).json()
    assert doc["fileName"] == "scan_page_clear.pdf" and doc["qualityStatus"] in ("passed", "needs_attention")
    assert doc["processingStatus"] == "needs_review"
    # quality reprocess endpoint works for real stored files, and refuses demo seed records
    rp = client.post(f"/api/evidence/{doc_id}/quality/reprocess", headers=coord)
    assert rp.status_code == 200
    seed_doc = next(d for d in client.get("/api/state", headers=coord).json()["docs"] if d["isDemoSeed"])
    assert client.post(f"/api/evidence/{seed_doc['id']}/quality/reprocess", headers=coord).status_code == 409
    # audit has replacement event
    audit = client.get("/api/state", headers=coord).json()["audit"]
    assert any(a["action"] == "Evidence replaced" for a in audit)


def test_server_side_search_filters_sorting_and_pagination(client, coord, hod):
    files = [
        ("files", ("CO_PO_Attainment_Search.pdf", make_pdf(C3_TEXT + " UniqueTokenZebra "), "application/pdf")),
        ("files", ("lowres.png", make_png(250, 180, "x"), "image/png")),
        ("files", ("corrupt.pdf", b"%PDF-1.4 broken", "application/pdf")),
    ]
    res = _upload(client, coord, files, category="Course file")
    ids = {x["fileName"]: x["docId"] for x in res.json()["results"]}
    for d in ids.values():
        wait_processed(client, coord, d)

    # combined filters
    r = client.get("/api/evidence/search?q=CO_PO&departmentId=CSE&academicYear=2025-26&category=Course%20file&criterionId=C3", headers=coord).json()
    assert r["total"] >= 1 and any(i["id"] == ids["CO_PO_Attainment_Search.pdf"] for i in r["items"])
    assert any(f["key"] == "criterionId" for f in r["activeFilters"])
    # search within extracted content
    r = client.get("/api/evidence/search?q=UniqueTokenZebra", headers=coord).json()
    hit = next(i for i in r["items"] if i["id"] == ids["CO_PO_Attainment_Search.pdf"])
    assert "UniqueTokenZebra" in hit["contentSnippet"]
    # quality filter and verification filter
    failed = client.get("/api/evidence/search?qualityStatus=failed&pageSize=50", headers=coord).json()
    assert any(i["id"] == ids["corrupt.pdf"] for i in failed["items"])
    review = client.get("/api/evidence/search?verificationStatus=review&pageSize=50", headers=coord).json()
    assert all(i["status"] == "review" for i in review["items"])
    # sorting
    asc = client.get("/api/evidence/search?sort=oldest&pageSize=5", headers=coord).json()["items"]
    desc = client.get("/api/evidence/search?sort=newest&pageSize=5", headers=coord).json()["items"]
    assert [i["id"] for i in asc] != [i["id"] for i in desc]
    # pagination
    p1 = client.get("/api/evidence/search?pageSize=10&page=1", headers=coord).json()
    p2 = client.get("/api/evidence/search?pageSize=10&page=2", headers=coord).json()
    assert p1["total"] == p2["total"] and p1["page"] == 1 and p2["page"] == 2 and p1["pages"] >= 2
    assert not set(i["id"] for i in p1["items"]) & set(i["id"] for i in p2["items"])
    # no-result state
    empty = client.get("/api/evidence/search?q=zzzz-no-such-thing", headers=coord).json()
    assert empty["total"] == 0 and empty["items"] == []
    # HOD search is scoped to CSE and cannot see others' docs
    h = client.get("/api/evidence/search?q=UniqueTokenZebra", headers=hod).json()
    assert h["total"] >= 1
    h2 = client.get("/api/evidence/search?q=Placement&departmentId=MECH", headers=hod)
    assert h2.status_code == 403


def test_review_decisions_and_manual_correction(client, coord, hod):
    res = _upload(client, coord, [("files", ("CO_PO_Review.pdf", make_pdf(C3_TEXT), "application/pdf"))])
    doc_id = res.json()["results"][0]["docId"]
    wait_processed(client, coord, doc_id)
    doc = client.get(f"/api/evidence/{doc_id}", headers=coord).json()
    assert client.post(f"/api/evidence/{doc_id}/review", headers=hod, json={"decision": "accept"}).status_code == 403
    # request information keeps it in review with a flag
    r = client.post(f"/api/evidence/{doc_id}/review", headers=coord, json={"decision": "request_info", "note": "Attach signed copy"})
    assert r.status_code == 200 and r.json()["doc"]["reviewFlag"] == "info_requested"
    # manual correction verifies and records reviewer
    r = client.post(f"/api/evidence/{doc_id}/review", headers=coord, json={"decision": "correct", "criterionId": "C3", "subItem": "C3.2 · CO attainment calculations", "note": "Verified CO2 sheet"})
    assert r.status_code == 200
    d = r.json()["doc"]
    assert d["status"] == "verified" and d["reviewer"] == "Ananya Rao" and d["criterionId"] == "C3"
    # cannot review verified doc again
    assert client.post(f"/api/evidence/{doc_id}/review", headers=coord, json={"decision": "reject"}).status_code == 409
    audit = client.get("/api/state", headers=coord).json()["audit"]
    assert any(a["action"] == "Classification corrected" for a in audit)
    # reject path
    res2 = _upload(client, coord, [("files", ("Faculty_Note.pdf", make_pdf(C5_TEXT), "application/pdf"))])
    id2 = res2.json()["results"][0]["docId"]
    wait_processed(client, coord, id2)
    r = client.post(f"/api/evidence/{id2}/review", headers=coord, json={"decision": "reject", "note": "Wrong academic year"})
    assert r.status_code == 200 and r.json()["doc"]["status"] == "rejected"


def test_oversized_upload_rejected(client, coord, monkeypatch):
    from app.config import get_settings
    s = get_settings()
    monkeypatch.setattr(s, "max_upload_mb", 1)
    big = b"%PDF-1.4\n" + b"0" * (1024 * 1024 + 100)
    res = _upload(client, coord, [("files", ("big.pdf", big, "application/pdf"))])
    assert res.status_code == 200
    entry = res.json()["results"][0]
    assert entry["ok"] is False and "upload limit" in entry["error"]
