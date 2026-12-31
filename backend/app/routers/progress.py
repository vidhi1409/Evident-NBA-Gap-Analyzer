"""Rolling progress snapshot and milestone comparison API."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import models
from ..database import get_db
from ..security import get_current_user, require_roles
from ..services import progress as svc

router = APIRouter(prefix="/api", tags=["progress"])


class SnapshotIn(BaseModel):
    type: str = "manual"
    label: str | None = None
    note: str | None = None
    programmeId: str | None = None
    departmentId: str | None = None


@router.get("/snapshots")
def snapshots(db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    return {"snapshots": svc.list_snapshots(db, user)}


@router.post("/snapshots")
def create_snapshot(payload: SnapshotIn, db: Session = Depends(get_db),
                    user: models.User = Depends(require_roles("admin", "coordinator"))):
    try:
        snap = svc.create_snapshot(db, user, snapshot_type=payload.type, label=payload.label, note=payload.note,
                                   programme_id=payload.programmeId, department_id=payload.departmentId)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    db.commit()
    return {"ok": True, "snapshot": snap, "snapshots": svc.list_snapshots(db, user)}


@router.get("/snapshots/compare")
def compare_snapshots(from_id: str = Query(alias="from"), to_id: str = Query(default="live", alias="to"),
                      db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    try:
        return svc.compare_snapshots(db, user, from_id, to_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
