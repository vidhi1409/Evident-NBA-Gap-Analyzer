"""Explainability, traceability, reliability, early warning, planner and audit-pack APIs."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import models
from ..database import get_db
from ..security import allowed_department_ids, get_current_user, require_roles
from ..services import insights as svc

router = APIRouter(prefix="/api", tags=["insights"])


@router.get("/scoring/explain")
def scoring_explain(criterionId: str = "", programmeId: str = "", departmentId: str = "", lang: str = "en",
                    db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    dept = departmentId if departmentId and departmentId.lower() != "all" else None
    allowed = allowed_department_ids(user)
    if allowed is not None and dept is None:
        if not user.department_id:
            raise HTTPException(status_code=403, detail="A department must be assigned before viewing scores.")
        dept = user.department_id
    if dept:
        if allowed is not None and dept not in allowed:
            raise HTTPException(status_code=403, detail="This department is outside your access scope.")
        if dept != "INST" and db.get(models.Department, dept) is None:
            raise HTTPException(status_code=404, detail="Selected department does not exist.")
    result = svc.score_explanation(db, user, criterion_id=criterionId or None,
                                   programme_id=programmeId or None, lang=lang, department_id=dept)
    if result.get("error"):
        raise HTTPException(status_code=404, detail=result["error"])
    return result


@router.get("/scoring/traceability")
def scoring_traceability(criterionId: str = "", programmeId: str = "",
                         db: Session = Depends(get_db), user: models.User = Depends(require_roles("coordinator", "hod", "admin"))):
    result = svc.traceability(db, user, criterion_id=criterionId or None, programme_id=programmeId or None)
    if result.get("error"):
        raise HTTPException(status_code=404, detail=result["error"])
    return result


@router.get("/evidence/{doc_id}/reliability")
def evidence_reliability(doc_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    doc = db.get(models.Document, doc_id)
    if not doc or doc.deleted_at:
        raise HTTPException(status_code=404, detail="Evidence record not found.")
    allowed = allowed_department_ids(user)
    if allowed is not None and doc.department_id not in allowed:
        raise HTTPException(status_code=403, detail="This record belongs to another department.")
    return svc.reliability_profile(db, user, doc)


@router.get("/early-warnings")
def early_warnings(db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    return svc.early_warnings(db, user)


@router.get("/planner")
def action_planner(lang: str = "en", db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    return svc.planner(db, user, lang)


class EffortIn(BaseModel):
    recommendationId: str
    level: str | None = None
    note: str = ""


@router.post("/planner/effort")
def planner_effort(payload: EffortIn, db: Session = Depends(get_db),
                   user: models.User = Depends(require_roles("coordinator", "admin"))):
    try:
        return svc.set_planner_effort(db, user, payload.recommendationId, payload.level, payload.note)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


class AuditPackIn(BaseModel):
    programmeId: str | None = None
    departmentId: str | None = None
    cycleLabel: str | None = None
    frameworkId: str | None = None
    lang: str = "en"
    includeEvidence: bool = True
    includeAudit: bool = True
    includeSar: bool = True


@router.post("/reports/audit-pack")
def audit_pack(payload: AuditPackIn, db: Session = Depends(get_db),
               user: models.User = Depends(require_roles("coordinator", "admin"))):
    try:
        data, filename, manifest = svc.audit_pack(
            db, user, programme_id=payload.programmeId or None, department_id=payload.departmentId or None,
            cycle_label=payload.cycleLabel, framework_id=payload.frameworkId,
            include_evidence=payload.includeEvidence, include_audit=payload.includeAudit, include_sar=payload.includeSar,
            lang=(payload.lang or "en").lower(),
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    from urllib.parse import quote
    return Response(
        content=data, media_type="application/zip",
        headers={
            "Content-Disposition": f"attachment; filename=\"{filename}\"; filename*=UTF-8''{quote(filename)}",
            "X-Evident-Pack-Files": str(len(manifest.get("files", []))),
            "X-Evident-Pack-Label": "internal-accreditation-preparation-export",
        },
    )
