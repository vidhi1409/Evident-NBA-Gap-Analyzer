"""Serialise database rows to the response shapes used by the Evident frontend."""
from __future__ import annotations

from sqlalchemy.orm import Session

from .models import (
    AuditEvent, BaseMark, ConflictGroup, CoverageCell, Department, Document, FrameworkVersion, Gap, Milestone,
    Notification, Program, SarDraft, Setting, SharedCoverage, Snapshot, User,
)


def user_out(u: User) -> dict:
    return {
        "id": u.id, "name": u.name, "email": u.email, "password": "", "role": u.role, "title": u.title,
        "departmentId": u.department_id, "status": u.status, "lastActive": u.last_active,
        "initials": u.initials, "accent": u.accent, "language": u.language,
    }


def dept_out(d: Department) -> dict:
    return {
        "id": d.id, "name": d.name, "shortName": d.short_name, "hod": d.hod, "programName": d.program_name,
        "intake": d.intake, "established": d.established, "accent": d.accent,
    }


def program_out(p: Program) -> dict:
    return {"id": p.id, "name": p.name, "departmentId": p.department_id, "level": p.level}


def framework_status_out(f: FrameworkVersion) -> str:
    if f.status == "published":
        return "provisional" if (f.is_demo_configuration or not f.approved_by) else "approved"
    return f.status


def framework_out(f: FrameworkVersion) -> dict:
    from .services.rules import framework_validation_status
    return {
        "id": f.id, "label": f.label, "sarVersion": f.sar_version, "effectiveCycle": f.effective_cycle,
        "effectiveDate": f.effective_date, "status": framework_status_out(f), "rawStatus": f.status,
        "createdAt": f.created_at, "createdBy": f.created_by, "approvedBy": f.approved_by, "approvedAt": f.approved_at,
        "notes": f.notes, "totalMarks": f.total_marks, "isDemoConfiguration": bool(f.is_demo_configuration),
        "sourceReference": f.source_reference, "publicationInfo": f.publication_info,
        "documentName": f.document_name, "programmeScope": f.programme_scope or [],
        "eligibilityRules": f.eligibility_rules or {},
        "validation": framework_validation_status(f),
    }


def doc_out(d: Document) -> dict:
    return {
        "id": d.id, "title": d.title, "fileName": d.file_name, "fileType": d.file_type, "sizeKb": d.size_kb,
        "departmentId": d.department_id, "criterionId": d.criterion_id, "subItem": d.sub_item or "",
        "academicYear": d.academic_year, "semester": d.semester, "category": d.category,
        "subCode": d.sub_code or "", "ocrMeta": d.ocr_meta or {}, "processingHistory": d.processing_history or [],
        "evidenceDate": d.evidence_date, "uploadedAt": d.uploaded_at, "uploadedBy": d.uploaded_by,
        "status": d.status, "confidence": d.confidence, "confidenceKind": d.confidence_kind, "version": d.version,
        "reviewer": d.reviewer, "description": d.description, "excerpt": d.excerpt, "pages": d.pages,
        "flagged": d.flagged, "supportsGapId": d.supports_gap_id, "reviewFlag": d.review_flag,
        "uploadSource": d.upload_source, "extractionNote": d.extraction_note, "isDemoSeed": d.is_demo_seed,
        "storageKey": d.storage_key, "sha256": d.sha256, "processingStatus": d.processing_status,
        "processingError": d.processing_error, "qualityStatus": d.quality_status, "qualityIssues": d.quality_issues or [],
        "classification": d.classification or {}, "extractedMeta": d.extracted_meta or {},
        "expiryDate": d.expiry_date, "replacesDocId": d.replaces_doc_id,
        "hasFile": bool(d.storage_key), "deletedAt": d.deleted_at,
    }


