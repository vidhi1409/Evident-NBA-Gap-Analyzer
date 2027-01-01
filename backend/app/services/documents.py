"""Real document pipeline: validation, protected storage, extraction, OCR, quality checks and AI classification."""
from __future__ import annotations

import csv
import hashlib
import io
import math
import re
import shutil
import subprocess
import threading
import time
import uuid
from pathlib import Path

from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Document, DocumentVersion, FrameworkCriterion, FrameworkVersion, Gap, Job, now_iso
from .classifier import (
    CATEGORY_CUES, STOPWORDS, baseline_scores, classify_with_model, tokenize,
)
from . import object_storage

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
    key = f"{safe_name(doc_id)}/{uuid.uuid4().hex[:12]}_{safe_name(file_name)}"
    if object_storage.enabled():
        object_storage.upload(f"evidence/{key}", data)
    else:
        path = storage_root() / key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return key


def storage_path(key: str) -> Path | None:
    root = storage_root()
    try:
        key = object_storage.safe_key(key)
        target = (root / key).resolve()
        target.relative_to(root.resolve())
    except (ValueError, object_storage.StorageError):
        return None
    return object_storage.materialize(f"evidence/{key}", target)


def remove_stored_file(key: str) -> None:
    key = object_storage.safe_key(key)
    if object_storage.enabled():
        object_storage.remove(f"evidence/{key}")
    (storage_root() / key).unlink(missing_ok=True)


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
    signature = "jpg" if ext == ".jpeg" else ext.lstrip(".")
    if signature in MAGIC and not any(head.startswith(m) for m in MAGIC[signature]):
        return None, "The file content does not match its extension. It may be corrupted or renamed."
    if file_type in ("docx", "xlsx") and not head.startswith(b"PK"):
        return None, "The Office file is not a valid ZIP container. It may be corrupted."
    return file_type, ""


# ---------------------------------------------------------------------------
# OCR adapter (Tesseract, language aware, real confidence only when available)
# ---------------------------------------------------------------------------

def _tesseract_cmd() -> str | None:
    settings = get_settings()
    if settings.tesseract_cmd and Path(settings.tesseract_cmd).exists():
        return settings.tesseract_cmd
    found = shutil.which("tesseract")
    if found:
        return found
    # Standard installer locations that are often missing from a service PATH (Windows/Linux/macOS).
    for candidate in (
        r"C:\Program Files\Tesseract-OCR\tesseract.exe",
        r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
        "/usr/bin/tesseract",
        "/usr/local/bin/tesseract",
        "/opt/homebrew/bin/tesseract",
    ):
        if Path(candidate).exists():
            return candidate
    return None


def _configure_tesseract():
    import pytesseract
    cmd = _tesseract_cmd()
    if cmd:
        pytesseract.pytesseract.tesseract_cmd = cmd
    return pytesseract


def ocr_available_info(languages: str | None = None) -> dict:
    """Report real OCR engine and installed language capabilities. No guessed values."""
    requested = [x.strip() for x in (languages or get_settings().ocr_languages).split("+") if x.strip()]
    cmd = _tesseract_cmd()
    if not cmd:
        return {
            "available": False, "engine": "tesseract", "engineVersion": None,
            "languagesRequested": requested, "languagesAvailable": [], "languagesMissing": requested,
            "note": "Tesseract is not installed or EVIDENT_TESSERACT_CMD is not set. Scanned content cannot be transcribed.",
        }
    version = None
    installed: list[str] = []
    try:
        v = subprocess.run([cmd, "--version"], capture_output=True, text=True, timeout=10)
        first = (v.stdout or v.stderr or "").splitlines()[0] if (v.stdout or v.stderr) else ""
        m = re.search(r"tesseract\s+v?([\d.]+)", first, re.I)
        version = m.group(1) if m else first.strip()[:60] or None
        l = subprocess.run([cmd, "--list-langs"], capture_output=True, text=True, timeout=10)
        for line in (l.stdout or "").splitlines():
            line = line.strip()
            if line and not line.lower().startswith("list of available"):
                installed.append(line)
    except Exception as exc:
        return {
            "available": False, "engine": "tesseract", "engineVersion": None,
            "languagesRequested": requested, "languagesAvailable": [], "languagesMissing": requested,
            "note": f"Tesseract check failed: {exc.__class__.__name__}.",
        }
    available = [r for r in requested if r in installed]
    missing = [r for r in requested if r not in installed]
    return {
        "available": True, "engine": "tesseract", "engineVersion": version,
        "languagesRequested": requested, "languagesAvailable": available, "languagesMissing": missing,
        "installedLanguages": sorted(installed),
        "note": (
            "All requested OCR languages are installed." if not missing
            else f"Missing Tesseract language data: {', '.join(missing)}. Those languages will not be transcribed."
        ),
    }


def tesseract_available() -> bool:
    return _tesseract_cmd() is not None


