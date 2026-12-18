"""Scoring engine, reminder scheduler, backup/recovery and ERP import helpers."""
from __future__ import annotations

import base64
import csv
import io
import json
import os
import re
import shutil
import smtplib
import subprocess
import tempfile
import uuid
import zipfile
from datetime import date, datetime, timedelta
from email.message import EmailMessage
from pathlib import Path

from sqlalchemy import func
from sqlalchemy.orm import Session

from ..config import BASE_DIR, get_settings
from ..database import engine, SessionLocal
from ..models import (
    AuditEvent, BackupRecord, BaseMark, CoverageCell, Department, Document, ErpConnection, ErpImport, ErpRecord,
    FrameworkCriterion, FrameworkVersion, Gap, Reminder, ScoreCalculation, Setting, SharedCoverage, Task, User,
    now_iso,
)
from . import get_setting, log_audit, notify, set_setting
from .documents import framework_criteria, storage_root


# ===========================================================================
# Scoring engine (database-driven, explainable, provisional until framework validated)
# ===========================================================================

def _framework_for_scoring(db: Session) -> FrameworkVersion | None:
    active_id = get_setting(db, "activeFrameworkId")
    if active_id:
        fw = db.get(FrameworkVersion, active_id)
        if fw:
            return fw
    return db.query(FrameworkVersion).filter(FrameworkVersion.status == "published").order_by(FrameworkVersion.created_at.desc()).first()


def compute_scores(db: Session, *, kind: str = "readiness", persist: bool = True, created_by: str = "system",
                   scenario_resolved_gap_ids: list[str] | None = None) -> dict:
    """Deterministic scoring under the active working framework.

    Separation of concepts:
      * readiness  = weighted evidence-coverage indicator (internal, 0-100)
      * marks      = provisional marks under the working framework rules
      * what-if    = hypothetical scenario (never stored as readiness)
    The current reference framework is a demonstration configuration, so results are always
    flagged provisional until an authorised administrator confirms an official framework.
    """
    fw = _framework_for_scoring(db)
    cycle_label = str(get_setting(db, "selectedAcademicYear", "2025-26"))
    if not fw:
        return {"readiness": 0, "marks": 0, "maxMarks": 0, "provisional": True, "frameworkId": None,
                "criterionScores": {}, "criterionCoverage": {}, "projectedMax": 0, "breakdown": [],
                "cycleLabel": cycle_label, "error": "No framework is configured."}
    criteria = framework_criteria(db, fw.id)
    provisional = bool(fw.is_demo_configuration) or not fw.approved_by or fw.status != "published"

    depts = [d.id for d in db.query(Department).all()]
    cells = {(c.department_id, c.criterion_id): c.value for c in db.query(CoverageCell).all()}
    shared = {s.criterion_id: s.value for s in db.query(SharedCoverage).all()}
    bases = {b.criterion_id: b.value for b in db.query(BaseMark).all()}
    gaps = db.query(Gap).all()
    docs = db.query(Document).filter(Document.deleted_at.is_(None)).all()
    scenario_ids = set(scenario_resolved_gap_ids or [])

    criterion_coverage: dict[str, float] = {}
    criterion_scores: dict[str, float] = {}
    breakdown: list[dict] = []

    for crit in criteria:
        code = crit.code
        if crit.kind == "institution":
            coverage = float(shared.get(code, 0))
            coverage_basis = f"Institution-level coverage cell {code} = {coverage:g}%"
        else:
            values = [cells.get((d, code), 0) for d in depts]
            coverage = round(sum(values) / max(1, len(values))) if values else 0
            coverage_basis = f"Average of {len(values)} department coverage cells for {code} (values: {', '.join(f'{v:g}' for v in values)})"
        criterion_coverage[code] = coverage

        base = float(bases.get(code, 0))
        adjustments = []
        for g in gaps:
            if g.criterion_id != code or g.status != "resolved" or g.applied_to_score:
                continue
            if kind == "what_if" and scenario_ids and g.id in scenario_ids:
                continue
            adjustments.append({"gapId": g.id, "marks": g.marks_potential, "status": "resolved (not in baseline)"})
        for g in gaps:
            if kind == "what_if" and g.id in scenario_ids and g.status != "resolved" and g.criterion_id == code:
                adjustments.append({"gapId": g.id, "marks": g.marks_potential, "status": "what-if: resolved"})
        bonus = sum(a["marks"] for a in adjustments)
        raw = base + bonus + (sum(g.marks_potential for g in gaps if kind == "what_if" and g.id in scenario_ids and g.status != "resolved" and g.criterion_id == code) * 0)
        score = round(min(max(raw, 0), crit.max_marks), 2)
        criterion_scores[code] = score
        evidence = [
            {"id": d.id, "fileName": d.file_name, "status": d.status}
            for d in docs if d.criterion_id == code and d.status == "verified"
        ][:25]
        pending = sum(1 for d in docs if d.criterion_id == code and d.status == "review")
        breakdown.append({
            "criterionId": code,
            "name": crit.name,
            "maxMarks": crit.max_marks,
            "coverage": coverage,
            "coverageBasis": coverage_basis,
            "baseMarks": base,
            "adjustments": adjustments,
            "score": score,
            "rule": (
                "Provisional rule (demonstration configuration, not an official NBA formula): "
                "criterion score = baseline marks + marks of resolved gaps not yet in baseline, capped at criterion maximum. "
                "Evidence coverage = weighted criterion coverage cells."
            ),
            "evidence": evidence,
            "pendingReviewCount": pending,
            "manualVerificationPending": pending > 0,
            "frameworkId": fw.id,
            "frameworkLabel": fw.label,
        })

    total_max = sum(c.max_marks for c in criteria)
    weighted = sum(criterion_coverage.get(c.code, 0) * c.max_marks for c in criteria)
    readiness = round(weighted / total_max) if total_max else 0
    marks = round(sum(criterion_scores.values()), 2)
    projected = 0.0
    for c in criteria:
        extra = sum(
            g.marks_potential for g in gaps
            if g.criterion_id == c.code and g.status != "resolved" and g.id not in scenario_ids
        )
        projected += min(max(criterion_scores[c.code] + extra, 0), c.max_marks)
    projected = round(projected, 2)

    result = {
        "frameworkId": fw.id,
        "frameworkLabel": fw.label,
        "cycleLabel": cycle_label,
        "provisional": provisional,
        "provisionalReason": (
            "Working framework is a demonstration configuration and has not been confirmed as the official NBA framework."
            if provisional else "Framework marked as confirmed by the administrator."
        ),
        "readiness": readiness,
        "marks": marks,
        "maxMarks": total_max,
        "projectedMax": projected,
        "criterionScores": criterion_scores,
        "criterionCoverage": criterion_coverage,
        "breakdown": breakdown,
        "calculatedAt": now_iso(),
    }
    if persist:
        calc = ScoreCalculation(
            id=f"SC-{uuid.uuid4().hex[:10]}", framework_id=fw.id, cycle_label=cycle_label, created_at=now_iso(),
            created_by=created_by, kind=kind, readiness=readiness, marks=marks, max_marks=total_max,
            provisional=provisional, breakdown=breakdown,
        )
        db.add(calc)
    return result


