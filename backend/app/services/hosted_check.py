"""Opt-in deployment check using a synthetic document, independent of onboarding."""
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

import pymupdf
from PIL import Image

from . import object_storage
from .documents import ocr_image_advanced


def verify_hosted_files() -> None:
    if not object_storage.enabled():
        raise RuntimeError("Hosted check requires private storage.")
    with pymupdf.open() as pdf:
        page = pdf.new_page(width=640, height=240)
        page.insert_text((38, 90), "EVIDENCE REPORT 4827", fontsize=36)
        page.insert_text((38, 160), "Course assessment records", fontsize=30)
        sample = page.get_pixmap(matrix=pymupdf.Matrix(1.5, 1.5)).tobytes("png")

    from .malware import scan_bytes

    if scan_bytes(sample)[0] != "clean" or scan_bytes(b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE!")[0] != "infected":
        raise RuntimeError("Upload scanner failed its clean or blocked-file check.")
    key = f"evidence/hosting-check/{uuid4().hex}.png"
    object_storage.upload(key, sample)
    try:
        with TemporaryDirectory() as folder:
            target = Path(folder) / "scan.png"
            if not object_storage.materialize(key, target) or target.read_bytes() != sample:
                raise RuntimeError("Private file round trip failed.")
            with Image.open(BytesIO(target.read_bytes())) as image:
                text, _, meta = ocr_image_advanced(image)
            if meta["failed"] or "4827" not in text:
                raise RuntimeError("Hosted OCR did not recognize the synthetic document number.")
    finally:
        object_storage.remove(key)
    print("Hosted check passed: private file upload, download, byte comparison, OCR and cleanup.")