def _deskew_image(gray):
    """Estimate small skew from horizontal projection variance and rotate back. Bounded and non-destructive."""
    try:
        import numpy as np
        from PIL import Image
        small = gray.copy()
        small.thumbnail((900, 900))
        arr = np.asarray(small, dtype=np.float32)
        # Downsample for speed: use dark-pixel ink density.
        ink = (arr < 200).astype(np.float32)
        if ink.mean() < 0.002:
            return gray, 0.0
        best_angle, best_score = 0.0, -1.0
        for angle in [a * 0.5 for a in range(-10, 11)]:
            rotated = small.rotate(angle, resample=Image.BILINEAR, expand=False, fillcolor=255)
            r = np.asarray(rotated, dtype=np.float32)
            score = float(((r < 200).astype(np.float32).sum(axis=1) ** 2).sum())
            if score > best_score:
                best_score, best_angle = score, angle
        if abs(best_angle) >= 0.5:
            return gray.rotate(best_angle, resample=Image.BICUBIC, expand=True, fillcolor=255), best_angle
        return gray, 0.0
    except Exception:
        return gray, 0.0


def preprocess_image(image):
    """Non-destructive preprocessing on a copy: orientation, grayscale, contrast, mild noise filter, deskew."""
    from PIL import ImageOps, ImageFilter
    notes: list[str] = []
    img = image.copy()
    try:
        img = ImageOps.exif_transpose(img)
        if img.mode not in ("L", "RGB"):
            img = img.convert("RGB")
        if img.mode != "L":
            img = img.convert("L")
            notes.append("grayscale")
        img = ImageOps.autocontrast(img, cutoff=1)
        notes.append("contrast")
        # Mild median filter reduces scanner speckle without destroying strokes.
        if max(img.size) >= 1000:
            img = img.filter(ImageFilter.MedianFilter(3))
            notes.append("noise_reduction")
        img, angle = _deskew_image(img)
        if abs(angle) >= 0.5:
            notes.append(f"deskew({angle:+.1f}°)")
        else:
            notes.append("deskew(0°)")
    except Exception:
        return image.copy(), ["preprocessing_skipped"]
    return img, notes


def _ocr_orientation(image):
    """Ask Tesseract OSD for rotation when available. Returns rotated image or original."""
    try:
        import pytesseract
        osd = pytesseract.image_to_osd(image, timeout=5)
        m = re.search(r"Rotate:\s*(\d+)", osd)
        if m:
            deg = int(m.group(1)) % 360
            if deg in (90, 180, 270):
                return image.rotate(-deg, expand=True, fillcolor=255), deg
    except Exception:
        pass
    return image, 0


def ocr_image_advanced(image, *, requested_languages: str | None = None, timeout: int = 30,
                       preprocess: bool = True) -> tuple[str, str, dict]:
    """OCR a PIL image. Returns (text, note, meta). Never invents confidence values."""
    requested = [x.strip() for x in (requested_languages or get_settings().ocr_languages).split("+") if x.strip()]
    meta: dict = {
        "engine": "tesseract", "engine_version": None, "languages_requested": requested,
        "languages_used": [], "languages_missing": [], "ocr_confidence": None,
        "preprocessing": [], "failed": False, "error": "",
    }
    cmd = _tesseract_cmd()
    if not cmd:
        meta.update({"languages_missing": requested, "failed": True, "error": "ocr_engine_missing"})
        return "", "OCR engine (Tesseract) is not installed on the server; scanned content was not transcribed.", meta
    try:
        pt = _configure_tesseract()
        info = ocr_available_info(requested_languages)
        meta["engine_version"] = info.get("engineVersion")
        used = info.get("languagesAvailable") or []
        meta["languages_used"] = used
        meta["languages_missing"] = info.get("languagesMissing") or []
        if not used:
            meta.update({"failed": True, "error": "no_ocr_language_data"})
            return "", f"OCR language data missing for: {', '.join(requested)}. Install Tesseract language packs.", meta
        img = image
        if preprocess:
            img, notes = preprocess_image(img)
            img, rotated = _ocr_orientation(img)
            if rotated:
                notes.append(f"orientation_corrected({rotated}°)")
            meta["preprocessing"] = notes
        lang = "+".join(used)
        try:
            text = pt.image_to_string(img, lang=lang, config="--psm 3", timeout=timeout) or ""
        except Exception as exc:
            meta.update({"failed": True, "error": f"ocr_failed:{exc.__class__.__name__}"})
            return "", f"OCR failed: {exc.__class__.__name__}", meta
        # Real confidence only when Tesseract returns it; no synthetic value.
        try:
            data = pt.image_to_data(img, lang=lang, config="--psm 3", output_type=pt.Output.DICT, timeout=timeout)
            confs = []
            for i, word in enumerate(data.get("text", [])):
                if str(word).strip():
                    try:
                        c = float(data["conf"][i])
                        if c >= 0:
                            confs.append(c)
                    except (TypeError, ValueError):
                        continue
            if confs:
                meta["ocr_confidence"] = round(sum(confs) / len(confs), 1)
        except Exception:
            meta["ocr_confidence"] = None
        note = ""
        if meta["languages_missing"]:
            note = f"OCR used {lang}; missing language data: {', '.join(meta['languages_missing'])}."
        return text.strip(), note, meta
    except Exception as exc:  # environment dependent
        meta.update({"failed": True, "error": f"ocr_error:{exc.__class__.__name__}"})
        return "", f"OCR failed: {exc.__class__.__name__}", meta


def ocr_image(image) -> tuple[str, str]:
    """Backward-compatible wrapper returning (text, note)."""
    text, note, _ = ocr_image_advanced(image)
    return text, note