def active_framework(db: Session) -> FrameworkVersion | None:
    return _framework_for_scoring(db)


def gap_can_resolve(db: Session, gap: Gap) -> tuple[bool, str, Document | None]:
    if gap.status == "resolved":
        return False, "This gap is already resolved.", None
    if not gap.assigned_to:
        return False, "Assign a responsible owner before resolving this gap.", None
    docs = db.query(Document).filter(Document.deleted_at.is_(None), Document.status == "verified").all()
    linked = next(
        (d for d in docs if d.supports_gap_id == gap.id or d.id == gap.linked_replacement_doc_id), None
    )
    if not linked:
        return False, "A verified replacement evidence record must be linked to this gap first.", None
    return True, "Owner assigned and verified replacement evidence is linked.", linked


def resolve_gap_record(db: Session, gap: Gap, actor: User) -> dict:
    """Resolve a gap that satisfies the evidence rules. Applies coverage delta once and recalculates scores."""
    ok, reason, linked = gap_can_resolve(db, gap)
    if not ok or linked is None:
        raise ValueError(reason)
    if gap.criterion_id in ("C8", "C9"):
        row = db.get(SharedCoverage, gap.criterion_id)
        if row is None:
            db.add(SharedCoverage(criterion_id=gap.criterion_id, value=min(100, gap.coverage_delta)))
        else:
            row.value = min(100, row.value + gap.coverage_delta)
    else:
        cell = db.query(CoverageCell).filter(
            CoverageCell.department_id == gap.department_id, CoverageCell.criterion_id == gap.criterion_id
        ).first()
        if cell is None:
            db.add(CoverageCell(department_id=gap.department_id, criterion_id=gap.criterion_id, value=min(100, gap.coverage_delta)))
        else:
            cell.value = min(100, cell.value + gap.coverage_delta)
    at = now_iso()
    gap.status = "resolved"
    gap.linked_replacement_doc_id = linked.id
    gap.resolved_at = at
    history = list(gap.resolution_history or [])
    history.append({"at": at, "by": actor.name, "note": f"Requirements verified: {linked.file_name}. Gap resolved; readiness and provisional marks recalculated."})
    gap.resolution_history = history
    log_audit(
        db, actor, "Gap resolved", "Gap", f"{gap.id} · {gap.title}",
        f"Verified replacement {linked.file_name} ({linked.id}) linked. Evidence cell {gap.department_id}/{gap.criterion_id} "
        f"increased by {gap.coverage_delta:g} points; provisional marks +{gap.marks_potential:g}, capped at criterion maximum.",
        gap.department_id,
    )
    notify(db, f"Gap resolved: {gap.title}", f"{gap.id} closed after verified replacement evidence was linked. Readiness indicators recalculated.", "gap", f"/gaps?gap={gap.id}", None, gap.department_id)
    result = compute_scores(db, kind="readiness", persist=True, created_by=actor.name)
    db.commit()
    return result


# ===========================================================================
# Reminder engine (scheduled via DB jobs / worker thread)
# ===========================================================================

def _send_email_reminder(db: Session, reminder: Reminder) -> None:
    settings = get_settings()
    if not settings.email_enabled or not settings.smtp_host or not settings.smtp_from:
        return
    recipients = [u.email for u in db.query(User).filter(User.status == "active", User.role == "hod").all()
                  if (not reminder.department_id or u.department_id == reminder.department_id)]
    if not recipients:
        return
    try:
        msg = EmailMessage()
        msg["Subject"] = f"[Evident reminder] {reminder.title}"
        msg["From"] = settings.smtp_from
        msg["To"] = ", ".join(recipients)
        msg.set_content(f"{reminder.body}\n\nDue: {reminder.due_date or 'not set'}\nOpen Evident > Reminders for details.")
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
            smtp.starttls()
            if settings.smtp_user:
                smtp.login(settings.smtp_user, settings.smtp_password)
            smtp.send_message(msg)
        reminder.email_sent_at = now_iso() if hasattr(reminder, "email_sent_at") else None
    except Exception as exc:  # pragma: no cover - external service
        log_audit(db, None, "Reminder email failed", "Reminder", reminder.title, f"SMTP delivery failed: {exc.__class__.__name__}")


