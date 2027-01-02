"""Tasks, reminders, backup/recovery, ERP integration, support centre and score calculation endpoints."""
from __future__ import annotations

import json
import re
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import SessionLocal, get_db
from ..models import (
    AuditEvent, ClassificationFeedback, Department, Document, DocumentVersion, ErpConnection, ErpImport, ErpRecord, ErpSyncLog,
    FrameworkVersion, Gap, Program, QualitativeAssessment, Reminder, ScoreCalculation, ScoreInput, SupportMessage,
    SupportTicket, Task, TaskComment, TaskEvidence, User, now_iso,
)
from ..schemas import (
    BackupSettingsIn, ErpCommitIn, ErpConnectionIn, ErpSyncIn, FeedbackReviewIn, QualitativeAssessmentIn,
    ModelRollbackIn, ReminderPatchIn, ReminderPrefsIn, RestoreIn, RetrainIn, ScoreInputIn, SupportMessageIn, SupportTicketPatchIn,
    TaskCommentIn, TaskCreateIn, TaskEvidenceLinkIn, TaskReviewIn, TaskStatusIn, TaskUpdateIn,
)
from ..security import get_current_user, require_roles
from ..serializers import state_snapshot, task_out
from ..services import get_setting, log_audit, notify, set_setting
from ..services.documents import (
    enqueue, read_bytes, safe_name, save_bytes, sha256_hex, sniff_type, storage_path,
)
from ..services.engine import (
    ERP_ENTITIES, _tool, auto_map, backup_file, commit_import, compute_scores, create_backup, decrypt_secret, email_config_summary, email_configured,
    encrypt_secret, gap_can_resolve, generate_reminders, parse_import_file, preview_import, resolve_gap_record,
    restore_backup, send_reminder_email, verify_backup_record,
)
from ..services.erp_connector import (
    erp_sync_out, run_erp_sync, validate_erp_mapping, validate_erp_url,
)
from ..services.malware import scan_upload
from .evidence import start_processing

router = APIRouter(prefix="/api", tags=["operations"])


# ===========================================================================
# Tasks
# ===========================================================================

def _can_view_task(user: User, task: Task) -> bool:
    if user.role in ("coordinator", "admin"):
        return True
    if user.role == "faculty":
        return task.assignee_id == user.id
    if user.role == "hod":
        return task.department_id == user.department_id or task.assignee_id == user.id
    return False


def _can_edit_task(user: User, task: Task) -> bool:
    return user.role == "coordinator" or task.assignee_id == user.id


def task_detail(db: Session, task: Task) -> dict:
    out = task_out(task)
    out["comments"] = [
        {"id": c.id, "authorId": c.author_id, "authorName": c.author_name, "body": c.body, "createdAt": c.created_at}
        for c in db.query(TaskComment).filter(TaskComment.task_id == task.id).order_by(TaskComment.created_at).all()
    ]
    out["evidence"] = [
        {"id": e.id, "documentId": e.document_id, "fileName": e.file_name, "note": e.note, "addedBy": e.added_by, "createdAt": e.created_at}
        for e in db.query(TaskEvidence).filter(TaskEvidence.task_id == task.id).order_by(TaskEvidence.created_at.desc()).all()
    ]
    from ..models import AuditEvent
    out["activity"] = [
        {"at": a.at, "by": a.user_name, "action": a.action, "details": a.details}
        for a in db.query(AuditEvent).filter(AuditEvent.record_type == "Task", AuditEvent.record_label.like(f"{task.id}%")).order_by(AuditEvent.at.desc()).limit(30).all()
    ]
    gap = db.get(Gap, task.gap_id) if task.gap_id else None
    out["gap"] = {"id": gap.id, "title": gap.title, "status": gap.status, "criterionId": gap.criterion_id} if gap else None
    out["isOverdue"] = bool(task.due_date and task.status not in ("completed",) and task.due_date < date.today().isoformat())
    return out


def _refresh_task_overdue(task: Task) -> None:
    pass


def _task_or_404(db: Session, task_id: str) -> Task:
    t = db.get(Task, task_id)
    if not t:
        raise HTTPException(status_code=404, detail="Task not found.")
    return t


def _audit_task(db: Session, user: User, action: str, task: Task, details: str) -> None:
    log_audit(db, user, action, "Task", f"{task.id} · {task.title}", details, task.department_id)