def _blur_score(image) -> float:
    """Laplacian-variance sharpness signal (higher = sharper). Deterministic.

    A Gaussian-blurred document has a near-zero Laplacian variance while a sharp scan has a high one.
    """
    try:
        import numpy as np
        gray = image.convert("L")
        if max(gray.size) > 1200:
            gray.thumbnail((1200, 1200))
        arr = np.asarray(gray, dtype=np.float32)
        if arr.shape[0] < 3 or arr.shape[1] < 3:
            return 0.0
        lap = 4 * arr[1:-1, 1:-1] - arr[:-2, 1:-1] - arr[2:, 1:-1] - arr[1:-1, :-2] - arr[1:-1, 2:]
        return float(lap.var())
    except Exception:
        return 0.0


# ---------------------------------------------------------------------------
# Text extraction
# ---------------------------------------------------------------------------

def _ocr_page_setting(key: str, default: int) -> int:
    try:
        from . import get_setting
        from ..database import SessionLocal
        db = SessionLocal()
        try:
            val = get_setting(db, key, default)
        finally:
            db.close()
        return int(val)
    except Exception:
        return default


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
        "ocr_meta": {},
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
        ocr_pages = 0
        failed_pages: list[int] = []
        skipped_pages: list[int] = []
        confidences: list[float] = []
        ocr_meta: dict = {}
        ocr_enabled = bool(get_setting_bool("ocrEnabled", True))
        max_ocr_pages = max(1, min(500, _ocr_page_setting("ocrMaxPages", 100)))
        for index in range(doc.page_count):
            page = doc.load_page(index)
            text = (page.get_text("text") or "").strip()
            texts.append(text)
            result["page_text_lengths"].append(len(text))
            if len(re.sub(r"\s+", "", text)) < 5:
                page_has_ocr = False
                if ocr_enabled and ocr_pages < max_ocr_pages:
                    ocr_pages += 1
                    try:
                        pix = page.get_pixmap(dpi=200)
                        from PIL import Image
                        img = Image.open(io.BytesIO(pix.tobytes("png")))
                        ocr_text, note, meta = ocr_image_advanced(img, timeout=_ocr_page_setting("ocrPageTimeoutSeconds", 45))
                        if meta.get("engine_version"):
                            ocr_meta["engine_version"] = meta["engine_version"]
                        ocr_meta.setdefault("languages_requested", meta.get("languages_requested", []))
                        if meta.get("languages_used"):
                            ocr_meta["languages_used"] = meta["languages_used"]
                        if meta.get("languages_missing"):
                            ocr_meta["languages_missing"] = meta["languages_missing"]
                        if meta.get("preprocessing"):
                            ocr_meta["preprocessing"] = meta["preprocessing"]
                        if meta.get("ocr_confidence") is not None:
                            confidences.append(meta["ocr_confidence"])
                        if meta.get("failed"):
                            failed_pages.append(index + 1)
                            if not result["ocr_meta"].get("error"):
                                result["ocr_meta"]["error"] = meta.get("error", "ocr_failed")
                        if note:
                            result["ocr_note"] = note
                        if ocr_text:
                            texts[-1] = ocr_text
                            result["ocr_used"] = True
                            result["page_text_lengths"][-1] = len(ocr_text)
                            page_has_ocr = True
                        result["images"].append({
                            "page": index + 1, "width": img.width, "height": img.height,
                            "blur": round(_blur_score(img), 1), "ocr": bool(ocr_text),
                        })
                    except Exception as exc:
                        failed_pages.append(index + 1)
                        ocr_meta.setdefault("error", f"ocr_error:{exc.__class__.__name__}")
                elif ocr_enabled:
                    skipped_pages.append(index + 1)
                if not page_has_ocr and len(re.sub(r"\s+", "", texts[-1])) < 5:
                    blank += 1
            else:
                # Digital text page: record image dimensions only when an embedded image is large.
                pass
        result["blank_pages"] = blank
        result["text"] = "\n\n".join(t for t in texts if t)
        raw_meta = result.get("ocr_meta") or {}
        ocr_meta.setdefault("engine", "tesseract")
        ocr_meta["pages_ocr"] = ocr_pages
        ocr_meta["failed_pages"] = failed_pages
        ocr_meta["skipped_pages"] = skipped_pages
        ocr_meta["pages_skipped_limit"] = len(skipped_pages)
        ocr_meta["ocr_confidence"] = round(sum(confidences) / len(confidences), 1) if confidences else None
        if skipped_pages:
            ocr_meta["limit_note"] = (
                f"OCR was limited to {max_ocr_pages} page(s); {len(skipped_pages)} page(s) were not OCR-processed. "
                "Increase ocrMaxPages or split the document."
            )
            result["ocr_note"] = (result["ocr_note"] + " " if result["ocr_note"] else "") + ocr_meta["limit_note"]
        if raw_meta.get("error"):
            ocr_meta["error"] = raw_meta["error"]
        result["ocr_meta"] = ocr_meta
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
        text, note, meta = ocr_image_advanced(img, timeout=_ocr_page_setting("ocrPageTimeoutSeconds", 45))
        result["text"] = text
        result["ocr_used"] = bool(text)
        if note:
            result["ocr_note"] = note
        meta["engine"] = "tesseract"
        meta["pages_ocr"] = 1
        meta["failed_pages"] = [1] if meta.get("failed") else []
        meta["skipped_pages"] = []
        result["ocr_meta"] = meta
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
# Metadata extraction
# ---------------------------------------------------------------------------