def generate_reminders(db: Session) -> dict:
    """Scan real database records and synchronise reminders (no duplicate open reminders)."""
    settings = get_settings()
    today = date.today()
    try:
        demo_today = date.fromisoformat(settings.demo_date)
        if demo_today > today:
            today = demo_today
    except ValueError:
        pass
    deadline = str(get_setting(db, "deadline", "2026-12-31") or "2026-12-31")
    try:
        deadline_date = date.fromisoformat(deadline)
    except ValueError:
        deadline_date = today + timedelta(days=16)
    selected_year = str(get_setting(db, "selectedAcademicYear", "2025-26"))
    criteria = framework_criteria(db)
    depts = db.query(Department).all()
    docs = db.query(Document).filter(Document.deleted_at.is_(None)).all()
    gaps = db.query(Gap).all()
    tasks = db.query(Task).all()

    active: dict[str, dict] = {}

    def add(key, type_, title, body, priority, dept=None, crit=None, due=None, source=None, assignee=None):
        active[key] = {
            "dedupe_key": key, "type": type_, "title": title[:260], "body": body, "priority": priority,
            "department_id": dept, "criterion_id": crit, "due_date": due, "source_record_id": source, "assignee_id": assignee,
        }

    # 1. Missing mandatory evidence (per department + criterion)
    for crit in criteria:
        required_subs = [s for s in (crit.subcriteria or []) if s.get("requiredEvidence", True)]
        if not required_subs:
            continue
        targets = [("INST", "Institution")] if crit.kind == "institution" else [(d.id, d.short_name) for d in depts]
        for dept_id, label in targets:
            verified = [
                d for d in docs
                if d.status == "verified" and d.criterion_id == crit.code and d.department_id == dept_id
                and (not d.academic_year or d.academic_year == selected_year)
            ]
            if verified:
                continue
            missing = ", ".join(s.get("code", "") for s in required_subs[:3])
            add(
                f"missing_evidence:{dept_id}:{crit.code}:{selected_year}", "missing_document",
                f"Missing mandatory evidence: {label} · {crit.code} {crit.short_name}",
                f"No verified evidence is on record for {crit.code} ({crit.name}) in {label} for academic year {selected_year}. "
                f"Required subcriteria: {missing}. Upload the mandatory records before {deadline}.",
                "high", dept_id, crit.code, deadline, None,
            )

    for d in docs:
        # 2. Outdated documents
        if d.flagged == "outdated" and d.status != "archived":
            add(f"outdated_doc:{d.id}", "outdated_document", f"Outdated document: {d.title}",
                f"{d.file_name} ({d.department_id}, {d.criterion_id}) is marked outdated and needs a current version before {deadline}.",
                "high", d.department_id, d.criterion_id, deadline, d.id)
        # 3. Quality replacement required
        if d.status in ("review", "processing") and d.quality_status in ("needs_attention", "failed"):
            codes = ", ".join(sorted({i.get("code", "") for i in (d.quality_issues or [])}))[:160]
            add(f"quality_action:{d.id}", "replacement_required", f"Document needs attention: {d.title}",
                f"Quality check for {d.file_name} ({d.department_id}) reported: {codes or 'issues found'}. "
                "Review the issues, replace or reprocess the document.",
                "medium", d.department_id, d.criterion_id, deadline, d.id)
        # 4. Expiry approaching
        if d.expiry_date and d.status != "archived":
            try:
                exp = date.fromisoformat(d.expiry_date)
                days = (exp - today).days
                if 0 <= days <= 30:
                    add(f"expiring_doc:{d.id}", "expiring_document", f"Document expires in {days} day(s): {d.title}",
                        f"{d.file_name} ({d.department_id}, {d.criterion_id}) expires on {d.expiry_date}. Upload the renewed document.",
                        "medium", d.department_id, d.criterion_id, d.expiry_date, d.id)
            except ValueError:
                pass
        # 5. Rejected documents
        if d.status == "rejected":
            add(f"rejected_doc:{d.id}", "rejected_document", f"Rejected document: {d.title}",
                f"{d.file_name} was rejected during review ({d.department_id}, {d.criterion_id}). Upload a corrected replacement.",
                "high", d.department_id, d.criterion_id, deadline, d.id)

    # 6. Evidence awaiting verification (one per department)
    review_by_dept: dict[str, list[Document]] = {}
    for d in docs:
        if d.status == "review":
            review_by_dept.setdefault(d.department_id, []).append(d)
    for dept_id, items in review_by_dept.items():
        add(f"awaiting_verification:{dept_id}", "awaiting_verification",
            f"{len(items)} document(s) awaiting verification · {dept_id}",
            f"{len(items)} uploaded document(s) for {dept_id} are waiting for coordinator review: "
            + ", ".join(i.file_name for i in items[:4]) + ("…" if len(items) > 4 else ""),
            "medium", dept_id, None, deadline, items[0].id)

    # 7. Tasks approaching / overdue
    for t in tasks:
        if t.status == "completed" or not t.due_date:
            continue
        try:
            due = date.fromisoformat(t.due_date)
        except ValueError:
            continue
        days = (due - today).days
        if days < 0:
            add(f"task_overdue:{t.id}", "overdue_task", f"Overdue task: {t.title}",
                f"Task {t.id} assigned to {t.assignee_name or 'unassigned'} was due on {t.due_date} ({-days} day(s) overdue). Status: {t.status.replace('_', ' ')}.",
                "high", t.department_id, t.criterion_id, t.due_date, t.id, t.assignee_id)
        elif days <= 3:
            add(f"task_due_soon:{t.id}", "task_deadline", f"Task due in {days} day(s): {t.title}",
                f"Task {t.id} assigned to {t.assignee_name or 'unassigned'} is due on {t.due_date}. Current status: {t.status.replace('_', ' ')}.",
                "medium", t.department_id, t.criterion_id, t.due_date, t.id, t.assignee_id)

    # 8. Gaps approaching / overdue
    for g in gaps:
        if g.status == "resolved":
            continue
        try:
            due = date.fromisoformat(g.due_date)
        except ValueError:
            continue
        days = (due - today).days
        if days < 0:
            add(f"gap_overdue:{g.id}", "overdue_gap", f"Overdue gap: {g.id} · {g.title}",
                f"Gap {g.id} ({g.criterion_id}, {g.department_id}) was due on {g.due_date} ({-days} day(s) overdue). Owner: {g.owner or 'not assigned'}.",
                "high", g.department_id, g.criterion_id, g.due_date, g.id)
        elif days <= 3 and g.priority in ("critical", "high"):
            add(f"gap_due_soon:{g.id}", "gap_deadline", f"High-priority gap due in {days} day(s): {g.id}",
                f"{g.id} · {g.title} ({g.criterion_id}, {g.department_id}) is due on {g.due_date}. Assign an owner and verify replacement evidence.",
                "high", g.department_id, g.criterion_id, g.due_date, g.id)

    existing = {r.dedupe_key: r for r in db.query(Reminder).all()}
    created = reopened = resolved = 0
    for key, item in active.items():
        rem = existing.get(key)
        if rem is None:
            payload = {k: v for k, v in item.items() if k != "dedupe_key"}
            rem = Reminder(id=f"REM-{uuid.uuid4().hex[:8]}", dedupe_key=key, status="open", created_at=now_iso(), last_seen_at=now_iso(), **payload)
            db.add(rem)
            db.flush()
            created += 1
            notify(db, item["title"], item["body"], "gap" if "gap" in item["type"] or "task" in item["type"] else "evidence",
                   "/reminders", None, item["department_id"], rem.id)
            if get_settings().email_enabled and item["department_id"] != "INST":
                try:
                    _send_email_reminder(db, rem)
                except Exception:
                    pass
        else:
            rem.title = item["title"]
            rem.body = item["body"]
            rem.priority = item["priority"]
            rem.due_date = item["due_date"]
            rem.assignee_id = item["assignee_id"] or rem.assignee_id
            rem.last_seen_at = now_iso()
            if rem.status == "resolved":
                rem.status = "open"
                rem.resolved_at = None
                reopened += 1
                notify(db, item["title"], item["body"], "evidence", "/reminders", None, item["department_id"], rem.id)

    for key, rem in existing.items():
        if rem.status == "open" and key not in active:
            rem.status = "resolved"
            rem.resolved_at = now_iso()
            resolved += 1
            notify(db, f"Reminder resolved: {rem.title}", "The underlying condition was cleared by verified data or an updated record.",
                   "system", "/reminders", None, rem.department_id, rem.id)

    db.commit()
    return {"created": created, "reopened": reopened, "resolved": resolved, "active": len(active), "checkedAt": now_iso()}


