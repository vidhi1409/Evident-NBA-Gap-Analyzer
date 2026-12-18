"""Real document pipeline: validation, protected storage, extraction, OCR, quality checks and rule-based classification."""
from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import shutil
import subprocess
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Document, DocumentVersion, FrameworkCriterion, FrameworkVersion, Gap, Job, now_iso

ALLOWED_EXTENSIONS = {
    ".pdf": "pdf",
    ".docx": "docx",
    ".xlsx": "xlsx",
    ".csv": "csv",
    ".jpg": "image",
    ".jpeg": "image",
    ".png": "image",
}

MAGIC = {
    "pdf": [b"%PDF"],
    "png": [b"\x89PNG\r\n\x1a\n"],
    "jpg": [b"\xff\xd8\xff"],
}


# ---------------------------------------------------------------------------
# Protected storage
# ---------------------------------------------------------------------------

def storage_root() -> Path:
    root = get_settings().storage_path
    root.mkdir(parents=True, exist_ok=True)
    return root


def safe_name(name: str) -> str:
    base = Path(name or "file").name
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._") or "file"
    return cleaned[:120]


def save_bytes(doc_id: str, file_name: str, data: bytes) -> str:
    """Store a file outside the public web root. Returns the storage key (relative path)."""
    folder = storage_root() / doc_id
    folder.mkdir(parents=True, exist_ok=True)
    key = f"{doc_id}/{uuid.uuid4().hex[:8]}_{safe_name(file_name)}"
    (storage_root() / key).write_bytes(data)
    return key


def storage_path(key: str) -> Path | None:
    root = storage_root()
    target = (root / key).resolve()
    try:
        target.relative_to(root.resolve())
    except ValueError:
        return None
    return target if target.is_file() else None


def read_bytes(key: str) -> bytes | None:
    p = storage_path(key)
    return p.read_bytes() if p else None


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sniff_type(file_name: str, data: bytes) -> tuple[str | None, str]:
    """Return (file_type, error). Validates extension and magic bytes."""
    ext = Path(file_name or "").suffix.lower()
    file_type = ALLOWED_EXTENSIONS.get(ext)
    if not file_type:
        return None, "Unsupported file format. Use PDF, DOCX, XLSX, CSV, JPG, JPEG or PNG."
    if len(data) == 0:
        return None, "The file is empty."
    head = data[:512]
    if file_type in MAGIC and not any(head.startswith(m) for m in MAGIC[file_type]):
        return None, "The file content does not match its extension. It may be corrupted or renamed."
    if file_type in ("docx", "xlsx") and not head.startswith(b"PK"):
        return None, "The Office file is not a valid ZIP container. It may be corrupted."
    return file_type, ""


# ---------------------------------------------------------------------------
# OCR adapter
# ---------------------------------------------------------------------------

def tesseract_available() -> bool:
    settings = get_settings()
    if settings.tesseract_cmd and Path(settings.tesseract_cmd).exists():
        return True
    return shutil.which("tesseract") is not None


def _configure_tesseract():
    import pytesseract
    settings = get_settings()
    if settings.tesseract_cmd and Path(settings.tesseract_cmd).exists():
        pytesseract.pytesseract.tesseract_cmd = settings.tesseract_cmd
    return pytesseract


def ocr_image(image) -> tuple[str, str]:
    """OCR a PIL image. Returns (text, note). Empty text when OCR is not available."""
    if not tesseract_available():
        return "", "OCR engine (Tesseract) is not installed on the server; scanned content was not transcribed."
    try:
        pt = _configure_tesseract()
        langs = get_settings().ocr_languages
        try:
            text = pt.image_to_string(image, lang=langs)
        except Exception:
            text = pt.image_to_string(image, lang="eng")
        return (text or "").strip(), ""
    except Exception as exc:  # pragma: no cover - environment dependent
        return "", f"OCR failed: {exc.__class__.__name__}"