ACADEMIC_YEAR_RE = re.compile(r"\b(20\d{2})\s*[-–/]\s*(20)?(\d{2})\b")
DATE_PATTERNS = [
    (re.compile(r"\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b"), "dmy"),
    (re.compile(r"\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})\b", re.I), "dMy"),
    (re.compile(r"\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})\b", re.I), "My"),
]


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
    """Model-based classification with the keyword baseline preserved as comparison and fallback."""
    criteria_rows = framework_criteria(db, framework_id)
    criteria = [
        {
            "code": c.code, "name": c.name, "short_name": c.short_name, "description": c.description,
            "reference": c.reference, "kind": c.kind, "subcriteria": c.subcriteria or [],
        }
        for c in criteria_rows
    ]
    threshold = 0.50
    try:
        from . import get_setting
        # lowConfidenceThreshold is a 0-100 percentage; convert to probability threshold.
        threshold = float(get_setting(db, "lowConfidenceThreshold", 70) or 70) / 100.0
    except Exception:
        pass
    return classify_with_model(f"{title} {text}", file_name, category, criteria, threshold=threshold)


# ---------------------------------------------------------------------------
# Quality checks (readability, image quality, OCR quality, content completeness)
# ---------------------------------------------------------------------------

DEFAULT_QUALITY_TEMPLATES: dict[str, dict] = {
    "faculty_record": {
        "label": "Faculty qualification/appointment record",
        "match": {"categories": ["Faculty record"], "keywords": ["faculty", "qualification", "appointment", "designation", "fdp", "resume", "service record"]},
        "required_fields": [
            {"key": "person_identifier", "label": "Faculty name or identifier",
             "patterns": [r"\b(?:dr|prof|mr|ms|mrs|shri|smt)\.?\s+[A-Z][a-z]+", r"faculty\s*(?:name|id|code)", r"employee\s*(?:id|no|code)", r"\bname\s*[:\-]"],
             "recommendation": "Include the faculty member's name or employee identifier."},
            {"key": "qualification", "label": "Qualification information",
             "patterns": [r"qualification", r"\bph\.?\s?d\b", r"\bm\.?\s?tech\b", r"\bm\.?\s?e\.?\b", r"\bm\.?\s?sc\b", r"\bmca\b", r"\bmba\b", r"master|bachelor|degree|diploma"],
             "recommendation": "Add the qualification details (for example M.Tech, M.E., Ph.D.) with awarding details."},
            {"key": "department", "label": "Relevant institution or department",
             "patterns": [r"department|dept\.?", r"institute|polytechnic|college", r"computer|mechanical|civil|electrical|electronics"],
             "recommendation": "State the department or institution the faculty record belongs to."},
            {"key": "academic_period", "label": "Applicable academic period",
             "patterns": [r"20\d{2}\s*[-–/]\s*(?:20)?\d{2}", r"academic\s*year", r"semester", r"20\d{2}"],
             "recommendation": "Add the applicable academic year or period."},
        ],
    },
    "student_result": {
        "label": "Student result record",
        "match": {"categories": ["Student record"], "keywords": ["result", "marks", "examination", "grade", "performance", "progression", "marksheet"]},
        "required_fields": [
            {"key": "student_identifier", "label": "Student identifier or approved aggregated records",
             "patterns": [r"student\s*(?:id|name|no|code)", r"\b(?:roll|enrol(?:l)?ment|prn)\s*(?:no|number)?", r"\bS\d{3,}\b", r"register\s*(?:no|number)", r"aggregat"],
             "recommendation": "Add student identifiers, or clearly mark the record as an approved aggregate."},
            {"key": "assessment_data", "label": "Relevant assessment data",
             "patterns": [r"result|marks|grade|score|percentage|pass|fail|examination|gpa|cgpa"],
             "recommendation": "Include the result values (marks, grades or pass percentage)."},
            {"key": "course_info", "label": "Subject or course information",
             "patterns": [r"course|subject|semester|programme|branch|paper"],
             "recommendation": "State the course, subject or semester the result belongs to."},
            {"key": "academic_period", "label": "Applicable academic period",
             "patterns": [r"20\d{2}\s*[-–/]\s*(?:20)?\d{2}", r"academic\s*year", r"20\d{2}"],
             "recommendation": "Add the applicable academic year or examination session."},
        ],
    },
    "attendance_record": {
        "label": "Attendance record",
        "match": {"categories": ["Student record"], "keywords": ["attendance", "present", "absent"]},
        "required_fields": [
            {"key": "student_identifier", "label": "Student identifying information",
             "patterns": [r"student\s*(?:id|name|no|code)", r"\b(?:roll|enrol(?:l)?ment|prn)\s*(?:no|number)?", r"\bS\d{3,}\b", r"\bname\s*[:\-]"],
             "recommendation": "Add student identifiers or approved aggregate identifiers."},
            {"key": "period", "label": "Attendance period",
             "patterns": [r"20\d{2}\s*[-–/]\s*(?:20)?\d{2}", r"month|semester|week|day|academic\s*year|20\d{2}"],
             "recommendation": "State the period covered by the attendance record."},
            {"key": "attendance_data", "label": "Attendance information",
             "patterns": [r"attendance|present|absent|percentage|%"],
             "recommendation": "Include attendance values or percentages."},
        ],
    },
    "policy_record": {
        "label": "Policy, governance or committee record",
        "match": {"categories": ["Policy document"], "keywords": ["policy", "committee", "minutes", "vision", "mission", "governance", "budget", "feedback", "report"]},
        "required_fields": [
            {"key": "subject", "label": "Policy or governance subject",
             "patterns": [r"policy|committee|minutes|vision|mission|governance|budget|feedback|grievance|quality|improvement|report"],
             "recommendation": "State the policy, committee or governance subject."},
            {"key": "period", "label": "Applicable period or date",
             "patterns": [r"20\d{2}\s*[-–/]\s*(?:20)?\d{2}", r"20\d{2}", r"date|meeting|academic\s*year"],
             "recommendation": "Add the date, meeting or academic period of the record."},
        ],
    },
    "attainment_record": {
        "label": "CO–PO–PSO attainment record",
        "match": {"categories": ["Attainment sheet"], "keywords": ["attainment", "co po", "co-po", "mapping matrix", "pso"]},
        "required_fields": [
            {"key": "outcome_reference", "label": "CO/PO/PSO reference",
             "patterns": [r"\bco\s*[-–/ ]?\s*po\b", r"attainment", r"\bpo\s*[-–/ ]?\s*pso\b", r"course outcome|program outcome|pso"],
             "recommendation": "Reference the course outcomes, programme outcomes or PSOs covered."},
            {"key": "assessment_data", "label": "Attainment data or mapping",
             "patterns": [r"attainment|mapping|matrix|target|%|percent|score|marks"],
             "recommendation": "Include the mapping or attainment values and the target used."},
            {"key": "period", "label": "Academic period and course",
             "patterns": [r"20\d{2}\s*[-–/]\s*(?:20)?\d{2}", r"semester|course|subject|20\d{2}"],
             "recommendation": "Add the course and academic period for the attainment calculation."},
        ],
    },
    "course_file": {
        "label": "Course file / teaching plan",
        "match": {"categories": ["Course file"], "keywords": ["lesson plan", "syllabus", "course file", "teaching plan", "curriculum"]},
        "required_fields": [
            {"key": "course_info", "label": "Course or subject identification",
             "patterns": [r"course|subject|syllabus|curriculum|code"],
             "recommendation": "Identify the course or subject."},
            {"key": "plan_content", "label": "Teaching or content plan",
             "patterns": [r"lesson plan|teaching|unit|module|lab|experiment|schedule|plan"],
             "recommendation": "Include the teaching plan, units or laboratory schedule."},
            {"key": "period", "label": "Academic period or semester",
             "patterns": [r"20\d{2}\s*[-–/]\s*(?:20)?\d{2}", r"semester|20\d{2}"],
             "recommendation": "Add the academic year or semester."},
        ],
    },
    "laboratory_record": {
        "label": "Laboratory / facilities record",
        "match": {"categories": ["Laboratory record"], "keywords": ["laboratory", "lab", "equipment", "inventory", "calibration", "maintenance"]},
        "required_fields": [
            {"key": "lab_identity", "label": "Laboratory or facility identification",
             "patterns": [r"lab|laboratory|equipment|facility|inventory|machine"],
             "recommendation": "Identify the laboratory or facility."},
            {"key": "record_data", "label": "Inventory, maintenance or utilisation data",
             "patterns": [r"inventory|equipment|calibration|maintenance|utilisation|utilization|quantity|register|audit|log"],
             "recommendation": "Include the inventory, maintenance or utilisation details."},
            {"key": "period", "label": "Academic period or date",
             "patterns": [r"20\d{2}\s*[-–/]\s*(?:20)?\d{2}", r"20\d{2}", r"date"],
             "recommendation": "Add the applicable date or academic year."},
        ],
    },
    "general": {
        "label": "General document",
        "match": {"categories": [], "keywords": []},
        "required_fields": [
            {"key": "academic_period", "label": "Academic period or date",
             "patterns": [r"20\d{2}\s*[-–/]\s*(?:20)?\d{2}", r"20\d{2}", r"date"],
             "recommendation": "State the applicable academic year or date so reviewers can judge relevance."},
        ],
    },
}