def reminder_action(db: Session, reminder_id: str, actor: User, assignee_id: str | None = None, priority: str | None = None) -> Reminder:
    rem = db.get(Reminder, reminder_id)
    if not rem:
        raise ValueError("Reminder not found.")
    if assignee_id is not None:
        target = db.get(User, assignee_id)
        if not target:
            raise ValueError("Assignee not found.")
        rem.assignee_id = target.id
        log_audit(db, actor, "Reminder assigned", "Reminder", rem.title, f"Assigned to {target.name} ({target.role}).", rem.department_id)
    if priority in ("low", "medium", "high", "critical"):
        rem.priority = priority
    db.commit()
    return rem


# ===========================================================================
# Backup and recovery
# ===========================================================================

def _tool(name: str) -> str | None:
    settings = get_settings()
    override = {"pg_dump": settings.pg_dump_path, "psql": settings.psql_path}.get(name, "")
    if override and Path(override).exists():
        return override
    found = shutil.which(name)
    if found:
        return found
    try:
        import pgserver
        candidate = Path(pgserver.__file__).parent / "pginstall" / "bin" / (name + (".exe" if os.name == "nt" else ""))
        if candidate.exists():
            return str(candidate)
    except Exception:
        pass
    return None


def _libpq_url() -> str:
    return engine.url.render_as_string(hide_password=False).replace("postgresql+psycopg://", "postgresql://")


def _sqlite_db_file() -> Path | None:
    if engine.url.get_backend_name() != "sqlite":
        return None
    return Path(engine.url.database or "")