def gap_out(g: Gap) -> dict:
    return {
        "id": g.id, "criterionId": g.criterion_id, "departmentId": g.department_id, "title": g.title,
        "requirement": g.requirement, "currentCondition": g.current_condition, "whyMatters": g.why_matters,
        "recommendedAction": g.recommended_action, "priority": g.priority, "marksPotential": g.marks_potential,
        "coverageDelta": g.coverage_delta, "owner": g.owner, "dueDate": g.due_date, "status": g.status,
        "category": g.category, "assignedTo": g.assigned_to, "linkedReplacementDocId": g.linked_replacement_doc_id,
        "evidenceDocIds": g.evidence_doc_ids or [], "createdAt": g.created_at, "resolvedAt": g.resolved_at,
        "appliedToScore": bool(g.applied_to_score), "resolutionHistory": g.resolution_history or [],
    }


def notification_out(n: Notification) -> dict:
    return {
        "id": n.id, "title": n.title, "body": n.body, "type": n.type, "createdAt": n.created_at,
        "readAt": n.read_at, "route": n.route, "departmentId": n.department_id, "reminderId": n.reminder_id,
    }


def audit_out(a: AuditEvent) -> dict:
    return {
        "id": a.id, "at": a.at, "userId": a.user_id, "userName": a.user_name, "role": a.role, "action": a.action,
        "recordType": a.record_type, "recordLabel": a.record_label, "departmentId": a.department_id, "details": a.details,
    }


def task_out(t) -> dict:
    return {
        "id": t.id, "title": t.title, "description": t.description, "instructions": t.instructions,
        "criterionId": t.criterion_id, "gapId": t.gap_id, "departmentId": t.department_id,
        "assigneeId": t.assignee_id, "assigneeName": t.assignee_name, "createdById": t.created_by_id,
        "createdByName": t.created_by_name, "priority": t.priority, "startDate": t.start_date,
        "dueDate": t.due_date, "status": t.status, "progress": t.progress, "createdAt": t.created_at,
        "updatedAt": t.updated_at, "submittedAt": t.submitted_at, "completedAt": t.completed_at,
        "reviewNote": t.review_note,
    }