def _blur_score(image) -> float:
    """Variance of edges as a simple blur signal (higher = sharper). Deterministic."""
    try:
        from PIL import ImageFilter, ImageStat
        gray = image.convert("L")
        if max(gray.size) > 1200:
            gray.thumbnail((1200, 1200))
        edges = gray.filter(ImageFilter.FIND_EDGES)
        stat = ImageStat.Stat(edges)
        return float(stat.var[0]) if stat.var else 0.0
    except Exception:
        return 0.0


# ---------------------------------------------------------------------------
# Text extraction
# ---------------------------------------------------------------------------

def extract_document(file_type: str, file_name: str, data: bytes) -> dict:
    """Extract text and technical signals. Never raises; returns an 'error' field on failure."""
    result = {
        "text": "",
        "pages": 1,
        "page_text_lengths": [],
        "blank_pages": 0,
        "encrypted": False,
        "ocr_used": False,
        "ocr_note": "",
        "images": [],
        "error": "",
        "tables": 0,
    }
    try:
        if file_type == "pdf":
            _extract_pdf(data, result)
        elif file_type == "image":
            _extract_image(data, result)
        elif file_type == "docx":
            _extract_docx(data, result)
        elif file_type == "xlsx":
            _extract_xlsx(data, result)
        elif file_type == "csv":
            _extract_csv(data, result)
        else:
            result["error"] = "Unsupported file format."
    except Exception as exc:
        result["error"] = f"{exc.__class__.__name__}: {str(exc)[:160]}"
    return result


def _extract_pdf(data: bytes, result: dict) -> None:
    import fitz  # PyMuPDF
    doc = fitz.open(stream=data, filetype="pdf")
    try:
        if doc.needs_pass:
            result["encrypted"] = True
            result["error"] = "The PDF is password protected."
            return
        result["pages"] = doc.page_count
        texts: list[str] = []
        blank = 0
        ocr_enabled = bool(get_setting_bool("ocrEnabled", True))
        for index in range(doc.page_count):
            page = doc.load_page(index)
            text = (page.get_text("text") or "").strip()
            texts.append(text)
            result["page_text_lengths"].append(len(text))
            if len(re.sub(r"\s+", "", text)) < 5:
                blank += 1
                if ocr_enabled and doc.page_count <= 12:
                    try:
                        pix = page.get_pixmap(dpi=200)
                        from PIL import Image
                        img = Image.open(io.BytesIO(pix.tobytes("png")))
                        ocr_text, note = ocr_image(img)
                        if note:
                            result["ocr_note"] = note
                        if ocr_text:
                            texts[-1] = ocr_text
                            result["ocr_used"] = True
                            result["page_text_lengths"][-1] = len(ocr_text)
                        result["images"].append({"page": index + 1, "width": img.width, "height": img.height, "blur": round(_blur_score(img), 1)})
                    except Exception:
                        pass
        result["blank_pages"] = blank
        result["text"] = "\n\n".join(t for t in texts if t)
    finally:
        doc.close()


def _extract_image(data: bytes, result: dict) -> None:
    from PIL import Image, UnidentifiedImageError
    try:
        img = Image.open(io.BytesIO(data))
        img.verify()
        img = Image.open(io.BytesIO(data))
    except (UnidentifiedImageError, Exception) as exc:
        result["error"] = f"The image cannot be opened: {exc.__class__.__name__}"
        return
    result["pages"] = getattr(img, "n_frames", 1)
    result["images"].append({"page": 1, "width": img.width, "height": img.height, "blur": round(_blur_score(img), 1)})
    if get_setting_bool("ocrEnabled", True):
        text, note = ocr_image(img)
        result["text"] = text
        result["ocr_used"] = bool(text)
        if note:
            result["ocr_note"] = note
    else:
        result["ocr_note"] = "OCR is disabled in application settings."