def create_backup(db: Session, actor: User | None, backup_type: str = "manual", note: str = "") -> BackupRecord:
    settings = get_settings()
    settings.backup_path.mkdir(parents=True, exist_ok=True)
    now = datetime.now().strftime("%Y%m%d-%H%M%S")
    suffix = uuid.uuid4().hex[:6]
    backup_id = f"BK-{now}-{suffix}"
    filename = f"evident_backup_{now}_{suffix}.zip"
    final_path = settings.backup_path / filename
    rec = BackupRecord(
        id=backup_id, filename=filename, path=str(final_path), status="running", backup_type=backup_type,
        created_at=now_iso(), created_by=actor.name if actor else "scheduler", note=note,
    )
    db.add(rec)
    db.commit()
    tmp_zip = final_path.with_suffix(".zip.partial")
    db.commit()  # flush all pending application data before dumping

    try:
        manifest = {
            "backup_id": backup_id, "created_at": now_iso(), "app": settings.app_name,
            "db_engine": engine.url.get_backend_name(), "backup_type": backup_type,
            "storage_included": True, "format": 1,
        }
        counts = {
            "users": db.query(func.count(User.id)).scalar(), "documents": db.query(func.count(Document.id)).scalar(),
            "gaps": db.query(func.count(Gap.id)).scalar(), "audit_events": db.query(func.count(AuditEvent.id)).scalar(),
        }
        manifest["counts"] = counts
        manifest["storage_files"] = sum(1 for _ in storage_root().rglob("*") if _.is_file())

        with zipfile.ZipFile(tmp_zip, "w", zipfile.ZIP_DEFLATED) as zf:
            if engine.url.get_backend_name() == "sqlite":
                db.commit()
                db_file = _sqlite_db_file()
                if not db_file or not db_file.exists():
                    raise RuntimeError("SQLite database file not found for backup.")
                zf.write(db_file, "database/evident.db")
            else:
                pg_dump = _tool("pg_dump")
                if not pg_dump:
                    raise RuntimeError("pg_dump was not found. Set EVIDENT_PG_DUMP_PATH.")
                with tempfile.TemporaryDirectory() as tmpdir:
                    dump_file = Path(tmpdir) / "database.sql"
                    cmd = [pg_dump, "--format=plain", "--no-owner", "--no-privileges", "--file", str(dump_file), _libpq_url()]
                    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
                    if proc.returncode != 0:
                        raise RuntimeError(f"pg_dump failed: {proc.stderr.strip()[:300]}")
                    zf.write(dump_file, "database/database.sql")
            root = storage_root()
            for f in root.rglob("*"):
                if f.is_file():
                    zf.write(f, "storage/" + f.relative_to(root).as_posix())
            zf.writestr("manifest.json", json.dumps(manifest, indent=2))

        os.replace(tmp_zip, final_path)
        sha = _sha256_file(final_path)
        rec.path = str(final_path)
        rec.size_bytes = final_path.stat().st_size
        rec.sha256 = sha
        rec.status = "success"
        rec.includes = {"database": engine.url.get_backend_name(), "storage": True, "counts": counts}
        log_audit(db, actor, "Backup completed" if actor else "Scheduled backup completed", "Backup", backup_id,
                  f"{backup_type} backup created ({rec.size_bytes} bytes, sha256 {sha[:16]}…). Includes database dump and {manifest['storage_files']} stored files.")
        db.commit()
        _apply_retention(db)
        return rec
    except Exception as exc:
        if tmp_zip.exists():
            tmp_zip.unlink(missing_ok=True)
        rec.status = "failed"
        rec.note = (note + " | " if note else "") + f"FAILED: {exc.__class__.__name__}: {str(exc)[:240]}"
        log_audit(db, actor, "Backup failed", "Backup", backup_id, rec.note)
        notify(db, "Backup failed", f"A {backup_type} backup could not be completed: {str(exc)[:180]}", "system", "/admin/backup", None, None)
        db.commit()
        return rec


def _sha256_file(path: Path) -> str:
    import hashlib
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_backup(rec: BackupRecord) -> dict:
    path = Path(rec.path)
    checks: list[dict] = []
    ok = True

    def check(name: str, passed: bool, detail: str):
        nonlocal ok
        checks.append({"name": name, "passed": passed, "detail": detail})
        if not passed:
            ok = False

    check("file_exists", path.is_file(), f"{rec.filename} {'found' if path.is_file() else 'missing'}")
    if not path.is_file():
        return {"ok": False, "checks": checks, "verifiedAt": now_iso()}
    sha = _sha256_file(path)
    check("checksum", sha == rec.sha256, "SHA-256 matches the recorded value" if sha == rec.sha256 else "SHA-256 does not match")
    try:
        with zipfile.ZipFile(path) as zf:
            bad = zf.testzip()
            check("zip_integrity", bad is None, "Archive passes CRC test" if bad is None else f"Corrupt member: {bad}")
            names = set(zf.namelist())
            check("manifest", "manifest.json" in names, "manifest.json present" if "manifest.json" in names else "manifest.json missing")
            has_db = "database/evident.db" in names or "database/database.sql" in names
            check("database_dump", has_db, "Database dump present" if has_db else "Database dump missing")
            if "database/database.sql" in names:
                size = zf.getinfo("database/database.sql").file_size
                check("database_dump_nonempty", size > 0, f"database.sql is {size} bytes")
    except zipfile.BadZipFile:
        check("zip_integrity", False, "Not a valid ZIP archive")
    return {"ok": ok, "checks": checks, "verifiedAt": now_iso()}


def _apply_retention(db: Session) -> None:
    settings = get_settings()
    cutoff = datetime.now() - timedelta(days=settings.backup_retention_days)
    rows = db.query(BackupRecord).filter(BackupRecord.status == "success").all()
    for r in rows:
        try:
            created = datetime.fromisoformat(r.created_at)
            if created.tzinfo:
                created = created.replace(tzinfo=None)
        except Exception:
            continue
        if created < cutoff:
            Path(r.path).unlink(missing_ok=True)
            db.delete(r)
    db.commit()


