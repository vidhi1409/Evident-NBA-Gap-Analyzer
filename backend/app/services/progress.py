"""Three-month rolling progress snapshots and milestone comparison."""
from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy.orm import Session

from ..models import (
    AttainmentDataset, AttainmentFinding, Department, Document, Gap, Snapshot, Task, User, now_iso,
)
from . import get_setting, log_audit
from .engine import active_framework, compute_scores

SNAPSHOT_TYPES = {
    "baseline": ("Baseline", "Initial upload of available evidence. Readiness snapshot generated before corrective work began."),
    "month1": ("Month 1", "First milestone snapshot. Compare verified evidence and closed gaps against the baseline."),
    "month2": ("Month 2", "Second milestone snapshot. Prioritise remaining evidence gaps before the final review."),
    "month3": ("Month 3", "Final milestone snapshot. Comprehensive readiness, eligibility and provisional marks."),
    "manual": ("Snapshot", "Manually captured readiness snapshot. Historical records are preserved."),
}


def _scope(user: User, department_id: str | None) -> tuple[str | None, str]:
    if user.role in ("hod", "faculty"):
        return user.department_id, "department"
    return (department_id or None), ("department" if department_id else "institution")


def _metrics(db: Session, framework_id: str | None, programme_id: str | None, department_id: str | None, cycle: str) -> dict:
    scores = compute_scores(db, kind="readiness", persist=False, programme_id=programme_id, department_id=department_id)
    docs_q = db.query(Document).filter(Document.deleted_at.is_(None))
    gaps_q = db.query(Gap)
    tasks_q = db.query(Task)
    att_q = db.query(AttainmentDataset)
    if department_id:
        docs_q = docs_q.filter(Document.department_id == department_id)
        gaps_q = gaps_q.filter(Gap.department_id == department_id)
        tasks_q = tasks_q.filter(Task.department_id == department_id)
        att_q = att_q.filter(AttainmentDataset.department_id == department_id)
    docs = docs_q.all()
    gaps = gaps_q.all()
    tasks = tasks_q.all()
    datasets = att_q.all()
    att_ids = [d.id for d in datasets]
    att_findings = db.query(AttainmentFinding).filter(AttainmentFinding.dataset_id.in_(att_ids)).all() if att_ids else []
    criteria = (active_framework(db).criteria if active_framework(db) else [])
    if framework_id:
        from ..models import FrameworkVersion
        fw = db.get(FrameworkVersion, framework_id)
        if fw is not None:
            criteria = fw.criteria
    payload = {
        "frameworkId": framework_id or scores.get("frameworkId"),
        "frameworkLabel": scores.get("frameworkLabel"),
        "cycleLabel": cycle, "programmeId": programme_id or "all", "departmentId": department_id,
        "readiness": scores.get("readiness", 0),
        "marks": scores.get("marks", 0), "maxMarks": scores.get("maxMarks", 0),
        "scope": scores.get("scope", "department" if department_id else "institution_or_programme"),
        "departmentIdForScore": scores.get("departmentId"),
        "excludedCriteria": scores.get("excludedCriteria", []),
        "provisionalMarks": scores.get("provisionalMarks", scores.get("marks", 0)),
        "validatedMarks": scores.get("validatedMarks", 0),
        "evidenceCompleteness": scores.get("evidenceCompleteness"),
        "evidenceCount": len(docs),
        "verifiedCount": sum(1 for d in docs if d.status == "verified"),
        "pendingCount": sum(1 for d in docs if d.status == "review"),
        "gapCount": len(gaps),
        "gapsOpen": sum(1 for g in gaps if g.status != "resolved"),
        "gapsResolved": sum(1 for g in gaps if g.status == "resolved"),
        "tasksOpen": sum(1 for t in tasks if t.status not in ("approved", "completed", "cancelled")),
        "tasksCompleted": sum(1 for t in tasks if t.status in ("approved", "completed")),
        "attainmentDatasets": len(datasets),
        "attainmentHighFindings": sum(1 for f in att_findings if f.severity in ("high", "critical")),
        "criterionScores": scores.get("criterionScores") or {},
        "criterionCoverage": scores.get("criterionCoverage") or {},
        "criterionMaxMarks": {c.code: float(c.max_marks) for c in criteria},
        "mode": scores.get("mode"), "provisional": scores.get("provisional"),
        "eligibility": scores.get("eligibility"),
        "expectedSimulatedOutcome": scores.get("expectedSimulatedOutcome"),
        "officialDecision": None,
        "capturedAt": now_iso(),
    }
    return payload


