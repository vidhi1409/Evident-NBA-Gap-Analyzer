"""Evidence upload (single + bulk), search, processing status, protected files and quality review."""
from __future__ import annotations

import json
import re
import threading
import time
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import or_, func
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import SessionLocal, get_db
from ..models import Department, Document, DocumentVersion, Gap, User
from ..security import allowed_department_ids, get_current_user, require_roles
from ..serializers import doc_out, state_snapshot
from ..services import get_setting, log_audit, notify
from ..services.documents import (
    ALLOWED_EXTENSIONS, enqueue, process_next_job, queued_job_count, read_bytes, run_all_jobs, safe_name,
    save_bytes, sha256_hex, sniff_type, storage_path,
)
from ..services.engine import compute_scores, generate_reminders
from ..services.malware import UploadScanError, scan_upload

router = APIRouter(prefix="/api/evidence", tags=["evidence"], dependencies=[Depends(get_current_user)])


_process_thread_lock = threading.Lock()
_process_thread: threading.Thread | None = None


def _bg_process():
    db = SessionLocal()
    try:
        # Drain the queue. If another worker holds the job lock, wait briefly instead of
        # silently leaving queued documents for the next scheduled scan.
        for _ in range(1200):
            run_all_jobs(db)
            if queued_job_count(db) == 0:
                break
            time.sleep(0.1)
    except Exception:
        pass
    finally:
        db.close()


def start_processing():
    """Start one background drain worker; repeated uploads reuse the running worker."""
    import os
    if os.environ.get("EVIDENT_SYNC_PROCESSING") == "1":
        return
    global _process_thread
    with _process_thread_lock:
        if _process_thread is not None and _process_thread.is_alive():
            return
        _process_thread = threading.Thread(target=_bg_process, daemon=True)
        _process_thread.start()