def get_quality_templates(db: Session) -> dict:
    from . import get_setting
    custom = get_setting(db, "qualityTemplates", None)
    templates = {k: {**v} for k, v in DEFAULT_QUALITY_TEMPLATES.items()}
    if isinstance(custom, dict):
        for k, v in custom.items():
            if k in templates and isinstance(v, dict):
                merged = dict(templates[k])
                merged.update({kk: vv for kk, vv in v.items() if kk in ("label", "match", "required_fields")})
                templates[k] = merged
            elif k not in templates and isinstance(v, dict) and "required_fields" in v:
                templates[k] = v
    return templates


def detect_document_template(doc: Document, text: str, templates: dict) -> str:
    hay = f"{doc.category}\n{doc.title}\n{text[:20_000]}".lower()
    cat = (doc.category or "").strip().lower()
    best, best_score = "general", 0.0
    for key, tpl in templates.items():
        if key == "general":
            continue
        match = tpl.get("match") or {}
        score = 0.0
        if cat and cat in [c.lower() for c in match.get("categories", [])]:
            score += 2.0
        for kw in match.get("keywords", []):
            if kw.lower() in hay:
                score += 1.0
        if score > best_score:
            best, best_score = key, score
    # Attendance is more specific than generic student result.
    if best == "student_result" and "attendance" in hay and "result" not in hay and "marks" not in hay:
        return "attendance_record"
    return best if best_score > 0 else "general"