def verify_backup_record(db: Session, backup_id: str) -> dict:
    rec = db.get(BackupRecord, backup_id)
    if not rec:
        raise ValueError("Backup not found.")
    result = verify_backup(rec)
    rec.note = (rec.note.split(" | Verified:")[0]) + f" | Verified: {'ok' if result['ok'] else 'failed'} at {result['verifiedAt']}"
    db.commit()
    return result


def restore_backup(backup_id: str, actor_id: str) -> dict:
    """Restore a verified backup. Creates a pre-restore safety backup first. Admin-only at the API layer."""
    settings = get_settings()
    db = SessionLocal()
    try:
        rec = db.get(BackupRecord, backup_id)
        actor = db.get(User, actor_id)
        if not rec or not actor:
            raise ValueError("Backup or user not found.")
        if rec.backup_type == "pre_restore":
            raise ValueError("A pre-restore safety backup cannot be used as a restore source.")
        verify = verify_backup(rec)
        if not verify["ok"]:
            raise ValueError("Backup integrity verification failed: " + "; ".join(c["name"] for c in verify["checks"] if not c["passed"]))
        pre = create_backup(db, actor, "pre_restore", f"Automatic safety backup before restoring {backup_id}")
        if pre.status != "success":
            raise ValueError("Could not create the pre-restore safety backup. Restore cancelled.")
        # Capture backup metadata before swapping the database: the dump itself was taken while the
        # backup row was still 'running', so those rows are repaired after recovery.
        def _snap(r: BackupRecord) -> dict:
            return {
                "id": r.id, "filename": r.filename, "path": r.path, "size_bytes": r.size_bytes, "sha256": r.sha256,
                "backup_type": r.backup_type, "created_at": r.created_at, "created_by": r.created_by,
                "includes": r.includes or {}, "note": r.note,
            }
        bk_snapshot = _snap(rec)
        pre_snapshot = _snap(pre)

        # Extract archive to a temporary folder first
        tmpdir = Path(tempfile.mkdtemp(prefix="evident_restore_"))
        from .documents import _job_lock
        _job_lock.acquire()
        try:
            with zipfile.ZipFile(rec.path) as zf:
                zf.extractall(tmpdir)
            manifest = json.loads((tmpdir / "manifest.json").read_text(encoding="utf-8"))
            expected_engine = manifest.get("db_engine")
            current_engine = engine.url.get_backend_name()
            if expected_engine != current_engine:
                raise ValueError(f"Backup was made with {expected_engine}, but this server uses {current_engine}.")
            db.close()
            engine.dispose()
            if current_engine == "sqlite":
                src = tmpdir / "database" / "evident.db"
                if not src.exists():
                    raise ValueError("Database file missing in backup archive.")
                db_file = _sqlite_db_file()
                shutil.copy2(db_file, db_file.with_suffix(".db.pre_restore"))
                shutil.copy2(src, db_file)
                # Remove any hot journal/WAL side files so an old connection cannot roll the restored file back.
                for suffix in ("-journal", "-wal", "-shm"):
                    db_file.with_name(db_file.name + suffix).unlink(missing_ok=True)
            else:
                psql = _tool("psql")
                if not psql:
                    raise ValueError("psql was not found. Set EVIDENT_PSQL_PATH.")
                dump = tmpdir / "database" / "database.sql"
                if not dump.exists():
                    raise ValueError("Database dump missing in backup archive.")
                url = _libpq_url()
                # Terminate other sessions on this database so the schema reset is not blocked by idle pooled connections.
                # Options must come before the connection string for psql on Windows.
                terminate_cmd = [psql, "-c", "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid();", url]
                subprocess.run(terminate_cmd, capture_output=True, text=True, timeout=30)
                reset_cmd = [psql, "-v", "ON_ERROR_STOP=1", "-c", "DROP SCHEMA public CASCADE; CREATE SCHEMA public;", url]
                proc = subprocess.run(reset_cmd, capture_output=True, text=True, timeout=120)
                if proc.returncode != 0:
                    raise ValueError(f"Could not reset schema: {proc.stderr.strip()[:200]}")
                restore_cmd = [psql, "-v", "ON_ERROR_STOP=1", "-f", str(dump), url]
                proc = subprocess.run(restore_cmd, capture_output=True, text=True, timeout=600)
                if proc.returncode != 0:
                    raise ValueError(f"psql restore failed: {proc.stderr.strip()[:300]}")
            engine.dispose()  # drop any connection opened during the swap
            # Restore stored files
            root = storage_root()
            for child in list(root.iterdir()):
                if child.is_dir():
                    shutil.rmtree(child)
                else:
                    child.unlink(missing_ok=True)
            restored_files = 0
            src_storage = tmpdir / "storage"
            if src_storage.exists():
                for f in src_storage.rglob("*"):
                    if f.is_file():
                        target = root / f.relative_to(src_storage)
                        target.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(f, target)
                        restored_files += 1
        finally:
            _job_lock.release()
            shutil.rmtree(tmpdir, ignore_errors=True)

        db2 = SessionLocal()
        try:
            for info in (bk_snapshot, pre_snapshot):
                row = db2.get(BackupRecord, info["id"])
                if row is None:
                    row = BackupRecord(id=info["id"])
                    db2.add(row)
                row.filename = info["filename"]
                row.path = info["path"]
                row.size_bytes = info["size_bytes"]
                row.sha256 = info["sha256"]
                row.backup_type = info["backup_type"]
                row.created_at = info["created_at"]
                row.created_by = info["created_by"]
                row.includes = info["includes"]
                row.note = info["note"]
                row.status = "success"
            rec2 = db2.get(BackupRecord, backup_id)
            actor2 = db2.get(User, actor_id)
            if rec2:
                rec2.restored_at = now_iso()
                rec2.restored_by = actor2.name if actor2 else actor_id
            log_audit(db2, actor2, "Backup restored", "Backup", backup_id,
                      f"Database and {restored_files} stored files restored from verified backup. Pre-restore safety backup: {pre.id}.")
            notify(db2, "Backup restored", f"The system was restored from {rec.filename}. Pre-restore safety backup: {pre.id}.", "system", "/admin/backup")
            db2.commit()
        finally:
            db2.close()
        return {"ok": True, "backupId": backup_id, "preRestoreBackupId": pre.id, "restoredFiles": restored_files}
    finally:
        try:
            db.close()
        except Exception:
            pass


