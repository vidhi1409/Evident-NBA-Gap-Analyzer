"""NBA framework version management: draft, approval, publish, activate, archive, compare and impact preview."""
from __future__ import annotations

import uuid
from datetime import date

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    AccreditationCycle, BaseMark, CoverageCell, Document, FrameworkCriterion, FrameworkVersion, Gap, Reminder,
    SharedCoverage, User, now_iso,
)
from ..schemas import FrameworkCreateIn, FrameworkUpdateIn, ActivateFrameworkIn
from ..security import get_current_user, require_roles
from ..serializers import framework_out, state_snapshot
from ..services import get_setting, log_audit, notify, set_setting
from ..services.documents import framework_criteria, save_bytes, sniff_type, storage_path
from ..services.engine import compute_scores, generate_reminders
from ..services.malware import scan_upload
from ..services.rules import framework_validation_status, normalise_rules

router = APIRouter(prefix="/api/frameworks", tags=["frameworks"])


def criterion_detail(c: FrameworkCriterion) -> dict:
    return {
        "code": c.code, "name": c.name, "shortName": c.short_name, "maxMarks": c.max_marks, "kind": c.kind,
        "description": c.description, "reference": c.reference, "subcriteria": c.subcriteria or [],
        "rules": c.rules or [], "sortOrder": c.sort_order,
    }


def framework_detail(db: Session, f: FrameworkVersion) -> dict:
    active_id = get_setting(db, "activeFrameworkId")
    out = framework_out(f)
    out["criteria"] = [criterion_detail(c) for c in sorted(f.criteria, key=lambda x: x.sort_order)]
    out["criteriaCount"] = len(out["criteria"])
    out["subcriteriaCount"] = sum(len(c["subcriteria"]) for c in out["criteria"])
    out["rulesCount"] = sum(len(c["rules"]) for c in out["criteria"])
    out["isActive"] = f.id == active_id
    cycles = db.query(AccreditationCycle).filter(AccreditationCycle.framework_id == f.id).all()
    out["linkedCycles"] = [{"id": c.id, "label": c.label, "status": c.status} for c in cycles]
    return out


def _normalise_criteria(items, is_demo: bool = True, sanitise_official_clone: bool = False) -> list[dict]:
    out = []
    codes = set()
    for idx, c in enumerate(items):
        if isinstance(c, FrameworkCriterion):
            data = {
                "code": c.code, "name": c.name, "shortName": c.short_name, "maxMarks": c.max_marks,
                "kind": c.kind, "description": c.description, "reference": c.reference,
                "subcriteria": c.subcriteria or [], "rules": c.rules or [],
            }
        elif hasattr(c, "model_dump"):
            data = c.model_dump()
        else:
            data = dict(c)
        code = str(data.get("code", "")).strip().upper()
        if not code:
            raise HTTPException(status_code=422, detail="Every criterion needs a code.")
        if code in codes:
            raise HTTPException(status_code=422, detail=f"Duplicate criterion code {code}.")
        codes.add(code)
        marks = float(data.get("maxMarks", 0))
        if marks <= 0:
            raise HTTPException(status_code=422, detail=f"Criterion {code} must have a maximum mark greater than 0.")
        name = str(data.get("name", "")).strip()
        if not name:
            raise HTTPException(status_code=422, detail=f"Criterion {code} needs a name.")
        subs = []
        sub_codes = set()
        for s in data.get("subcriteria") or []:
            s = s.model_dump() if hasattr(s, "model_dump") else dict(s)
            scode = str(s.get("code", "")).strip().upper()
            slabel = str(s.get("label", "")).strip()
            if not scode or not slabel:
                raise HTTPException(status_code=422, detail=f"Subcriteria of {code} need a code and a label.")
            if scode in sub_codes:
                raise HTTPException(status_code=422, detail=f"Duplicate subcriterion code {scode} in {code}.")
            sub_codes.add(scode)
            entry = {"code": scode, "label": slabel, "hint": str(s.get("hint", "")), "requiredEvidence": bool(s.get("requiredEvidence", True))}
            if s.get("evidenceType"):
                entry["evidenceType"] = str(s.get("evidenceType"))[:160]
            subs.append(entry)
        raw_rules = data.get("rules")
        if raw_rules is None and isinstance(c, FrameworkCriterion):
            raw_rules = c.rules or []
        # Cloning the published official framework must not carry forward its externally
        # validated stamp into an editable draft. Direct API submissions claiming external
        # validation are still rejected by normalise_rules.
        sanitised_rules = []
        for raw_rule in (raw_rules or []):
            rr = dict(raw_rule) if isinstance(raw_rule, dict) else raw_rule
            if sanitise_official_clone and isinstance(rr, dict) and rr.get("validationStatus") in ("externally_validated", "official_source_verified"):
                rr["validationStatus"] = "source_declared"
            sanitised_rules.append(rr)
        try:
            rules = normalise_rules(sanitised_rules, code, sorted(sub_codes), marks, is_demo)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc))
        out.append({
            "code": code, "name": name, "short_name": str(data.get("shortName", "")).strip() or name[:60],
            "max_marks": marks, "kind": data.get("kind", "program"), "description": str(data.get("description", "")),
            "reference": str(data.get("reference", "")), "subcriteria": subs, "rules": rules, "sort_order": idx,
            "checklist": [{"id": s["code"], "label": s["label"], "hint": s["hint"]} for s in subs],
        })
    if not out:
        raise HTTPException(status_code=422, detail="A framework needs at least one criterion.")
    return out