def pretty_title(name: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[_-]+", " ", re.sub(r"\.[^.]+$", "", name))).strip() or name


@router.post("/upload")
async def upload_evidence(
    files: list[UploadFile] = File(...),
    departmentId: str = Form(...),
    academicYear: str = Form("2025-26"),
    category: str = Form("Other"),
    semester: str = Form(""),
    evidenceDate: str = Form(""),
    description: str = Form(""),
    gapId: str = Form(""),
    allowDuplicate: bool = Form(False),
    items: str = Form("[]"),
    user: User = Depends(require_roles("coordinator", "hod")),
    db: Session = Depends(get_db),
):
    """Bulk upload. Each file is validated and stored individually; a failure in one file does not cancel the batch."""
    settings = get_settings()
    max_bytes = settings.max_upload_mb * 1024 * 1024
    if user.role == "hod" and user.department_id != departmentId:
        raise HTTPException(status_code=403, detail="Department Heads can upload only for their own department.")
    dept = db.get(Department, departmentId)
    if not dept:
        raise HTTPException(status_code=422, detail="Choose a valid department.")
    try:
        overrides = json.loads(items or "[]")
        if not isinstance(overrides, list):
            overrides = []
    except Exception:
        overrides = []
    override_by_name = {str(o.get("fileName", "")): o for o in overrides if isinstance(o, dict) and o.get("fileName")}

    gap = db.get(Gap, gapId) if gapId else None
    if gapId and (gap is None or gap.department_id != departmentId or gap.status == "resolved"):
        raise HTTPException(status_code=422, detail="Choose an open gap in the selected department.")

    results = []
    accepted_docs: list[Document] = []
    for upload in files:
        file_name = upload.filename or "file"
        ov = override_by_name.get(file_name, {})
        entry = {"fileName": file_name, "ok": False, "error": "", "docId": None, "duplicate": False, "duplicateOf": None, "qualityStatus": None, "status": None}
        data = await upload.read(max_bytes + 1)
        if len(data) > max_bytes:
            entry["error"] = f"File is larger than the {settings.max_upload_mb} MB upload limit."
            results.append(entry)
            continue
        file_type, err = sniff_type(file_name, data)
        if err or not file_type:
            entry["error"] = err or "Unsupported file format."
            results.append(entry)
            continue
        try:
            verdict = await scan_upload(data, db=db, user=user, filename=file_name, department_id=departmentId)
        except UploadScanError as exc:
            entry.update(error=exc.detail, malwareScan=exc.verdict)
            results.append(entry)
            continue
        entry["malwareScan"] = verdict
        sha = sha256_hex(data)
        existing = db.query(Document).filter(Document.department_id == departmentId, Document.deleted_at.is_(None))
        existing = existing.order_by(Document.version.desc(), Document.uploaded_at.desc(), Document.id)
        dup = existing.filter(Document.sha256 == sha).first()
        if dup and not allowDuplicate:
            entry["error"] = f"Duplicate of existing evidence “{dup.title}” ({dup.file_name}). Enable upload-as-new-version to keep it as a separate version."
            entry["duplicate"] = True
            entry["duplicateOf"] = dup.id
            results.append(entry)
            continue
        now = datetime.now().astimezone().isoformat(timespec="seconds")
        doc_id = f"d-{uuid.uuid4().hex[:10]}"
        version = 1
        replaces = None
        if dup:
            version = dup.version + 1
            replaces = dup.id
        elif not allowDuplicate:
            same_name = existing.filter(func.lower(Document.file_name) == safe_name(file_name).lower()).first()
            if same_name:
                version = same_name.version + 1
                replaces = same_name.id
        explicit_criterion = ov.get("criterionId") or None
        doc_title = (ov.get("title") or pretty_title(file_name)).strip()[:240]
        doc_category = (ov.get("category") or category or "Other").strip()
        storage_key = save_bytes(doc_id, file_name, data)
        doc = Document(
            id=doc_id, title=doc_title, file_name=safe_name(file_name), storage_key=storage_key, sha256=sha,
            mime=upload.content_type or "", file_type=file_type, size_kb=max(1, round(len(data) / 1024)),
            department_id=departmentId, criterion_id="C1", sub_item="", academic_year=ov.get("academicYear") or academicYear,
            semester=ov.get("semester") if ov.get("semester") is not None else semester,
            category=doc_category, evidence_date=ov.get("evidenceDate") or evidenceDate, uploaded_at=now,
            uploaded_by=user.name, uploaded_by_id=user.id, status="processing", processing_status="queued",
            confidence=0, confidence_kind="rule_match_score", version=version, description=(ov.get("description") or description or ""),
            excerpt="", pages=1, upload_source="camera" if re.search(r"image|camera|photo|scan|img|whatsapp", file_name, re.I) else "web",
            extraction_note="Queued for extraction", quality_status="pending", quality_issues=[], extracted_text="",
            extracted_meta={}, classification={}, replaces_doc_id=replaces, is_demo_seed=False,
        )
        db.add(doc)
        db.add(DocumentVersion(
            id=f"dv-{uuid.uuid4().hex[:10]}", document_id=doc_id, version=version, file_name=doc.file_name,
            storage_key=storage_key, sha256=sha, size_kb=doc.size_kb, note=(ov.get("description") or description or "Initial upload"),
            replaced_at=now, replaced_by=user.name, replaced_by_id=user.id,
        ))
        if gap:
            doc.supports_gap_id = gap.id
        log_audit(db, user, "Evidence uploaded", "Evidence", doc.file_name,
                  f"Uploaded as version {version} for {departmentId} ({category}). File validated, malware scan {verdict}, and stored in protected storage; extraction and classification queued.",
                  departmentId)
        enqueue(db, "process_document", {"doc_id": doc_id})
        db.commit()
        accepted_docs.append(doc)
        entry.update({"ok": True, "docId": doc_id, "processingStatus": "queued"})

        if dup:
            # Record a conflict for reviewer decision instead of silently overwriting
            from ..models import ConflictGroup
            db.add(ConflictGroup(
                id=f"CG-{uuid.uuid4().hex[:6].upper()}", type="duplicate", title=f"Duplicate content: {doc.title}",
                summary=f"{doc.file_name} is byte-for-byte identical to {dup.file_name}. Retained as version {version} pending reviewer decision.",
                doc_ids=[dup.id, doc_id], criterion_id=doc.criterion_id, department_id=departmentId,
                recommended_action="Review both versions and archive the duplicate if it adds no new evidence.",
                status="open",
            ))
            db.commit()
        results.append(entry)

    if accepted_docs:
        start_processing()
    return {
        "results": results,
        "summary": {
            "total": len(results),
            "accepted": sum(1 for r in results if r["ok"]),
            "failed": sum(1 for r in results if not r["ok"]),
            "duplicates": sum(1 for r in results if r.get("duplicate")),
        },
        "state": state_snapshot(db, user),
    }


@router.get("/search")
def search_evidence(
    q: str = "",
    departmentId: str = "",
    academicYear: str = "",
    category: str = "",
    criterionId: str = "",
    subcriterion: str = "",
    verificationStatus: str = "",
    qualityStatus: str = "",
    uploadedFrom: str = "",
    uploadedTo: str = "",
    uploadedBy: str = "",
    cycle: str = "",
    searchContent: bool = True,
    includeArchived: bool = True,
    sort: str = "newest",
    page: int = Query(1, ge=1),
    pageSize: int = Query(12, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Document).filter(Document.deleted_at.is_(None))
    scoped = allowed_department_ids(user)
    if scoped is not None:
        if not scoped:
            return {"items": [], "total": 0, "page": page, "pageSize": pageSize, "pages": 1, "activeFilters": [], "source": "database"}
        query = query.filter(Document.department_id.in_(scoped))
    active = []
    if departmentId:
        if scoped is not None and departmentId not in scoped:
            raise HTTPException(status_code=403, detail="You cannot search records of another department.")
        query = query.filter(Document.department_id == departmentId)
        active.append({"key": "departmentId", "label": "Department", "value": departmentId})
    q = q.strip()
    if q:
        like = f"%{q}%"
        conditions = [Document.title.ilike(like), Document.file_name.ilike(like), Document.description.ilike(like), Document.uploaded_by.ilike(like), Document.category.ilike(like)]
        if searchContent:
            conditions += [Document.extracted_text.ilike(like), Document.excerpt.ilike(like)]
        query = query.filter(or_(*conditions))
        active.append({"key": "q", "label": "Search", "value": q})
    if academicYear:
        query = query.filter(Document.academic_year == academicYear)
        active.append({"key": "academicYear", "label": "Academic year", "value": academicYear})
    if category:
        query = query.filter(Document.category == category)
        active.append({"key": "category", "label": "Category", "value": category})
    if criterionId:
        query = query.filter(Document.criterion_id == criterionId)
        active.append({"key": "criterionId", "label": "Criterion", "value": criterionId})
    if subcriterion:
        query = query.filter(or_(Document.sub_item.ilike(f"%{subcriterion}%"), Document.criterion_id == subcriterion))
        active.append({"key": "subcriterion", "label": "Subcriterion", "value": subcriterion})
    if verificationStatus:
        query = query.filter(Document.status == verificationStatus)
        active.append({"key": "verificationStatus", "label": "Verification", "value": verificationStatus})
    if qualityStatus:
        query = query.filter(Document.quality_status == qualityStatus)
        active.append({"key": "qualityStatus", "label": "Quality", "value": qualityStatus})
    if uploadedBy:
        query = query.filter(Document.uploaded_by.ilike(f"%{uploadedBy}%"))
        active.append({"key": "uploadedBy", "label": "Uploaded by", "value": uploadedBy})
    if uploadedFrom:
        query = query.filter(Document.uploaded_at >= uploadedFrom)
        active.append({"key": "uploadedFrom", "label": "Uploaded after", "value": uploadedFrom})
    if uploadedTo:
        query = query.filter(Document.uploaded_at <= uploadedTo + "T23:59:59")
        active.append({"key": "uploadedTo", "label": "Uploaded before", "value": uploadedTo})
    if cycle:
        query = query.filter(Document.academic_year == cycle)
        active.append({"key": "cycle", "label": "Cycle", "value": cycle})
    if not includeArchived:
        query = query.filter(Document.status != "archived")

    sort_map = {
        "newest": Document.uploaded_at.desc(),
        "oldest": Document.uploaded_at.asc(),
        "name": Document.title.asc(),
        "name_desc": Document.title.desc(),
        "quality": Document.quality_status.asc(),
        "status": Document.status.asc(),
    }
    order = sort_map.get(sort, sort_map["newest"])
    total = query.count()
    pages = max(1, (total + pageSize - 1) // pageSize)
    page = min(page, pages)
    rows = query.order_by(order, Document.id).offset((page - 1) * pageSize).limit(pageSize).all()
    items = []
    for d in rows:
        out = doc_out(d)
        # content snippet when searching text
        snippet = ""
        if q and searchContent and d.extracted_text:
            idx = d.extracted_text.lower().find(q.lower())
            if idx >= 0:
                snippet = d.extracted_text[max(0, idx - 70): idx + 150].replace("\n", " ")
        out["contentSnippet"] = snippet
        out["extractedText"] = None  # full text only via detail endpoint
        items.append(out)
    # Suggestions from actual data (scoped)
    base = db.query(Document).filter(Document.deleted_at.is_(None))
    if scoped is not None:
        base = base.filter(Document.department_id.in_(scoped)) if scoped else base.filter(Document.id == "")
    cats = [r[0] for r in base.with_entities(Document.category).distinct().all() if r[0]]
    crits = sorted({r[0] for r in base.with_entities(Document.criterion_id).distinct().all() if r[0]})
    return {
        "items": items, "total": total, "page": page, "pageSize": pageSize, "pages": pages,
        "activeFilters": active, "source": "database",
        "suggestions": {"categories": sorted(cats), "criteria": crits},
    }


@router.get("/{doc_id}")
def get_evidence(doc_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = db.get(Document, doc_id)
    if not doc or doc.deleted_at:
        raise HTTPException(status_code=404, detail="Evidence record not found.")
    scoped = allowed_department_ids(user)
    if scoped is not None and doc.department_id not in scoped:
        raise HTTPException(status_code=403, detail="This record belongs to another department.")
    out = doc_out(doc)
    out["extractedText"] = doc.extracted_text or ""
    out["extractedTextLength"] = len(doc.extracted_text or "")
    return out


@router.get("/{doc_id}/status")
def evidence_status(doc_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = db.get(Document, doc_id)
    if not doc or doc.deleted_at:
        raise HTTPException(status_code=404, detail="Evidence record not found.")
    scoped = allowed_department_ids(user)
    if scoped is not None and doc.department_id not in scoped:
        raise HTTPException(status_code=403, detail="This record belongs to another department.")
    return {
        "id": doc.id, "status": doc.status, "processingStatus": doc.processing_status,
        "processingError": doc.processing_error, "qualityStatus": doc.quality_status,
        "qualityIssues": doc.quality_issues or [], "confidence": doc.confidence, "criterionId": doc.criterion_id,
        "subItem": doc.sub_item, "isDemoSeed": doc.is_demo_seed, "hasFile": bool(doc.storage_key),
    }


@router.get("/{doc_id}/file")
def evidence_file(doc_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = db.get(Document, doc_id)
    if not doc or doc.deleted_at:
        raise HTTPException(status_code=404, detail="Evidence record not found.")
    scoped = allowed_department_ids(user)
    if scoped is not None and doc.department_id not in scoped:
        raise HTTPException(status_code=403, detail="You cannot access files of another department.")
    if not doc.storage_key:
        raise HTTPException(status_code=404, detail="This demonstration seed record has no stored file. Upload a real document to store and preview files.")
    path = storage_path(doc.storage_key)
    if not path:
        raise HTTPException(status_code=404, detail="Stored file is missing.")
    media = {
        "pdf": "application/pdf", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg",
        "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "csv": "text/csv",
    }.get(path.suffix.lower().lstrip("."), "application/octet-stream")
    return FileResponse(path, media_type=media, filename=doc.file_name, content_disposition_type="inline")


@router.get("/{doc_id}/versions")
def evidence_versions(doc_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = db.get(Document, doc_id)
    if not doc or doc.deleted_at:
        raise HTTPException(status_code=404, detail="Evidence record not found.")
    scoped = allowed_department_ids(user)
    if scoped is not None and doc.department_id not in scoped:
        raise HTTPException(status_code=403, detail="This record belongs to another department.")
    rows = db.query(DocumentVersion).filter(DocumentVersion.document_id == doc_id).order_by(DocumentVersion.version.desc()).all()
    return {
        "items": [
            {"id": v.id, "version": v.version, "fileName": v.file_name, "sizeKb": v.size_kb, "sha256": v.sha256,
             "note": v.note, "replacedAt": v.replaced_at, "replacedBy": v.replaced_by, "hasFile": bool(v.storage_key)}
            for v in rows
        ]
    }


@router.post("/{doc_id}/replace")
async def replace_evidence(
    doc_id: str,
    file: UploadFile = File(...),
    note: str = Form(""),
    user: User = Depends(require_roles("coordinator", "hod")),
    db: Session = Depends(get_db),
):
    doc = db.get(Document, doc_id)
    if not doc or doc.deleted_at:
        raise HTTPException(status_code=404, detail="Evidence record not found.")
    if user.role == "hod" and doc.department_id != user.department_id:
        raise HTTPException(status_code=403, detail="Department Heads can replace only their own department's documents.")
    settings = get_settings()
    data = await file.read(settings.max_upload_mb * 1024 * 1024 + 1)
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"File is larger than the {settings.max_upload_mb} MB upload limit.")
    file_type, err = sniff_type(file.filename or "file", data)
    if err or not file_type:
        raise HTTPException(status_code=422, detail=err or "Unsupported file format.")
    await scan_upload(data, db=db, user=user, filename=file.filename or "file", department_id=doc.department_id)
    storage_key = save_bytes(doc.id, file.filename or "file", data)
    doc.version += 1
    doc.file_name = safe_name(file.filename or "file")
    doc.storage_key = storage_key
    doc.sha256 = sha256_hex(data)
    doc.file_type = file_type
    doc.mime = file.content_type or ""
    doc.size_kb = max(1, round(len(data) / 1024))
    doc.status = "processing"
    doc.processing_status = "queued"
    doc.processing_error = None
    doc.quality_status = "pending"
    doc.quality_issues = []
    doc.review_flag = None
    doc.reviewer = None
    doc.is_demo_seed = False
    doc.confidence = 0
    doc.confidence_kind = "rule_match_score"
    doc.excerpt = ""
    doc.pages = 1
    doc.extracted_text = ""
    doc.extracted_meta = {}
    doc.ocr_meta = {}
    doc.classification = {}
    doc.extraction_note = "Reprocessing replacement version"
    db.add(DocumentVersion(
        id=f"dv-{uuid.uuid4().hex[:10]}", document_id=doc.id, version=doc.version, file_name=doc.file_name,
        storage_key=storage_key, sha256=doc.sha256, size_kb=doc.size_kb, note=note or "Replacement upload",
        replaced_at=datetime.now().astimezone().isoformat(timespec="seconds"), replaced_by=user.name, replaced_by_id=user.id,
    ))
    log_audit(db, user, "Evidence replaced", "Evidence", doc.file_name,
              f"Replacement uploaded as version {doc.version}. Previous version retained in replacement history. {note}".strip(), doc.department_id)
    enqueue(db, "process_document", {"doc_id": doc.id})
    db.commit()
    start_processing()
    return {"ok": True, "doc": doc_out(doc), "state": state_snapshot(db, user)}


@router.post("/{doc_id}/quality/reprocess")
def reprocess_quality(doc_id: str, user: User = Depends(require_roles("coordinator", "hod")), db: Session = Depends(get_db)):
    """Request reprocessing of extraction and quality checks for the stored file."""
    doc = db.get(Document, doc_id)
    if not doc or doc.deleted_at:
        raise HTTPException(status_code=404, detail="Evidence record not found.")
    if user.role == "hod" and doc.department_id != user.department_id:
        raise HTTPException(status_code=403, detail="Department Heads can reprocess only their own department's documents.")
    if doc.is_demo_seed or not doc.storage_key:
        raise HTTPException(status_code=409, detail="No stored file is available for this demonstration seed record.")
    doc.status = "processing"
    doc.processing_status = "queued"
    doc.processing_error = None
    enqueue(db, "process_document", {"doc_id": doc.id})
    log_audit(db, user, "Reprocessing requested", "Evidence", doc.file_name, "Extraction and quality checks re-queued by reviewer request.", doc.department_id)
    db.commit()
    start_processing()
    return {"ok": True, "doc": doc_out(doc), "state": state_snapshot(db, user)}