# ===========================================================================
# ERP integration helpers
# ===========================================================================

ERP_ENTITIES: dict[str, dict] = {
    "students": {"label": "Student records", "key": "student_id", "fields": ["student_id", "name", "department_code", "programme", "academic_year", "admission_year", "status"]},
    "faculty": {"label": "Faculty records", "key": "faculty_id", "fields": ["faculty_id", "name", "department_code", "designation", "qualification", "joining_date", "status"]},
    "departments": {"label": "Academic departments", "key": "code", "fields": ["code", "name", "hod", "intake"]},
    "courses": {"label": "Courses", "key": "course_code", "fields": ["course_code", "course_name", "department_code", "semester"]},
    "results": {"label": "Examination results", "key": "result_key", "fields": ["student_id", "course_code", "semester", "academic_year", "marks", "grade"]},
    "attendance": {"label": "Attendance", "key": "attendance_key", "fields": ["student_id", "course_code", "academic_year", "attendance_percent"]},
}


def _norm_header(h: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(h).strip().lower()).strip("_")


def parse_import_file(file_name: str, data: bytes) -> tuple[list[str], list[dict]]:
    ext = Path(file_name).suffix.lower()
    if ext == ".csv":
        text = None
        for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
            try:
                text = data.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        if text is None:
            raise ValueError("Could not decode CSV file.")
        reader = csv.reader(io.StringIO(text))
        rows = [r for r in reader if any(c.strip() for c in r)]
        if not rows:
            return [], []
        headers = [str(h).strip() for h in rows[0]]
        data_rows = []
        for r in rows[1:]:
            data_rows.append({headers[i]: (r[i].strip() if i < len(r) else "") for i in range(len(headers))})
        return headers, data_rows
    if ext == ".xlsx":
        import openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        try:
            ws = wb.worksheets[0]
            values = list(ws.iter_rows(values_only=True))
            if not values:
                return [], []
            headers = [str(h).strip() if h is not None else f"column_{i+1}" for i, h in enumerate(values[0])]
            rows = []
            for raw in values[1:]:
                if raw is None or all(v is None or str(v).strip() == "" for v in raw):
                    continue
                rows.append({headers[i]: ("" if raw[i] is None else str(raw[i]).strip()) if i < len(raw) else "" for i in range(len(headers))})
            return headers, rows
        finally:
            wb.close()
    raise ValueError("Erp import supports CSV and XLSX files.")


ERP_HEADER_ALIASES: dict[str, list[str]] = {
    "student_id": ["student_id", "roll_no", "rollno", "roll_number", "enrollment_no", "enrolment_no", "enrollment_number", "prn", "student_code"],
    "faculty_id": ["faculty_id", "employee_id", "emp_id", "staff_id", "teacher_id"],
    "name": ["name", "student_name", "faculty_name", "full_name", "employee_name", "teacher_name"],
    "department_code": ["department_code", "dept_code", "department", "dept", "branch_code"],
    "programme": ["programme", "program", "course", "branch"],
    "academic_year": ["academic_year", "year"],
    "admission_year": ["admission_year", "admission_batch", "batch", "year_of_admission"],
    "joining_date": ["joining_date", "date_of_joining", "doj"],
    "designation": ["designation", "position", "job_title"],
    "qualification": ["qualification", "highest_degree", "degree"],
    "code": ["code", "department_code", "dept_code"],
    "hod": ["hod", "hod_name", "head_of_department", "head"],
    "intake": ["intake", "sanctioned_intake", "seats"],
    "course_code": ["course_code", "subject_code", "course_id", "subject_id"],
    "course_name": ["course_name", "subject_name", "course_title", "subject"],
    "semester": ["semester", "sem"],
    "marks": ["marks", "score", "total_marks", "obtained_marks"],
    "grade": ["grade", "letter_grade", "result"],
    "attendance_percent": ["attendance_percent", "attendance_percentage", "attendance_pct", "attendance"],
    "status": ["status", "record_status"],
}


def auto_map(headers: list[str], entity: str) -> dict[str, str]:
    """Match ERP export columns to Evident fields using exact names and common header aliases."""
    fields = ERP_ENTITIES[entity]["fields"]
    normalized = {_norm_header(h): h for h in headers}
    mapping: dict[str, str] = {}
    used: set[str] = set()
    for f in fields:
        candidates = [f, *ERP_HEADER_ALIASES.get(f, [])]
        for cand in candidates:
            key = _norm_header(cand)
            header = normalized.get(key)
            if header and header not in used:
                mapping[f] = header
                used.add(header)
                break
    return mapping


