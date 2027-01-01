"""Seed the database from the approved synthetic demonstration dataset (app/seed_data.json)."""
from __future__ import annotations

import json
from pathlib import Path

from sqlalchemy.orm import Session

from . import models
from .models import now_iso
from .security import hash_password
from .services import set_setting

SEED_FILE = Path(__file__).resolve().parent / "seed_data.json"
DEMO_PASSWORD = "evident2026"

EXTRA_USERS = [
    {
        "id": "u-fac", "name": "Priya Sharma", "email": "priya.sharma@demo-polytechnic.edu.in", "role": "faculty",
        "title": "Lecturer, Computer Engineering", "departmentId": "CSE", "status": "active", "lastActive": "",
        "initials": "PS", "accent": "#788B50",
    },
    {
        "id": "u-fac-mech", "name": "Amit Patil", "email": "amit.patil@demo-polytechnic.edu.in", "role": "faculty",
        "title": "Lecturer, Mechanical Engineering", "departmentId": "MECH", "status": "active", "lastActive": "",
        "initials": "AP", "accent": "#8A6A3F",
    },
]

DEFAULT_SETTINGS = {
    "compactTables": False,
    "deadline": "2026-12-31",
    "lowConfidenceThreshold": 70,
    "ocrEnabled": True,
    "notifyOnGap": True,
    "preserveSnapshots": True,
    "selectedAcademicYear": "2025-26",
    "selectedProgramId": "all",
    "activeFrameworkId": "fw-2-4",
    "currentCycleId": "2025-26",
    "sidebarCollapsed": False,
    "reminderScheduleMinutes": 60,
    "reminderLeadDays": 3,
    "emailReminders": False,
    "backupRetentionDays": 14,
    "backupIntervalHours": 24,
    "backupAutoEnabled": True,
    "erpReadOnly": True,
}


def _criteria_from_seed(criteria: list[dict]) -> list[dict]:
    out = []
    for idx, c in enumerate(criteria):
        subs = []
        for i, item in enumerate(c.get("checklist") or []):
            subs.append({
                "code": f"{c['id']}.{i + 1}",
                "label": item.get("label", ""),
                "hint": item.get("hint", ""),
                "requiredEvidence": True,
            })
        out.append({
            "code": c["id"], "name": c["name"], "short_name": c.get("shortName", c["name"]),
            "max_marks": float(c.get("maxMarks", 0)), "kind": c.get("kind", "program"),
            "description": c.get("description", ""), "reference": c.get("reference", ""),
            "subcriteria": subs, "checklist": c.get("checklist", []), "sort_order": idx,
        })
    return out