def _extract_docx(data: bytes, result: dict) -> None:
    from docx import Document as DocxDocument
    d = DocxDocument(io.BytesIO(data))
    parts = [p.text for p in d.paragraphs if p.text and p.text.strip()]
    tables = 0
    for table in d.tables:
        tables += 1
        for row in table.rows:
            cells = [c.text.strip() for c in row.cells]
            if any(cells):
                parts.append(" | ".join(cells))
    result["tables"] = tables
    result["text"] = "\n".join(parts)
    core = d.core_properties
    result["doc_meta"] = {
        "title": core.title or "",
        "author": core.author or "",
        "created": str(core.created) if core.created else "",
        "modified": str(core.modified) if core.modified else "",
    }


def _extract_xlsx(data: bytes, result: dict) -> None:
    import openpyxl
    wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    try:
        lines: list[str] = []
        result["sheets"] = wb.sheetnames
        max_rows = 400
        for ws in wb.worksheets:
            lines.append(f"Sheet: {ws.title}")
            count = 0
            for row in ws.iter_rows(values_only=True):
                values = [str(v).strip() for v in row if v is not None and str(v).strip()]
                if values:
                    lines.append(" | ".join(values))
                    count += 1
                    if count >= max_rows:
                        break
        result["text"] = "\n".join(lines)
        result["tables"] = len(wb.sheetnames)
    finally:
        wb.close()


def _extract_csv(data: bytes, result: dict) -> None:
    text = ""
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            text = data.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    sample = text[:200_000]
    rows = list(csv.reader(io.StringIO(sample)))
    result["tables"] = 1
    result["text"] = "\n".join(" | ".join(c.strip() for c in r) for r in rows if any(c.strip() for c in r))


def get_setting_bool(key: str, default: bool) -> bool:
    try:
        from . import get_setting
        from ..database import SessionLocal
        db = SessionLocal()
        try:
            val = get_setting(db, key, default)
        finally:
            db.close()
        return bool(val)
    except Exception:
        return default


# ---------------------------------------------------------------------------
# Metadata extraction and classification (rule-based baseline, no trained model)
# ---------------------------------------------------------------------------

ACADEMIC_YEAR_RE = re.compile(r"\b(20\d{2})\s*[-–/]\s*(20)?(\d{2})\b")
DATE_PATTERNS = [
    (re.compile(r"\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b"), "dmy"),
    (re.compile(r"\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})\b", re.I), "dMy"),
    (re.compile(r"\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})\b", re.I), "My"),
]

CATEGORY_CUES: dict[str, list[str]] = {
    "Attainment sheet": ["co po", "attainment", "co po pso", "co attainment"],
    "Course file": ["lesson plan", "course file", "syllabus", "teaching plan", "course plan"],
    "Faculty record": ["faculty", "cv", "qualification", "appointment", "resume", "fdp", "publication"],
    "Student record": ["student", "attendance", "result", "marksheet", "enrolment", "placement", "internship"],
    "Laboratory record": ["lab", "laboratory", "inventory", "equipment", "calibration", "experiment"],
    "Policy document": ["policy", "vision", "mission", "minutes", "committee", "feedback", "report"],
}

STOPWORDS = {
    "the", "and", "for", "with", "from", "that", "this", "are", "was", "were", "have", "has", "not", "all", "any",
    "into", "per", "of", "in", "to", "on", "a", "an", "by", "as", "is", "at", "or", "be", "it", "its", "their",
    "record", "records", "document", "documents", "file", "copy", "uploaded", "upload", "pdf", "docx", "xlsx",
}


def tokenize(text: str) -> list[str]:
    raw = re.findall(r"[a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F0-9]{1,}", (text or "").lower())
    out: list[str] = []
    for t in raw:
        if t in STOPWORDS or len(t) < 3:
            continue
        out.append(t)
        if t.endswith("s") and len(t) > 4:
            out.append(t[:-1])
    return out


