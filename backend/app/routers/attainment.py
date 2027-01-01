"""CO-PO-PSO attainment validation API."""
from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from .. import models, schemas
from ..config import get_settings
from ..database import get_db
from ..security import get_current_user, require_roles
from ..services import attainment as svc
from ..services.documents import remove_stored_file, save_bytes, storage_path
from ..services.malware import scan_upload

router = APIRouter(prefix="/api/attainment", tags=["attainment"])


def _can_access(user: models.User, department_id: str | None) -> bool:
    if user.role in ("admin", "coordinator"):
        return True
    return bool(department_id and department_id == user.department_id)


def _scoped_query(db: Session, user: models.User):
    q = db.query(models.AttainmentDataset)
    if user.role in ("admin", "coordinator", "reviewer"):
        return q
    if user.department_id:
        return q.filter(models.AttainmentDataset.department_id == user.department_id)
    return q.filter(models.AttainmentDataset.id == "__none__")


def _get_visible(db: Session, user: models.User, dataset_id: str) -> models.AttainmentDataset:
    ds = db.get(models.AttainmentDataset, dataset_id)
    if ds is None or not _can_access(user, ds.department_id):
        raise HTTPException(status_code=404, detail="Attainment dataset not found.")
    return ds


@router.get("/overview")
def attainment_overview(db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    rows = _scoped_query(db, user).order_by(models.AttainmentDataset.updated_at.desc()).all()
    datasets = [svc._dataset_out(db, d) for d in rows]
    departments = [{"id": d.id, "name": d.name, "code": d.id} for d in db.query(models.Department).order_by(models.Department.id).all()]
    # Courses come from the recorded attainment datasets (there is no separate course master table).
    course_map: dict[str, dict] = {}
    for d in rows:
        key = f"{d.department_id}:{d.course_code}"
        if d.course_code and key not in course_map:
            course_map[key] = {"id": d.course_code, "code": d.course_code, "name": d.course_name, "departmentId": d.department_id}
    courses = sorted(course_map.values(), key=lambda c: (c["departmentId"], c["code"]))
    frameworks = [{"id": f.id, "label": f.label} for f in db.query(models.FrameworkVersion).order_by(models.FrameworkVersion.created_at.desc()).all()]
    return {
        "datasets": datasets,
        "departments": departments,
        "courses": courses,
        "frameworks": frameworks,
        "methods": [
            {"name": svc.DEFAULT_METHOD_NAME, "internalWeight": 0.30, "endSemWeight": 0.70, "indirectWeight": 0.0,
             "note": "Synthetic demonstration methodology. Replace with the institution-approved method."},
        ],
        "totals": {
            "datasets": len(datasets),
            "outcomes": sum(d["outcomeCounts"]["co"] for d in datasets),
            "findings": sum(len(d["findings"]) for d in datasets),
            "highSeverity": sum(1 for d in datasets for f in d["findings"] if f["severity"] in ("high", "critical")),
            "needsCorrection": sum(1 for d in datasets if d["status"] == "needs_correction"),
            "consistent": sum(1 for d in datasets if d["status"] == "consistent"),
        },
    }


@router.get("/datasets/{dataset_id}")
def attainment_detail(dataset_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    ds = _get_visible(db, user, dataset_id)
    return svc._dataset_out(db, ds)


@router.post("/import")
async def attainment_import(
    file: UploadFile = File(...),
    department_id: str = Form("CSE"),
    programme_id: str = Form("ALL"),
    course_code: str = Form(""),
    course_name: str = Form(""),
    semester: str = Form(""),
    academic_year: str = Form("2025-26"),
    method_name: str = Form("Weighted 30% internal + 70% end-semester"),
    internal_weight: float = Form(0.30),
    end_sem_weight: float = Form(0.70),
    indirect_weight: float = Form(0.0),
    target: float = Form(65.0),
    rounding: str = Form("nearest_integer"),
    evidence_doc_id: str = Form(""),
    notes: str = Form(""),
    db: Session = Depends(get_db),
    user: models.User = Depends(require_roles("admin", "coordinator", "hod", "faculty")),
):
    if not _can_access(user, department_id):
        raise HTTPException(status_code=403, detail="You can only import attainment data for your own department.")
    if db.get(models.Department, department_id) is None:
        raise HTTPException(status_code=422, detail="Select a valid department.")
    filename = file.filename or "attainment.xlsx"
    max_upload_mb = get_settings().max_upload_mb
    max_bytes = max_upload_mb * 1024 * 1024
    data = await file.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise HTTPException(status_code=413, detail=f"File is larger than the {max_upload_mb} MB upload limit.")
    await scan_upload(data, db=db, user=user, filename=filename, record_type="Attainment", department_id=department_id)
    try:
        parsed = svc.parse_workbook(filename, data)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    meta = parsed["meta"]
    stored_path = save_bytes(models.new_id("attainment-source"), filename, data)
    try:
        out = svc.create_dataset(
            db, user, department_id=department_id, programme_id=programme_id or "ALL",
            course_code=course_code or meta.get("courseCode", ""), course_name=course_name or meta.get("courseName", ""),
            semester=semester or meta.get("semester", ""), academic_year=academic_year or meta.get("academicYear", "2025-26"),
            method_name=method_name or meta.get("methodName", svc.DEFAULT_METHOD_NAME),
            internal_weight=meta.get("internalWeight", internal_weight) if internal_weight == 0.30 else internal_weight,
            end_sem_weight=meta.get("endSemWeight", end_sem_weight) if end_sem_weight == 0.70 else end_sem_weight,
            indirect_weight=meta.get("indirectWeight", indirect_weight) if indirect_weight == 0.0 else indirect_weight,
            target=target, rounding=rounding, records=parsed["records"], mappings=parsed["mappings"],
            source_file_name=filename, source_file_path=stored_path, evidence_doc_id=evidence_doc_id or None,
            notes=notes, parse_issues=meta.get("issues") or [],
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        remove_stored_file(stored_path)
        if isinstance(exc, ValueError):
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        raise
    return out


@router.post("/datasets/{dataset_id}/recalculate")
def attainment_recalculate(dataset_id: str, db: Session = Depends(get_db),
                           user: models.User = Depends(require_roles("admin", "coordinator", "hod", "faculty"))):
    ds = _get_visible(db, user, dataset_id)
    if not _can_access(user, ds.department_id):
        raise HTTPException(status_code=403, detail="You cannot modify another department's attainment dataset.")
    out = svc.recalculate_dataset(db, ds, actor=user)
    db.commit()
    return out


@router.patch("/datasets/{dataset_id}/records/{record_id}")
def attainment_update_record(payload: schemas.AttainmentRecordUpdateIn, dataset_id: str, record_id: str,
                             db: Session = Depends(get_db),
                             user: models.User = Depends(require_roles("admin", "coordinator", "hod", "faculty"))):
    ds = _get_visible(db, user, dataset_id)
    if not _can_access(user, ds.department_id):
        raise HTTPException(status_code=403, detail="You cannot modify another department's attainment dataset.")
    rec = db.get(models.AttainmentRecord, record_id)
    if rec is None or rec.dataset_id != ds.id:
        raise HTTPException(status_code=404, detail="Attainment record not found.")
    if rec.kind != "CO":
        raise HTTPException(status_code=422, detail="Aggregated PO/PSO records are recalculated automatically from CO values and mappings.")
    fields = payload.model_dump(exclude_unset=True)
    if not fields:
        raise HTTPException(status_code=422, detail="No changes were provided.")
    changed = []
    for key, value in fields.items():
        if key in ("internalScore", "endSemScore", "indirectScore", "reportedScore", "target"):
            num, err = svc.parse_number(value)
            if err:
                raise HTTPException(status_code=422, detail=f"{key}: {err}")
            if num is not None and (num < 0 or num > 100):
                raise HTTPException(status_code=422, detail=f"{key} must be between 0 and 100.")
            attr = {"internalScore": "internal_score", "endSemScore": "end_sem_score", "indirectScore": "indirect_score",
                    "reportedScore": "reported_score", "target": "target"}[key]
            old = getattr(rec, attr)
            if old != num:
                setattr(rec, attr, num)
                changed.append(f"{attr}: {old} → {num}")
        elif key == "note":
            rec.note = str(value or "")[:800]
            changed.append("note updated")
        elif key == "name":
            rec.name = str(value or "")[:300]
            changed.append("statement updated")
    if not changed:
        raise HTTPException(status_code=422, detail="The submitted values are unchanged.")
    rec.note = ((rec.note + " | ") if rec.note else "") + "Corrected by " + user.name + " (" + ", ".join(changed) + ")."
    db.flush()
    ds.updated_by = user.name
    out = svc.recalculate_dataset(db, ds, actor=user)
    db.commit()
    return out


@router.post("/datasets/{dataset_id}/mappings")
def attainment_set_mapping(payload: schemas.AttainmentMappingIn, dataset_id: str,
                           db: Session = Depends(get_db),
                           user: models.User = Depends(require_roles("admin", "coordinator", "hod", "faculty"))):
    ds = _get_visible(db, user, dataset_id)
    if not _can_access(user, ds.department_id):
        raise HTTPException(status_code=403, detail="You cannot modify another department's attainment dataset.")
    co = svc._code(payload.coCode)
    oc = svc._code(payload.outcomeCode)
    if not co.startswith("CO") or not (oc.startswith("PO") or oc.startswith("PSO")):
        raise HTTPException(status_code=422, detail="Mapping must link a CO code to a PO or PSO code.")
    if payload.strength not in (0, 1, 2, 3):
        raise HTTPException(status_code=422, detail="Strength must be 1, 2, 3 (or 0 to remove the mapping).")
    co_rec = db.query(models.AttainmentRecord).filter(
        models.AttainmentRecord.dataset_id == ds.id, models.AttainmentRecord.code == co,
        models.AttainmentRecord.kind == "CO").first()
    if co_rec is None:
        raise HTTPException(status_code=422, detail=f"{co} is not a CO in this dataset.")
    row = db.query(models.AttainmentMapping).filter(
        models.AttainmentMapping.dataset_id == ds.id, models.AttainmentMapping.co_code == co,
        models.AttainmentMapping.outcome_code == oc).first()
    if payload.strength == 0:
        if row is not None:
            db.delete(row)
    elif row is None:
        db.add(models.AttainmentMapping(dataset_id=ds.id, co_code=co, outcome_code=oc, outcome_kind=svc._kind_of(oc),
                                        strength=payload.strength, source_ref=f"Manual edit ({user.name})"))
    else:
        row.strength = payload.strength
        row.source_ref = f"Manual edit ({user.name})"
    db.flush()
    ds.updated_by = user.name
    out = svc.recalculate_dataset(db, ds, actor=user)
    db.commit()
    return out


@router.post("/datasets/{dataset_id}/apply-scoring")
def attainment_apply_scoring(dataset_id: str, db: Session = Depends(get_db),
                             user: models.User = Depends(require_roles("admin", "coordinator"))):
    ds = _get_visible(db, user, dataset_id)
    if ds.status == "needs_correction":
        raise HTTPException(status_code=409, detail="Correct high-severity attainment findings before applying values to scoring.")
    try:
        out = svc.apply_dataset_to_scoring(db, ds, user)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    db.commit()
    return out


@router.get("/datasets/{dataset_id}/download")
def attainment_download(dataset_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    ds = _get_visible(db, user, dataset_id)
    if not ds.source_file_path:
        raise HTTPException(status_code=404, detail="No stored source workbook exists for this dataset (manual entry).")
    from fastapi.responses import FileResponse
    path = storage_path(ds.source_file_path)
    if path is None:
        raise HTTPException(status_code=404, detail="Stored source workbook is missing.")
    return FileResponse(path, filename=ds.source_file_name or path.name)
