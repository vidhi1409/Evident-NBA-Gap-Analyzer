"""Document quality templates, short readable documents, OCR metadata, mocked OCR and reprocessing."""
from __future__ import annotations

import io
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.services import documents as docs_service
from app.services.documents import ocr_image_advanced

from .conftest import wait_processed
from .helpers import make_docx, make_pdf


def _upload(client, headers, name, data, *, category="Other", dept="CSE", academic_year="2025-26"):
    low = name.lower()
    if low.endswith(".pdf"):
        mime = "application/pdf"
    elif low.endswith(".docx"):
        mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    else:
        mime = "image/png"
    r = client.post(
        "/api/evidence/upload", headers=headers,
        files=[("files", (name, data, mime))],
        data={"departmentId": dept, "academicYear": academic_year, "category": category},
    )
    assert r.status_code == 200, r.text
    entry = r.json()["results"][0]
    assert entry["ok"], entry
    return entry["docId"]


def _image_pdf(pages: int = 1) -> bytes:
    import fitz
    from PIL import Image, ImageDraw
    img = Image.new("RGB", (900, 1200), "white")
    draw = ImageDraw.Draw(img)
    for y in range(120, 1100, 45):
        draw.line((60, y, 840, y), fill="black", width=3)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    doc = fitz.open()
    for _ in range(pages):
        page = doc.new_page()
        page.insert_image(page.rect, stream=buf.getvalue())
    data = doc.tobytes()
    doc.close()
    return data


def test_short_readable_document_passes_with_only_low_note(client, coord):
    doc_id = _upload(client, coord, "office_note_short.pdf", make_pdf("Internal office note 2025-26"), category="Other")
    st = wait_processed(client, coord, doc_id)
    assert st["qualityStatus"] == "passed", st
    issues = st["qualityIssues"]
    assert any(i["code"] == "limited_text" and i["severity"] == "low" for i in issues)
    assert not any(i["severity"] in ("high", "critical") for i in issues)
    assert st["status"] == "review"


def test_missing_required_content_fields_are_reported(client, coord):
    text = "This note describes routine department activities and meetings held during 2025-26. " * 4
    doc_id = _upload(client, coord, "faculty_note.docx", make_docx(text), category="Faculty record")
    st = wait_processed(client, coord, doc_id)
    codes = [(i["code"], i["category"]) for i in st["qualityIssues"]]
    assert ("content_missing", "content_completeness") in codes
    missing_issues = [i for i in st["qualityIssues"] if i["code"] == "content_missing"]
    assert all(i["severity"] == "medium" and i["recommendation"] for i in missing_issues)
    detail = client.get(f"/api/evidence/{doc_id}", headers=coord).json()
    quality = detail["extractedMeta"]["quality"]
    assert quality["document_template"] == "faculty_record"
    assert quality["content_completeness"] == "partial"
    assert quality["missing_fields"], "field-level missing content must be listed"
    # A document with the fields present has no content_missing issues.
    full_text = (
        "Demo Polytechnic, Computer Engineering Department. Faculty name: Dr Asha Patil. "
        "Qualification: M.Tech. Designation: Lecturer. Appointment letter and FDP participation certificate "
        "enclosed for academic year 2025-26."
    )
    ok_id = _upload(client, coord, "faculty_full.docx", make_docx(full_text), category="Faculty record")
    ok_st = wait_processed(client, coord, ok_id)
    assert not any(i["code"] == "content_missing" for i in ok_st["qualityIssues"]), ok_st["qualityIssues"]


def test_quality_templates_are_configurable():
    from app.services.documents import assess_quality
    from app.database import SessionLocal
    from app.services import set_setting
    doc = SimpleNamespace(size_kb=10, academic_year="2025-26", file_name="note.pdf", file_type="pdf", id="d-x",
                          sha256="x", category="Other", title="Department note")
    extraction = {
        "text": "Short departmental note for 2025-26.", "pages": 1, "blank_pages": 0,
        "images": [], "ocr_used": False, "ocr_note": "", "ocr_meta": {}, "meta": {"academic_years": ["2025-26"]},
    }
    custom = {"general": {"label": "Custom general", "match": {"categories": [], "keywords": []}, "required_fields": []}}
    res = assess_quality(doc, extraction, templates=custom)
    assert not any(i["code"] == "content_missing" for i in res["issues"])
    assert res["template_label"] == "Custom general"