def seed_database(db: Session, force: bool = False) -> bool:
    """Create demonstration data if the database is empty. Returns True when seeding happened."""
    existing = db.query(models.User).count()
    if existing > 0 and not force:
        return False
    if force:
        # Order respects foreign keys
        for model in (
            models.AttainmentFinding, models.AttainmentMapping, models.AttainmentRecord, models.AttainmentDataset,
            models.Job, models.ErpRecord, models.ErpSyncLog, models.ErpImport, models.ErpConnection, models.BackupRecord,
            models.SupportMessage, models.SupportTicket, models.TaskComment, models.TaskEvidence, models.Task,
            models.Reminder, models.ScoreCalculation, models.ScoreInput, models.QualitativeAssessment,
            models.ClassificationFeedback, models.Notification, models.AuditEvent,
            models.ConflictGroup, models.SarDraft, models.DocumentVersion, models.Document, models.Gap,
            models.CoverageCell, models.SharedCoverage, models.BaseMark, models.Snapshot, models.Milestone,
            models.Setting, models.FrameworkCriterion, models.AccreditationCycle, models.FrameworkVersion,
            models.Program, models.User, models.Department,
        ):
            db.query(model).delete()
        db.flush()
        # reset sequences if any (none for string PKs)

    data = json.loads(SEED_FILE.read_text(encoding="utf-8"))
    pw_hash = hash_password(DEMO_PASSWORD)

    for d in data["DEPARTMENTS"]:
        db.add(models.Department(
            id=d["id"], name=d["name"], short_name=d["shortName"], hod=d.get("hod", ""),
            program_name=d.get("programName", ""), intake=d.get("intake", 60),
            established=d.get("established", 2026), accent=d.get("accent", "#556B2F"),
        ))
    db.flush()

    for p in data["PROGRAMS"]:
        db.add(models.Program(id=p["id"], name=p["name"], department_id=p["departmentId"], level=p.get("level", "Diploma")))

    for u in data["USERS"] + EXTRA_USERS:
        db.add(models.User(
            id=u["id"], name=u["name"], email=u["email"].lower(), password_hash=pw_hash, role=u["role"],
            title=u.get("title", ""), department_id=u.get("departmentId"), status=u.get("status", "active"),
            last_active=u.get("lastActive", ""), initials=u.get("initials", ""), accent=u.get("accent", "#556B2F"),
        ))

    # Frameworks (version-controlled, database-driven). The reference configuration is explicitly a demo configuration.
    crits = _criteria_from_seed(data["CRITERIA"])
    total_marks = sum(c["max_marks"] for c in crits)
    seed_fw = {f["id"]: f for f in data["FRAMEWORK_VERSIONS"]}
    fw24 = seed_fw.get("fw-2-4", {})
    fw_versions = [
        models.FrameworkVersion(
            id="fw-2-4", label=fw24.get("label", "Reference Framework v2.4 (working)"),
            sar_version=fw24.get("sarVersion", "SAR 2023 — reference extract"),
            effective_cycle=fw24.get("effectiveCycle", "2025–26"), effective_date=None, status="published",
            source_reference="DEMONSTRATION CONFIGURATION — official NBA SAR/framework extract not supplied or confirmed",
            publication_info="Historical diploma-engineering reference structure (9 criteria, 1000 marks) included for demonstration only. "
                             "It must be validated against the current official NBA framework for the relevant diploma programme before real use.",
            notes=fw24.get("notes", ""), total_marks=total_marks, is_demo_configuration=True,
            created_at=fw24.get("createdAt", "2026-09-20"), created_by="Meera Iyer", approved_by=None, approved_at=None,
            criteria=[models.FrameworkCriterion(**c) for c in crits],
        ),
        models.FrameworkVersion(
            id="fw-2-3", label=seed_fw.get("fw-2-3", {}).get("label", "Reference Framework v2.3"),
            sar_version="SAR 2023 — reference extract", effective_cycle="2024–25", effective_date=None, status="archived",
            source_reference="DEMONSTRATION CONFIGURATION — superseded working draft",
            publication_info="Earlier synthetic draft retained for version history. Not used for scoring.",
            notes=seed_fw.get("fw-2-3", {}).get("notes", ""), total_marks=total_marks, is_demo_configuration=True,
            created_at="2026-08-12", created_by="Meera Iyer", approved_by=None, approved_at=None,
            criteria=[models.FrameworkCriterion(**{**c, "max_marks": c["max_marks"]}) for c in crits[:-1]] +
                     [models.FrameworkCriterion(**{**crits[-1], "sort_order": 8})],
        ),
    ]
    db.add_all(fw_versions)
    db.flush()
    db.add(models.AccreditationCycle(id="2025-26", label="2025–26", framework_id="fw-2-4", status="active", created_at="2026-07-01"))
    db.add(models.AccreditationCycle(id="2024-25", label="2024–25", framework_id="fw-2-3", status="closed", created_at="2025-07-01"))

    for s in data["SNAPSHOTS"]:
        db.add(models.Snapshot(
            id=s["id"], label=s["label"], short_label=s["shortLabel"], date=s["date"], readiness=s["readiness"],
            marks=s["marks"], evidence_count=s["evidenceCount"], gaps_open=s["gapsOpen"], gaps_resolved=s["gapsResolved"],
            note=s.get("note", ""), state=s.get("state", "complete"),
        ))
    for m in data["MILESTONES"]:
        db.add(models.Milestone(id=m["id"], label=m["label"], short=m["short"], date=m["date"], state=m.get("state", "upcoming"),
                                checkpoint=m.get("checkpoint", ""), description=m.get("description", "")))

    doc_fields = {
        "id", "title", "fileName", "fileType", "sizeKb", "departmentId", "criterionId", "subItem", "academicYear",
        "semester", "category", "evidenceDate", "uploadedAt", "uploadedBy", "status", "confidence", "version",
        "reviewer", "description", "excerpt", "pages", "flagged", "supportsGapId", "reviewFlag", "processingStage",
        "uploadSource", "extractionNote", "isDemoSeed",
    }
    users_by_name = {u.name: u.id for u in db.query(models.User).all()}
    for d in data["DOCS"]:
        assert set(d.keys()) <= doc_fields, set(d.keys()) - doc_fields
        db.add(models.Document(
            id=d["id"], title=d["title"], file_name=d["fileName"], storage_key=None, sha256=None, mime=None,
            file_type={"image": "image"}.get(d["fileType"], d["fileType"]), size_kb=d.get("sizeKb", 0),
            department_id=d["departmentId"], criterion_id=d["criterionId"], sub_item=d.get("subItem", ""),
            academic_year=d.get("academicYear", "2025-26"), semester=d.get("semester", ""), category=d.get("category", "Other"),
            evidence_date=d.get("evidenceDate", ""), uploaded_at=d.get("uploadedAt", now_iso()),
            uploaded_by=d.get("uploadedBy", ""), uploaded_by_id=users_by_name.get(d.get("uploadedBy", "")),
            status=d.get("status", "review"), processing_status="processed" if d.get("status") != "processing" else "needs_review",
            confidence=float(d.get("confidence", 0) or 0), confidence_kind="demo_seed_estimate", version=d.get("version", 1),
            reviewer=d.get("reviewer"), description=d.get("description", ""), excerpt=d.get("excerpt", ""),
            pages=d.get("pages", 1), flagged=d.get("flagged"), supports_gap_id=d.get("supportsGapId"),
            review_flag=d.get("reviewFlag"), upload_source=d.get("uploadSource", "web"),
            extraction_note=d.get("extractionNote", ""), quality_status="passed" if d.get("status") == "verified" else "pending",
            quality_issues=[], extracted_text=d.get("excerpt", ""), extracted_meta={}, classification={},
            is_demo_seed=True,
        ))

    for g in data["GAPS"]:
        db.add(models.Gap(
            id=g["id"], criterion_id=g["criterionId"], department_id=g["departmentId"], title=g["title"],
            requirement=g.get("requirement", ""), current_condition=g.get("currentCondition", ""),
            why_matters=g.get("whyMatters", ""), recommended_action=g.get("recommendedAction", ""),
            priority=g.get("priority", "medium"), marks_potential=g.get("marksPotential", 0),
            coverage_delta=g.get("coverageDelta", 0), owner=g.get("owner", ""), due_date=g.get("dueDate", ""),
            status=g.get("status", "open"), category=g.get("category", "missing"), assigned_to=g.get("assignedTo"),
            linked_replacement_doc_id=g.get("linkedReplacementDocId"), evidence_doc_ids=g.get("evidenceDocIds", []),
            created_at=g.get("createdAt", now_iso()), resolved_at=g.get("resolvedAt"),
            applied_to_score=bool(g.get("appliedToScore", False)), resolution_history=g.get("resolutionHistory", []),
        ))

    matrix = data["INITIAL_MATRIX"]
    for dept, row in matrix.items():
        for crit, val in row.items():
            db.add(models.CoverageCell(department_id=dept, criterion_id=crit, value=val))
    db.add(models.SharedCoverage(criterion_id="C8", value=72))
    db.add(models.SharedCoverage(criterion_id="C9", value=75))
    for crit, val in data["INITIAL_BASE_MARKS"].items():
        db.add(models.BaseMark(criterion_id=crit, value=val))

    for n in data["NOTIFICATIONS"]:
        db.add(models.Notification(
            id=n["id"], title=n["title"], body=n["body"], type=n.get("type", "system"),
            created_at=n.get("createdAt", now_iso()), read_at=n.get("readAt"), route=n.get("route", "/"),
        ))
    for a in data["AUDIT"]:
        db.add(models.AuditEvent(
            id=a["id"], at=a["at"], user_id=a.get("userId", "system"), user_name=a.get("userName", ""),
            role=a.get("role", "system"), action=a["action"], record_type=a.get("recordType", ""),
            record_label=a.get("recordLabel", ""), department_id=a.get("departmentId"), details=a.get("details", ""),
        ))
    for c in data["CONFLICT_GROUPS"]:
        db.add(models.ConflictGroup(
            id=c["id"], type=c.get("type", "duplicate"), title=c["title"], summary=c.get("summary", ""),
            doc_ids=c.get("docIds", []), criterion_id=c.get("criterionId", "C1"), department_id=c.get("departmentId", "CSE"),
            recommended_action=c.get("recommendedAction", ""), status=c.get("status", "open"), resolved_note=c.get("resolvedNote"),
        ))

    for key, value in DEFAULT_SETTINGS.items():
        db.add(models.Setting(key=key, value=value))

    # Source-verified official NBA SAR (January 2026) framework version. Kept separate from
    # the active demonstration framework until an administrator explicitly activates it.
    from .official_framework import ensure_official_framework
    from .official_framework_2019 import ensure_official_framework_2019
    from .services.attainment import ensure_demo_attainment
    ensure_official_framework(db)
    ensure_official_framework_2019(db)
    ensure_demo_attainment(db)

    db.commit()
    # Record the baseline calculation so score history starts with the approved demonstration state.
    try:
        from .services.engine import compute_scores
        compute_scores(db, kind="readiness", persist=True, created_by="Evident seed baseline")
        db.commit()
    except Exception:
        db.rollback()
    return True


def ensure_seed(db: Session) -> None:
    """Initialize reference data. Demo records are created only when demo accounts are enabled."""
    from .config import get_settings
    try:
        if get_settings().demo_accounts:
            seed_database(db, force=False)
        else:
            # Production / clean institutional start: reference frameworks only, no fictional users or records.
            existing = db.query(models.User).count()
            if existing == 0:
                set_setting(db, "activeFrameworkId", "fw-nba-2019")
                set_setting(db, "reminderScheduleMinutes", 60)
                set_setting(db, "backupAutoEnabled", getattr(get_settings(), "backup_auto_enabled", True))
        from .official_framework import ensure_official_framework
        from .official_framework_2019 import ensure_official_framework_2019
        from .services.attainment import ensure_demo_attainment
        if ensure_official_framework(db):
            db.commit()
        if ensure_official_framework_2019(db):
            db.commit()
        if get_settings().demo_accounts and ensure_demo_attainment(db):
            db.commit()
        db.commit()
    except Exception:
        db.rollback()
        raise