def extract_metadata(text: str, file_name: str, evidence_date: str) -> dict:
    combined = f"{file_name}\n{text}"
    years = set()
    for m in ACADEMIC_YEAR_RE.finditer(combined):
        start = m.group(1)
        end = m.group(2) or m.group(3)
        if end and len(end) == 4:
            end = end[-2:]
        years.add(f"{start}-{end}" if end else start)
    dates: list[str] = []
    for pattern, kind in DATE_PATTERNS:
        for m in pattern.finditer(combined[:60_000]):
            dates.append(m.group(0))
            if len(dates) >= 12:
                break
        if len(dates) >= 12:
            break

    categories = []
    low_name = file_name.lower()
    hay = f"{low_name}\n{text[:20_000].lower()}"
    for cat, cues in CATEGORY_CUES.items():
        hits = [c for c in cues if c in hay]
        if hits:
            categories.append({"category": cat, "hits": hits[:4]})

    keywords = []
    seen = set()
    for tok in tokenize(combined):
        if tok not in seen and len(tok) > 3:
            seen.add(tok)
            keywords.append(tok)
        if len(keywords) >= 25:
            break
    return {
        "academic_years": sorted(years),
        "dates": dates[:12],
        "categories": categories,
        "keywords": keywords,
        "evidence_date_hint": evidence_date,
    }


def framework_criteria(db: Session, framework_id: str | None = None) -> list[FrameworkCriterion]:
    from . import get_setting
    if framework_id is None:
        framework_id = get_setting(db, "activeFrameworkId")
        if not framework_id:
            fw = db.query(FrameworkVersion).filter(FrameworkVersion.status == "published").order_by(FrameworkVersion.created_at.desc()).first()
            framework_id = fw.id if fw else None
    if not framework_id:
        return []
    return db.query(FrameworkCriterion).filter(FrameworkCriterion.framework_id == framework_id).order_by(FrameworkCriterion.sort_order).all()