def test_ocr_without_engine_reports_failure_and_no_fabricated_confidence(monkeypatch):
    monkeypatch.setattr(docs_service, "_tesseract_cmd", lambda: None)
    from PIL import Image
    text, note, meta = ocr_image_advanced(Image.new("RGB", (200, 100), "white"), requested_languages="eng+hin+mar")
    assert text == "" and "not installed" in note.lower()
    assert meta["failed"] is True and meta["error"] == "ocr_engine_missing"
    assert meta["ocr_confidence"] is None
    assert meta["languages_missing"] == ["eng", "hin", "mar"]


def test_ocr_mocked_languages_preprocessing_and_confidence(monkeypatch):
    from PIL import Image

    class FakePT:
        class Output:
            DICT = "dict"

        @staticmethod
        def image_to_string(img, lang=None, config=None, timeout=None):
            assert lang == "eng+hin"
            return "  Student result register 2025-26  "

        @staticmethod
        def image_to_data(img, lang=None, config=None, output_type=None, timeout=None):
            return {"text": ["Student", "result", " ", "register"], "conf": ["90", "80", "-1", "70"]}

    monkeypatch.setattr(docs_service, "_tesseract_cmd", lambda: "tesseract")
    monkeypatch.setattr(docs_service, "_configure_tesseract", lambda: FakePT)
    monkeypatch.setattr(docs_service, "ocr_available_info", lambda requested_languages=None: {
        "engineVersion": "5.3.0", "languagesAvailable": ["eng", "hin"], "languagesMissing": ["mar"],
    })
    monkeypatch.setattr(docs_service, "_ocr_orientation", lambda img: (img, 0))
    img = Image.new("RGB", (1200, 300), "white")
    text, note, meta = ocr_image_advanced(img, requested_languages="eng+hin+mar")
    assert text == "Student result register 2025-26"
    assert meta["failed"] is False
    assert meta["engine_version"] == "5.3.0"
    assert meta["languages_used"] == ["eng", "hin"]
    assert meta["languages_missing"] == ["mar"]
    assert "missing language data: mar" in note
    assert meta["ocr_confidence"] == 80.0  # mean of real returned confidences (90, 80, 70)
    assert "grayscale" in meta["preprocessing"]
    assert any(p.startswith("deskew") for p in meta["preprocessing"])


FIXTURES = Path(__file__).resolve().parent / "fixtures"


def _require_real_ocr():
    if not docs_service.tesseract_available():
        pytest.skip("Tesseract binary is not installed on this host")
    info = docs_service.ocr_available_info("eng+hin+mar")
    missing = set(info.get("languagesRequested") or []) - set(info.get("installedLanguages") or [])
    if not info.get("available") or missing:
        pytest.skip(f"Tesseract language data missing: {sorted(missing)}")


def test_real_tesseract_english_hindi_marathi_languages():
    _require_real_ocr()
    info = docs_service.ocr_available_info("eng+hin+mar")
    assert info["available"] is True
    installed = set(info.get("installedLanguages") or [])
    assert {"eng", "hin", "mar"} <= installed
    assert info["languagesMissing"] == []


def test_real_tesseract_ocr_reads_english_hindi_marathi_and_mixed_images():
    from PIL import Image
    _require_real_ocr()
    cases = [
        ("ocr_en.png", "eng", "Student Result Register 2025-26", ["Computer Engineering"]),
        ("ocr_hi.png", "hin", "छात्र परिणाम पंजीकरण 2025-26", ["कंप्यूटर", "विभाग"]),
        ("ocr_mr.png", "mar", "विद्यार्थी निकाल नोंदणी 2025-26", ["संगणक", "विभाग"]),
        ("ocr_mix.png", "eng+hin+mar", "Student Result Register 2025-26", ["छात्र परिणाम", "2025-26"]),
    ]
    for filename, lang, expected, extra_terms in cases:
        image = Image.open(FIXTURES / filename)
        text, note, meta = ocr_image_advanced(image, requested_languages=lang, timeout=45)
        assert meta["failed"] is False, (filename, note, meta)
        assert meta["engine_version"] and meta["engine_version"].startswith("5.")
        assert meta["ocr_confidence"] is not None and meta["ocr_confidence"] >= 75, (filename, meta)
        assert expected in " ".join(text.split()), (filename, text)
        assert all(term in text for term in extra_terms), (filename, text)
        assert any(step.startswith("deskew") for step in meta["preprocessing"])
        if lang == "eng":
            assert meta["languages_used"] == ["eng"]
        else:
            assert set(meta["languages_used"]) >= ({lang} if "+" not in lang else set(lang.split("+")))


