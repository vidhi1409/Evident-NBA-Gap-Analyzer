"""Actual OCR validation with Tesseract on fixtures and degraded images.

Run from backend/: ./.venv/Scripts/python.exe scripts/evaluate_ocr.py
Computes real Character Error Rate (CER) and Word Error Rate (WER) against known
ground truth, and writes docs/ocr_validation_results.json and docs/OCR_VALIDATION_REPORT.md.
"""
from __future__ import annotations

import io
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.documents import extract_document, ocr_available_info, ocr_image_advanced  # noqa: E402

FIX = ROOT / "backend/tests/fixtures"
GROUND = {
    "ocr_en.png": ("eng", "Student Result Register 2025-26\nComputer Engineering Department"),
    "ocr_hi.png": ("hin", "छात्र परिणाम पंजीकरण 2025-26\nकंप्यूटर इंजीनियरिंग विभाग"),
    "ocr_mr.png": ("mar", "विद्यार्थी निकाल नोंदणी 2025-26\nसंगणक अभियांत्रिकी विभाग"),
    "ocr_mix.png": ("eng+hin+mar", "Student Result Register 2025-26\nछात्र परिणाम पंजीकरण 2025-26"),
}


def _norm(text: str) -> str:
    return " ".join((text or "").split())


def _levenshtein(a: list, b: list) -> int:
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (0 if x == y else 1)))
        prev = cur
    return prev[-1]


def cer(ref: str, hyp: str) -> float:
    r, h = _norm(ref), _norm(hyp)
    return round(_levenshtein(list(r), list(h)) / max(1, len(r)), 4)


def wer(ref: str, hyp: str) -> float:
    r, h = _norm(ref).split(), _norm(hyp).split()
    return round(_levenshtein(r, h) / max(1, len(r)), 4)


def _font(size: int = 34):
    for name in ("C:/Windows/Fonts/arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"):
        if Path(name).is_file():
            try:
                return ImageFont.truetype(name, size)
            except Exception:
                pass
    return ImageFont.load_default()


def _table_image() -> tuple[bytes, str]:
    img = Image.new("RGB", (1400, 620), "white")
    draw = ImageDraw.Draw(img)
    font = _font(34)
    lines = [
        "Student Result Register 2025-26",
        "Computer Engineering Department",
        "Roll No | Name | Internal | End Semester | Total",
        "101 | Asha Patil | 24 | 56 | 80",
        "102 | Rahul Jadhav | 22 | 51 | 73",
    ]
    for i, line in enumerate(lines):
        draw.text((50, 40 + i * 100), line, fill="black", font=font)
    for y in (120, 210, 310, 410, 510):
        draw.line((40, y, 1360, y), fill="black", width=2)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue(), "\n".join(lines)


def _run(name: str, lang: str, image: Image.Image | bytes, ground: str) -> dict:
    if isinstance(image, bytes):
        image = Image.open(io.BytesIO(image)).convert("RGB")
    text, note, meta = ocr_image_advanced(image, requested_languages=lang, timeout=60)
    return {
        "case": name, "languages": lang, "groundTruthCharacters": len(_norm(ground)),
        "extractedCharacters": len(_norm(text)), "cer": cer(ground, text), "wer": wer(ground, text),
        "ocrConfidence": meta.get("ocr_confidence"), "failed": bool(meta.get("failed")),
        "failedReason": meta.get("error") or "", "preprocessing": meta.get("preprocessing", []),
        "languagesUsed": meta.get("languages_used", []), "engineVersion": meta.get("engine_version"),
        "note": note, "extractedText": _norm(text)[:400],
    }