def classify_document(db: Session, file_name: str, category: str, title: str, text: str, framework_id: str | None = None) -> dict:
    """Transparent rule + keyword/semantic-overlap baseline. NOT a trained or validated ML model.

    The returned score is a *match score* (0-100) from term overlap, not a calibrated probability.
    """
    criteria = framework_criteria(db, framework_id)
    if not criteria:
        return {
            "criterion_id": "C1", "sub_item": "C1.1", "match_score": 0,
            "method": "rule_based_baseline_v1", "model_trained": False,
            "rationale": "No active framework criteria were found. A reviewer must classify this document.",
            "candidates": [], "matched_terms": [], "human_review_required": True,
        }
    text_tokens = tokenize(f"{file_name} {title} {text[:40_000]}")
    text_counts: dict[str, int] = {}
    for t in text_tokens:
        text_counts[t] = text_counts.get(t, 0) + 1
    cat_hits = CATEGORY_CUES.get(category, [])
    cat_tokens = set(tokenize(" ".join(cat_hits)))

    scored = []
    for crit in criteria:
        sub_blocks = crit.subcriteria or [{"code": f"{crit.code}.1", "label": crit.name, "hint": "", "requiredEvidence": True}]
        chunks = [(f"{crit.code} {crit.name} {crit.short_name} {crit.description} {crit.reference}", 1.0)]
        for sub in sub_blocks:
            chunks.append((f"{sub.get('code','')} {sub.get('label','')} {sub.get('hint','')}", 2.0))
        # Build a weighted keyword corpus for the criterion
        corpus: dict[str, float] = {}
        for chunk, weight in chunks:
            for tok in tokenize(chunk):
                corpus[tok] = max(corpus.get(tok, 0.0), weight)
        if crit.kind == "institution":
            corpus_extra = []
        else:
            corpus_extra = []
        matched: list[str] = []
        score = 0.0
        max_score = 0.0
        for tok, weight in corpus.items():
            max_score += weight
            if tok in text_counts:
                tf = 1 + min(text_counts[tok] - 1, 3) * 0.15
                score += weight * tf
                matched.append(tok)
        # category cue boost when the criterion text contains category cue terms
        cat_boost = sum(1.0 for ct in cat_tokens if ct in " ".join(corpus.keys()).lower() or any(ct in m for m in matched))
        if cat_boost:
            score += cat_boost * 0.5
        normalized = 0.0 if max_score == 0 else min(100.0, round((score / max_score) * 260.0, 1))
        # subcriterion selection
        best_sub = sub_blocks[0]
        best_sub_score = -1.0
        norm_text = f"{file_name} {title} {text[:20_000]}".lower()
        for sub in sub_blocks:
            terms = tokenize(f"{sub.get('code','')} {sub.get('label','')} {sub.get('hint','')}")
            s = sum(1 for t in set(terms) if t in norm_text or t in norm_text.replace("_", " ").replace("-", " "))
            if s > best_sub_score:
                best_sub_score = s
                best_sub = sub
        scored.append({
            "criterion_id": crit.code,
            "criterion_name": crit.name,
            "score": normalized,
            "raw_matched": len(matched),
            "matched_terms": sorted(set(matched))[:12],
            "sub_item": f"{best_sub.get('code', crit.code + '.1')} · {best_sub.get('label', crit.name)}",
            "sub_code": best_sub.get("code", crit.code + ".1"),
        })
    scored.sort(key=lambda x: (-x["score"], x["criterion_id"]))
    top = scored[0]
    tie = len(scored) > 1 and scored[1]["score"] == top["score"]
    candidates = [{"criterion_id": s["criterion_id"], "score": s["score"], "sub_item": s["sub_item"]} for s in scored[:4]]
    matched_terms = top["matched_terms"]
    if top["raw_matched"] == 0:
        rationale = (
            "No meaningful term overlap was found between the extracted content and any criterion or subcriterion. "
            "The default leading criterion is shown only to open a review; a reviewer must classify this document."
        )
        confidence = 0.0
    else:
        rationale = (
            f"Match score {int(top['score'])}% from term overlap between extracted content "
            f"({len(text_tokens)} content tokens) and the {top['criterion_id']} description and subcriteria. "
            f"Matched terms: {', '.join(matched_terms[:8])}. "
            + ("Top two criteria have equal scores; reviewer must choose. " if tie else "")
            + "This is a transparent keyword baseline, not a trained model and not a probability."
        )
        confidence = top["score"]
    return {
        "criterion_id": top["criterion_id"],
        "criterion_name": top["criterion_name"],
        "sub_item": top["sub_item"],
        "sub_code": top["sub_code"],
        "match_score": confidence,
        "method": "rule_based_keyword_baseline_v1",
        "model_trained": False,
        "rationale": rationale,
        "candidates": candidates,
        "matched_terms": matched_terms,
        "human_review_required": True,
        "tie": tie,
    }


# ---------------------------------------------------------------------------
# Quality checks (rule-based on real inspection results)
# ---------------------------------------------------------------------------