def preview_import(db: Session, entity: str, file_name: str, headers: list[str], rows: list[dict], mapping: dict[str, str],
                   connection_id: str | None = None, created_by: str = "") -> ErpImport:
    spec = ERP_ENTITIES.get(entity)
    if not spec:
        raise ValueError("Unknown ERP entity.")
    key_field = spec["key"]
    dept_codes = {d.id.upper() for d in db.query(Department).all()}
    limit = 3000
    total = len(rows)
    if total > limit:
        raise ValueError(f"File has {total} rows; the preview limit is {limit} rows per import.")
    errors: list[dict] = []
    preview: list[dict] = []
    valid = 0
    duplicates = 0
    seen_keys: set[str] = set()
    existing_keys = {r.natural_key for r in db.query(ErpRecord.natural_key).filter(ErpRecord.entity == entity).all()}
    mapped_rows: list[dict] = []

    for idx, raw in enumerate(rows, start=2):
        record: dict[str, str] = {}
        for field, header in mapping.items():
            if header in raw and field in spec["fields"]:
                record[field] = raw[header]
        row_errors: list[str] = []
        key_value = record.get(key_field, "").strip()
        if not key_value:
            if entity == "results" and record.get("student_id") and record.get("course_code"):
                key_value = f"{record['student_id']}|{record['course_code']}|{record.get('semester','')}|{record.get('academic_year','')}"
                record[key_field] = key_value
            elif entity == "attendance" and record.get("student_id") and record.get("course_code"):
                key_value = f"{record['student_id']}|{record['course_code']}|{record.get('academic_year','')}"
                record[key_field] = key_value
            else:
                row_errors.append(f"Missing required key '{key_field}'.")
        if entity != "departments":
            dept = record.get("department_code")
            if dept and dept.upper() not in dept_codes:
                row_errors.append(f"Department code '{dept}' does not exist in Evident.")
        if entity == "attendance" and record.get("attendance_percent"):
            try:
                pct = float(record["attendance_percent"])
                if not 0 <= pct <= 100:
                    row_errors.append("attendance_percent must be between 0 and 100.")
            except ValueError:
                row_errors.append("attendance_percent must be numeric.")
        if entity == "results" and record.get("marks"):
            try:
                float(record["marks"])
            except ValueError:
                row_errors.append("marks must be numeric.")
        if entity == "students" and not record.get("name"):
            row_errors.append("Student name is required.")
        if entity == "faculty" and not record.get("name"):
            row_errors.append("Faculty name is required.")
        is_dup = key_value in seen_keys or key_value in existing_keys
        if key_value:
            seen_keys.add(key_value)
        if is_dup:
            duplicates += 1
        if row_errors:
            errors.append({"row": idx, "key": key_value, "errors": row_errors, "data": record})
        elif is_dup:
            errors.append({"row": idx, "key": key_value, "errors": ["Duplicate: a record with this key already exists in Evident or earlier in this file. It will be skipped (no silent overwrite)."], "data": record, "duplicate": True})
        else:
            valid += 1
            mapped_rows.append(record)
            if len(preview) < 100:
                preview.append({"row": idx, "key": key_value, **record})

    imp = ErpImport(
        id=f"IMP-{uuid.uuid4().hex[:8]}", connection_id=connection_id, file_name=file_name, entity=entity,
        status="previewed", total_rows=total, valid_rows=valid, error_rows=len(errors) - duplicates, duplicate_rows=duplicates,
        mapping=mapping, preview={"rows": preview, "mapped": mapped_rows, "headers": headers, "errors": errors},
        errors=errors[:200], created_by=created_by, created_at=now_iso(),
    )
    db.add(imp)
    db.commit()
    return imp


def commit_import(db: Session, imp: ErpImport, actor: User) -> dict:
    if imp.status != "previewed":
        raise ValueError(f"Import is already {imp.status}.")
    data = imp.preview or {}
    mapped = data.get("mapped") or []
    key_field = ERP_ENTITIES[imp.entity]["key"]
    existing = {r.natural_key for r in db.query(ErpRecord.natural_key).filter(ErpRecord.entity == imp.entity).all()}
    inserted = 0
    skipped = 0
    for record in mapped:
        key = str(record.get(key_field, "")).strip()
        if not key or key in existing:
            skipped += 1
            continue
        db.add(ErpRecord(
            id=f"ER-{uuid.uuid4().hex[:10]}", entity=imp.entity, natural_key=key, data=record,
            connection_id=imp.connection_id, import_id=imp.id, created_at=now_iso(),
        ))
        existing.add(key)
        inserted += 1
    imp.status = "committed"
    imp.committed_at = now_iso()
    log_audit(db, actor, "ERP import committed", "ERP import", imp.id,
              f"{ERP_ENTITIES[imp.entity]['label']}: {inserted} record(s) imported from {imp.file_name}; {skipped} duplicate(s) skipped; {imp.error_rows} invalid row(s) not imported. No existing records were overwritten.")
    db.commit()
    return {"importId": imp.id, "inserted": inserted, "skipped": skipped, "invalid": imp.error_rows}


def encrypt_secret(value: str) -> str:
    from cryptography.fernet import Fernet
    import hashlib
    key = base64.urlsafe_b64encode(hashlib.sha256(get_settings().jwt_secret.encode()).digest())
    return Fernet(key).encrypt(value.encode()).decode() if value else ""


def decrypt_secret(value: str | None) -> str:
    if not value:
        return ""
    from cryptography.fernet import Fernet
    import hashlib
    key = base64.urlsafe_b64encode(hashlib.sha256(get_settings().jwt_secret.encode()).digest())
    try:
        return Fernet(key).decrypt(value.encode()).decode()
    except Exception:
        return ""