def main() -> int:
    info = ocr_available_info("eng+hin+mar")
    if not info.get("available") or info.get("languagesMissing"):
        print(json.dumps({"available": False, "info": info}, indent=2))
        return 1
    cases: list[dict] = []
    for filename, (lang, ground) in GROUND.items():
        img = Image.open(FIX / filename).convert("RGB")
        cases.append(_run(f"clean_{filename}", lang, img, ground))
        if filename == "ocr_en.png":
            lowres = img.resize((img.width // 2, img.height // 2), Image.BILINEAR)
            cases.append(_run("low_resolution_50pct_en", "eng", lowres, ground))
            blur = img.filter(ImageFilter.GaussianBlur(2.2))
            cases.append(_run("mild_blur_en", "eng", blur, ground))
            rotated = img.rotate(4, resample=Image.BICUBIC, expand=True, fillcolor=(255, 255, 255))
            cases.append(_run("rotated_4deg_en", "eng", rotated, ground))
            dark = ImageEnhance.Brightness(img).enhance(0.5)
            cases.append(_run("low_illumination_en", "eng", dark, ground))
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=45)
            cases.append(_run("jpeg_artifacts_en", "eng", buf.getvalue(), ground))
    table_bytes, table_text = _table_image()
    cases.append(_run("table_numeric_records_en", "eng", table_bytes, table_text))

    # Multi-page scanned PDF through the real extraction pipeline.
    import fitz
    with fitz.open() as doc:
        for filename in ("ocr_en.png", "ocr_hi.png"):
            page = doc.new_page(width=1400, height=420)
            page.insert_image(page.rect, filename=str(FIX / filename))
        pdf_bytes = doc.tobytes()
    extraction = extract_document("pdf", "multipage_scanned_en_hi.pdf", pdf_bytes)
    pdf_ground = GROUND["ocr_en.png"][1] + " " + GROUND["ocr_hi.png"][1]
    cases.append({
        "case": "multipage_scanned_pdf_en_hi", "languages": "eng+hin+mar",
        "groundTruthCharacters": len(_norm(pdf_ground)),
        "extractedCharacters": len(_norm(extraction.get("text", ""))),
        "cer": cer(pdf_ground, extraction.get("text", "")),
        "wer": wer(pdf_ground, extraction.get("text", "")),
        "ocrConfidence": (extraction.get("ocr_meta") or {}).get("ocr_confidence"),
        "failed": bool((extraction.get("ocr_meta") or {}).get("failed_pages")),
        "failedReason": str((extraction.get("ocr_meta") or {}).get("error") or ""),
        "preprocessing": (extraction.get("ocr_meta") or {}).get("preprocessing", []),
        "languagesUsed": (extraction.get("ocr_meta") or {}).get("languages_used", []),
        "engineVersion": (extraction.get("ocr_meta") or {}).get("engine_version"),
        "note": extraction.get("ocr_note", ""), "extractedText": _norm(extraction.get("text", ""))[:400],
    })
    out = {
        "engine": info, "computedAt": __import__("datetime").datetime.now().astimezone().isoformat(timespec="seconds"),
        "method": "Tesseract OCR through app.services.documents.ocr_image_advanced; CER/WER by Levenshtein distance on normalized text.",
        "cases": cases,
        "handwriting": {
            "supported": False,
            "note": "Handwriting recognition is not supported or validated. Tesseract is a printed-text engine; handwriting results are not claimed.",
        },
    }
    docs = ROOT / "docs"
    (docs / "ocr_validation_results.json").write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")
    lines = [
        "# OCR Validation Report", "",
        "Generated by `backend/scripts/evaluate_ocr.py` using the installed Tesseract engine.",
        f"- Engine: Tesseract {info.get('engineVersion')}",
        f"- Installed languages: {', '.join(info.get('installedLanguages') or [])}",
        f"- Requested languages: {', '.join(info.get('languagesRequested') or [])} (missing: none)" if not info.get("languagesMissing") else "MISSING LANGUAGE DATA",
        "- Preprocessing in pipeline: grayscale, autocontrast, mild median noise reduction, deskew, OSD orientation check.",
        "", "| Case | Lang | CER | WER | Confidence | Failed |", "|---|---|---|---|---|---|",
    ]
    for c in cases:
        lines.append(f"| {c['case']} | {c['languages']} | {c['cer']:.4f} | {c['wer']:.4f} | "
                     f"{c['ocrConfidence'] if c['ocrConfidence'] is not None else 'n/a'} | {c['failed']} |")
    lines += [
        "", "Confidence is Tesseract's real returned word confidence. Missing engine or language data returns an explicit", "failure and never fabricated text.",
        "", "## Limitations",
        "- Test images are generated fixtures with short printed text; they are not a labelled corpus of real scanned institutional records.",
        "- Handwriting recognition is unsupported and not claimed.",
        "- Low-resolution, blurred, rotated and low-light cases are derived from the same fixture image (English).",
        "",
    ]
    (docs / "OCR_VALIDATION_REPORT.md").write_text("\n".join(lines), encoding="utf-8")
    print(json.dumps([{k: c[k] for k in ("case", "cer", "wer", "ocrConfidence", "failed")} for c in cases], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