def assess_quality(doc: Document, extraction: dict, existing_hashes: dict[str, str] | None = None) -> dict:
    issues: list[dict] = []

    def add(code: str, severity: str, message: str, recommendation: str):
        issues.append({"code": code, "severity": severity, "message": message, "recommendation": recommendation})

    if extraction.get("error"):
        code = "encrypted" if extraction.get("encrypted") else "corrupted_or_unreadable"
        add(
            code,
            "critical",
            extraction["error"],
            "Upload a readable, unprotected copy of the document. Password-protected or damaged files cannot be used as evidence.",
        )
    if doc.size_kb == 0:
        add("empty_file", "critical", "The file contains no data.", "Replace it with a non-empty copy of the document.")

    pages = max(1, int(extraction.get("pages") or 1))
    blank_pages = int(extraction.get("blank_pages") or 0)
    if not extraction.get("error"):
        if blank_pages >= pages and pages > 1:
            add("blank_pages", "high", f"All {pages} pages appear blank.", "Upload a copy that contains the actual evidence content.")
        elif blank_pages > 0:
            add("blank_pages", "low", f"{blank_pages} of {pages} pages appear blank.", "Check the original file and remove or explain blank pages.")

        text = (extraction.get("text") or "").strip()
        readable = len(re.sub(r"\s+", "", text))
        if readable == 0:
            if extraction.get("ocr_note"):
                add("ocr_unavailable_or_failed", "high", f"No text could be extracted: {extraction['ocr_note']}", "Provide a text-based copy or a clearer scan, then request reprocessing.")
            else:
                add("no_text", "high", "No readable text was found in the document.", "Upload a text-based copy or a clear scan. A reviewer cannot verify content that cannot be read.")
        elif readable < 120 and doc.file_type != "image":
            add("insufficient_text", "medium", f"Only {readable} readable characters were extracted.", "Check that the full document was uploaded, not a cover page or partial export.")

        for img in extraction.get("images", []):
            long_edge = max(img.get("width", 0), img.get("height", 0))
            if long_edge and long_edge < 1000:
                add("low_resolution", "high", f"Page {img.get('page', 1)} image is {img['width']}×{img['height']} pixels.", "Scan again at 150 DPI or higher for a clearer copy.")
            if img.get("blur", 999) < 25 and doc.file_type == "image":
                add("blurry_image", "medium", "The image has low edge detail and may be blurred or out of focus.", "Retake or rescan the document with the page flat and well lit.")

        if extraction.get("ocr_used"):
            words = len(re.findall(r"[A-Za-z\u0900-\u097F]+", text))
            if words < 25:
                add("poor_ocr", "medium", f"OCR transcribed only {words} words; extraction quality may be low.", "Upload a clearer scan or the original digital file and compare the extracted text.")

    # Metadata completeness
    meta = extraction.get("meta") or {}
    if not doc.academic_year:
        add("missing_academic_year", "medium", "Academic year is not set in the document metadata.", "Edit the document metadata and add the applicable academic year.")
    elif meta and not meta.get("academic_years"):
        add("year_not_identified", "low", "The academic year could not be identified from the document content.", "Confirm the academic year in metadata; content does not state it.")
    if doc.evidence_date and not (extraction.get("text") or "").strip() and not extraction.get("ocr_used") and not extraction.get("error"):
        add("unverifiable_content", "medium", "Document content could not be read, so dates and completeness cannot be verified automatically.", "A human reviewer must inspect the file before it is accepted as evidence.")

    # Duplicate content
    if existing_hashes and doc.sha256 and doc.sha256 in existing_hashes:
        other = existing_hashes[doc.sha256]
        if other != doc.id:
            add("duplicate_content", "medium", f"The file is byte-for-byte identical to existing evidence {other}.", "Remove the duplicate or justify it as a new version. Duplicate evidence must not count twice.")

    critical = any(i["severity"] == "critical" for i in issues)
    high = any(i["severity"] == "high" for i in issues)
    medium = any(i["severity"] == "medium" for i in issues)
    status = "failed" if critical else ("needs_attention" if (high or medium) else "passed")
    return {
        "status": status,
        "issues": issues,
        "checks_run": [
            "file_signature", "size", "encrypted", "blank_pages", "text_length", "ocr_signals",
            "image_resolution", "image_sharpness", "metadata", "duplicate_hash",
        ],
        "assessed_at": now_iso(),
        "note": "Automated checks only. A readable document is not automatically valid NBA evidence; human verification is always required.",
    }


# ---------------------------------------------------------------------------
# Job queue + processing pipeline
# ---------------------------------------------------------------------------

def enqueue(db: Session, kind: str, payload: dict) -> Job:
    job = Job(id=f"job-{uuid.uuid4().hex[:10]}", kind=kind, payload=payload, status="queued", created_at=now_iso(), updated_at=now_iso())
    db.add(job)
    return job