def _set_criteria(db: Session, fw: FrameworkVersion, normalised: list[dict]) -> None:
    fw.criteria.clear()
    db.flush()
    for c in normalised:
        fw.criteria.append(FrameworkCriterion(**c))
    fw.total_marks = sum(c["max_marks"] for c in normalised)


def _criteria_signature(db: Session, framework_id: str) -> list[dict]:
    rows = db.query(FrameworkCriterion).filter(FrameworkCriterion.framework_id == framework_id).order_by(FrameworkCriterion.sort_order).all()
    return [
        {"code": r.code, "name": r.name, "shortName": r.short_name, "maxMarks": r.max_marks, "kind": r.kind,
         "subcriteria": r.subcriteria or [], "rules": r.rules or []}
        for r in rows
    ]


def _estimate(db: Session, criteria: list[dict]) -> dict:
    """Provisional readiness/mark estimate using existing coverage cells (no assessment history is changed)."""
    depts = [d.id for d in db.query(__import__("app.models", fromlist=["Department"]).Department).all()]
    cells = {(c.department_id, c.criterion_id): c.value for c in db.query(CoverageCell).all()}
    shared = {s.criterion_id: s.value for s in db.query(SharedCoverage).all()}
    bases = {b.criterion_id: b.value for b in db.query(BaseMark).all()}
    gaps = db.query(Gap).filter(Gap.status == "resolved").all()
    total_max = sum(c["maxMarks"] for c in criteria)
    weighted = 0.0
    marks = 0.0
    unmapped = []
    for c in criteria:
        code = c["code"]
        known_coverage = code in {k[1] for k in cells} or code in shared or code in bases
        if c["kind"] == "institution":
            cov = shared.get(code, 0)
        else:
            cov = round(sum(cells.get((d, code), 0) for d in depts) / max(1, len(depts))) if depts else 0
        if not known_coverage:
            unmapped.append(code)
        weighted += cov * c["maxMarks"]
        base = bases.get(code, 0)
        if not known_coverage:
            base = 0
        bonus = sum(g.marks_potential for g in gaps if g.criterion_id == code and not g.applied_to_score)
        marks += min(base + bonus, c["maxMarks"])
    return {
        "readiness": round(weighted / total_max) if total_max else 0,
        "marks": round(marks, 2), "maxMarks": total_max, "unmappedCriteria": unmapped,
        "provisional": True,
        "note": "Estimate only. Stored assessment history and previous cycles are not changed by a framework change.",
    }


