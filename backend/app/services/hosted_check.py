"""Opt-in deployment check using a synthetic document, independent of onboarding."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unicodedata import normalize
from uuid import uuid4

import pymupdf

from . import object_storage
from .documents import extract_document
from .malware import scan_bytes


def verify_hosted_files() -> None:
    if not object_storage.enabled():
        raise RuntimeError("Hosted check requires private storage.")
    with pymupdf.open() as pdf:
        page = pdf.new_page(width=640, height=240)
        page.insert_text((38, 90), "EVIDENCE REPORT 4827", fontsize=36)
        page.insert_text((38, 160), "Course assessment records", fontsize=30)
        sample = page.get_pixmap(matrix=pymupdf.Matrix(1.5, 1.5)).tobytes("png")

    if scan_bytes(b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE!")[0] != "infected":
        raise RuntimeError("Upload scanner failed its blocked-file check.")
    _verify_sample(sample, "English", ("4827",))
    marathi = Path(__file__).resolve().parents[2] / "hosted-check" / "ocr_mr.png"
    _verify_sample(marathi.read_bytes(), "Marathi", ("विद्यार्थी निकाल नोंदणी", "संगणक अभियांत्रिकी विभाग"))
    print("Hosted check passed: private file upload, download, byte comparison, OCR and cleanup.", flush=True)


def _verify_sample(sample: bytes, language: str, phrases: tuple[str, ...]) -> None:
    if scan_bytes(sample)[0] != "clean":
        raise RuntimeError(f"The scanner rejected the synthetic {language} image.")
    key = f"evidence/hosting-check/{uuid4().hex}.png"
    object_storage.upload(key, sample)
    try:
        with TemporaryDirectory() as folder:
            target = Path(folder) / "scan.png"
            if not object_storage.materialize(key, target) or target.read_bytes() != sample:
                raise RuntimeError("Private file round trip failed.")
            result = extract_document("image", f"synthetic-{language.lower()}.png", target.read_bytes())
            text = normalize("NFC", " ".join(result["text"].split()))
            meta = result["ocr_meta"]
            if meta.get("failed") or not all(normalize("NFC", phrase) in text for phrase in phrases):
                raise RuntimeError(f"Hosted OCR did not recognize the expected {language} text.")
            print(f"Hosted {language} OCR passed: {text} (confidence {meta.get('ocr_confidence')}).", flush=True)
    finally:
        object_storage.remove(key)