def process_document(db: Session, doc_id: str) -> None:
    """Run the full extraction -> OCR -> quality -> metadata -> classification pipeline for one document."""
    from . import get_setting
    from ..models import ConflictGroup, Notification

    doc = db.get(Document, doc_id)
    if not doc or doc.is_demo_seed:
        return
    if not doc.storage_key:
        return
    data = read_bytes(doc.storage_key)
    if data is None:
        doc.status = "failed"
        doc.processing_status = "failed"
        doc.processing_error = "Stored file is missing."
        doc.quality_status = "failed"
        doc.quality_issues = [{"code": "missing_storage", "severity": "critical", "message": "Stored file is missing.", "recommendation": "Upload the document again."}]
        db.commit()
        return

    def stage(name: str):
        doc.processing_status = name
        db.commit()

    try:
        doc.processing_error = None
        stage("extracting")
        extraction = extract_document(doc.file_type, doc.file_name, data)
        if extraction.get("ocr_used"):
            stage("ocr")
        stage("quality_check")
        existing = {
            h: i for h, i in db.query(Document.sha256, Document.id).filter(
                Document.sha256 == doc.sha256, Document.id != doc.id, Document.deleted_at.is_(None)
            ).all()
        }
        meta = extract_metadata(extraction.get("text") or "", doc.file_name, doc.evidence_date or "")
        extraction["meta"] = meta
        quality = assess_quality(doc, extraction, {k: v for k, v in existing.items()})

        # Dynamic post-processing checks after metadata extraction
        if quality["status"] == "passed" and not meta.get("academic_years"):
            quality["issues"].append({
                "code": "year_not_identified", "severity": "low",
                "message": "The academic year could not be identified in the document text.",
                "recommendation": "Confirm the academic year in metadata.",
            })

        doc.quality_status = quality["status"]
        doc.quality_issues = quality["issues"]
        ocr_enabled = bool(get_setting(db, "ocrEnabled", True))
        if not ocr_enabled and extraction.get("ocr_used"):
            # Re-run without OCR is unnecessary; record the setting in the note.
            extraction["ocr_note"] = "OCR is disabled in settings; OCR output may not be present."
        excerpt = re.sub(r"[ \t]+", " ", (extraction.get("text") or "")).strip()
        doc.excerpt = excerpt[:1200] if excerpt else ""
        doc.pages = max(1, int(extraction.get("pages") or 1))
        doc.extraction_note = " | ".join(
            x for x in [
                f"Extracted {len(excerpt)} characters from {doc.pages} page(s) using {doc.file_type.upper()} parser",
                "OCR used for scanned content" if extraction.get("ocr_used") else "",
                extraction.get("ocr_note") or "",
            ] if x
        )

        stage("classifying")
        classification = classify_document(db, doc.file_name, doc.category, doc.title, excerpt or f"{doc.title} {doc.file_name}")
        doc.classification = classification
        doc.confidence = float(classification.get("match_score") or 0)
        doc.confidence_kind = "rule_match_score"
        if classification.get("criterion_id"):
            doc.criterion_id = classification["criterion_id"]
        if classification.get("sub_item"):
            doc.sub_item = classification["sub_item"]
        doc.extracted_text = excerpt[:100_000]
        doc.extracted_meta = {
            "academic_years": meta.get("academic_years", []),
            "dates": meta.get("dates", []),
            "keywords": meta.get("keywords", []),
            "categories": meta.get("categories", []),
            "ocr_used": bool(extraction.get("ocr_used")),
            "tables": extraction.get("tables", 0),
            "encrypted": bool(extraction.get("encrypted")),
            "pages": extraction.get("pages", 1),
            "quality": quality,
            "totals": {},
        }

        # Auto-link corrected/replacement uploads to a matching open gap in the same department + criterion
        if not doc.supports_gap_id and re.search(r"correct|revis|updated|replacement|final", doc.file_name, re.I):
            gap = (
                db.query(Gap)
                .filter(Gap.department_id == doc.department_id, Gap.criterion_id == doc.criterion_id, Gap.status != "resolved")
                .order_by(Gap.created_at)
                .first()
            )
            if gap:
                doc.supports_gap_id = gap.id
    except Exception as exc:  # keep the document for retry
        db.rollback()
        doc = db.get(Document, doc_id)
        if doc:
            doc.status = "failed"
            doc.processing_status = "failed"
            doc.processing_error = f"Processing failed: {exc.__class__.__name__}: {str(exc)[:200]}"
            doc.quality_status = "failed"
            doc.quality_issues = [{
                "code": "processing_error", "severity": "critical",
                "message": "The document could not be processed.",
                "recommendation": "Use Retry processing. If the problem continues, upload a different copy.",
            }]
        db.commit()
        return

    # Human review is always required; never auto-verify.
    doc.status = "review"
    doc.processing_status = "needs_review"
    low = doc.confidence < float(get_setting(db, "lowConfidenceThreshold", 70) or 70)
    doc.flagged = "low_confidence" if low else None
    threshold = float(get_setting(db, "lowConfidenceThreshold", 70) or 70)
    log_action = "Classification suggested"
    from . import log_audit, notify
    log_audit(
        db, None, log_action, "Evidence", doc.file_name,
        f"Rule-based match score {int(doc.confidence)}% for {doc.criterion_id} ({doc.sub_item}). "
        f"Quality status: {doc.quality_status}. Method: {classification.get('method')} (not a trained model). Routed to human review.",
        doc.department_id,
    )
    notify(
        db,
        "Low match score: manual classification required" if low else "New document ready for classification review",
        f"{doc.file_name} was suggested for {doc.criterion_id} with a {int(doc.confidence)}% rule-based match score. "
        f"Quality: {doc.quality_status.replace('_', ' ')}. Human verification is required.",
        "evidence",
        f"/classification?doc={doc.id}",
        None,
        doc.department_id,
    )
    db.commit()