def _snapshot_out(s: Snapshot) -> dict:
    payload = s.payload or {}
    return {
        "id": s.id, "label": s.label, "shortLabel": s.short_label, "date": s.date,
        "readiness": s.readiness, "marks": s.marks, "evidenceCount": s.evidence_count,
        "gapsOpen": s.gaps_open, "gapsResolved": s.gaps_resolved, "note": s.note, "state": s.state,
        "type": getattr(s, "snake_type", None) or "manual",
        "institutionId": getattr(s, "institution_id", None) or "INST",
        "programmeId": getattr(s, "programme_id", None) or payload.get("programmeId") or "all",
        "departmentId": getattr(s, "department_id", None) if getattr(s, "department_id", None) is not None else payload.get("departmentId"),
        "frameworkId": getattr(s, "framework_id", None) or payload.get("frameworkId"),
        "cycleLabel": getattr(s, "cycle_label", None) or payload.get("cycleLabel"),
        "createdBy": getattr(s, "created_by", None) or "",
        "createdAt": getattr(s, "created_at", None) or s.date,
        "payload": payload,
    }


def create_snapshot(db: Session, user: User, *, snapshot_type: str = "manual", label: str | None = None,
                    note: str | None = None, programme_id: str | None = None,
                    department_id: str | None = None) -> dict:
    snapshot_type = snapshot_type if snapshot_type in SNAPSHOT_TYPES else "manual"
    scoped_dept, scope_kind = _scope(user, department_id)
    if scoped_dept and db.get(Department, scoped_dept) is None:
        raise ValueError("The selected department does not exist.")
    cycle = str(get_setting(db, "selectedAcademicYear", "2025-26") or "2025-26")
    fw = active_framework(db)
    fw_id = fw.id if fw else ""
    prog = programme_id or str(get_setting(db, "selectedProgramId", "all") or "all")
    payload = _metrics(db, fw_id, prog if scope_kind == "institution" else None, scoped_dept, cycle)
    phase, default_note = SNAPSHOT_TYPES[snapshot_type]
    today = date.today()
    label_text = (label or "").strip() or f"{phase} — {scope_kind.title()} readiness snapshot · {today.isoformat()}"
    short = f"{phase} · {today.strftime('%d %b')}" if snapshot_type != "manual" else f"Snapshot · {today.strftime('%d %b')}"
    if label:
        short = (label.strip()[:58] or short)
    snap = Snapshot(
        id=f"snap-{uuid.uuid4().hex[:10]}", label=label_text[:200], short_label=short[:60],
        date=today.isoformat(), readiness=float(payload["readiness"] or 0), marks=float(payload["marks"] or 0),
        evidence_count=int(payload["evidenceCount"]), gaps_open=int(payload["gapsOpen"]),
        gaps_resolved=int(payload["gapsResolved"]), note=(note or default_note)[:2000],
        state="complete", snake_type=snapshot_type, institution_id="INST",
        programme_id=prog, department_id=scoped_dept, framework_id=fw_id, cycle_label=cycle,
        created_by=user.name, created_at=now_iso(), payload=payload,
    )
    db.add(snap)
    db.flush()
    log_audit(
        db, user, "Progress snapshot created", "Snapshot", label_text,
        f"{snapshot_type} snapshot {snap.id}: readiness {snap.readiness:g}%, marks {snap.marks:g}, evidence {snap.evidence_count}, "
        f"open gaps {snap.gaps_open}, resolved gaps {snap.gaps_resolved}. Framework {fw_id or 'none'}, cycle {cycle}, programme {prog}, "
        f"scope {scope_kind}{' (' + scoped_dept + ')' if scoped_dept else ''}. Historical snapshots are preserved.",
        scoped_dept,
    )
    return _snapshot_out(snap)


