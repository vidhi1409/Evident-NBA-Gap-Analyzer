"""Helpers that generate real sample files for tests (PDF, DOCX, XLSX, CSV, PNG)."""
from __future__ import annotations

import io

C3_TEXT = (
    "Demo Polytechnic — Department of Computer Engineering\n"
    "Course Outcomes and Program Outcomes, Course Outcomes and Program Outcomes\n"
    "CO-PO-PSO mapping matrix, CO attainment calculations, PO and PSO attainment\n"
    "CO2 attainment calculation for Semester 4, academic year 2025-26. Target 60%. "
    "Course Outcomes mapping matrix with rationale for correlation levels, CO attainment sheet, "
    "Program Outcomes attainment, PSO attainment, CO PO attainment target.\n"
)

C5_TEXT = (
    "Faculty qualification and appointment records. Faculty development and contribution matrix, "
    "Faculty Information and Contributions, verified certificates, appointment letters, service records, "
    "FDP participation, publications, faculty appraisal. Academic year 2025-26.\n"
)

C4_TEXT = (
    "Students' Performance: student enrolment, academic performance, progression, placements, internships, "
    "examination results, attendance and co-curricular achievement records for 2025-26. Student results register.\n"
)

C6_TEXT = (
    "Laboratory inventory, equipment register, calibration certificates, maintenance records and safety audit. "
    "Facilities and Technical Support, laboratory utilisation logs, computer lab inventory 2025-26.\n"
)


def make_pdf(text: str, pages: int = 1, blank_pages: int = 0) -> bytes:
    import fitz
    doc = fitz.open()
    for i in range(pages):
        page = doc.new_page()
        page.insert_text((72, 72), text if i == 0 else f"{text} (page {i + 1})", fontsize=10)
    for _ in range(blank_pages):
        doc.new_page()
    data = doc.tobytes()
    doc.close()
    return data


def make_encrypted_pdf() -> bytes:
    import fitz
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), C3_TEXT, fontsize=10)
    data = doc.tobytes(encryption=fitz.PDF_ENCRYPT_AES_256, owner_pw="owner-secret", user_pw="user-secret")
    doc.close()
    return data


def make_blank_pdf() -> bytes:
    import fitz
    doc = fitz.open()
    doc.new_page()
    doc.new_page()
    data = doc.tobytes()
    doc.close()
    return data


def make_image_pdf() -> bytes:
    """Scanned-style PDF containing only a page image and no text layer."""
    import fitz
    from PIL import Image, ImageDraw
    img = Image.new("RGB", (800, 1100), "white")
    draw = ImageDraw.Draw(img)
    draw.rectangle((60, 80, 740, 140), fill="black")
    for y in range(200, 900, 40):
        draw.line((60, y, 700, y), fill="black", width=3)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    doc = fitz.open()
    page = doc.new_page()
    page.insert_image(page.rect, stream=buf.getvalue())
    data = doc.tobytes()
    doc.close()
    return data


def make_docx(text: str) -> bytes:
    from docx import Document
    d = Document()
    for line in text.split(". "):
        if line.strip():
            d.add_paragraph(line.strip())
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def make_xlsx(rows: list[list], sheet: str = "Attainment") -> bytes:
    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = sheet
    for row in rows:
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    wb.close()
    return buf.getvalue()


def make_csv(text: str) -> bytes:
    return text.encode("utf-8-sig")


def make_png(width: int = 300, height: int = 200, text: str | None = None) -> bytes:
    from PIL import Image, ImageDraw
    img = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(img)
    draw.rectangle((10, 10, width - 10, height - 10), outline="black", width=3)
    if text:
        draw.text((20, 20), text, fill="black")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()