_job_lock = threading.Lock()


def process_next_job(db: Session) -> bool:
    """Process one queued job. Returns True when a job was handled."""
    if not _job_lock.acquire(blocking=False):
        return False
    try:
        job = db.query(Job).filter(Job.status == "queued").order_by(Job.created_at).first()
        if not job:
            return False
        job.status = "running"
        job.attempts += 1
        job.updated_at = now_iso()
        db.commit()
        try:
            if job.kind == "process_document":
                process_document(db, str(job.payload.get("doc_id")))
            elif job.kind == "generate_reminders":
                from .engine import generate_reminders
                generate_reminders(db)
            elif job.kind == "scheduled_backup":
                from .engine import create_backup
                create_backup(db, None, "scheduled", "Scheduled automatic backup")
            job.status = "done"
            job.error = None
        except Exception as exc:
            job.status = "failed"
            job.error = f"{exc.__class__.__name__}: {str(exc)[:300]}"
        job.updated_at = now_iso()
        db.commit()
        return True
    finally:
        _job_lock.release()


def _unused_process_next_job(db: Session) -> bool:
    job = None
    if not job:
        return False
    try:
        if job.kind == "process_document":
            process_document(db, str(job.payload.get("doc_id")))
        elif job.kind == "generate_reminders":
            from .engine import generate_reminders
            generate_reminders(db)
        elif job.kind == "scheduled_backup":
            from .engine import create_backup
            create_backup(db, None, "scheduled", "Scheduled automatic backup")
        job.status = "done"
        job.error = None
    except Exception as exc:
        job.status = "failed"
        job.error = f"{exc.__class__.__name__}: {str(exc)[:300]}"
    job.updated_at = now_iso()
    db.commit()
    return True


def run_all_jobs(db: Session) -> int:
    count = 0
    while process_next_job(db) and count < 50:
        count += 1
    return count