def _live_snapshot(db: Session, user: User, scope_dept: str | None, programme_id: str | None) -> dict:
    cycle = str(get_setting(db, "selectedAcademicYear", "2025-26") or "2025-26")
    fw = active_framework(db)
    payload = _metrics(db, fw.id if fw else None, programme_id if not scope_dept else None, scope_dept, cycle)
    return {
        "id": "live", "label": "Live workspace", "shortLabel": "Live", "date": date.today().isoformat(),
        "readiness": payload["readiness"], "marks": payload["marks"], "evidenceCount": payload["evidenceCount"],
        "gapsOpen": payload["gapsOpen"], "gapsResolved": payload["gapsResolved"], "state": "current",
        "type": "live", "payload": payload,
    }


def list_snapshots(db: Session, user: User) -> list[dict]:
    q = db.query(Snapshot)
    if user.role in ("hod", "faculty"):
        rows = [s for s in q.all() if (s.department_id in (None, user.department_id)) and (s.payload or {}).get("departmentId") in (None, user.department_id)]
    else:
        rows = q.all()
    rows.sort(key=lambda s: (s.date or "", s.created_at or "", s.id))
    return [_snapshot_out(s) for s in rows]


def compare_snapshots(db: Session, user: User, from_id: str, to_id: str) -> dict:
    from_rows = {s["id"]: s for s in list_snapshots(db, user)}
    if from_id not in from_rows:
        raise ValueError("The 'from' snapshot was not found in your scope.")
    frm = from_rows[from_id]
    if to_id == "live" or not to_id:
        scoped_dept, _ = _scope(user, None)
        prog = str(get_setting(db, "selectedProgramId", "all") or "all")
        to = _live_snapshot(db, user, scoped_dept, prog if not scoped_dept else None)
    else:
        if to_id not in from_rows:
            raise ValueError("The 'to' snapshot was not found in your scope.")
        to = from_rows[to_id]

    def delta(a, b):
        if a is None or b is None:
            return None
        return round(float(b) - float(a), 2)

    fp, tp = frm.get("payload") or {}, to.get("payload") or {}
    criteria = []
    codes = sorted(set(fp.get("criterionScores", {})) | set(tp.get("criterionScores", {})))
    for code in codes:
        fs = fp.get("criterionScores", {}).get(code)
        ts = tp.get("criterionScores", {}).get(code)
        criteria.append({
            "criterionId": code,
            "fromScore": fs, "toScore": ts, "delta": delta(fs, ts),
            "fromCoverage": fp.get("criterionCoverage", {}).get(code),
            "toCoverage": tp.get("criterionCoverage", {}).get(code),
            "coverageDelta": delta(fp.get("criterionCoverage", {}).get(code), tp.get("criterionCoverage", {}).get(code)),
            "maxMarks": tp.get("criterionMaxMarks", {}).get(code) or fp.get("criterionMaxMarks", {}).get(code),
        })
    return {
        "from": {k: v for k, v in frm.items() if k != "payload"},
        "to": {k: v for k, v in to.items() if k != "payload"},
        "deltas": {
            "readiness": delta(frm.get("readiness"), to.get("readiness")),
            "marks": delta(frm.get("marks"), to.get("marks")),
            "evidenceCount": delta(frm.get("evidenceCount"), to.get("evidenceCount")),
            "gapsOpen": delta(frm.get("gapsOpen"), to.get("gapsOpen")),
            "gapsResolved": delta(frm.get("gapsResolved"), to.get("gapsResolved")),
            "verifiedCount": delta(fp.get("verifiedCount"), tp.get("verifiedCount")),
            "pendingCount": delta(fp.get("pendingCount"), tp.get("pendingCount")),
            "evidenceCompleteness": delta(fp.get("evidenceCompleteness"), tp.get("evidenceCompleteness")),
            "attainmentHighFindings": delta(fp.get("attainmentHighFindings"), tp.get("attainmentHighFindings")),
        },
        "criteria": criteria,
        "baselinePreserved": frm.get("id") != "live",
        "provisionalDisclaimer": "Historical snapshots are immutable point-in-time estimates. The live workspace keeps changing. Not an official NBA decision.",
        "comparisonAt": now_iso(),
    }