def assess_quality(doc: Document, extraction: dict, existing_hashes: dict[str, str] | None = None,
                    templates: dict | None = None) -> dict:
    issues: list[dict] = []
    templates = templates or DEFAULT_QUALITY_TEMPLATES

    def add(code: str, severity: str, message: str, recommendation: str, category: str = "readability"):
        issues.append({"code": code, "severity": severity, "message": message, "recommendation": recommendation, "category": category})

    if extraction.get("error"):
        code = "encrypted" if extraction.get("encrypted") else "corrupted_or_unreadable"
        add(code, "critical", extraction["error"],
            "Upload a readable, unprotected copy of the document. Password-protected or damaged files cannot be used as evidence.",
            "readability")
    if doc.size_kb == 0:
        add("empty_file", "critical", "The file contains no data.", "Replace it with a non-empty copy of the document.", "readability")

    pages = max(1, int(extraction.get("pages") or 1))
    blank_pages = int(extraction.get("blank_pages") or 0)
    ocr_meta = extraction.get("ocr_meta") or {}
    text = (extraction.get("text") or "").strip()
    readable = len(re.sub(r"\s+", "", text))
    template_key = "general"
    missing_fields: list[dict] = []

    if not extraction.get("error"):
        if blank_pages >= pages and pages > 1:
            add("blank_pages", "high", f"All {pages} pages appear blank or unreadable.",
                "Upload a copy that contains the actual evidence content.", "readability")
        elif blank_pages > 0:
            add("blank_pages", "low", f"{blank_pages} of {pages} pages contain no readable text.",
                "Check the original file and remove or explain blank pages.", "readability")

        if readable == 0:
            ocr_err = ocr_meta.get("error") or ""
            if extraction.get("ocr_note"):
                add("ocr_unavailable_or_failed", "high", f"No text could be extracted: {extraction['ocr_note']}",
                    "Provide a text-based copy or a clearer scan, then request reprocessing.", "ocr_quality")
            else:
                add("no_text", "high", "No readable text was found in the document.",
                    "Upload a text-based copy or a clear scan. A reviewer cannot verify content that cannot be read.", "readability")
            if ocr_err:
                add("ocr_error", "high", f"OCR processing error: {ocr_err}",
                    "Try reprocessing. If it fails again, upload a clearer scan or the original digital file.", "ocr_quality")
        elif readable < 120:
            # A short, readable document is NOT poor quality by itself. We only note limited text for human review.
            add("limited_text", "low",
                f"The document contains limited text ({readable} readable characters). It is readable, but completeness cannot be assessed automatically.",
                "Confirm manually that the full record was uploaded, not only a cover page or partial extract.", "content_completeness")

        for img in extraction.get("images", []):
            long_edge = max(img.get("width", 0), img.get("height", 0))
            if long_edge and long_edge < 1000:
                add("low_resolution", "high", f"Page {img.get('page', 1)} image is {img['width']}×{img['height']} pixels.",
                    "Scan again at 150 DPI or higher for a clearer copy.", "image_quality")
            if img.get("blur", 999) < 30 and doc.file_type == "image":
                add("blurry_image", "medium", "The image has low edge detail and may be blurred or out of focus.",
                    "Retake or rescan the document with the page flat and well lit.", "image_quality")

        if extraction.get("ocr_used"):
            conf = ocr_meta.get("ocr_confidence")
            ocr_words = len(re.findall(r"[A-Za-z\u0900-\u097F]+", text))
            if conf is not None and conf < 55:
                add("low_ocr_confidence", "medium", f"OCR word confidence is low ({conf}% mean).",
                    "Upload a sharper, flatter scan or the original digital file and compare the extracted text.", "ocr_quality")
            if ocr_words < 3:
                add("poor_ocr", "medium", f"OCR transcribed only {ocr_words} word(s).",
                    "Upload a clearer scan or the original digital file and compare the extracted text.", "ocr_quality")
            # A short but confidently transcribed document is not flagged as poor OCR.
            failed_pages = ocr_meta.get("failed_pages") or []
            if failed_pages:
                sev = "high" if len(failed_pages) >= pages else "medium"
                add("ocr_failed_pages", sev, f"OCR failed on page(s): {', '.join(map(str, failed_pages))}.",
                    "Reprocess the document or replace the failed pages with clearer scans.", "ocr_quality")
            skipped = ocr_meta.get("pages_skipped_limit") or 0
            if skipped:
                add("ocr_page_limit", "low", ocr_meta.get("limit_note") or f"{skipped} page(s) were not OCR-processed.",
                    "Increase the OCR page limit or split the document if evidence is on later pages.", "ocr_quality")
        elif not extraction.get("ocr_used") and extraction.get("ocr_note"):
            add("ocr_unavailable_or_failed", "high", f"Scanned content was not transcribed: {extraction['ocr_note']}",
                "Provide a text-based copy or a clearer scan, then request reprocessing.", "ocr_quality")

        # Context-aware content completeness templates (configurable)
        templates = templates or DEFAULT_QUALITY_TEMPLATES
        template_key = detect_document_template(doc, text, templates)
        tpl = templates.get(template_key) or templates.get("general")
        if tpl and readable > 0:
            for field in tpl.get("required_fields", []):
                patterns = field.get("patterns") or []
                found = any(re.search(p, f"{text}\n{doc.file_name}", re.I) for p in patterns)
                if not found:
                    missing_fields.append({"key": field.get("key"), "label": field.get("label")})
                    add("content_missing", "medium",
                        f"Required content not detected for {tpl.get('label', template_key)}: {field.get('label')}.",
                        field.get("recommendation") or "Add the missing information or confirm it manually during review.",
                        "content_completeness")
        else:
            missing_fields = []

    # Metadata completeness
    meta = extraction.get("meta") or {}
    if not doc.academic_year:
        add("missing_academic_year", "medium", "Academic year is not set in the document metadata.",
            "Edit the document metadata and add the applicable academic year.", "metadata")
    elif meta and not meta.get("academic_years"):
        add("year_not_identified", "low", "The academic year could not be identified from the document content.",
            "Confirm the academic year in metadata; content does not state it.", "metadata")

    # Duplicate content
    if existing_hashes and doc.sha256 and doc.sha256 in existing_hashes:
        other = existing_hashes[doc.sha256]
        if other != doc.id:
            add("duplicate_content", "medium", f"The file is byte-for-byte identical to existing evidence {other}.",
                "Remove the duplicate or justify it as a new version. Duplicate evidence must not count twice.", "duplicate")

    critical = any(i["severity"] == "critical" for i in issues)
    high = any(i["severity"] == "high" for i in issues)
    medium = any(i["severity"] == "medium" for i in issues)
    status = "failed" if critical else ("needs_attention" if (high or medium) else "passed")
    tpl_label = (templates.get(template_key) or {}).get("label", template_key)
    return {
        "status": status,
        "issues": issues,
        "readability": "readable" if readable > 0 else "unreadable",
        "image_quality": "checked" if extraction.get("images") else "not_applicable",
        "ocr_quality": (
            "not_used" if not extraction.get("ocr_used")
            else ("low" if any(i["code"] in ("low_ocr_confidence", "poor_ocr", "ocr_failed_pages", "ocr_error") for i in issues) else "transcribed")
        ),
        "metadata_completeness": "complete" if doc.academic_year and meta.get("academic_years") else "partial",
        "content_completeness": "not_assessable" if readable == 0 else ("partial" if missing_fields else "fields_detected"),
        "accreditation_relevance": "requires_human_review",
        "human_verification": "pending",
        "authenticity": "not_verified",
        "document_template": template_key,
        "template_label": tpl_label,
        "missing_fields": missing_fields,
        "checks_run": [
            "file_signature", "size", "encrypted", "blank_pages", "text_readability", "ocr_quality",
            "image_resolution", "image_sharpness", "content_template", "metadata", "duplicate_hash",
        ],
        "assessed_at": now_iso(),
        "note": (
            "Automated checks assess readability, image/OCR quality and content fields. They do not verify authenticity "
            "or academic relevance. A readable document is not automatically valid NBA evidence; human verification is always required."
        ),
    }