def test_real_tesseract_uploaded_image_and_multipage_scanned_pdf(client, coord):
    import fitz
    _require_real_ocr()
    image_doc = _upload(client, coord, "student_result_scan.png", (FIXTURES / "ocr_en.png").read_bytes(), category="Student record")
    status = wait_processed(client, coord, image_doc, timeout=45)
    detail = client.get(f"/api/evidence/{image_doc}", headers=coord).json()
    assert "Student Result Register" in detail["extractedText"]
    ocr = detail["extractedMeta"]["ocr"]
    assert ocr["pages_ocr"] == 1 and ocr["ocr_confidence"] is not None and ocr["ocr_confidence"] >= 75
    assert set(ocr["languages_used"]) >= {"eng"}
    assert status["processingStatus"] not in ("queued", "extracting", "ocr", "failed")

    doc = fitz.open()
    for name in ("ocr_en.png", "ocr_hi.png"):
        page = doc.new_page(width=1400, height=420)
        page.insert_image(page.rect, filename=str(FIXTURES / name))
    pdf_bytes = doc.tobytes()
    doc.close()
    pdf_doc = _upload(client, coord, "multi_language_scan.pdf", pdf_bytes, category="Student record")
    wait_processed(client, coord, pdf_doc, timeout=60)
    pdf_detail = client.get(f"/api/evidence/{pdf_doc}", headers=coord).json()
    pdf_ocr = pdf_detail["extractedMeta"]["ocr"]
    assert pdf_detail["extractedMeta"]["pages"] == 2
    assert pdf_ocr["pages_ocr"] == 2 and pdf_ocr["failed_pages"] == []
    assert pdf_ocr["ocr_confidence"] is not None and pdf_ocr["ocr_confidence"] >= 75
    assert {"eng", "hin"} <= set(pdf_ocr["languages_used"])
    assert "Student Result Register" in pdf_detail["extractedText"]
    assert "छात्र परिणाम" in pdf_detail["extractedText"]


def test_real_tesseract_handles_skewed_image_and_flags_blurred_image():
    from PIL import Image, ImageFilter
    _require_real_ocr()
    image = Image.open(FIXTURES / "ocr_en.png").convert("RGB")
    rotated = image.rotate(3, resample=Image.BICUBIC, expand=True, fillcolor=(255, 255, 255))
    text, note, meta = ocr_image_advanced(rotated, requested_languages="eng", timeout=45)
    assert meta["failed"] is False and "Student Result Register" in " ".join(text.split()), (note, text)
    assert any(step.startswith("deskew(") and not step.startswith("deskew(0") for step in meta["preprocessing"])

    blurred = image.filter(ImageFilter.GaussianBlur(9))
    _, _, blur_meta = ocr_image_advanced(blurred, requested_languages="eng", timeout=45)
    assert blur_meta["failed"] is False
    from app.services.documents import _blur_score, assess_quality
    assert _blur_score(blurred) < 30
    doc = SimpleNamespace(size_kb=20, academic_year="2025-26", file_name="blurred_scan.png", file_type="image",
                          id="d-blur", sha256="blur-sha", category="Student record", title="Blurred scan")
    extraction = {
        "text": "x", "pages": 1, "blank_pages": 0, "encrypted": False, "ocr_used": True,
        "ocr_note": "", "ocr_meta": {"ocr_confidence": blur_meta.get("ocr_confidence")},
        "images": [{"page": 1, "width": blurred.width, "height": blurred.height, "blur": round(_blur_score(blurred), 1)}],
        "meta": {"academic_years": ["2025-26"]},
    }
    quality = assess_quality(doc, extraction)
    codes = {issue["code"] for issue in quality["issues"]}
    assert "blurry_image" in codes or "unreadable_text" in codes or "low_resolution" in codes