def _diff(db: Session, base: FrameworkVersion | None, target_criteria: list[dict]) -> dict:
    base_criteria = _criteria_signature(db, base.id) if base else []
    base_map = {c["code"]: c for c in base_criteria}
    target_map = {c["code"]: c for c in target_criteria}
    added = [c for code, c in target_map.items() if code not in base_map]
    removed = [c for code, c in base_map.items() if code not in target_map]
    changed = []
    affected_codes = set(c["code"] for c in added + removed)
    for code in target_map.keys() & base_map.keys():
        old, new = base_map[code], target_map[code]
        changes = []
        if float(old["maxMarks"]) != float(new["maxMarks"]):
            changes.append({"field": "maxMarks", "from": old["maxMarks"], "to": new["maxMarks"]})
        if old["name"] != new["name"]:
            changes.append({"field": "name", "from": old["name"], "to": new["name"]})
        if old.get("kind") != new.get("kind"):
            changes.append({"field": "kind", "from": old.get("kind"), "to": new.get("kind")})
        old_subs = {s["code"]: s for s in old.get("subcriteria", [])}
        new_subs = {s["code"]: s for s in new.get("subcriteria", [])}
        subs_added = [s for sc, s in new_subs.items() if sc not in old_subs]
        subs_removed = [s for sc, s in old_subs.items() if sc not in new_subs]
        req_changed = []
        for sc in old_subs.keys() & new_subs.keys():
            if bool(old_subs[sc].get("requiredEvidence", True)) != bool(new_subs[sc].get("requiredEvidence", True)):
                req_changed.append({"code": sc, "from": bool(old_subs[sc].get("requiredEvidence", True)), "to": bool(new_subs[sc].get("requiredEvidence", True))})
        if subs_added:
            changes.append({"field": "subcriteriaAdded", "items": [s["code"] for s in subs_added]})
        if subs_removed:
            changes.append({"field": "subcriteriaRemoved", "items": [s["code"] for s in subs_removed]})
        if req_changed:
            changes.append({"field": "requiredEvidenceChanged", "items": req_changed})
        old_rules = {r.get("id"): r for r in old.get("rules", [])}
        new_rules = {r.get("id"): r for r in new.get("rules", [])}
        rules_added = [rid for rid in new_rules if rid not in old_rules]
        rules_removed = [rid for rid in old_rules if rid not in new_rules]
        rules_changed = []
        for rid in old_rules.keys() & new_rules.keys():
            if old_rules[rid] != new_rules[rid]:
                fields = [k for k in set(old_rules[rid]) | set(new_rules[rid]) if old_rules[rid].get(k) != new_rules[rid].get(k)]
                rules_changed.append({"ruleId": rid, "fields": sorted(fields)})
        if rules_added:
            changes.append({"field": "rulesAdded", "items": rules_added})
        if rules_removed:
            changes.append({"field": "rulesRemoved", "items": rules_removed})
        if rules_changed:
            changes.append({"field": "rulesChanged", "items": rules_changed})
        if changes:
            changed.append({"code": code, "name": new["name"], "changes": changes})
            affected_codes.add(code)
    docs = db.query(Document).filter(Document.deleted_at.is_(None), Document.criterion_id.in_(affected_codes)).all() if affected_codes else []
    gaps = db.query(Gap).filter(Gap.status != "resolved", Gap.criterion_id.in_(affected_codes)).all() if affected_codes else []
    cycles = db.query(AccreditationCycle).filter(AccreditationCycle.framework_id == (base.id if base else "")).all()
    return {
        "baseFrameworkId": base.id if base else None,
        "baseLabel": base.label if base else None,
        "totalMarksBase": base.total_marks if base else None,
        "totalMarksTarget": sum(c["maxMarks"] for c in target_criteria),
        "added": added, "removed": removed, "changed": changed,
        "affectedEvidence": {
            "count": len(docs),
            "verified": sum(1 for d in docs if d.status == "verified"),
            "items": [{"id": d.id, "title": d.title, "criterionId": d.criterion_id, "status": d.status, "departmentId": d.department_id} for d in docs[:30]],
        },
        "affectedGaps": {
            "count": len(gaps),
            "items": [{"id": g.id, "title": g.title, "criterionId": g.criterion_id, "departmentId": g.department_id, "status": g.status} for g in gaps[:30]],
        },
        "linkedCycles": [{"id": c.id, "label": c.label, "status": c.status} for c in cycles],
        "currentEstimate": _estimate(db, _criteria_signature(db, base.id)) if base else None,
        "proposedEstimate": _estimate(db, target_criteria),
        "note": (
            "Impact preview is advisory. Existing accreditation cycles stay linked to their framework version until an "
            "administrator explicitly activates this version for a cycle. No historical assessment result is overwritten."
        ),
    }