@router.get("/tasks")
def list_tasks(
    status_filter: str = Query("", alias="status"), priority: str = "", departmentId: str = "", assigneeId: str = "",
    overdue: bool = False, gapId: str = "",
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    q = db.query(Task)
    if user.role == "faculty":
        q = q.filter(Task.assignee_id == user.id)
    elif user.role == "hod":
        q = q.filter((Task.department_id == user.department_id) | (Task.assignee_id == user.id))
    if status_filter:
        q = q.filter(Task.status == status_filter)
    if priority:
        q = q.filter(Task.priority == priority)
    if departmentId:
        q = q.filter(Task.department_id == departmentId)
    if assigneeId:
        q = q.filter(Task.assignee_id == assigneeId)
    if gapId:
        q = q.filter(Task.gap_id == gapId)
    if overdue:
        q = q.filter(Task.due_date.isnot(None), Task.due_date < date.today().isoformat(), Task.status != "completed")
    rows = q.order_by(Task.created_at.desc()).all()
    today = date.today().isoformat()
    items = []
    for t in rows:
        out = task_out(t)
        out["isOverdue"] = bool(t.due_date and t.status != "completed" and t.due_date < today)
        out["daysToDue"] = (date.fromisoformat(t.due_date) - date.today()).days if t.due_date else None
        gap = db.get(Gap, t.gap_id) if t.gap_id else None
        out["gapTitle"] = gap.title if gap else None
        items.append(out)
    summary = {
        "total": len(items),
        "open": sum(1 for i in items if i["status"] != "completed"),
        "overdue": sum(1 for i in items if i["isOverdue"]),
        "submitted": sum(1 for i in items if i["status"] == "submitted"),
        "completed": sum(1 for i in items if i["status"] == "completed"),
        "byStatus": {s: sum(1 for i in items if i["status"] == s) for s in ("pending", "assigned", "in_progress", "submitted", "changes_required", "completed")},
        "byAssignee": {},
    }
    for i in items:
        if i["status"] != "completed":
            name = i["assigneeName"] or "Unassigned"
            summary["byAssignee"][name] = summary["byAssignee"].get(name, 0) + 1
    return {"items": items, "summary": summary, "today": today}


@router.post("/tasks")
def create_task(body: TaskCreateIn, user: User = Depends(require_roles("coordinator")), db: Session = Depends(get_db)):
    if not body.title.strip():
        raise HTTPException(status_code=422, detail="Task title is required.")
    gap = db.get(Gap, body.gapId) if body.gapId else None
    assignee = db.get(User, body.assigneeId) if body.assigneeId else None
    dept_id = body.departmentId or (gap.department_id if gap else None) or (assignee.department_id if assignee else None)
    if not dept_id:
        raise HTTPException(status_code=422, detail="Choose a department or an assignee.")
    if not db.get(Department, dept_id):
        raise HTTPException(status_code=422, detail="Department not found.")
    if assignee and assignee.role in ("hod", "faculty") and assignee.department_id and assignee.department_id != dept_id:
        raise HTTPException(status_code=422, detail=f"{assignee.name} belongs to {assignee.department_id}. Choose an assignee from {dept_id} or change the department.")
    if body.dueDate and body.dueDate < date.today().isoformat():
        raise HTTPException(status_code=422, detail="Deadline cannot be in the past.")
    task = Task(
        id=f"T-{uuid.uuid4().hex[:6].upper()}", title=body.title.strip(), description=body.description.strip(),
        instructions=body.instructions.strip(), criterion_id=body.criterionId or (gap.criterion_id if gap else None),
        gap_id=gap.id if gap else None, department_id=dept_id, assignee_id=assignee.id if assignee else None,
        assignee_name=assignee.name if assignee else "", created_by_id=user.id, created_by_name=user.name,
        priority=body.priority, start_date=body.startDate or date.today().isoformat(), due_date=body.dueDate,
        status="assigned" if assignee else "pending", progress=0, created_at=now_iso(), updated_at=now_iso(),
    )
    db.add(task)
    _audit_task(db, user, "Task created", task,
                f"Assigned to {task.assignee_name or 'nobody yet'}; priority {task.priority}; due {task.due_date or 'not set'}; criterion {task.criterion_id or 'none'}; gap {task.gap_id or 'none'}.")
    if assignee:
        notify(db, f"New task assigned: {task.title}", f"{user.name} assigned {task.id} to you. Due {task.due_date or 'not set'}. Priority: {task.priority}.",
               "gap", f"/tasks?task={task.id}", assignee.id, dept_id)
    db.commit()
    try:
        generate_reminders(db)
    except Exception:
        db.rollback()
    return {"ok": True, "task": task_detail(db, task), "state": state_snapshot(db, user)}


@router.get("/tasks/{task_id}")
def get_task(task_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = _task_or_404(db, task_id)
    if not _can_view_task(user, task):
        raise HTTPException(status_code=403, detail="You do not have access to this task.")
    return task_detail(db, task)


@router.patch("/tasks/{task_id}")
def update_task(task_id: str, body: TaskUpdateIn, user: User = Depends(require_roles("coordinator")), db: Session = Depends(get_db)):
    task = _task_or_404(db, task_id)
    changes = []
    fields = body.model_dump(exclude_unset=True)
    assignee_changed = False
    deadline_changed = False
    new_assignee = None
    if "assigneeId" in fields:
        aid = fields["assigneeId"]
        new_assignee = db.get(User, aid) if aid else None
        if aid and not new_assignee:
            raise HTTPException(status_code=404, detail="Assignee not found.")
        if new_assignee and new_assignee.role in ("hod", "faculty") and new_assignee.department_id and new_assignee.department_id != (fields.get("departmentId") or task.department_id):
            raise HTTPException(status_code=422, detail=f"{new_assignee.name} belongs to {new_assignee.department_id}. Change the department first or pick another assignee.")
        if (task.assignee_id or None) != (aid or None):
            assignee_changed = True
            task.assignee_id = aid or None
            task.assignee_name = new_assignee.name if new_assignee else ""
            changes.append(f"assignee {task.assignee_name or 'unassigned'}")
            if task.status == "pending" and new_assignee:
                task.status = "assigned"
    for src, attr in (("title", "title"), ("description", "description"), ("instructions", "instructions"),
                      ("criterionId", "criterion_id"), ("gapId", "gap_id"), ("departmentId", "department_id"),
                      ("priority", "priority"), ("startDate", "start_date"), ("dueDate", "due_date")):
        if src in fields and fields[src] is not None and getattr(task, attr) != fields[src]:
            if src == "title" and not str(fields[src]).strip():
                raise HTTPException(status_code=422, detail="Task title cannot be empty.")
            if src == "dueDate" and fields[src] and fields[src] < date.today().isoformat() and fields[src] != task.due_date:
                raise HTTPException(status_code=422, detail="Deadline cannot be in the past.")
            setattr(task, attr, fields[src])
            changes.append(src)
            if src == "dueDate":
                deadline_changed = True
    if "progress" in fields and fields["progress"] is not None and task.progress != fields["progress"]:
        task.progress = max(0, min(100, int(fields["progress"])))
        changes.append("progress")
    if not changes:
        return {"ok": True, "task": task_detail(db, task), "state": state_snapshot(db, user)}
    task.updated_at = now_iso()
    detail = (body.note + " " if body.note else "").strip()
    other_changes = [c for c in changes if c not in ("assignee", "dueDate")]
    if assignee_changed:
        _audit_task(db, user, "Task reassigned", task, f"{detail} New assignee: {task.assignee_name or 'none'}.".strip())
    if deadline_changed:
        _audit_task(db, user, "Task deadline changed", task, f"{detail} New deadline: {task.due_date}.".strip())
    if other_changes or (not assignee_changed and not deadline_changed):
        _audit_task(db, user, "Task updated", task, f"{detail} Changed: {', '.join(other_changes or changes)}.".strip())
    if assignee_changed and new_assignee:
        notify(db, f"Task assigned: {task.title}", f"{user.name} assigned {task.id} to you. Due {task.due_date or 'not set'}.",
               "gap", f"/tasks?task={task.id}", new_assignee.id, task.department_id)
    if deadline_changed and task.assignee_id:
        notify(db, f"Deadline changed: {task.title}", f"{task.id} is now due on {task.due_date or 'no date'}.", "gap", f"/tasks?task={task.id}", task.assignee_id, task.department_id)
    db.commit()
    try:
        generate_reminders(db)
    except Exception:
        db.rollback()
    return {"ok": True, "task": task_detail(db, task), "state": state_snapshot(db, user)}


@router.post("/tasks/{task_id}/status")
def set_task_status(task_id: str, body: TaskStatusIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = _task_or_404(db, task_id)
    is_assignee = task.assignee_id == user.id
    is_coord = user.role == "coordinator"
    if not (is_assignee or is_coord):
        raise HTTPException(status_code=403, detail="Only the assignee or the coordinator can change this task's status.")
    new = body.status
    old = task.status
    allowed: dict[str, set[str]] = {
        "pending": {"assigned", "in_progress"},
        "assigned": {"in_progress"},
        "in_progress": {"submitted"},
        "changes_required": {"in_progress"},
        "submitted": set(),
        "completed": set(),
    }
    if new == old:
        return {"ok": True, "task": task_detail(db, task), "state": state_snapshot(db, user)}
    if new in ("completed", "changes_required"):
        raise HTTPException(status_code=409, detail="Use the coordinator review action to approve or return a submitted task.")
    if new not in allowed.get(old, set()):
        raise HTTPException(status_code=409, detail=f"A task cannot move from {old.replace('_', ' ')} to {new.replace('_', ' ')}.")
    if old == "pending" and new == "assigned" and not task.assignee_id:
        raise HTTPException(status_code=422, detail="Assign the task to a user before moving it to Assigned.")
    if new == "assigned" and not task.assignee_id:
        raise HTTPException(status_code=422, detail="Choose an assignee first.")
    task.status = new
    task.updated_at = now_iso()
    if new == "in_progress" and task.progress == 0:
        task.progress = 10
    if new == "submitted":
        task.submitted_at = now_iso()
        task.progress = 100
        ev_count = db.query(TaskEvidence).filter(TaskEvidence.task_id == task.id).count()
        if ev_count == 0:
            raise HTTPException(status_code=422, detail="Attach or upload at least one evidence document before submitting for review.")
        notify(db, f"Task submitted for review: {task.title}", f"{task.assignee_name or user.name} submitted {task.id} for review. Evidence items: {ev_count}.",
               "evidence", f"/tasks?task={task.id}", None, task.department_id)
    _audit_task(db, user, "Task status changed", task, f"Status changed from {old.replace('_', ' ')} to {new.replace('_', ' ')}. {(body.note or '').strip()}".strip())
    db.commit()
    try:
        generate_reminders(db)
    except Exception:
        db.rollback()
    return {"ok": True, "task": task_detail(db, task), "state": state_snapshot(db, user)}


@router.post("/tasks/{task_id}/review")
def review_task(task_id: str, body: TaskReviewIn, user: User = Depends(require_roles("coordinator")), db: Session = Depends(get_db)):
    task = _task_or_404(db, task_id)
    if task.status != "submitted":
        raise HTTPException(status_code=409, detail="Only tasks submitted for review can be approved or returned.")
    note = (body.note or "").strip()
    if body.decision == "changes_required":
        task.status = "changes_required"
        task.review_note = note or "Coordinator requested changes."
        task.updated_at = now_iso()
        _audit_task(db, user, "Task returned for changes", task, task.review_note)
        if task.assignee_id:
            notify(db, f"Changes required: {task.title}", f"{task.id} was returned by {user.name}: {task.review_note}", "gap", f"/tasks?task={task.id}", task.assignee_id, task.department_id)
        db.commit()
        return {"ok": True, "task": task_detail(db, task), "state": state_snapshot(db, user)}

    gap_note = ""
    gap_resolved = False
    if task.gap_id:
        gap = db.get(Gap, task.gap_id)
        if gap and gap.status != "resolved":
            ok, reason, linked = gap_can_resolve(db, gap)
            if ok and linked:
                if not gap.assigned_to:
                    gap.assigned_to = task.assignee_name or user.name
                resolve_gap_record(db, gap, user)
                gap_resolved = True
                gap_note = f" Linked gap {gap.id} resolved because verified replacement evidence ({linked.file_name}) and an owner were in place."
            else:
                gap_note = f" Linked gap {gap.id} remains open: {reason} Completion of the task does not award NBA marks without verified evidence and an assigned owner."
    task.status = "completed"
    task.completed_at = now_iso()
    task.updated_at = now_iso()
    task.progress = 100
    task.review_note = (note or "Approved.") + gap_note
    _audit_task(db, user, "Task completed", task, f"Submission approved by {user.name}. {note} {gap_note}".strip())
    if task.assignee_id:
        notify(db, f"Task completed: {task.title}", f"{task.id} was approved by {user.name}. {gap_note}".strip(), "gap", f"/tasks?task={task.id}", task.assignee_id, task.department_id)
    db.commit()
    try:
        generate_reminders(db)
    except Exception:
        db.rollback()
    return {"ok": True, "task": task_detail(db, task), "gapResolved": gap_resolved, "state": state_snapshot(db, user)}


@router.post("/tasks/{task_id}/comments")
def add_task_comment(task_id: str, body: TaskCommentIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = _task_or_404(db, task_id)
    if not _can_view_task(user, task):
        raise HTTPException(status_code=403, detail="You do not have access to this task.")
    text = body.body.strip()
    if not text:
        raise HTTPException(status_code=422, detail="Write a comment first.")
    c = TaskComment(id=f"tc-{uuid.uuid4().hex[:8]}", task_id=task.id, author_id=user.id, author_name=user.name, body=text[:4000], created_at=now_iso())
    db.add(c)
    task.updated_at = now_iso()
    _audit_task(db, user, "Task comment added", task, text[:300])
    others = []
    if task.assignee_id and task.assignee_id != user.id:
        others.append(task.assignee_id)
    if user.id != task.created_by_id and task.created_by_id and task.created_by_id not in others:
        others.append(task.created_by_id)
    for uid in others:
        notify(db, f"New comment on {task.id}", f"{user.name}: {text[:160]}", "system", f"/tasks?task={task.id}", uid, task.department_id)
    db.commit()
    return {"ok": True, "task": task_detail(db, task)}


@router.post("/tasks/{task_id}/evidence")
async def upload_task_evidence(
    task_id: str, file: UploadFile = File(...), note: str = Form(""),
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    task = _task_or_404(db, task_id)
    if not (task.assignee_id == user.id or user.role in ("coordinator",)):
        raise HTTPException(status_code=403, detail="Only the assignee or the coordinator can submit evidence for this task.")
    if task.status in ("completed",):
        raise HTTPException(status_code=409, detail="Completed tasks cannot receive new evidence. Ask the coordinator to reopen it.")
    settings = get_settings()
    data = await file.read(settings.max_upload_mb * 1024 * 1024 + 1)
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"File is larger than the {settings.max_upload_mb} MB limit.")
    file_type, err = sniff_type(file.filename or "file", data)
    if err or not file_type:
        raise HTTPException(status_code=422, detail=err or "Unsupported file format.")
    dept_id = task.department_id or user.department_id
    if not dept_id:
        raise HTTPException(status_code=422, detail="Task has no department.")
    await scan_upload(data, db=db, user=user, filename=file.filename or "file", department_id=dept_id)
    doc_id = f"d-{uuid.uuid4().hex[:10]}"
    storage_key = save_bytes(doc_id, file.filename or "file", data)
    now = now_iso()
    doc = Document(
        id=doc_id, title=re.sub(r"\s+", " ", re.sub(r"[_-]+", " ", re.sub(r"\.[^.]+$", "", file.filename or "file"))).strip() or "Task evidence",
        file_name=safe_name(file.filename or "file"), storage_key=storage_key, sha256=sha256_hex(data),
        mime=file.content_type or "", file_type=file_type, size_kb=max(1, round(len(data) / 1024)),
        department_id=dept_id, criterion_id=task.criterion_id or "C1", sub_item="", academic_year=str(get_setting(db, "selectedAcademicYear", "2025-26")),
        semester="", category="Task evidence", evidence_date=date.today().isoformat(), uploaded_at=now,
        uploaded_by=user.name, uploaded_by_id=user.id, status="processing", processing_status="queued",
        confidence=0, confidence_kind="rule_match_score", version=1, description=f"Submitted against task {task.id}: {task.title}",
        excerpt="", pages=1, supports_gap_id=task.gap_id, quality_status="pending", quality_issues=[],
        extracted_text="", extracted_meta={}, classification={}, is_demo_seed=False,
    )
    db.add(doc)
    db.add(DocumentVersion(id=f"dv-{uuid.uuid4().hex[:10]}", document_id=doc_id, version=1, file_name=doc.file_name, storage_key=storage_key, sha256=doc.sha256, size_kb=doc.size_kb, note=f"Initial upload for task {task.id}", replaced_at=now, replaced_by=user.name, replaced_by_id=user.id))
    db.add(TaskEvidence(id=f"te-{uuid.uuid4().hex[:8]}", task_id=task.id, document_id=doc_id, file_name=doc.file_name, note=note.strip(), added_by=user.name, created_at=now))
    enqueue(db, "process_document", {"doc_id": doc_id})
    task.updated_at = now
    if task.status == "changes_required":
        task.status = "in_progress"
    if task.progress < 50:
        task.progress = 50
    _audit_task(db, user, "Task evidence submitted", task, f"Uploaded {doc.file_name} ({doc_id}) against {task.id}. Processing and human verification required before it counts as evidence.")
    db.commit()
    start_processing()
    return {"ok": True, "documentId": doc_id, "task": task_detail(db, task), "state": state_snapshot(db, user)}


@router.post("/tasks/{task_id}/evidence/link")
def link_task_evidence(task_id: str, body: TaskEvidenceLinkIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = _task_or_404(db, task_id)
    if not (task.assignee_id == user.id or user.role == "coordinator"):
        raise HTTPException(status_code=403, detail="Only the assignee or the coordinator can link evidence for this task.")
    doc = db.get(Document, body.documentId)
    if not doc or doc.deleted_at:
        raise HTTPException(status_code=404, detail="Document not found.")
    if user.role == "faculty" and doc.uploaded_by_id != user.id:
        raise HTTPException(status_code=403, detail="You can link only documents that you uploaded.")
    if doc.department_id != task.department_id:
        raise HTTPException(status_code=403, detail="Evidence must belong to the task's department.")
    if task.status == "completed":
        raise HTTPException(status_code=409, detail="Completed tasks cannot receive new evidence.")
    db.add(TaskEvidence(id=f"te-{uuid.uuid4().hex[:8]}", task_id=task.id, document_id=doc.id, file_name=doc.file_name, note=(body.note or "").strip(), added_by=user.name, created_at=now_iso()))
    if task.gap_id and doc.storage_key and not doc.supports_gap_id:
        doc.supports_gap_id = task.gap_id
    task.updated_at = now_iso()
    if task.progress < 50:
        task.progress = 50
    _audit_task(db, user, "Task evidence linked", task, f"Linked existing evidence {doc.file_name} ({doc.id}). Verification status: {doc.status}.")
    db.commit()
    return {"ok": True, "task": task_detail(db, task), "state": state_snapshot(db, user)}


# ===========================================================================
# Reminders
# ===========================================================================

def reminder_out(r: Reminder, db: Session, today: str) -> dict:
    dept = db.get(Department, r.department_id) if r.department_id else None
    assignee = db.get(User, r.assignee_id) if r.assignee_id else None
    days = None
    if r.due_date:
        try:
            days = (date.fromisoformat(r.due_date) - date.fromisoformat(today)).days
        except ValueError:
            days = None
    return {
        "id": r.id, "type": r.type, "title": r.title, "body": r.body, "priority": r.priority,
        "departmentId": r.department_id, "departmentName": dept.short_name if dept else r.department_id,
        "criterionId": r.criterion_id, "dueDate": r.due_date, "daysToDue": days,
        "overdue": bool(days is not None and days < 0 and r.status == "open"),
        "status": r.status, "sourceRecordId": r.source_record_id, "assigneeId": r.assignee_id,
        "subCode": r.sub_code, "evidenceType": r.evidence_type, "emailSentAt": r.email_sent_at,
        "emailStatus": r.email_status or "not_sent", "emailError": r.email_error,
        "emailAttempts": int(r.email_attempts or 0), "emailRecipients": r.email_recipients,
        "emailLastAttemptAt": r.email_last_attempt_at,
        "assigneeName": assignee.name if assignee else None, "createdAt": r.created_at,
        "resolvedAt": r.resolved_at, "lastSeenAt": r.last_seen_at,
    }


@router.get("/reminders")
def list_reminders(
    status_filter: str = Query("", alias="status"), type_: str = Query("", alias="type"), departmentId: str = "",
    priority: str = "", overdue: bool = False, assigneeId: str = "",
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    today = date.today().isoformat()
    try:
        demo = date.fromisoformat(get_settings().demo_date).isoformat()
        if demo > today:
            today = demo
    except ValueError:
        pass
    q = db.query(Reminder)
    if user.role in ("hod", "faculty"):
        q = q.filter((Reminder.department_id == user.department_id) | (Reminder.assignee_id == user.id))
    if user.role == "faculty":
        q = q.filter(Reminder.assignee_id == user.id)
    if status_filter:
        q = q.filter(Reminder.status == status_filter)
    if type_:
        q = q.filter(Reminder.type == type_)
    if departmentId:
        q = q.filter(Reminder.department_id == departmentId)
    if priority:
        q = q.filter(Reminder.priority == priority)
    if assigneeId:
        q = q.filter(Reminder.assignee_id == assigneeId)
    if overdue:
        q = q.filter(Reminder.status == "open", Reminder.due_date.isnot(None), Reminder.due_date < today)
    rows = q.all()
    order = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    rows.sort(key=lambda r: (0 if r.status == "open" else 1, order.get(r.priority, 9), r.due_date or "9999", r.created_at))
    items = [reminder_out(r, db, today) for r in rows]
    open_items = [i for i in items if i["status"] == "open"]
    summary = {
        "open": len(open_items), "resolved": sum(1 for i in items if i["status"] == "resolved"),
        "overdue": sum(1 for i in open_items if i["overdue"]),
        "highPriority": sum(1 for i in open_items if i["priority"] in ("high", "critical")),
        "upcoming": sum(1 for i in open_items if i["daysToDue"] is not None and 0 <= i["daysToDue"] <= 7),
        "unassigned": sum(1 for i in open_items if not i["assigneeId"]),
        "byType": {},
    }
    for i in open_items:
        summary["byType"][i["type"]] = summary["byType"].get(i["type"], 0) + 1
    return {"items": items, "summary": summary, "today": today}


@router.get("/reminders/preferences")
def reminder_prefs(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    settings = get_settings()
    return {
        "reminderScheduleMinutes": get_setting(db, "reminderScheduleMinutes", 60),
        "reminderLeadDays": get_setting(db, "reminderLeadDays", 3),
        "emailReminders": bool(get_setting(db, "emailReminders", False)),
        "emailRecipientsHod": bool(get_setting(db, "emailRecipientsHod", True)),
        "emailRecipientsFaculty": bool(get_setting(db, "emailRecipientsFaculty", True)),
        "emailConfigured": email_configured(),
        "smtp": email_config_summary(),
        "reminderExpiryLeadDays": get_setting(db, "reminderExpiryLeadDays", 30),
        "canEdit": user.role in ("coordinator", "admin"),
        "lastGeneratedAt": get_setting(db, "remindersLastGeneratedAt"),
    }


@router.put("/reminders/preferences")
def set_reminder_prefs(body: ReminderPrefsIn, user: User = Depends(require_roles("coordinator", "admin")), db: Session = Depends(get_db)):
    changed = []
    if body.reminderScheduleMinutes is not None:
        if not 5 <= body.reminderScheduleMinutes <= 1440:
            raise HTTPException(status_code=422, detail="Schedule interval must be between 5 and 1440 minutes.")
        set_setting(db, "reminderScheduleMinutes", body.reminderScheduleMinutes)
        changed.append("schedule")
    if body.reminderLeadDays is not None:
        if not 0 <= body.reminderLeadDays <= 30:
            raise HTTPException(status_code=422, detail="Lead days must be between 0 and 30.")
        set_setting(db, "reminderLeadDays", body.reminderLeadDays)
        changed.append("leadDays")
    if body.reminderExpiryLeadDays is not None:
        if not 0 <= body.reminderExpiryLeadDays <= 180:
            raise HTTPException(status_code=422, detail="Expiry lead days must be between 0 and 180.")
        set_setting(db, "reminderExpiryLeadDays", body.reminderExpiryLeadDays)
        changed.append("expiryLeadDays")
    if body.emailReminders is not None:
        if body.emailReminders and not email_configured():
            raise HTTPException(status_code=422, detail="Email delivery is not configured on the server. Set EVIDENT_EMAIL_ENABLED, EVIDENT_SMTP_HOST and EVIDENT_SMTP_FROM first.")
        set_setting(db, "emailReminders", body.emailReminders)
        changed.append("emailReminders")
    if body.emailRecipientsHod is not None:
        set_setting(db, "emailRecipientsHod", body.emailRecipientsHod)
        changed.append("emailRecipientsHod")
    if body.emailRecipientsFaculty is not None:
        set_setting(db, "emailRecipientsFaculty", body.emailRecipientsFaculty)
        changed.append("emailRecipientsFaculty")
    log_audit(db, user, "Reminder preferences updated", "Settings", "Reminder preferences", f"Updated: {', '.join(changed)}.")
    db.commit()
    return {"ok": True, "preferences": reminder_prefs(user, db)}


@router.post("/reminders/test-email")
def test_reminder_email(user: User = Depends(require_roles("coordinator", "admin")), db: Session = Depends(get_db)):
    """Send a real test email through the configured SMTP server. Refuses when SMTP is not configured."""
    if not email_configured():
        raise HTTPException(status_code=422, detail="Email delivery is not configured on the server. Set EVIDENT_EMAIL_ENABLED, EVIDENT_SMTP_HOST and EVIDENT_SMTP_FROM first.")
    probe = Reminder(
        id=f"REM-TEST-{uuid.uuid4().hex[:6]}", dedupe_key=f"test:{uuid.uuid4().hex[:10]}", type="test_email",
        title="Evident SMTP test", body="This is a test message from Evident to confirm automated reminder delivery.",
        priority="low", department_id=user.department_id, created_at=now_iso(), last_seen_at=now_iso(),
    )
    sent, note = send_reminder_email(db, probe, recipients=[user.email], actor=user)
    db.commit()
    if not sent:
        raise HTTPException(status_code=502, detail=note)
    return {"ok": True, "sentAt": probe.email_sent_at, "to": user.email, "note": note,
            "smtp": email_config_summary()}


@router.post("/reminders/{reminder_id}/retry-email")
def retry_reminder_email(reminder_id: str, user: User = Depends(require_roles("coordinator", "admin")),
                         db: Session = Depends(get_db)):
    """Retry or send a reminder email. A success is recorded only after SMTP accepts the message."""
    rem = db.get(Reminder, reminder_id)
    if not rem:
        raise HTTPException(status_code=404, detail="Reminder not found.")
    if rem.status != "open":
        raise HTTPException(status_code=409, detail="Only open reminders can send email notifications.")
    if not email_configured():
        raise HTTPException(status_code=422, detail="Email delivery is not configured on the server. Set EVIDENT_EMAIL_ENABLED, EVIDENT_SMTP_HOST and EVIDENT_SMTP_FROM first.")
    sent, note = send_reminder_email(db, rem, actor=user)
    db.commit()
    today = date.today().isoformat()
    if not sent:
        return {"ok": False, "sent": False, "note": note, "reminder": reminder_out(rem, db, today)}
    return {"ok": True, "sent": True, "note": note, "reminder": reminder_out(rem, db, today)}


@router.get("/reminders/email-log")
def reminder_email_log(limit: int = Query(50, ge=1, le=200),
                       user: User = Depends(require_roles("coordinator", "admin")), db: Session = Depends(get_db)):
    rows = db.query(AuditEvent).filter(
        AuditEvent.action.in_(["Reminder email sent", "Reminder email failed"])
    ).order_by(AuditEvent.at.desc()).limit(limit).all()
    return {"items": [{
        "id": a.id, "at": a.at, "action": a.action, "userName": a.user_name, "role": a.role,
        "reminderTitle": a.record_label, "details": a.details, "sent": a.action == "Reminder email sent",
    } for a in rows]}


@router.post("/reminders/generate")
def generate_reminders_now(user: User = Depends(require_roles("coordinator", "admin")), db: Session = Depends(get_db)):
    result = generate_reminders(db)
    set_setting(db, "remindersLastGeneratedAt", result["checkedAt"])
    db.commit()
    log_audit(db, user, "Reminders regenerated", "Reminder", "Reminder engine",
              f"Created {result['created']}, reopened {result['reopened']}, resolved {result['resolved']}; {result['active']} active conditions checked.")
    db.commit()
    return {"ok": True, **result}


@router.patch("/reminders/{reminder_id}")
def patch_reminder(reminder_id: str, body: ReminderPatchIn, user: User = Depends(require_roles("coordinator", "admin")), db: Session = Depends(get_db)):
    rem = db.get(Reminder, reminder_id)
    if not rem:
        raise HTTPException(status_code=404, detail="Reminder not found.")
    if body.assigneeId is not None:
        target = db.get(User, body.assigneeId) if body.assigneeId else None
        if body.assigneeId and not target:
            raise HTTPException(status_code=404, detail="Assignee not found.")
        rem.assignee_id = target.id if target else None
        log_audit(db, user, "Reminder assigned", "Reminder", rem.title, f"Assigned to {target.name if target else 'nobody'}.", rem.department_id)
        if target:
            notify(db, f"Reminder assigned: {rem.title}", f"{user.name} assigned reminder {rem.id} to you. Due {rem.due_date or 'not set'}.", "gap", "/reminders", target.id, rem.department_id)
    if body.priority is not None:
        rem.priority = body.priority
    db.commit()
    today = date.today().isoformat()
    return {"ok": True, "reminder": reminder_out(rem, db, today)}


# ===========================================================================
# Backup & recovery (administrator only)
# ===========================================================================

def _backup_out(r) -> dict:
    return {
        "id": r.id, "filename": r.filename, "sizeBytes": r.size_bytes, "sha256": r.sha256, "status": r.status,
        "backupType": r.backup_type, "createdAt": r.created_at, "createdBy": r.created_by,
        "includes": r.includes or {}, "note": r.note, "restoredAt": r.restored_at, "restoredBy": r.restored_by,
    }


@router.get("/backups")
def list_backups(user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    from ..models import BackupRecord
    rows = db.query(BackupRecord).order_by(BackupRecord.created_at.desc()).all()
    settings = get_settings()
    return {
        "items": [_backup_out(r) for r in rows],
        "settings": {
            "backupRetentionDays": get_setting(db, "backupRetentionDays", 14),
            "backupIntervalHours": get_setting(db, "backupIntervalHours", 24),
            "backupAutoEnabled": bool(get_setting(db, "backupAutoEnabled", True)),
        },
        "capabilities": {
            "dbEngine": "postgresql" if not settings.is_sqlite else "sqlite",
            "productionEngine": "PostgreSQL" if not settings.is_sqlite else "SQLite (development fallback)",
            "pgDumpAvailable": bool(_tool("pg_dump")),
            "psqlAvailable": bool(_tool("psql")),
            "storageProtected": True,
            "backupLocationSeparate": True,
            "lastBackupAt": rows[0].created_at if rows else None,
        },
        "notice": "A backup is marked successful only after a real database dump (pg_dump or SQLite copy), stored files archive and SHA-256 checksum complete.",
    }


@router.post("/backups")
def make_backup(user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    rec = create_backup(db, user, "manual", "Manual backup requested from Backup & Recovery workspace")
    if rec.status != "success":
        raise HTTPException(status_code=500, detail=f"Backup failed: {rec.note}")
    return {"ok": True, "backup": _backup_out(rec), "state": state_snapshot(db, user)}


@router.patch("/backups/settings")
def backup_settings(body: BackupSettingsIn, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    if body.backupRetentionDays is not None:
        if not 1 <= body.backupRetentionDays <= 365:
            raise HTTPException(status_code=422, detail="Retention must be between 1 and 365 days.")
        set_setting(db, "backupRetentionDays", body.backupRetentionDays)
    if body.backupIntervalHours is not None:
        if not 1 <= body.backupIntervalHours <= 168:
            raise HTTPException(status_code=422, detail="Interval must be between 1 and 168 hours.")
        set_setting(db, "backupIntervalHours", body.backupIntervalHours)
    if body.backupAutoEnabled is not None:
        set_setting(db, "backupAutoEnabled", body.backupAutoEnabled)
    log_audit(db, user, "Backup settings updated", "Settings", "Backup policy", f"Retention {get_setting(db, 'backupRetentionDays')} days; interval {get_setting(db, 'backupIntervalHours')} h; automatic {'on' if get_setting(db, 'backupAutoEnabled') else 'off'}.")
    db.commit()
    return {"ok": True}


@router.post("/backups/{backup_id}/verify")
def verify_backup(backup_id: str, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    try:
        result = verify_backup_record(db, backup_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    log_audit(db, user, "Backup verified", "Backup", backup_id, f"Integrity verification {'passed' if result['ok'] else 'failed'}: " + "; ".join(f"{c['name']}={'ok' if c['passed'] else 'fail'}" for c in result["checks"]))
    db.commit()
    return result


@router.post("/backups/{backup_id}/restore")
def restore(backup_id: str, body: RestoreIn, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    if body.confirm.strip().upper() != "RESTORE":
        raise HTTPException(status_code=422, detail="Type RESTORE to confirm the recovery action.")
    db.close()  # release the request connection so the restore can swap the database cleanly
    try:
        result = restore_backup(backup_id, user.id)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    fresh = SessionLocal()
    try:
        u = fresh.get(User, user.id)
        state = state_snapshot(fresh, u) if u else None
    finally:
        fresh.close()
    return {"ok": True, **result, "state": state}


@router.get("/backups/{backup_id}/download")
def download_backup(backup_id: str, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    from ..models import BackupRecord
    rec = db.get(BackupRecord, backup_id)
    if not rec or rec.status != "success":
        raise HTTPException(status_code=404, detail="Backup not found.")
    file_path = backup_file(rec)
    if file_path is None:
        raise HTTPException(status_code=404, detail="Backup file is missing on disk.")
    return FileResponse(file_path, filename=rec.filename, media_type="application/zip")


# ===========================================================================
# ERP integration (administrator)
# ===========================================================================

def connection_out(c: ErpConnection) -> dict:
    return {
        "id": c.id, "name": c.name, "kind": c.kind, "config": c.config or {}, "status": c.status,
        "hasApiKey": bool(c.secret_enc), "lastTestedAt": c.last_tested_at, "lastTestResult": c.last_test_result,
        "createdAt": c.created_at, "createdBy": c.created_by,
        "capabilities": {
            "readOnly": True, "pagination": ["none", "page", "offset", "cursor"],
            "incremental": True, "previewBeforeCommit": True,
            "restrictedTargets": "Private/internal network addresses are blocked unless the server permits test hosts.",
        },
    }


def import_out(i: ErpImport, detail: bool = False) -> dict:
    out = {
        "id": i.id, "connectionId": i.connection_id, "fileName": i.file_name, "entity": i.entity, "status": i.status,
        "totalRows": i.total_rows, "validRows": i.valid_rows, "errorRows": i.error_rows, "duplicateRows": i.duplicate_rows,
        "mapping": i.mapping or {}, "createdBy": i.created_by, "createdAt": i.created_at, "committedAt": i.committed_at,
        "errors": i.errors or [],
    }
    if detail:
        data = i.preview if isinstance(i.preview, dict) else {}
        out["preview"] = data.get("rows", [])
        out["headers"] = data.get("headers", [])
        out["mappedCount"] = len(data.get("mapped", []))
    return out


@router.get("/erp")
def erp_overview(user: User = Depends(require_roles("admin", "coordinator")), db: Session = Depends(get_db)):
    counts = {}
    for entity in ERP_ENTITIES:
        counts[entity] = db.query(ErpRecord).filter(ErpRecord.entity == entity).count()
    return {
        "connections": [connection_out(c) for c in db.query(ErpConnection).order_by(ErpConnection.created_at.desc()).all()],
        "imports": [import_out(i) for i in db.query(ErpImport).order_by(ErpImport.created_at.desc()).limit(30).all()],
        "syncs": [erp_sync_out(s) for s in db.query(ErpSyncLog).order_by(ErpSyncLog.started_at.desc()).limit(30).all()],
        "entitySpecs": [{**spec, "key": entity, "naturalKey": spec["key"]} for entity, spec in ERP_ENTITIES.items()],
        "recordCounts": counts,
        "canManage": user.role == "admin",
        "notice": "No ERP vendor has been finalised. CSV/XLSX imports and the generic read-only REST connector are implemented and tested against isolated synthetic services. A live college ERP connection needs the vendor's API documentation, base URL and authorised credentials. REST sync creates a preview only; an administrator commits it. API keys are stored encrypted on the server.",
    }


@router.post("/erp/connections")
def create_connection(body: ErpConnectionIn, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    if not body.name.strip():
        raise HTTPException(status_code=422, detail="Connection name is required.")
    if body.kind == "rest_api" and not str(body.config.get("baseUrl", "")).startswith(("http://", "https://")):
        raise HTTPException(status_code=422, detail="Enter the ERP API base URL (http:// or https://).")
    conn = ErpConnection(
        id=f"erp-{uuid.uuid4().hex[:8]}", name=body.name.strip(), kind=body.kind, config=body.config or {},
        secret_enc=encrypt_secret(body.apiKey) if body.apiKey else None, status="configured" if body.kind == "csv" else "not_tested",
        created_at=now_iso(), created_by=user.name,
    )
    db.add(conn)
    log_audit(db, user, "ERP connection configured", "ERP", conn.name, f"Connector type: {conn.kind}. Read-only imports. Credentials stored encrypted on the server and never returned to the browser.", None)
    db.commit()
    return {"ok": True, "connection": connection_out(conn)}


@router.put("/erp/connections/{connection_id}")
def update_connection(connection_id: str, body: ErpConnectionIn, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    conn = db.get(ErpConnection, connection_id)
    if not conn:
        raise HTTPException(status_code=404, detail="ERP connection not found.")
    conn.name = body.name.strip() or conn.name
    conn.kind = body.kind
    conn.config = body.config or {}
    if body.apiKey is not None:
        conn.secret_enc = encrypt_secret(body.apiKey) if body.apiKey else None
    conn.status = "configured" if conn.kind == "csv" else "not_tested"
    log_audit(db, user, "ERP connection updated", "ERP", conn.name, f"Connector configuration updated ({conn.kind}).", None)
    db.commit()
    return {"ok": True, "connection": connection_out(conn)}


@router.delete("/erp/connections/{connection_id}")
def delete_connection(connection_id: str, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    conn = db.get(ErpConnection, connection_id)
    if not conn:
        raise HTTPException(status_code=404, detail="ERP connection not found.")
    db.delete(conn)
    log_audit(db, user, "ERP connection removed", "ERP", conn.name, "Connection configuration deleted. Previously imported records are preserved.", None)
    db.commit()
    return {"ok": True}


@router.post("/erp/connections/{connection_id}/test")
def test_connection(connection_id: str, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    conn = db.get(ErpConnection, connection_id)
    if not conn:
        raise HTTPException(status_code=404, detail="ERP connection not found.")
    now = now_iso()
    if conn.kind == "csv":
        conn.status = "ready"
        conn.last_test_result = "File connector ready. Upload a CSV or XLSX export in the Import tab. This tests the import pipeline configuration, not a live ERP vendor connection."
    else:
        base = str((conn.config or {}).get("baseUrl", "")).rstrip("/")
        health = str((conn.config or {}).get("healthPath", "") or "")
        url = base + (("/" + health.lstrip("/")) if health else "")
        headers = {"Accept": "application/json"}
        key = decrypt_secret(conn.secret_enc)
        if key:
            headers["Authorization"] = f"Bearer {key}"
        url_ok, block_reason = validate_erp_url(url)
        if not url_ok:
            conn.status = "error"
            conn.last_test_result = f"Connection blocked: {block_reason}"
        else:
            try:
                with httpx.Client(timeout=6.0, follow_redirects=False) as client:
                    resp = client.get(url, headers=headers)
                if 200 <= resp.status_code < 300:
                    conn.status = "connected"
                    conn.last_test_result = f"Server reachable: HTTP {resp.status_code} from {url}. Connectivity only — field mapping must still be validated before importing."
                else:
                    conn.status = "error"
                    conn.last_test_result = f"Server replied HTTP {resp.status_code} for {url}. Check the endpoint and credentials."
            except Exception as exc:
                conn.status = "error"
                conn.last_test_result = f"Connection failed ({exc.__class__.__name__}). Check the base URL, network access and vendor documentation."
    conn.last_tested_at = now
    log_audit(db, user, "ERP connection tested", "ERP", conn.name, f"Result: {conn.status}. {conn.last_test_result}", None)
    db.commit()
    return {"ok": conn.status in ("connected", "ready"), "connection": connection_out(conn)}


@router.post("/erp/imports/preview")
async def erp_import_preview(
    file: UploadFile = File(...), entity: str = Form("students"), connectionId: str = Form(""), mapping: str = Form(""),
    user: User = Depends(require_roles("admin")), db: Session = Depends(get_db),
):
    if entity not in ERP_ENTITIES:
        raise HTTPException(status_code=422, detail="Unknown data entity.")
    data = await file.read(10 * 1024 * 1024 + 1)
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Import file must be 10 MB or smaller.")
    await scan_upload(data, db=db, user=user, filename=file.filename or "import.csv", record_type="ERP import")
    try:
        headers, rows = parse_import_file(file.filename or "import.csv", data)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    if not headers or not rows:
        raise HTTPException(status_code=422, detail="The file has no data rows to preview.")
    if mapping.strip():
        try:
            user_mapping = json.loads(mapping)
            if not isinstance(user_mapping, dict):
                raise ValueError
            mapping_dict = {str(k): str(v) for k, v in user_mapping.items() if v}
        except Exception:
            raise HTTPException(status_code=422, detail="Field mapping must be a JSON object of {evidentField: fileColumn}.")
    else:
        mapping_dict = auto_map(headers, entity)
        if not mapping_dict:
            raise HTTPException(status_code=422, detail="No columns could be matched automatically. Provide an explicit field mapping.")
    conn = db.get(ErpConnection, connectionId) if connectionId else None
    imp = preview_import(db, entity, file.filename or "import", headers, rows, mapping_dict, conn.id if conn else None, user.name)
    log_audit(db, user, "ERP import previewed", "ERP import", imp.id,
              f"{ERP_ENTITIES[entity]['label']} from {imp.file_name}: {imp.total_rows} rows, {imp.valid_rows} valid, {imp.error_rows} invalid, {imp.duplicate_rows} duplicates. Not committed yet.", None)
    db.commit()
    return {"ok": True, **import_out(imp, detail=True)}


@router.get("/erp/imports/{import_id}")
def erp_import_detail(import_id: str, user: User = Depends(require_roles("admin", "coordinator")), db: Session = Depends(get_db)):
    imp = db.get(ErpImport, import_id)
    if not imp:
        raise HTTPException(status_code=404, detail="Import not found.")
    return import_out(imp, detail=True)


@router.post("/erp/imports/{import_id}/commit")
def erp_import_commit(import_id: str, body: ErpCommitIn | None = None, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    imp = db.get(ErpImport, import_id)
    if not imp:
        raise HTTPException(status_code=404, detail="Import not found.")
    try:
        result = commit_import(db, imp, user)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    return {"ok": True, **result, "import": import_out(imp, detail=True)}


@router.post("/erp/imports/{import_id}/cancel")
def erp_import_cancel(import_id: str, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    imp = db.get(ErpImport, import_id)
    if not imp:
        raise HTTPException(status_code=404, detail="Import not found.")
    if imp.status != "previewed":
        raise HTTPException(status_code=409, detail=f"Import is already {imp.status}.")
    imp.status = "cancelled"
    log_audit(db, user, "ERP import cancelled", "ERP import", imp.id, f"Preview cancelled; no records imported from {imp.file_name}.", None)
    db.commit()
    return {"ok": True, "import": import_out(imp)}


@router.get("/erp/records")
def erp_records(entity: str = "students", limit: int = Query(100, ge=1, le=500), user: User = Depends(require_roles("admin", "coordinator")), db: Session = Depends(get_db)):
    if entity not in ERP_ENTITIES:
        raise HTTPException(status_code=422, detail="Unknown entity.")
    rows = db.query(ErpRecord).filter(ErpRecord.entity == entity).order_by(ErpRecord.created_at.desc()).limit(limit).all()
    return {"items": [{"id": r.id, "key": r.natural_key, "data": r.data, "createdAt": r.created_at, "importId": r.import_id} for r in rows]}


# ===========================================================================
# Support centre
# ===========================================================================

SUPPORT_CATEGORIES = ["bug", "upload", "document_quality", "classification", "scoring", "framework", "access", "other"]


def ticket_out(t: SupportTicket, db: Session, with_messages: bool = False) -> dict:
    owner = db.get(User, t.created_by_id)
    out = {
        "id": t.id, "ticketNo": t.ticket_no, "category": t.category, "subject": t.subject, "description": t.description,
        "status": t.status, "priority": t.priority, "createdById": t.created_by_id, "createdByName": t.created_by_name,
        "createdByEmail": owner.email if owner else "", "createdAt": t.created_at, "updatedAt": t.updated_at,
        "resolvedAt": t.resolved_at, "attachmentName": t.attachment_name, "hasAttachment": bool(t.attachment_path),
    }
    if with_messages:
        out["messages"] = [
            {"id": m.id, "authorId": m.author_id, "authorName": m.author_name, "authorRole": m.author_role, "body": m.body, "createdAt": m.created_at}
            for m in db.query(SupportMessage).filter(SupportMessage.ticket_id == t.id).order_by(SupportMessage.created_at).all()
        ]
    return out


@router.get("/support/tickets")
def list_tickets(status_filter: str = Query("", alias="status"), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = db.query(SupportTicket)
    if user.role != "admin":
        q = q.filter(SupportTicket.created_by_id == user.id)
    if status_filter:
        q = q.filter(SupportTicket.status == status_filter)
    rows = q.order_by(SupportTicket.created_at.desc()).all()
    return {"items": [ticket_out(t, db) for t in rows], "isAdmin": user.role == "admin", "categories": SUPPORT_CATEGORIES}


@router.post("/support/tickets")
async def create_ticket(
    category: str = Form("other"), subject: str = Form(...), description: str = Form(...), priority: str = Form("medium"),
    attachment: UploadFile | None = File(None),
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    if len(subject.strip()) < 4:
        raise HTTPException(status_code=422, detail="Enter a short subject (at least 4 characters).")
    if len(description.strip()) < 10:
        raise HTTPException(status_code=422, detail="Describe the problem in at least 10 characters.")
    if category not in SUPPORT_CATEGORIES:
        category = "other"
    if priority not in ("low", "medium", "high"):
        priority = "medium"
    attachment_name = ""
    attachment_data = b""
    if attachment is not None and attachment.filename:
        attachment_name = attachment.filename
        ext = Path(attachment_name).suffix.lower()
        if ext not in (".png", ".jpg", ".jpeg", ".pdf", ".docx", ".xlsx", ".csv", ".txt", ".log"):
            raise HTTPException(status_code=422, detail="Attach a PNG, JPG, PDF, DOCX, XLSX, CSV, TXT or LOG file.")
        attachment_data = await attachment.read(10 * 1024 * 1024 + 1)
        if len(attachment_data) > 10 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="Attachment must be 10 MB or smaller.")
        if attachment_data and ext not in (".txt", ".log"):
            _, error = sniff_type(attachment_name, attachment_data)
            if error:
                raise HTTPException(status_code=422, detail=error)
        if attachment_data:
            await scan_upload(attachment_data, db=db, user=user, filename=attachment_name, record_type="Support ticket")
    count = db.query(SupportTicket).count()
    ticket = SupportTicket(
        id=f"TKT-{uuid.uuid4().hex[:8]}", ticket_no=f"SUP-{count + 1:04d}", category=category, subject=subject.strip()[:240],
        description=description.strip()[:5000], status="open", priority=priority, created_by_id=user.id,
        created_by_name=user.name, created_at=now_iso(), updated_at=now_iso(),
    )
    db.add(ticket)
    db.flush()
    if attachment_data:
        ticket.attachment_name = safe_name(attachment_name)
        ticket.attachment_path = save_bytes(f"support-{ticket.id}", attachment_name, attachment_data)
    db.add(SupportMessage(id=f"sm-{uuid.uuid4().hex[:8]}", ticket_id=ticket.id, author_id=user.id, author_name=user.name, author_role=user.role, body=description.strip(), created_at=now_iso()))
    log_audit(db, user, "Support ticket created", "Support ticket", f"{ticket.ticket_no} · {ticket.subject}", f"Category: {category}; priority: {priority}; attachment: {ticket.attachment_name or 'none'}.", None)
    notify(db, f"Support ticket {ticket.ticket_no} opened", f"{user.name} reported: {ticket.subject}", "system", "/help?tab=tickets&ticket=" + ticket.id)
    db.commit()
    return {"ok": True, "ticket": ticket_out(ticket, db, with_messages=True)}


@router.get("/support/tickets/{ticket_id}")
def get_ticket(ticket_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    t = db.get(SupportTicket, ticket_id)
    if not t:
        raise HTTPException(status_code=404, detail="Support ticket not found.")
    if user.role != "admin" and t.created_by_id != user.id:
        raise HTTPException(status_code=403, detail="You can view only your own support tickets.")
    return ticket_out(t, db, with_messages=True)


@router.post("/support/tickets/{ticket_id}/messages")
def add_ticket_message(ticket_id: str, body: SupportMessageIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    t = db.get(SupportTicket, ticket_id)
    if not t:
        raise HTTPException(status_code=404, detail="Support ticket not found.")
    is_admin = user.role == "admin"
    if not is_admin and t.created_by_id != user.id:
        raise HTTPException(status_code=403, detail="You can reply only to your own support tickets.")
    if t.status == "resolved" and not is_admin:
        raise HTTPException(status_code=409, detail="This ticket is resolved. Open a new ticket if the problem returns.")
    text = body.body.strip()
    if not text:
        raise HTTPException(status_code=422, detail="Write a message first.")
    db.add(SupportMessage(id=f"sm-{uuid.uuid4().hex[:8]}", ticket_id=t.id, author_id=user.id, author_name=user.name, author_role=user.role, body=text[:5000], created_at=now_iso()))
    if is_admin and t.status == "open":
        t.status = "in_review"
    elif not is_admin:
        t.status = "open" if t.status == "in_review" else t.status
    t.updated_at = now_iso()
    if is_admin:
        notify(db, f"Support replied to {t.ticket_no}", f"{user.name}: {text[:140]}", "system", f"/help?tab=tickets&ticket={t.id}", t.created_by_id, None)
    else:
        notify(db, f"New reply on {t.ticket_no}", f"{user.name} added information to {t.subject}", "system", f"/help?tab=tickets&ticket={t.id}")
    log_audit(db, user, "Support ticket reply", "Support ticket", f"{t.ticket_no} · {t.subject}", text[:260], None)
    db.commit()
    return {"ok": True, "ticket": ticket_out(t, db, with_messages=True)}


@router.patch("/support/tickets/{ticket_id}")
def patch_ticket(ticket_id: str, body: SupportTicketPatchIn, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    t = db.get(SupportTicket, ticket_id)
    if not t:
        raise HTTPException(status_code=404, detail="Support ticket not found.")
    changes = []
    if body.status is not None and body.status != t.status:
        t.status = body.status
        t.resolved_at = now_iso() if body.status == "resolved" else None
        changes.append(f"status → {body.status}")
    if body.priority is not None and body.priority != t.priority:
        t.priority = body.priority
        changes.append(f"priority → {body.priority}")
    if changes:
        t.updated_at = now_iso()
        log_audit(db, user, "Support ticket updated", "Support ticket", f"{t.ticket_no} · {t.subject}", ", ".join(changes), None)
        if body.status == "resolved":
            notify(db, f"Support ticket resolved: {t.ticket_no}", f"{user.name} marked “{t.subject}” as resolved.", "system", f"/help?tab=tickets&ticket={t.id}", t.created_by_id, None)
    db.commit()
    return {"ok": True, "ticket": ticket_out(t, db, with_messages=True)}


@router.get("/support/tickets/{ticket_id}/attachment")
def ticket_attachment(ticket_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    t = db.get(SupportTicket, ticket_id)
    if not t or not t.attachment_path:
        raise HTTPException(status_code=404, detail="No attachment found.")
    if user.role != "admin" and t.created_by_id != user.id:
        raise HTTPException(status_code=403, detail="You cannot access this attachment.")
    path = storage_path(t.attachment_path)
    if not path:
        raise HTTPException(status_code=404, detail="Attachment file is missing.")
    return FileResponse(path, filename=t.attachment_name or path.name)


# ===========================================================================
# Score calculation engine endpoints
# ===========================================================================

@router.get("/scoring/current")
def scoring_current(programmeId: str = "", user: User = Depends(get_current_user), db: Session = Depends(get_db),
                    departmentId: str = ""):
    if user.role in ("hod", "faculty"):
        if not user.department_id:
            raise HTTPException(status_code=403, detail="A department must be assigned before viewing scores.")
        if get_setting(db, "activeFrameworkId") != "fw-nba-2026":
            return compute_scores(db, kind="readiness", persist=False, programme_id="all", department_id=user.department_id)
        query = db.query(Program).filter_by(department_id=user.department_id)
        selected = query.filter_by(id=programmeId).first() if programmeId and programmeId != "all" else query.order_by(Program.id).first()
        if not selected:
            if programmeId and programmeId != "all":
                raise HTTPException(status_code=403, detail="This programme is outside your department.")
            return compute_scores(db, kind="readiness", persist=False, programme_id="all", department_id=user.department_id)
        return compute_scores(db, kind="readiness", persist=False, programme_id=selected.id, evidence_department=user.department_id)
    department = departmentId if departmentId and departmentId.lower() != "all" else None
    if department and department != "INST" and db.get(Department, department) is None:
        raise HTTPException(status_code=404, detail="Selected department does not exist.")
    return compute_scores(db, kind="readiness", persist=False, programme_id=programmeId or None, department_id=department)


@router.get("/scoring/programmes")
def programme_scores(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    programmes = db.query(Program).order_by(Program.name)
    scoped = user.role in ("hod", "faculty")
    if scoped:
        programmes = programmes.filter_by(department_id=user.department_id)
    items = []
    for programme in programmes:
        score = compute_scores(db, persist=False, programme_id=programme.id,
                               evidence_department=user.department_id if scoped else None)
        items.append({"programmeId": programme.id, "programmeName": programme.name, "marks": score["marks"],
                      "maxMarks": score["maxMarks"], "criterionScores": score["criterionScores"]})
    return {"items": items}


@router.get("/scoring/history")
def scoring_history(limit: int = Query(20, ge=1, le=100), user: User = Depends(require_roles("coordinator", "admin")), db: Session = Depends(get_db)):
    rows = db.query(ScoreCalculation).order_by(ScoreCalculation.created_at.desc()).limit(limit).all()
    return {
        "items": [
            {"id": c.id, "frameworkId": c.framework_id, "cycleLabel": c.cycle_label, "createdAt": c.created_at,
             "createdBy": c.created_by, "kind": c.kind, "readiness": c.readiness, "marks": c.marks,
             "maxMarks": c.max_marks, "provisional": c.provisional, "breakdown": c.breakdown,
             "programmeId": c.programme_id, "basis": c.basis,
             "frameworkValidationStatus": c.framework_validation_status}
            for c in rows
        ]
    }


@router.post("/scoring/what-if")
def scoring_what_if(body: dict, user: User = Depends(require_roles("coordinator")), db: Session = Depends(get_db)):
    ids = [str(i) for i in (body.get("resolveGapIds") or [])]
    gaps = db.query(Gap).filter(Gap.id.in_(ids), Gap.status != "resolved").all() if ids else []
    result = compute_scores(
        db, kind="what_if", persist=True, created_by=user.name,
        scenario_resolved_gap_ids=[g.id for g in gaps],
        programme_id=str(body.get("programmeId") or "") or None,
    )
    db.commit()
    result["scenarioGapIds"] = [g.id for g in gaps]
    result["kind"] = "what_if"
    result["note"] = (
        "Hypothetical what-if scenario. This is not the current readiness and not an official NBA score. "
        + ("For rule-based frameworks, unresolved gaps do not add marks; only verified evidence can satisfy rules."
           if result.get("mode") != "provisional_baseline" else "")
    )
    return result


@router.get("/scoring/inputs")
def list_score_inputs(frameworkId: str = "", cycleId: str = "", programmeId: str = "",
                      user: User = Depends(require_roles("coordinator", "admin")), db: Session = Depends(get_db)):
    fw_id = frameworkId or str(get_setting(db, "activeFrameworkId", "") or "")
    fw = db.get(FrameworkVersion, fw_id) if fw_id else None
    if not fw:
        raise HTTPException(status_code=404, detail="Framework not found.")
    cycle = cycleId or str(get_setting(db, "selectedAcademicYear", "2025-26"))
    q = db.query(ScoreInput).filter(ScoreInput.framework_id == fw.id, ScoreInput.cycle_id == cycle)
    if programmeId:
        if fw.id == "fw-nba-2026" and programmeId != "ALL":
            q = q.filter((ScoreInput.programme_id == programmeId) |
                         ((ScoreInput.programme_id == "ALL") & ScoreInput.key.startswith("shared_", autoescape=True)))
        else:
            q = q.filter(ScoreInput.programme_id == programmeId)
    items = [{
        "id": r.id, "frameworkId": r.framework_id, "cycleId": r.cycle_id, "programmeId": r.programme_id,
        "key": r.key, "value": r.value, "unit": r.unit, "source": r.source, "note": r.note,
        "updatedBy": r.updated_by, "updatedAt": r.updated_at,
    } for r in q.order_by(ScoreInput.key).all()]
    declared: dict[str, dict] = {}
    for crit in fw.criteria:
        for rule in (crit.rules or []):
            for inp in (rule.get("inputs") or []):
                declared.setdefault(inp["key"], {
                    "key": inp["key"], "label": inp.get("label", inp["key"]), "unit": inp.get("unit", ""),
                    "required": bool(inp.get("required", True)), "ruleId": rule.get("id"),
                    "criterionId": crit.code, "ruleType": rule.get("type"),
                })
    for inp in (fw.eligibility_rules or {}).get("requiredInputs") or []:
        key = str(inp.get("key") or "")
        if key:
            declared.setdefault(key, {
                "key": key, "label": inp.get("label", key), "unit": inp.get("unit", ""),
                "required": True, "ruleId": "eligibility", "criterionId": "ELIG", "ruleType": "eligibility",
                "min": inp.get("min"), "max": inp.get("max"),
            })
    return {
        "frameworkId": fw.id, "cycleId": cycle, "programmeId": programmeId or "all",
        "items": items, "declaredInputs": list(declared.values()),
    }


@router.put("/scoring/inputs")
def set_score_input(body: ScoreInputIn, user: User = Depends(require_roles("coordinator", "admin")), db: Session = Depends(get_db)):
    fw_id = body.frameworkId or str(get_setting(db, "activeFrameworkId", "") or "")
    fw = db.get(FrameworkVersion, fw_id) if fw_id else None
    if not fw:
        raise HTTPException(status_code=404, detail="Framework not found.")
    key = body.key.strip()
    if not re.fullmatch(r"[a-z][a-z0-9_]{1,60}", key):
        raise HTTPException(status_code=422, detail="Input key must use lowercase letters, digits and underscores.")
    declared = set()
    declared_defs: dict[str, dict] = {}
    for crit in fw.criteria:
        for rule in (crit.rules or []):
            for inp in (rule.get("inputs") or []):
                declared.add(inp["key"])
                declared_defs[inp["key"]] = inp
    for inp in (fw.eligibility_rules or {}).get("requiredInputs") or []:
        elig_key = str(inp.get("key") or "")
        if elig_key:
            declared.add(elig_key)
            declared_defs[elig_key] = inp
    if key not in declared:
        raise HTTPException(status_code=422, detail=f"Input '{key}' is not declared by any scoring rule or eligibility condition in this framework.")
    bounds = declared_defs.get(key) or {}
    if body.value != body.value or body.value in (float("inf"), float("-inf")):
        raise HTTPException(status_code=422, detail="Input value must be a finite number.")
    if bounds.get("min") is not None and body.value < float(bounds["min"]):
        raise HTTPException(status_code=422, detail=f"Input '{key}' must be at least {bounds['min']}.")
    if bounds.get("max") is not None and body.value > float(bounds["max"]):
        raise HTTPException(status_code=422, detail=f"Input '{key}' must be at most {bounds['max']}.")
    cycle = (body.cycleId or str(get_setting(db, "selectedAcademicYear", "2025-26"))).strip()
    programme = (body.programmeId or "ALL").strip()
    if fw.id == "fw-nba-2026" and key.startswith("shared_"):
        programme = "ALL"
    if body.value != body.value or body.value in (float("inf"), float("-inf")):
        raise HTTPException(status_code=422, detail="Input value must be a finite number.")
    row = db.query(ScoreInput).filter(
        ScoreInput.framework_id == fw.id, ScoreInput.cycle_id == cycle,
        ScoreInput.programme_id == programme, ScoreInput.key == key,
    ).first()
    if row is None:
        row = ScoreInput(
            id=f"SI-{uuid.uuid4().hex[:10]}", framework_id=fw.id, cycle_id=cycle, programme_id=programme,
            key=key, value=body.value, unit=body.unit.strip()[:30], source=body.source.strip()[:200],
            note=body.note.strip()[:500], updated_by=user.name, updated_at=now_iso(),
        )
        db.add(row)
    else:
        row.value = body.value
        row.unit = body.unit.strip()[:30] or row.unit
        row.source = body.source.strip()[:200] or row.source
        row.note = body.note.strip()[:500] or row.note
        row.updated_by = user.name
        row.updated_at = now_iso()
    log_audit(db, user, "Scoring input recorded", "Scoring input", f"{fw.id} · {cycle} · {programme} · {key}",
              f"Value set to {body.value:g} {body.unit}. Source: {body.source or 'not stated'}. Used by typed scoring rules for this framework/cycle/programme only.", None)
    db.commit()
    score = compute_scores(db, kind="readiness", persist=True, created_by=user.name,
                           programme_id=None if programme == "ALL" else programme)
    db.commit()
    return {"ok": True, "input": {
        "id": row.id, "frameworkId": row.framework_id, "cycleId": row.cycle_id, "programmeId": row.programme_id,
        "key": row.key, "value": row.value, "unit": row.unit, "source": row.source, "note": row.note,
        "updatedBy": row.updated_by, "updatedAt": row.updated_at,
    }, "scoring": score}


@router.get("/scoring/qualitative")
def list_qualitative(frameworkId: str = "", cycleId: str = "",
                     user: User = Depends(require_roles("coordinator", "admin")), db: Session = Depends(get_db)):
    fw_id = frameworkId or str(get_setting(db, "activeFrameworkId", "") or "")
    cycle = cycleId or str(get_setting(db, "selectedAcademicYear", "2025-26"))
    rows = db.query(QualitativeAssessment).filter(
        QualitativeAssessment.framework_id == fw_id, QualitativeAssessment.cycle_id == cycle
    ).order_by(QualitativeAssessment.created_at.desc()).all()
    return {"items": [{
        "id": q.id, "frameworkId": q.framework_id, "cycleId": q.cycle_id, "programmeId": q.programme_id,
        "criterionId": q.criterion_id, "subCode": q.sub_code, "reviewerId": q.reviewer_id,
        "reviewerName": q.reviewer_name, "reviewerRole": q.reviewer_role, "score": q.score,
        "maxScore": q.max_score, "rationale": q.rationale, "createdAt": q.created_at,
    } for q in rows]}


@router.post("/scoring/qualitative")
def record_qualitative(body: QualitativeAssessmentIn, user: User = Depends(require_roles("coordinator", "admin")), db: Session = Depends(get_db)):
    fw_id = body.frameworkId or str(get_setting(db, "activeFrameworkId", "") or "")
    fw = db.get(FrameworkVersion, fw_id) if fw_id else None
    if not fw:
        raise HTTPException(status_code=404, detail="Framework not found.")
    crit = next((c for c in fw.criteria if c.code == body.criterionId), None)
    if not crit:
        raise HTTPException(status_code=422, detail="Criterion not found in framework.")
    sub = (body.subCode or "").strip().upper()
    matching = [r for r in (crit.rules or []) if r.get("type") == "qualitative"
                and (r.get("target") == (sub or crit.code))]
    if not matching:
        raise HTTPException(status_code=422, detail="No qualitative rule matches this criterion/subcriterion.")
    allowed = set()
    for r in matching:
        allowed.update(r.get("reviewers") or ["coordinator", "admin"])
    if user.role not in allowed:
        raise HTTPException(status_code=403, detail=f"Your role ({user.role}) is not authorized to record this qualitative assessment.")
    if body.maxScore <= 0:
        raise HTTPException(status_code=422, detail="maxScore must be greater than 0.")
    if not (0 <= body.score <= body.maxScore):
        raise HTTPException(status_code=422, detail="Score must be between 0 and maxScore.")
    if len((body.rationale or "").strip()) < 5:
        raise HTTPException(status_code=422, detail="Add a short rationale for the qualitative assessment.")
    cycle = (body.cycleId or str(get_setting(db, "selectedAcademicYear", "2025-26"))).strip()
    programme = (body.programmeId or "ALL").strip()
    if fw.id == "fw-nba-2026" and crit.kind == "institution":
        programme = "ALL"
    row = QualitativeAssessment(
        id=f"QA-{uuid.uuid4().hex[:10]}", framework_id=fw.id, cycle_id=cycle, programme_id=programme,
        criterion_id=crit.code, sub_code=sub, reviewer_id=user.id, reviewer_name=user.name,
        reviewer_role=user.role, score=body.score, max_score=body.maxScore,
        rationale=body.rationale.strip()[:2000], created_at=now_iso(),
    )
    db.add(row)
    log_audit(db, user, "Qualitative assessment recorded", "Scoring rule", f"{fw.id} · {crit.code}",
              f"Qualitative evaluation by {user.name} ({user.role}): {body.score:g}/{body.maxScore:g}. Rationale: {body.rationale.strip()[:200]}", None)
    db.commit()
    score = compute_scores(db, kind="readiness", persist=True, created_by=user.name,
                           programme_id=None if programme == "ALL" else programme)
    db.commit()
    return {"ok": True, "assessment": {
        "id": row.id, "frameworkId": row.framework_id, "cycleId": row.cycle_id, "programmeId": row.programme_id,
        "criterionId": row.criterion_id, "subCode": row.sub_code, "reviewerName": row.reviewer_name,
        "reviewerRole": row.reviewer_role, "score": row.score, "maxScore": row.max_score,
        "rationale": row.rationale, "createdAt": row.created_at,
    }, "scoring": score}


# ===========================================================================
# Classification model evaluation and governed feedback
# ===========================================================================

@router.get("/classification/model")
def classification_model(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    from ..services.classifier import evaluate_model
    from ..services.documents import framework_criteria
    rows = framework_criteria(db)
    criteria = [{
        "code": c.code, "name": c.name, "short_name": c.short_name, "description": c.description,
        "reference": c.reference, "kind": c.kind, "subcriteria": c.subcriteria or [],
    } for c in rows]
    result = evaluate_model(criteria)
    result["feedbackCount"] = db.query(ClassificationFeedback).count()
    result["approvedFeedbackCount"] = db.query(ClassificationFeedback).filter(ClassificationFeedback.review_status == "approved").count()
    result["pendingFeedbackCount"] = db.query(ClassificationFeedback).filter(ClassificationFeedback.review_status == "pending").count()
    result["modelPolicy"] = (
        "The model runs locally on extracted text. Human verification is mandatory before evidence is approved. "
        "Corrections are stored as feedback and are not used for automatic retraining. A coordinator or administrator "
        "must review feedback and explicitly run controlled retraining; rejected feedback is never used."
    )
    return result


@router.get("/classification/feedback")
def classification_feedback(limit: int = Query(50, ge=1, le=200),
                            user: User = Depends(require_roles("coordinator", "admin")), db: Session = Depends(get_db)):
    rows = db.query(ClassificationFeedback).order_by(ClassificationFeedback.created_at.desc()).limit(limit).all()
    return {
        "items": [{
            "id": f.id, "documentId": f.document_id, "predictedCriterion": f.predicted_criterion,
            "predictedSub": f.predicted_sub, "predictedCategory": f.predicted_category,
            "correctedCriterion": f.corrected_criterion, "correctedSub": f.corrected_sub,
            "correctedCategory": f.corrected_category, "reviewerName": f.reviewer_name,
            "note": f.note, "reviewStatus": f.review_status or "pending", "reviewedBy": f.reviewed_by or "",
            "reviewedAt": f.reviewed_at, "createdAt": f.created_at,
        } for f in rows],
        "total": db.query(ClassificationFeedback).count(),
        "approvedCount": db.query(ClassificationFeedback).filter(ClassificationFeedback.review_status == "approved").count(),
        "pendingCount": db.query(ClassificationFeedback).filter(ClassificationFeedback.review_status == "pending").count(),
        "note": "Human corrections are retained for governed review. They are not applied to the model automatically.",
    }


@router.post("/classification/feedback/{feedback_id}/review")
def review_classification_feedback(feedback_id: str, body: FeedbackReviewIn,
                                    user: User = Depends(require_roles("coordinator", "admin")),
                                    db: Session = Depends(get_db)):
    fb = db.get(ClassificationFeedback, feedback_id)
    if not fb:
        raise HTTPException(status_code=404, detail="Classification feedback not found.")
    fb.review_status = body.decision
    fb.reviewed_by = user.name
    fb.reviewed_at = now_iso()
    if body.note:
        fb.note = (fb.note + " | " if fb.note else "") + f"Feedback review: {body.note.strip()[:300]}"
    log_audit(db, user, "Classification feedback reviewed", "Classification feedback", feedback_id,
              f"Marked {body.decision} for controlled retraining (correction {fb.predicted_criterion} -> {fb.corrected_criterion}). {body.note or ''}".strip())
    db.commit()
    return {"ok": True, "item": {
        "id": fb.id, "documentId": fb.document_id, "predictedCriterion": fb.predicted_criterion,
        "correctedCriterion": fb.corrected_criterion, "reviewStatus": fb.review_status,
        "reviewedBy": fb.reviewed_by, "reviewedAt": fb.reviewed_at, "note": fb.note,
    }}


@router.get("/classification/models")
def classification_models(user: User = Depends(require_roles("coordinator", "admin")), db: Session = Depends(get_db)):
    """Model version, training and activation history. File-backed and framework-scoped."""
    from ..services import classifier
    return classifier.get_model_history()


@router.post("/classification/rollback")
def rollback_classification_model(body: ModelRollbackIn, user: User = Depends(require_roles("coordinator", "admin")),
                                  db: Session = Depends(get_db)):
    """Activate a previous archived model version, or restore the base synthetic model."""
    if not body.confirm:
        raise HTTPException(status_code=422, detail="Set confirm=true to roll back the active model.")
    from ..services import classifier
    try:
        result = classifier.rollback_model(body.version)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Rollback failed: {exc.__class__.__name__}: {str(exc)[:160]}")
    log_audit(db, user, "Classification model rolled back", "Classification model", result["activeVersion"],
              f"Active classification model changed to {result['activeVersion']} (requested {body.version or 'base'}). Previous artifact retained in history.")
    notify(db, "Classification model rolled back", f"{user.name} rolled back the active classification model to {result['activeVersion']}.", "system", "/classification")
    db.commit()
    return {"ok": True, "rollback": result, "history": classifier.get_model_history()}


@router.post("/classification/retrain")
def retrain_classification_model(body: RetrainIn, user: User = Depends(require_roles("coordinator", "admin")),
                                 db: Session = Depends(get_db)):
    """Controlled retraining from approved reviewer feedback only. The model is never changed automatically."""
    if not body.confirm:
        raise HTTPException(status_code=422, detail="Set confirm=true to start controlled retraining.")
    from ..services import classifier
    from ..services.documents import framework_criteria
    rows = framework_criteria(db)
    criteria = [{
        "code": c.code, "name": c.name, "short_name": c.short_name, "description": c.description,
        "reference": c.reference, "kind": c.kind, "subcriteria": c.subcriteria or [],
    } for c in rows]
    if not criteria:
        raise HTTPException(status_code=422, detail="No active framework criteria are available for training.")
    min_samples = body.minSamples if body.minSamples is not None else 3
    min_samples = max(1, min(50, int(min_samples)))
    approved = db.query(ClassificationFeedback).filter(ClassificationFeedback.review_status == "approved").all()
    samples: list[dict] = []
    used_ids: list[str] = []
    for fb in approved:
        doc = db.get(Document, fb.document_id)
        if not doc:
            continue
        text = (doc.extracted_text or doc.excerpt or f"{doc.title}\n{doc.file_name}").strip()
        if len(text) < 20:
            continue
        samples.append({
            "feedback_id": fb.id, "text": text, "criterion": fb.corrected_criterion,
            "category": fb.corrected_category or doc.category or "",
        })
        used_ids.append(fb.id)
    if len(samples) < min_samples:
        raise HTTPException(status_code=422, detail=f"At least {min_samples} approved feedback sample(s) with usable document text are needed; found {len(samples)}. Review feedback first.")
    before_eval = classifier.evaluate_model(criteria)
    try:
        meta = classifier.retrain_from_feedback(criteria, samples)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Retraining failed: {exc.__class__.__name__}: {str(exc)[:160]}")
    evaluation = classifier.evaluate_model(criteria)
    classifier.record_evaluation(meta["modelVersion"], evaluation)
    before_acc = (before_eval.get("metrics") or {}).get("accuracy")
    after_acc = (evaluation.get("metrics") or {}).get("accuracy")
    degraded = bool(before_acc is not None and after_acc is not None and after_acc < before_acc)
    comparison = {
        "beforeAccuracy": before_acc, "afterAccuracy": after_acc,
        "deltaAccuracy": (round(after_acc - before_acc, 4) if before_acc is not None and after_acc is not None else None),
        "degradedOnSyntheticHeldOut": degraded,
        "note": "Explicit coordinator/admin confirmation is the authorization for activation. A degraded synthetic score is reported as a warning, not silently accepted.",
    }
    log_audit(db, user, "Classification model retrained", "Classification model", meta["modelVersion"],
              f"Controlled retraining from {meta['feedbackSamples']} approved feedback sample(s) ({', '.join(used_ids[:10])}); "
              f"activation of the new local artifact succeeded. Held-out accuracy before {before_acc}, after {after_acc}. "
              "Synthetic held-out evaluation does not measure real-world accuracy.")
    notify(db, "Classification model retrained", f"{user.name} ran controlled retraining with {meta['feedbackSamples']} approved reviewer correction(s). Version {meta['modelVersion']}.", "system", "/classification")
    db.commit()
    return {"ok": True, "model": meta, "evaluation": evaluation, "evaluationComparison": comparison,
            "degradedWarning": degraded,
            "history": classifier.get_model_history(),
            "note": "The retrained model is active for this framework only. Synthetic held-out metrics remain a wording test, not real-world accuracy. Use rollback to restore a previous version."}


# ===========================================================================
# ERP REST synchronisation (read-only, preview only, administrator)
# ===========================================================================

@router.get("/erp/syncs")
def list_erp_syncs(connectionId: str = "", limit: int = Query(50, ge=1, le=200),
                   user: User = Depends(require_roles("admin", "coordinator")), db: Session = Depends(get_db)):
    q = db.query(ErpSyncLog)
    if connectionId:
        q = q.filter(ErpSyncLog.connection_id == connectionId)
    rows = q.order_by(ErpSyncLog.started_at.desc()).limit(limit).all()
    return {"items": [erp_sync_out(r) for r in rows]}


@router.post("/erp/connections/{connection_id}/sync")
def sync_erp_connection(connection_id: str, body: ErpSyncIn, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    conn = db.get(ErpConnection, connection_id)
    if not conn:
        raise HTTPException(status_code=404, detail="ERP connection not found.")
    if conn.kind != "rest_api":
        raise HTTPException(status_code=422, detail="This connection is a file connector. Use Import preview for CSV/XLSX files.")
    if body.entity not in ERP_ENTITIES:
        raise HTTPException(status_code=422, detail="Unknown data entity.")
    if body.mapping:
        try:
            validate_erp_mapping(body.mapping, body.entity, None)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc))
    log = ErpSyncLog(
        id=f"SYNC-{uuid.uuid4().hex[:8]}", connection_id=conn.id, entity=body.entity,
        status="running", mode=body.mode, params={"mapping": body.mapping} if body.mapping else {},
        created_by=user.name, started_at=now_iso(),
    )
    db.add(log)
    db.commit()
    result = run_erp_sync(db, log.id, user)
    return {"ok": result["status"] == "success", "sync": result}


@router.get("/erp/syncs/{sync_id}")
def get_erp_sync(sync_id: str, user: User = Depends(require_roles("admin", "coordinator")), db: Session = Depends(get_db)):
    log = db.get(ErpSyncLog, sync_id)
    if not log:
        raise HTTPException(status_code=404, detail="ERP sync log not found.")
    return {"sync": erp_sync_out(log)}


@router.post("/erp/syncs/{sync_id}/retry")
def retry_erp_sync(sync_id: str, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    old = db.get(ErpSyncLog, sync_id)
    if not old:
        raise HTTPException(status_code=404, detail="ERP sync log not found.")
    if old.status not in ("failed", "cancelled", "success"):
        raise HTTPException(status_code=409, detail="Sync is still running and cannot be retried.")
    new = ErpSyncLog(
        id=f"SYNC-{uuid.uuid4().hex[:8]}", connection_id=old.connection_id, entity=old.entity,
        status="running", mode=old.mode, params=old.params or {}, created_by=user.name, started_at=now_iso(),
    )
    db.add(new)
    log_audit(db, user, "ERP sync retried", "ERP sync", new.id, f"Retry of {old.id} ({old.entity}, {old.mode}).", None)
    db.commit()
    result = run_erp_sync(db, new.id, user)
    return {"ok": result["status"] == "success", "sync": result, "retriedFrom": old.id}


@router.post("/erp/syncs/{sync_id}/cancel")
def cancel_erp_sync(sync_id: str, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    log = db.get(ErpSyncLog, sync_id)
    if not log:
        raise HTTPException(status_code=404, detail="ERP sync log not found.")
    if log.status != "running":
        raise HTTPException(status_code=409, detail=f"Sync is already {log.status} and cannot be cancelled.")
    log.status = "cancelled"
    log.error = "Cancellation requested by administrator."
    log.finished_at = now_iso()
    log_audit(db, user, "ERP sync cancellation requested", "ERP sync", log.id, f"Cancellation requested for {log.entity} sync.", None)
    db.commit()
    return {"ok": True, "sync": erp_sync_out(log)}