def test_long_multipage_scanned_pdf_ocr_pagewise(client, coord, monkeypatch):
    calls = {"n": 0}

    def fake_ocr(img, *, requested_languages=None, timeout=30, preprocess=True):
        calls["n"] += 1
        page = calls["n"]
        text = (
            f"Scanned student result and attendance register page {page} for academic year 2025-26, "
            "student enrolment academic performance progression placement internship examination results. " * 2
        )
        meta = {
            "engine": "tesseract", "engine_version": "5.3.0", "languages_requested": ["eng"],
            "languages_used": ["eng"], "languages_missing": [], "ocr_confidence": 88.5,
            "preprocessing": ["grayscale", "contrast"], "failed": False, "error": "",
        }
        return text, "", meta

    monkeypatch.setattr(docs_service, "ocr_image_advanced", fake_ocr)
    # Upload via API runs extraction in a job; the monkeypatch applies in-process.
    doc_id = _upload(client, coord, "scan_14_pages.pdf", _image_pdf(14), category="Student record")
    st = wait_processed(client, coord, doc_id)
    assert calls["n"] == 14, "all 14 scanned pages must be OCR-processed (no 12-page cap)"
    detail = client.get(f"/api/evidence/{doc_id}", headers=coord).json()
    assert detail["extractedMeta"]["pages"] == 14
    ocr = detail["extractedMeta"]["ocr"]
    assert ocr["pages_ocr"] == 14 and ocr["failed_pages"] == [] and ocr["pages_skipped_limit"] == 0
    assert ocr["languages_used"] == ["eng"] and ocr["ocr_confidence"] == 88.5
    assert not any(i["code"] in ("ocr_failed_pages", "ocr_page_limit", "ocr_unavailable_or_failed") for i in st["qualityIssues"])


def test_ocr_failure_recorded_then_reprocess_succeeds(client, coord, monkeypatch):
    from app.database import SessionLocal
    from app.services import set_setting

    def failing_ocr(img, *, requested_languages=None, timeout=30, preprocess=True):
        meta = {
            "engine": "tesseract", "engine_version": "5.3.0", "languages_requested": ["eng"],
            "languages_used": ["eng"], "languages_missing": [], "ocr_confidence": None,
            "preprocessing": [], "failed": True, "error": "ocr_failed:RuntimeError",
        }
        return "", "OCR failed: RuntimeError", meta

    monkeypatch.setattr(docs_service, "ocr_image_advanced", failing_ocr)
    doc_id = _upload(client, coord, "failing_scan.pdf", _image_pdf(1), category="Student record")
    st = wait_processed(client, coord, doc_id)
    codes = {i["code"] for i in st["qualityIssues"]}
    assert "ocr_error" in codes and "ocr_unavailable_or_failed" in codes
    assert st["qualityStatus"] in ("failed", "needs_attention")
    detail = client.get(f"/api/evidence/{doc_id}", headers=coord).json()
    assert detail["extractedMeta"]["ocr"]["failed_pages"] == [1]
    assert detail["extractedMeta"]["ocr"]["ocr_confidence"] is None
    assert len(detail["processingHistory"]) == 1 and detail["processingHistory"][0]["status"] == "needs_review"

    # Reprocess after the OCR engine recovers: real retry, history records attempts.
    def good_ocr(img, *, requested_languages=None, timeout=30, preprocess=True):
        meta = {
            "engine": "tesseract", "engine_version": "5.3.0", "languages_requested": ["eng"],
            "languages_used": ["eng"], "languages_missing": [], "ocr_confidence": 91.0,
            "preprocessing": ["grayscale"], "failed": False, "error": "",
        }
        return (
            "Student results register 2025-26: enrolment, academic performance, progression and placement records. " * 3,
            "", meta,
        )

    monkeypatch.setattr(docs_service, "ocr_image_advanced", good_ocr)
    r = client.post(f"/api/evidence/{doc_id}/quality/reprocess", headers=coord)
    assert r.status_code == 200, r.text
    st2 = wait_processed(client, coord, doc_id)
    assert st2["qualityStatus"] in ("passed", "needs_attention")
    assert not any(i["code"] == "ocr_error" for i in st2["qualityIssues"])
    detail2 = client.get(f"/api/evidence/{doc_id}", headers=coord).json()
    assert detail2["extractedMeta"]["ocr"]["failed_pages"] == []
    history = detail2["processingHistory"]
    assert len(history) == 2
    assert [h["attempt"] for h in history] == [1, 2]
    assert history[-1]["status"] == "needs_review"


def test_system_ocr_endpoint_reports_real_capability(client, coord):
    r = client.get("/api/system/ocr", headers=coord)
    assert r.status_code == 200, r.text
    info = r.json()
    assert "available" in info and "languagesAvailable" in info and "languagesMissing" in info
    health = client.get("/api/health").json()
    assert "ocrAvailable" in health and health["ocrAvailable"] == info["available"]
    assert info["maxPages"] >= 12