@router.get("")
def list_frameworks(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(FrameworkVersion).order_by(FrameworkVersion.created_at.desc()).all()
    active_id = get_setting(db, "activeFrameworkId")
    return {
        "items": [framework_detail(db, f) for f in rows],
        "activeFrameworkId": active_id,
        "canManage": user.role == "admin",
        "cycles": [{"id": c.id, "label": c.label, "frameworkId": c.framework_id, "status": c.status} for c in db.query(AccreditationCycle).all()],
    }


@router.get("/{framework_id}")
def get_framework(framework_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    f = db.get(FrameworkVersion, framework_id)
    if not f:
        raise HTTPException(status_code=404, detail="Framework version not found.")
    return framework_detail(db, f)


@router.post("")
def create_framework(body: FrameworkCreateIn, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    if not body.label.strip():
        raise HTTPException(status_code=422, detail="Framework label is required.")
    source_id = body.cloneFromId or get_setting(db, "activeFrameworkId")
    source = db.get(FrameworkVersion, source_id) if source_id else None
    if body.criteria is not None:
        normalised = _normalise_criteria(body.criteria, body.isDemoConfiguration)
    elif source:
        normalised = _normalise_criteria(
            source.criteria, body.isDemoConfiguration,
            sanitise_official_clone=(source.validation_status == "official_source_verified"),
        )
    else:
        raise HTTPException(status_code=422, detail="Provide criteria or a source framework to clone.")
    validation_status = "demo_provisional" if body.isDemoConfiguration else ("source_declared" if body.sourceReference.strip() else "unvalidated")
    fw = FrameworkVersion(
        id=f"fw-{uuid.uuid4().hex[:8]}", label=body.label.strip(), sar_version=body.sarVersion.strip(),
        effective_cycle=body.effectiveCycle.strip(), effective_date=body.effectiveDate, status="draft",
        source_reference=body.sourceReference.strip(), publication_info=body.publicationInfo.strip(),
        notes=body.notes.strip(), is_demo_configuration=body.isDemoConfiguration, created_at=now_iso(),
        created_by=user.name, approved_by=None, approved_at=None, validation_status=validation_status,
        eligibility_rules=body.eligibilityRules if body.eligibilityRules is not None else ((source.eligibility_rules or {}) if source else {}),
    )
    _set_criteria(db, fw, normalised)
    db.add(fw)
    db.flush()
    log_audit(db, user, "Framework draft created", "Framework", fw.label,
              f"Draft {fw.id} created from {source.id if source else 'custom criteria'} with {len(normalised)} criteria and {fw.total_marks:g} marks."
              + (" Explicitly marked as demonstration configuration." if fw.is_demo_configuration else " Marked as official configuration; source reference required before publishing."))
    db.commit()
    return {"ok": True, "framework": framework_detail(db, fw), "state": state_snapshot(db, user)}


@router.put("/{framework_id}")
def update_framework(framework_id: str, body: FrameworkUpdateIn, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    fw = db.get(FrameworkVersion, framework_id)
    if not fw:
        raise HTTPException(status_code=404, detail="Framework version not found.")
    if fw.status != "draft":
        raise HTTPException(status_code=409, detail="Only draft frameworks can be edited. Clone this version to start a new draft.")
    fields = body.model_dump(exclude_unset=True)
    if "criteria" in fields and fields["criteria"] is not None:
        normalised = _normalise_criteria(body.criteria or [], fw.is_demo_configuration)
        _set_criteria(db, fw, normalised)
    for attr_in, attr in (
        ("label", "label"), ("sarVersion", "sar_version"), ("effectiveCycle", "effective_cycle"),
        ("effectiveDate", "effective_date"), ("sourceReference", "source_reference"),
        ("publicationInfo", "publication_info"), ("notes", "notes"),
    ):
        if attr_in in fields and fields[attr_in] is not None:
            value = fields[attr_in]
            if isinstance(value, str):
                value = value.strip()
            setattr(fw, attr, value)
    if "isDemoConfiguration" in fields and fields["isDemoConfiguration"] is not None:
        fw.is_demo_configuration = bool(fields["isDemoConfiguration"])
    if "eligibilityRules" in fields and fields["eligibilityRules"] is not None:
        raw_elig = fields["eligibilityRules"]
        if not isinstance(raw_elig, dict):
            raise HTTPException(status_code=422, detail="Eligibility rules must be a JSON object.")
        for key in ("requiredInputs", "outcomes"):
            if key in raw_elig and not isinstance(raw_elig[key], list):
                raise HTTPException(status_code=422, detail=f"Eligibility '{key}' must be a list.")
        fw.eligibility_rules = raw_elig
    fw.validation_status = "demo_provisional" if fw.is_demo_configuration else ("source_declared" if fw.source_reference else "unvalidated")
    if not fw.label:
        raise HTTPException(status_code=422, detail="Framework label is required.")
    log_audit(db, user, "Framework draft updated", "Framework", fw.label,
              f"Draft {fw.id} updated. Total marks {fw.total_marks:g}; demonstration configuration: {'yes' if fw.is_demo_configuration else 'no'}.")
    db.commit()
    return {"ok": True, "framework": framework_detail(db, fw), "state": state_snapshot(db, user)}


@router.post("/{framework_id}/document")
async def upload_framework_document(
    framework_id: str, file: UploadFile = File(...), user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)
):
    fw = db.get(FrameworkVersion, framework_id)
    if not fw:
        raise HTTPException(status_code=404, detail="Framework version not found.")
    ext = (file.filename or "").lower().rsplit(".", 1)[-1] if "." in (file.filename or "") else ""
    if ext not in ("pdf", "docx", "xlsx", "csv", "png", "jpg", "jpeg"):
        raise HTTPException(status_code=422, detail="Upload the official framework document as PDF, DOCX, XLSX, CSV or image.")
    data = await file.read(15 * 1024 * 1024 + 1)
    if len(data) > 15 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Supporting framework document must be 15 MB or smaller.")
    if len(data) == 0:
        raise HTTPException(status_code=422, detail="The supporting document is empty.")
    _, error = sniff_type(file.filename or "framework.pdf", data)
    if error:
        raise HTTPException(status_code=422, detail=error)
    await scan_upload(data, db=db, user=user, filename=file.filename or "framework.pdf", record_type="Framework")
    key = save_bytes(f"framework-{framework_id}", file.filename or "framework.pdf", data)
    fw.document_name = file.filename
    fw.document_path = key
    log_audit(db, user, "Framework document attached", "Framework", fw.label, f"Supporting document {file.filename} stored in protected storage.", None)
    db.commit()
    return {"ok": True, "framework": framework_detail(db, fw)}


@router.get("/{framework_id}/document")
def get_framework_document(framework_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    fw = db.get(FrameworkVersion, framework_id)
    if not fw or not fw.document_path:
        raise HTTPException(status_code=404, detail="No supporting document is attached to this framework version.")
    path = storage_path(fw.document_path)
    if not path:
        raise HTTPException(status_code=404, detail="Stored framework document is missing.")
    return FileResponse(path, filename=fw.document_name or path.name, content_disposition_type="inline")


@router.post("/{framework_id}/submit")
def submit_framework(framework_id: str, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    fw = db.get(FrameworkVersion, framework_id)
    if not fw:
        raise HTTPException(status_code=404, detail="Framework version not found.")
    if fw.status != "draft":
        raise HTTPException(status_code=409, detail="Only draft frameworks can be submitted for approval.")
    if not fw.criteria:
        raise HTTPException(status_code=422, detail="Add at least one criterion before submitting for approval.")
    if not fw.is_demo_configuration and not fw.source_reference:
        raise HTTPException(status_code=422, detail="Add the official source reference before submitting an official (non-demo) framework.")
    if not fw.is_demo_configuration:
        for crit in fw.criteria:
            for rule in (crit.rules or []):
                if not rule.get("sourceReference") and not fw.source_reference:
                    raise HTTPException(status_code=422, detail=f"Rule {rule.get('id')} in {crit.code} needs a source reference.")
    fw.status = "pending_approval"
    log_audit(db, user, "Framework submitted for approval", "Framework", fw.label,
              f"Draft {fw.id} submitted for administrative approval. Effective date: {fw.effective_date or 'not set'}. Linked cycle: {fw.effective_cycle or 'not set'}.")
    db.commit()
    return {"ok": True, "framework": framework_detail(db, fw)}


@router.post("/{framework_id}/publish")
def publish_framework(framework_id: str, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    fw = db.get(FrameworkVersion, framework_id)
    if not fw:
        raise HTTPException(status_code=404, detail="Framework version not found.")
    if fw.status != "pending_approval":
        raise HTTPException(status_code=409, detail="Submit the draft for approval before publishing it.")
    fw.status = "published"
    fw.approved_by = user.name
    fw.approved_at = now_iso()
    if not fw.effective_date:
        fw.effective_date = date.today().isoformat()
    log_audit(db, user, "Framework approved and published", "Framework", fw.label,
              f"Framework {fw.id} approved by {user.name}. Status: published. Configuration type: {'demonstration' if fw.is_demo_configuration else 'official'}. "
              "Existing cycles remain linked to their previous framework until activation.")
    notify(db, "Framework version published", f"{fw.label} was approved and published by {user.name}. It is not active for any cycle until an administrator activates it.",
           "system", "/admin/framework")
    db.commit()
    return {"ok": True, "framework": framework_detail(db, fw), "state": state_snapshot(db, user)}


@router.post("/{framework_id}/activate")
def activate_framework(framework_id: str, body: ActivateFrameworkIn, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    fw = db.get(FrameworkVersion, framework_id)
    if not fw:
        raise HTTPException(status_code=404, detail="Framework version not found.")
    if fw.status != "published":
        raise HTTPException(status_code=409, detail="Only a published, approved framework can be activated.")
    cycle_id = body.cycleId or str(get_setting(db, "currentCycleId", "2025-26"))
    cycle = db.get(AccreditationCycle, cycle_id)
    if not cycle:
        raise HTTPException(status_code=404, detail="Accreditation cycle not found.")
    previous = cycle.framework_id
    before_missing = {
        r.dedupe_key for r in db.query(Reminder).filter(Reminder.status == "open", Reminder.type.in_(["missing_document", "missing_subcriterion"])).all()
    }
    score_before = compute_scores(db, persist=False, programme_id=str(get_setting(db, "selectedProgramId", "all")))
    cycle.framework_id = fw.id
    current_cycle = str(get_setting(db, "currentCycleId", "2025-26") or "2025-26")
    selected_year = str(get_setting(db, "selectedAcademicYear", "2025-26") or "2025-26")
    scope_applied = cycle_id in (current_cycle, selected_year)
    if scope_applied:
        set_setting(db, "activeFrameworkId", fw.id)
    log_audit(db, user, "Framework activated", "Framework", fw.label,
              f"Framework {fw.id} linked to cycle {cycle.label}. Previous framework {previous} remains unchanged for its other cycles; "
              "historical score calculations are retained unchanged.")
    notify(db, "Working framework changed", f"{fw.label} is now active for cycle {cycle.label}. Previous score calculations remain in history.", "system", "/admin/framework")
    db.commit()
    score_after = compute_scores(db, persist=True, created_by=user.name) if scope_applied else None
    db.commit()
    newly_missing: list[str] = []
    reminders_result = None
    try:
        reminders_result = generate_reminders(db)
        after_missing = {
            r.dedupe_key for r in db.query(Reminder).filter(Reminder.status == "open", Reminder.type.in_(["missing_document", "missing_subcriterion"])).all()
        }
        newly_missing = sorted(after_missing - before_missing)[:50]
    except Exception:
        db.rollback()
    return {
        "ok": True, "framework": framework_detail(db, fw), "state": state_snapshot(db, user),
        "activationImpact": {
            "cycleId": cycle_id, "cycleScoped": scope_applied, "previousFrameworkId": previous,
            "programmeId": str(get_setting(db, "selectedProgramId", "all")),
            "readinessBefore": score_before.get("readiness"), "readinessAfter": score_after.get("readiness") if score_after else None,
            "unsupportedCriteria": [], "newlyMissingEvidence": newly_missing,
            "newlyMissingEvidenceCount": len(newly_missing), "reminders": reminders_result,
            "note": (
                "Assessment calculations are scoped to the selected programme and academic cycle. "
                "Unrelated accreditation cycles and historical score records were not changed."
            ),
        },
    }


@router.post("/{framework_id}/archive")
def archive_framework(framework_id: str, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    fw = db.get(FrameworkVersion, framework_id)
    if not fw:
        raise HTTPException(status_code=404, detail="Framework version not found.")
    if fw.status == "archived":
        return {"ok": True, "framework": framework_detail(db, fw)}
    if get_setting(db, "activeFrameworkId") == fw.id:
        raise HTTPException(status_code=409, detail="Activate another published framework before archiving the active one.")
    fw.status = "archived"
    log_audit(db, user, "Framework archived", "Framework", fw.label, f"Framework {fw.id} moved to archive. Linked cycles and history are preserved.", None)
    db.commit()
    return {"ok": True, "framework": framework_detail(db, fw), "state": state_snapshot(db, user)}


@router.get("/{framework_id}/impact")
def framework_impact(framework_id: str, against: str | None = None, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    fw = db.get(FrameworkVersion, framework_id)
    if not fw:
        raise HTTPException(status_code=404, detail="Framework version not found.")
    base_id = against or get_setting(db, "activeFrameworkId")
    base = db.get(FrameworkVersion, base_id) if base_id else None
    target_criteria = _criteria_signature(db, fw.id)
    result = _diff(db, base, target_criteria)
    result["targetFrameworkId"] = fw.id
    result["targetLabel"] = fw.label
    result["targetStatus"] = fw.status
    return result