def state_snapshot(db: Session, user: User) -> dict:
    """Build the full workspace snapshot the existing approved frontend consumes, scoped to the signed-in role."""
    settings = {s.key: s.value for s in db.query(Setting).all()}
    all_docs = db.query(Document).filter(Document.deleted_at.is_(None)).order_by(Document.uploaded_at.desc()).all()
    all_gaps = db.query(Gap).all()
    conflicts = db.query(ConflictGroup).all()
    notifications = db.query(Notification).order_by(Notification.created_at.desc()).all()
    is_scoped = user.role in ("hod", "faculty")
    dept = user.department_id

    if is_scoped:
        docs = [d for d in all_docs if d.department_id == dept]
        gaps = [g for g in all_gaps if g.department_id == dept]
        conflicts = [c for c in conflicts if c.department_id == dept]
        notifications = [n for n in notifications if n.department_id in (None, dept)]
    else:
        docs, gaps = all_docs, all_gaps

    matrix: dict[str, dict[str, float]] = {}
    for c in db.query(CoverageCell).all():
        matrix.setdefault(c.department_id, {})[c.criterion_id] = c.value
    shared = {s.criterion_id: s.value for s in db.query(SharedCoverage).all()}
    base_marks = {b.criterion_id: b.value for b in db.query(BaseMark).all()}

    active_fw_id = settings.get("activeFrameworkId") or "fw-2-4"
    fws = db.query(FrameworkVersion).order_by(FrameworkVersion.created_at.desc()).all()
    active_fw = next((f for f in fws if f.id == active_fw_id), fws[0] if fws else None)

    criteria = []
    if active_fw:
        for c in active_fw.criteria:
            criteria.append({
                "id": c.code, "name": c.name, "shortName": c.short_name, "maxMarks": c.max_marks, "kind": c.kind,
                "description": c.description, "reference": c.reference,
                "checklist": [{"id": s.get("code", ""), "label": s.get("label", ""), "hint": s.get("hint", "")}
                              for s in (c.subcriteria or [])],
                "subcriteria": c.subcriteria or [],
                "rules": c.rules or [],
            })

    app_settings = {
        "compactTables": bool(settings.get("compactTables", False)),
        "deadline": settings.get("deadline", "2026-12-31"),
        "lowConfidenceThreshold": settings.get("lowConfidenceThreshold", 70),
        "ocrEnabled": bool(settings.get("ocrEnabled", True)),
        "notifyOnGap": bool(settings.get("notifyOnGap", True)),
        "preserveSnapshots": bool(settings.get("preserveSnapshots", True)),
        "reminderScheduleMinutes": settings.get("reminderScheduleMinutes", 60),
        "reminderLeadDays": settings.get("reminderLeadDays", 3),
        "emailReminders": bool(settings.get("emailReminders", False)),
        "backupRetentionDays": settings.get("backupRetentionDays", 14),
        "backupIntervalHours": settings.get("backupIntervalHours", 24),
        "backupAutoEnabled": bool(settings.get("backupAutoEnabled", True)),
        "activeFrameworkId": active_fw_id,
        "institutionName": settings.get("institutionName", ""),
        "language": user.language,
    }

    return {
        "version": 1,
        "currentUserId": user.id,
        "selectedAcademicYear": settings.get("selectedAcademicYear", "2025-26"),
        "selectedProgramId": settings.get("selectedProgramId", "all"),
        "departments": [dept_out(d) for d in db.query(Department).all()],
        "programs": [program_out(p) for p in db.query(Program).all()],
        "users": [user_out(u) for u in db.query(User).order_by(User.name).all()],
        "criteria": criteria,
        "docs": [doc_out(d) for d in docs],
        "gaps": [gap_out(g) for g in gaps],
        "matrix": matrix,
        "sharedCoverage": {"C8": shared.get("C8", 0), "C9": shared.get("C9", 0)},
        "baseMarks": base_marks,
        "snapshots": [
            {"id": s.id, "label": s.label, "shortLabel": s.short_label, "date": s.date, "readiness": s.readiness,
             "marks": s.marks, "evidenceCount": s.evidence_count, "gapsOpen": s.gaps_open,
             "gapsResolved": s.gaps_resolved, "note": s.note, "state": s.state,
             "type": getattr(s, "snake_type", None) or "manual",
             "programmeId": getattr(s, "programme_id", None) or "all",
             "departmentId": getattr(s, "department_id", None),
             "frameworkId": getattr(s, "framework_id", None) or "",
             "cycleLabel": getattr(s, "cycle_label", None) or "",
             "createdBy": getattr(s, "created_by", None) or "",
             "createdAt": getattr(s, "created_at", None) or "",
             "payload": getattr(s, "payload", None) or {}}
            for s in db.query(Snapshot).order_by(Snapshot.date, Snapshot.created_at).all()
        ],
        "milestones": [
            {"id": m.id, "label": m.label, "short": m.short, "date": m.date, "state": m.state,
             "checkpoint": m.checkpoint, "description": m.description}
            for m in db.query(Milestone).all()
        ],
        "notifications": [notification_out(n) for n in notifications],
        "audit": [audit_out(a) for a in db.query(AuditEvent).order_by(AuditEvent.at.desc()).limit(400).all()
                  if (not is_scoped or a.department_id in (None, dept))],
        "conflictGroups": [
            {"id": c.id, "type": c.type, "title": c.title, "summary": c.summary, "docIds": c.doc_ids or [],
             "criterionId": c.criterion_id, "departmentId": c.department_id, "recommendedAction": c.recommended_action,
             "status": c.status, "resolvedNote": c.resolved_note}
            for c in conflicts
        ],
        "frameworkVersions": [framework_out(f) for f in fws],
        "activeFrameworkId": active_fw_id,
        "sarDrafts": [
            {"criterionId": s.criterion_id, "text": s.text, "updatedAt": s.updated_at, "updatedBy": s.updated_by}
            for s in db.query(SarDraft).all()
        ],
        "settings": app_settings,
    }
