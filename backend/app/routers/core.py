"""Authentication, workspace state, existing workflow actions and administration endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    AuditEvent, BaseMark, ClassificationFeedback, ConflictGroup, CoverageCell, Department, Document, DocumentVersion,
    FrameworkVersion, Gap, Milestone, Notification, Program, SarDraft, Setting, SharedCoverage, Snapshot, User,
    new_id, now_iso,
)
from ..schemas import (
    AssignGapIn, ConflictResolveIn, DemoLoginIn, DocMetadataPatch, DocReviewIn, LanguageIn, LoginIn, NotificationReadIn,
    ReportLogIn, SarDraftIn, SettingsPatchIn, StatusIn, UserCreateIn, UserRoleIn, UserStatusIn, DepartmentIn, ProgramIn,
)
from ..security import create_access_token, get_current_user, hash_password, require_roles, verify_password
from ..serializers import state_snapshot, user_out
from ..services import get_setting, log_audit, login_failed, login_succeeded, login_throttled, notify, set_setting
from ..services.documents import enqueue, run_all_jobs
from ..services.engine import compute_scores, generate_reminders, resolve_gap_record

router = APIRouter(prefix="/api", tags=["workspace"])


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------

@router.post("/auth/login")
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    key = f"{request.client.host if request.client else 'unknown'}:{body.email.lower()}"
    if login_throttled(key):
        raise HTTPException(status_code=429, detail="Too many sign-in attempts. Wait a few minutes and try again.")
    user = db.query(User).filter(User.email == body.email.strip().lower()).first()
    if not user or not verify_password(body.password, user.password_hash):
        login_failed(key)
        raise HTTPException(status_code=401, detail="Incorrect email or password.")
    if user.status != "active":
        raise HTTPException(status_code=403, detail="This account is deactivated. Contact the administrator.")
    login_succeeded(key)
    user.last_active = now_iso()
    db.commit()
    return {"token": create_access_token(user.id), "user": user_out(user), "state": state_snapshot(db, user)}


@router.post("/auth/demo-login")
def demo_login(body: DemoLoginIn, db: Session = Depends(get_db)):
    """Approved profile switcher. Uses the shared demo password and can be disabled by configuration."""
    demo_enabled = get_setting(db, "demoAccounts", True)
    if not demo_enabled:
        raise HTTPException(status_code=403, detail="Profile quick-switch is disabled on this server. Sign in with your password.")
    user = db.get(User, body.userId)
    if not user or user.status != "active":
        raise HTTPException(status_code=404, detail="Demonstration account not found or inactive.")
    if not verify_password("evident2026", user.password_hash):
        raise HTTPException(status_code=403, detail="Quick-switch works only for demonstration accounts that keep the default password.")
    user.last_active = now_iso()
    db.commit()
    return {"token": create_access_token(user.id), "user": user_out(user), "state": state_snapshot(db, user)}


@router.get("/auth/me")
def me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {"user": user_out(user), "state": state_snapshot(db, user)}


@router.post("/auth/logout")
def logout(user: User = Depends(get_current_user)):
    return {"ok": True}


@router.post("/auth/language")
def set_language(body: LanguageIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if body.language not in ("en", "hi", "mr"):
        raise HTTPException(status_code=422, detail="Language must be en, hi or mr.")
    user.language = body.language
    db.commit()
    return {"ok": True, "language": body.language}


# ---------------------------------------------------------------------------
# State & preferences
# ---------------------------------------------------------------------------

@router.get("/state")
def get_state(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return state_snapshot(db, user)


ALLOWED_SETTING_KEYS = {
    "compactTables", "deadline", "lowConfidenceThreshold", "ocrEnabled", "notifyOnGap", "preserveSnapshots",
    "reminderScheduleMinutes", "reminderLeadDays", "emailReminders", "backupRetentionDays", "backupIntervalHours",
    "backupAutoEnabled", "erpReadOnly",
}


@router.patch("/settings")
def patch_settings(body: SettingsPatchIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    changed = []
    for key, value in body.patch.items():
        if key not in ALLOWED_SETTING_KEYS:
            continue
        set_setting(db, key, value)
        changed.append(key)
    if changed:
        log_audit(db, user, "Settings updated", "Settings", "Application settings", f"Updated: {', '.join(changed)}.")
        db.commit()
    return {"ok": True, "changed": changed, "state": state_snapshot(db, user)}


@router.patch("/context")
def patch_context(body: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if "academicYear" in body and isinstance(body["academicYear"], str):
        set_setting(db, "selectedAcademicYear", body["academicYear"])
    if "programId" in body and isinstance(body["programId"], str):
        set_setting(db, "selectedProgramId", body["programId"])
    db.commit()
    return {"ok": True}


@router.post("/notifications/{notification_id}/read")
def read_notification(notification_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    n = db.get(Notification, notification_id)
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found.")
    if n.read_at is None:
        n.read_at = now_iso()
        db.commit()
    return {"ok": True}


@router.post("/notifications/read-all")
def read_all_notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Notification).filter(Notification.read_at.is_(None))
    if user.role in ("hod", "faculty"):
        rows = rows.filter((Notification.department_id == user.department_id) | (Notification.department_id.is_(None)))
    now = now_iso()
    for n in rows.all():
        n.read_at = now
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------------------
# Evidence review workflow
# ---------------------------------------------------------------------------

def _doc_or_404(db: Session, doc_id: str) -> Document:
    doc = db.get(Document, doc_id)
    if not doc or doc.deleted_at:
        raise HTTPException(status_code=404, detail="Evidence record not found.")
    return doc


def _check_dept(user: User, department_id: str | None):
    if user.role in ("hod", "faculty") and department_id != user.department_id:
        raise HTTPException(status_code=403, detail="This record belongs to another department.")


@router.post("/evidence/{doc_id}/review")
def review_evidence(doc_id: str, body: DocReviewIn, user: User = Depends(require_roles("coordinator")), db: Session = Depends(get_db)):
    doc = _doc_or_404(db, doc_id)
    if doc.status != "review":
        raise HTTPException(status_code=409, detail=f"Only documents in review can be reviewed (current status: {doc.status}).")
    actor = user
    decision = body.decision
    if decision == "accept":
        threshold = float(get_setting(db, "lowConfidenceThreshold", 70) or 70)
        if doc.confidence < threshold:
            raise HTTPException(status_code=422, detail="Match score is below the review threshold. Use Correct to set the criterion manually.")
        doc.status = "verified"
        doc.reviewer = actor.name
        doc.flagged = None
        doc.review_flag = None
        if not doc.sub_code:
            import re as _re
            m = _re.search(r"\bC\d+\.\d+\b", doc.sub_item or "")
            doc.sub_code = m.group(0).upper() if m else ""
        log_audit(db, actor, "Document verified", "Evidence", doc.file_name,
                  f"Classification accepted at {int(doc.confidence)}% ({(doc.classification or {}).get('method', 'classifier')}) for {doc.criterion_id}: {doc.sub_item}. Counted as verified evidence.", doc.department_id)
    elif decision == "correct":
        crit = (body.criterionId or doc.criterion_id or "").strip()
        if not crit:
            raise HTTPException(status_code=422, detail="Choose a criterion.")
        sub = (body.subItem or doc.sub_item).strip()
        old_crit, old_sub = doc.criterion_id, doc.sub_item
        changed = crit != old_crit or sub != old_sub
        doc.criterion_id = crit
        doc.sub_item = sub
        import re as _re
        m = _re.search(r"\bC\d+\.\d+\b", sub)
        doc.sub_code = m.group(0).upper() if m else ""
        doc.status = "verified"
        doc.reviewer = actor.name
        doc.flagged = None
        doc.review_flag = None
        if changed:
            # Human correction is stored as governed feedback for later model review (never auto-retrained).
            db.add(ClassificationFeedback(
                id=f"cf-{__import__('uuid').uuid4().hex[:10]}", document_id=doc.id,
                predicted_criterion=old_crit, predicted_sub=old_sub,
                predicted_category=str((doc.classification or {}).get("predicted_category") or ""),
                corrected_criterion=crit, corrected_sub=sub,
                corrected_category=doc.category or "", reviewer_id=actor.id, reviewer_name=actor.name,
                note=(body.note or "")[:1000], created_at=now_iso(),
            ))
        log_audit(db, actor, "Classification corrected" if changed else "Document verified", "Evidence", doc.file_name,
                  (f"Human reviewer changed classification from {old_crit} to {crit} ({sub}). {body.note or ''}" if changed
                   else f"Manual confirmation. {body.note or ''}"), doc.department_id)
    elif decision == "request_info":
        doc.review_flag = "info_requested"
        log_audit(db, actor, "Additional information requested", "Evidence", doc.file_name,
                  body.note or "Reviewer requested clarification from the uploading department. Document remains in the review queue.", doc.department_id)
    elif decision == "escalate":
        doc.review_flag = "escalated"
        log_audit(db, actor, "Marked for further review", "Evidence", doc.file_name,
                  body.note or "Reviewer escalated the document for a second opinion. It remains unverified.", doc.department_id)
    elif decision == "reject":
        doc.status = "rejected"
        doc.review_flag = None
        doc.reviewer = actor.name
        log_audit(db, actor, "Classification rejected", "Evidence", doc.file_name,
                  body.note or "Reviewer rejected the suggested classification. Document is not counted as evidence.", doc.department_id)
    else:
        raise HTTPException(status_code=422, detail="Unknown review decision.")
    db.commit()
    try:
        generate_reminders(db)
    except Exception:
        db.rollback()
    compute_scores(db, persist=True, created_by=actor.name)
    db.commit()
    return {"ok": True, "doc": _doc_out(db, doc_id), "state": state_snapshot(db, user)}


def _doc_out(db: Session, doc_id: str):
    from ..serializers import doc_out
    return doc_out(_doc_or_404(db, doc_id))


@router.patch("/evidence/{doc_id}")
def patch_evidence(doc_id: str, body: DocMetadataPatch, user: User = Depends(require_roles("coordinator")), db: Session = Depends(get_db)):
    doc = _doc_or_404(db, doc_id)
    patch = {k: v for k, v in body.patch.items() if v is not None}
    allowed = {"title", "departmentId", "criterionId", "subItem", "academicYear", "semester", "category", "evidenceDate", "description", "supportsGapId"}
    changed = []
    for key, value in patch.items():
        if key not in allowed:
            continue
        attr = {"title": "title", "departmentId": "department_id", "criterionId": "criterion_id", "subItem": "sub_item",
                "academicYear": "academic_year", "semester": "semester", "category": "category", "evidenceDate": "evidence_date",
                "description": "description", "supportsGapId": "supports_gap_id"}[key]
        if getattr(doc, attr) != value:
            setattr(doc, attr, value)
            changed.append(key)
    if not changed:
        return {"ok": True, "changed": [], "state": state_snapshot(db, user)}
    log_audit(db, user, "Metadata edited", "Evidence", doc.title,
              body.note or f"Updated {', '.join(changed)}. Previous values remain in the audit trail.", doc.department_id)
    db.commit()
    return {"ok": True, "changed": changed, "state": state_snapshot(db, user)}


@router.post("/evidence/{doc_id}/archive")
def archive_evidence(doc_id: str, user: User = Depends(require_roles("coordinator")), db: Session = Depends(get_db)):
    doc = _doc_or_404(db, doc_id)
    doc.status = "archived"
    log_audit(db, user, "Evidence archived", "Evidence", doc.file_name,
              "Record moved to archive. Historical versions and audit trail preserved; not counted in current readiness.", doc.department_id)
    db.commit()
    compute_scores(db, persist=True, created_by=user.name)
    db.commit()
    return {"ok": True, "state": state_snapshot(db, user)}


@router.post("/evidence/{doc_id}/restore")
def restore_evidence(doc_id: str, user: User = Depends(require_roles("coordinator")), db: Session = Depends(get_db)):
    doc = _doc_or_404(db, doc_id)
    doc.status = "review"
    doc.review_flag = None
    log_audit(db, user, "Evidence restored", "Evidence", doc.file_name,
              "Archived record restored to the review queue. It requires review before it counts as verified.", doc.department_id)
    db.commit()
    return {"ok": True, "state": state_snapshot(db, user)}


@router.delete("/evidence/{doc_id}")
def remove_evidence(doc_id: str, user: User = Depends(require_roles("coordinator", "admin")), db: Session = Depends(get_db)):
    doc = _doc_or_404(db, doc_id)
    doc.deleted_at = now_iso()
    doc.status = "archived"
    log_audit(db, user, "Evidence removed", "Evidence", doc.file_name,
              "Authorized removal after confirmation. Audit record retained; file retained in protected storage for traceability.", doc.department_id)
    db.commit()
    compute_scores(db, persist=True, created_by=user.name)
    db.commit()
    return {"ok": True, "state": state_snapshot(db, user)}


@router.post("/evidence/{doc_id}/retry")
def retry_evidence(doc_id: str, user: User = Depends(require_roles("coordinator", "hod")), db: Session = Depends(get_db)):
    doc = _doc_or_404(db, doc_id)
    _check_dept(user, doc.department_id)
    if doc.is_demo_seed or not doc.storage_key:
        raise HTTPException(status_code=409, detail="Demonstration seed records have no stored file to reprocess. Upload a real file to use the processing pipeline.")
    doc.status = "processing"
    doc.processing_status = "queued"
    doc.processing_error = None
    doc.review_flag = None
    enqueue(db, "process_document", {"doc_id": doc.id})
    log_audit(db, user, "Reprocessing requested", "Evidence", doc.file_name, f"Processing pipeline re-queued for {doc.file_name}.", doc.department_id)
    db.commit()
    run_all_jobs(db)
    db.refresh(doc)
    return {"ok": True, "doc": _doc_out(db, doc_id), "state": state_snapshot(db, user)}


# ---------------------------------------------------------------------------
# Gaps & conflicts
# ---------------------------------------------------------------------------

@router.post("/gaps/{gap_id}/assign")
def assign_gap(gap_id: str, body: AssignGapIn, user: User = Depends(require_roles("coordinator")), db: Session = Depends(get_db)):
    gap = db.get(Gap, gap_id)
    if not gap:
        raise HTTPException(status_code=404, detail="Gap not found.")
    if gap.status == "resolved":
        raise HTTPException(status_code=409, detail="Resolved gaps cannot be reassigned.")
    if not (body.assignee or "").strip():
        raise HTTPException(status_code=422, detail="Choose a responsible owner.")
    gap.status = "in_progress"
    gap.assigned_to = body.assignee.strip()
    gap.due_date = body.dueDate or gap.due_date
    history = list(gap.resolution_history or [])
    history.append({"at": now_iso(), "by": user.name, "note": f"Corrective action assigned to {gap.assigned_to}. Due {gap.due_date}."})
    gap.resolution_history = history
    log_audit(db, user, "Gap assigned", "Gap", f"{gap.id} · {gap.title}",
              f"Assigned to {gap.assigned_to}; due {gap.due_date}. Criterion {gap.criterion_id}, {gap.department_id}.", gap.department_id)
    if get_setting(db, "notifyOnGap", True):
        notify(db, f"Action assigned: {gap.title}", f"{gap.assigned_to} is responsible for {gap.id}. Target date {gap.due_date}.",
               "gap", f"/gaps?gap={gap.id}", None, gap.department_id)
    db.commit()
    try:
        generate_reminders(db)
    except Exception:
        db.rollback()
    return {"ok": True, "state": state_snapshot(db, user)}


@router.post("/gaps/{gap_id}/link")
def link_gap_doc(gap_id: str, body: dict, user: User = Depends(require_roles("coordinator")), db: Session = Depends(get_db)):
    gap = db.get(Gap, gap_id)
    doc = db.get(Document, str(body.get("docId") or ""))
    if not gap or not doc or doc.deleted_at:
        raise HTTPException(status_code=404, detail="Gap or document not found.")
    if doc.status != "verified":
        raise HTTPException(status_code=409, detail="Only verified evidence can be linked as replacement evidence.")
    if gap.status == "resolved":
        raise HTTPException(status_code=409, detail="This gap is already resolved.")
    doc.supports_gap_id = gap.id
    gap.linked_replacement_doc_id = doc.id
    if gap.status == "open":
        gap.status = "in_progress"
    history = list(gap.resolution_history or [])
    history.append({"at": now_iso(), "by": user.name, "note": f"Verified replacement evidence linked: {doc.file_name}."})
    gap.resolution_history = history
    log_audit(db, user, "Replacement evidence linked", "Gap", f"{gap.id} · {gap.title}",
              f"Linked verified document {doc.file_name} ({doc.id}) as replacement evidence.", gap.department_id)
    db.commit()
    return {"ok": True, "state": state_snapshot(db, user)}


@router.post("/gaps/{gap_id}/resolve")
def resolve_gap(gap_id: str, user: User = Depends(require_roles("coordinator")), db: Session = Depends(get_db)):
    gap = db.get(Gap, gap_id)
    if not gap:
        raise HTTPException(status_code=404, detail="Gap not found.")
    try:
        result = resolve_gap_record(db, gap, user)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    try:
        generate_reminders(db)
    except Exception:
        db.rollback()
    return {"ok": True, "scoring": result, "state": state_snapshot(db, user)}


@router.post("/conflicts/{group_id}/resolve")
def resolve_conflict(group_id: str, body: ConflictResolveIn, user: User = Depends(require_roles("coordinator")), db: Session = Depends(get_db)):
    group = db.get(ConflictGroup, group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Conflict group not found.")
    if group.status == "resolved":
        raise HTTPException(status_code=409, detail="This conflict is already resolved.")
    keep_id = body.keepDocId
    if keep_id not in (group.doc_ids or []):
        raise HTTPException(status_code=422, detail="Choose one of the documents in this conflict group.")
    keep = db.get(Document, keep_id)
    if not keep:
        raise HTTPException(status_code=404, detail="Document not found.")
    archived_ids = [i for i in group.doc_ids if i != keep_id]
    keep.status = "verified"
    keep.reviewer = user.name
    keep.flagged = None
    keep.review_flag = None
    for aid in archived_ids:
        d = db.get(Document, aid)
        if d:
            d.status = "archived"
            d.flagged = None
    group.status = "resolved"
    group.resolved_note = body.note or f"Retained {keep.file_name}. Other version archived with history preserved."
    if keep.supports_gap_id:
        gap = db.get(Gap, keep.supports_gap_id)
        if gap and gap.status != "resolved":
            if gap.status == "open":
                gap.status = "in_progress"
            gap.linked_replacement_doc_id = keep.id
            history = list(gap.resolution_history or [])
            history.append({"at": now_iso(), "by": user.name, "note": f"Conflict resolved: {keep.file_name} retained and verified; eligible replacement evidence linked."})
            gap.resolution_history = history
    archived_names = ", ".join((db.get(Document, i).file_name if db.get(Document, i) else i) for i in archived_ids)
    log_audit(db, user, "Conflict resolved", "Conflict", f"{group.id} · {group.title}",
              f"Retained {keep.file_name} as verified evidence. Archived: {archived_names}. History preserved, nothing deleted.", group.department_id)
    notify(db, f"Conflict resolved: {group.title}", f"{keep.file_name} is retained. The other version is archived and remains traceable in version history.",
           "evidence", f"/evidence?doc={keep.id}", None, group.department_id)
    db.commit()
    compute_scores(db, persist=True, created_by=user.name)
    db.commit()
    return {"ok": True, "state": state_snapshot(db, user)}


# ---------------------------------------------------------------------------
# Reports, SAR draft
# ---------------------------------------------------------------------------

@router.post("/reports/log")
def log_report(body: ReportLogIn, user: User = Depends(require_roles("coordinator", "admin")), db: Session = Depends(get_db)):
    log_audit(db, user, "Report generated", "Report", body.label, body.details)
    notify(db, "Readiness report generated", f"{body.label} was exported. It is an internal readiness assessment.", "report", "/reports")
    db.commit()
    return {"ok": True, "state": state_snapshot(db, user)}


@router.put("/sar/{criterion_id}")
def save_sar(criterion_id: str, body: SarDraftIn, user: User = Depends(require_roles("coordinator")), db: Session = Depends(get_db)):
    existing = db.get(SarDraft, criterion_id)
    if existing is None:
        db.add(SarDraft(criterion_id=criterion_id, text=body.text, updated_at=now_iso(), updated_by=user.name))
    else:
        existing.text = body.text
        existing.updated_at = now_iso()
        existing.updated_by = user.name
    words = len([w for w in body.text.split() if w.strip()])
    log_audit(db, user, "SAR draft saved", "SAR draft", f"Criterion {criterion_id} narrative",
              f"Narrative draft saved ({words} words). Marked as requiring human review.")
    db.commit()
    return {"ok": True, "state": state_snapshot(db, user)}


# ---------------------------------------------------------------------------
# Admin: users, departments, programmes, reset
# ---------------------------------------------------------------------------

@router.post("/admin/users")
def add_user(body: UserCreateIn, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    name, email = body.name.strip(), body.email.strip().lower()
    if not name or not email:
        raise HTTPException(status_code=422, detail="Name and email are required.")
    if body.role not in ("coordinator", "hod", "admin", "faculty"):
        raise HTTPException(status_code=422, detail="Unknown role.")
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="A user with this email already exists.")
    initials = "".join(p[0].upper() for p in name.split()[:2])
    u = User(
        id=new_id("u"), name=name, email=email, password_hash=hash_password("evident2026"), role=body.role,
        title=body.title.strip() or {"hod": "Department Head", "admin": "Administrator", "coordinator": "Accreditation Coordinator", "faculty": "Faculty"}[body.role],
        department_id=body.departmentId if body.role in ("hod", "faculty") else None, status="active", last_active="",
        initials=initials, accent="#556B2F",
    )
    db.add(u)
    log_audit(db, user, "Account created", "User", name, f"Role {u.role}. Default demonstration password applies; change it on first use.", u.department_id)
    db.commit()
    return {"ok": True, "state": state_snapshot(db, user)}


@router.post("/admin/users/{user_id}/toggle")
def toggle_user(user_id: str, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")
    if target.id == user.id:
        raise HTTPException(status_code=409, detail="You cannot deactivate your own account.")
    target.status = "inactive" if target.status == "active" else "active"
    log_audit(db, user, "Account activated" if target.status == "active" else "Account deactivated", "User", target.name,
              f"Account {target.email} set to {target.status}.", target.department_id)
    db.commit()
    return {"ok": True, "state": state_snapshot(db, user)}


@router.post("/admin/users/{user_id}/role")
def update_role(user_id: str, body: UserRoleIn, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")
    if body.role not in ("coordinator", "hod", "admin", "faculty"):
        raise HTTPException(status_code=422, detail="Unknown role.")
    if target.role == body.role:
        return {"ok": True, "state": state_snapshot(db, user)}
    old = target.role
    target.role = body.role
    if body.role in ("hod", "faculty") and not target.department_id:
        first = db.query(Department).first()
        target.department_id = first.id if first else None
    log_audit(db, user, "Role changed", "User", target.name, f"Role changed from {old} to {body.role}.", target.department_id)
    db.commit()
    return {"ok": True, "state": state_snapshot(db, user)}


@router.post("/admin/departments")
def add_department(body: DepartmentIn, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    short, name = body.shortName.strip(), body.name.strip()
    if not name or not short:
        raise HTTPException(status_code=422, detail="Name and short name are required.")
    base_id = "".join(ch for ch in short.upper() if ch.isalnum())[:6] or f"D{db.query(Department).count() + 1}"
    if db.get(Department, base_id) or db.query(Department).filter(Department.name.ilike(name)).first():
        raise HTTPException(status_code=409, detail="A department with this code or name already exists.")
    d = Department(id=base_id, name=name, short_name=short, hod=body.hod.strip() or "To be assigned",
                   program_name=f"Diploma in {name}", intake=body.intake or 60, established=2026, accent="#556B2F")
    db.add(d)
    for crit in ("C1", "C2", "C3", "C4", "C5", "C6", "C7"):
        db.add(CoverageCell(department_id=base_id, criterion_id=crit, value=50))
    db.add(Program(id=f"{base_id.lower()}-dip", name=d.program_name, department_id=base_id, level="Diploma", ))
    log_audit(db, user, "Department created", "Department", name,
              f"New department {base_id} created with an illustrative baseline matrix of 50%. Configure evidence before relying on its readiness.", base_id)
    db.commit()
    return {"ok": True, "state": state_snapshot(db, user)}


@router.post("/admin/programs")
def add_program(body: ProgramIn, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    if not body.name.strip() or not body.departmentId:
        raise HTTPException(status_code=422, detail="Programme name and department are required.")
    if not db.get(Department, body.departmentId):
        raise HTTPException(status_code=404, detail="Department not found.")
    p = Program(id=new_id("prog"), name=body.name.strip(), department_id=body.departmentId, level=body.level or "Diploma")
    db.add(p)
    log_audit(db, user, "Program created", "Program", p.name, f"Program added under {p.department_id} ({p.level}).", p.department_id)
    db.commit()
    return {"ok": True, "state": state_snapshot(db, user)}


@router.post("/admin/reset")
def reset_demo(user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    """Reset the demonstration dataset. Admin only, explicit confirmation on the client. Real uploaded files are removed separately."""
    from ..seed import seed_database
    from ..services.documents import storage_root
    import shutil
    seed_database(db, force=True)
    root = storage_root()
    for child in root.iterdir():
        if child.is_dir():
            shutil.rmtree(child, ignore_errors=True)
        else:
            child.unlink(missing_ok=True)
    db2 = db
    actor = db2.get(User, user.id)
    log_audit(db2, actor, "Demonstration data reset", "System", "Demonstration dataset", "Seed dataset restored by administrator. Real uploaded documents and storage were cleared.", commit=True)
    return {"ok": True}