# ---------------------------------------------------------------------------
# Job queue + processing pipeline
# ---------------------------------------------------------------------------

def enqueue(db: Session, kind: str, payload: dict) -> Job:
    job = Job(id=f"job-{uuid.uuid4().hex[:10]}", kind=kind, payload=payload, status="queued", created_at=now_iso(), updated_at=now_iso())
    db.add(job)
    return job


def process_document(db: Session, doc_id: str) -> None:
    """Run extraction -> OCR -> quality -> metadata -> classification for one document."""
    from . import get_setting, log_audit, notify
    doc = db.get(Document, doc_id)
    if not doc or doc.is_demo_seed:
        return
    if not doc.storage_key:
        return
    started = time.time()
    history = list(doc.processing_history or [])
    attempt = len(history) + 1

    def finish_history(status: str, error: str = ""):
        history.append({
            "attempt": attempt, "at": now_iso(), "status": status, "error": error[:300],
            "durationMs": int((time.time() - started) * 1000),
        })
        doc.processing_history = history[-20:]

    data = read_bytes(doc.storage_key)
    if data is None:
        doc.status = "failed"
        doc.processing_status = "failed"
        doc.processing_error = "Stored file is missing."
        doc.quality_status = "failed"
        doc.quality_issues = [{"code": "missing_storage", "severity": "critical", "message": "Stored file is missing.", "recommendation": "Upload the document again.", "category": "storage"}]
        finish_history("failed", "stored_file_missing")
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
        templates = get_quality_templates(db)
        quality = assess_quality(doc, extraction, {k: v for k, v in existing.items()}, templates=templates)

        doc.quality_status = quality["status"]
        doc.quality_issues = quality["issues"]
        doc.ocr_meta = extraction.get("ocr_meta") or {}
        excerpt = re.sub(r"[ \t]+", " ", (extraction.get("text") or "")).strip()
        doc.excerpt = excerpt[:1200] if excerpt else ""
        doc.pages = max(1, int(extraction.get("pages") or 1))
        ocr_meta = extraction.get("ocr_meta") or {}
        doc.extraction_note = " | ".join(
            x for x in [
                f"Extracted {len(excerpt)} characters from {doc.pages} page(s) using {doc.file_type.upper()} parser",
                f"OCR used ({', '.join(ocr_meta.get('languages_used', [])) or 'no languages'})" if extraction.get("ocr_used") else "",
                extraction.get("ocr_note") or "",
            ] if x
        )

        stage("classifying")
        classification = classify_document(db, doc.file_name, doc.category, doc.title, excerpt or f"{doc.title} {doc.file_name}")
        doc.classification = classification
        doc.confidence = float(classification.get("match_score") or 0)
        doc.confidence_kind = "model_probability_uncalibrated" if classification.get("model_trained") else "rule_match_score"
        if classification.get("criterion_id"):
            doc.criterion_id = classification["criterion_id"]
        if classification.get("sub_item"):
            doc.sub_item = classification["sub_item"]
        if classification.get("sub_code"):
            doc.sub_code = classification["sub_code"]
        elif classification.get("sub_item"):
            m = re.search(r"\bC\d+\.\d+\b", classification["sub_item"])
            doc.sub_code = m.group(0).upper() if m else ""
        doc.extracted_text = excerpt[:100_000]
        doc.extracted_meta = {
            "academic_years": meta.get("academic_years", []),
            "dates": meta.get("dates", []),
            "keywords": meta.get("keywords", []),
            "categories": meta.get("categories", []),
            "ocr_used": bool(extraction.get("ocr_used")),
            "ocr": ocr_meta,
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
        transient = isinstance(exc, OperationalError) or "database is locked" in str(exc).lower()
        if transient and attempt < 3:
            if doc:
                history = list(doc.processing_history or [])
                history.append({"attempt": attempt, "at": now_iso(), "status": "retry_queued",
                                "error": str(exc)[:300], "durationMs": int((time.time() - started) * 1000)})
                doc.processing_history = history[-20:]
                doc.status = "processing"
                doc.processing_status = "queued"
                doc.processing_error = f"Temporary database busy error; retry scheduled: {exc.__class__.__name__}"
            db.commit()
            raise
        if doc:
            history = list(doc.processing_history or [])
            doc.status = "failed"
            doc.processing_status = "failed"
            doc.processing_error = f"Processing failed: {exc.__class__.__name__}: {str(exc)[:200]}"
            doc.quality_status = "failed"
            doc.quality_issues = [{
                "code": "processing_error", "severity": "critical",
                "message": "The document could not be processed.",
                "recommendation": "Use Retry processing. If the problem continues, upload a different copy.", "category": "processing",
            }]
            history.append({"attempt": attempt, "at": now_iso(), "status": "failed", "error": str(exc)[:300], "durationMs": int((time.time() - started) * 1000)})
            doc.processing_history = history[-20:]
        db.commit()
        return

    # Human review is always required; never auto-verify.
    doc.status = "review"
    doc.processing_status = "needs_review"
    threshold = float(get_setting(db, "lowConfidenceThreshold", 70) or 70)
    low = doc.confidence < threshold
    doc.flagged = "low_confidence" if low else None
    if classification.get("uncertain"):
        doc.review_flag = "uncertain_classification"
    finish_history("needs_review")
    method_label = classification.get("method")
    log_audit(
        db, None, "Classification suggested", "Evidence", doc.file_name,
        f"Classifier {method_label} suggested {doc.criterion_id} ({doc.sub_item}) with "
        f"{'uncalibrated model probability' if classification.get('model_trained') else 'keyword match score'} "
        f"{int(doc.confidence)}%. Uncertainty flag: {'yes' if classification.get('uncertain') else 'no'}. "
        f"Quality status: {doc.quality_status}. Routed to human review.",
        doc.department_id,
    )
    notify(
        db,
        "Low-confidence classification: manual review required" if low else "New document ready for classification review",
        f"{doc.file_name} was suggested for {doc.criterion_id} with score {int(doc.confidence)}% ({method_label}). "
        f"Quality: {doc.quality_status.replace('_', ' ')}. Human verification is required.",
        "evidence",
        f"/classification?doc={doc.id}",
        None,
        doc.department_id,
    )
    db.commit()
    # Automatic rolling re-analysis: synchronise reminders and refresh provisional scoring immediately.
    try:
        from .engine import automatic_reanalysis
        automatic_reanalysis(db, trigger="document_processing", doc=doc, auto_resolve=False)
    except Exception:
        db.rollback()
        db.commit()


_job_lock = threading.Lock()


def queued_job_count(db: Session) -> int:
    return db.query(Job).filter(Job.status.in_(["queued", "running"])).count()


def recover_stale_jobs(db: Session, older_than_seconds: int = 600) -> int:
    """Return jobs stuck in 'running' (crash/timeout) to the queue so another worker can finish them."""
    from datetime import datetime
    cutoff = time.time() - older_than_seconds
    recovered = 0
    for job in db.query(Job).filter(Job.status == "running").all():
        try:
            updated = datetime.fromisoformat(job.updated_at).timestamp()
        except Exception:
            updated = 0
        if updated < cutoff:
            job.status = "queued"
            job.error = "Recovered after a stale running state (worker timeout or restart)."
            job.updated_at = now_iso()
            recovered += 1
    if recovered:
        db.commit()
    return recovered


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
            elif job.kind == "erp_sync":
                from .erp_connector import run_erp_sync
                run_erp_sync(db, str(job.payload.get("sync_id")))
            job.status = "done"
            job.error = None
        except Exception as exc:
            if job.attempts < 3:
                job.status = "queued"
                job.error = f"Retry scheduled after {exc.__class__.__name__}: {str(exc)[:240]}"
            else:
                job.status = "failed"
                job.error = f"{exc.__class__.__name__}: {str(exc)[:300]}"
        job.updated_at = now_iso()
        db.commit()
        return True
    finally:
        _job_lock.release()


def run_all_jobs(db: Session) -> int:
    count = 0
    while count < 50 and process_next_job(db):
        count += 1
    return count
