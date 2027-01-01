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
import sqlite3
import ssl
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
    AttainmentDataset, AuditEvent, BackupRecord, BaseMark, ClassificationFeedback, CoverageCell, Department, Document,
    DocumentVersion, ErpConnection,
    ErpImport, ErpRecord, ErpSyncLog, FrameworkCriterion, FrameworkVersion, Gap, Program, QualitativeAssessment,
    Reminder, ScoreCalculation, ScoreInput, Setting, SharedCoverage, SupportTicket, Task, User, now_iso,
)
from . import get_setting, log_audit, notify, object_storage, set_setting
from .documents import framework_criteria, storage_path, storage_root
from .eligibility import evaluate_eligibility
from .rules import (
    doc_sub_code, eligibility_ok, evaluate_calculation, framework_validation_status, rule_applies_to_cycle,
)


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


def _dept_scope(db: Session, programme_id: str) -> list[str]:
    all_depts = [d.id for d in db.query(Department).all()]
    if not programme_id or programme_id == "all":
        return all_depts
    prog = db.get(Program, programme_id)
    if prog:
        return [prog.department_id]
    if db.get(Department, programme_id):
        return [programme_id]
    return []


def _programme_dept_ids(db: Session, programme_refs: list[str]) -> set[str]:
    ids: set[str] = set()
    for ref in programme_refs:
        prog = db.get(Program, ref)
        if prog:
            ids.add(prog.department_id)
        elif db.get(Department, ref):
            ids.add(ref)
        else:
            # A bare department code such as CSE is accepted as a programme reference.
            d = db.get(Department, ref.upper())
            if d:
                ids.add(d.id)
    return ids


def _evidence_key(doc: Document) -> str:
    return doc.sha256 or doc.id


def _verified_docs_for(docs: list[Document], crit_code: str, dept_id: str, institution: bool,
                       rule: dict, cycle_label: str, sub_code: str = "") -> tuple[list[Document], list[Document], list[Document]]:
    """Return (verified, pending, duplicates_excluded) documents for a criterion/evidence requirement."""
    allowed_years = rule.get("academicYears") or [cycle_label]
    candidates = [
        d for d in docs
        if d.criterion_id == crit_code and d.deleted_at is None
        and (institution or d.department_id == dept_id)
        and (not d.academic_year or d.academic_year in allowed_years)
        and (not sub_code or doc_sub_code(d) == sub_code.upper() or (not doc_sub_code(d) and sub_code.upper() in (d.sub_item or "").upper()))
    ]
    verified_raw = [d for d in candidates if d.status == "verified"]
    seen: set[str] = set()
    verified, duplicates = [], []
    for d in sorted(verified_raw, key=lambda x: (x.uploaded_at or "", x.id)):
        key = _evidence_key(d)
        if key in seen:
            duplicates.append(d)
            continue
        seen.add(key)
        verified.append(d)
    pending = [d for d in candidates if d.status == "review"]
    return verified, pending, duplicates


def _lookup_input(db: Session, framework_id: str, cycle_label: str, dept_id: str, programme_id: str, key: str) -> ScoreInput | None:
    order = [dept_id, programme_id if programme_id and programme_id != "all" else "ALL", "ALL"]
    seen = set()
    for prog_key in order:
        if not prog_key or prog_key in seen:
            continue
        seen.add(prog_key)
        prog_val = "ALL" if prog_key.upper() == "ALL" else prog_key
        row = db.query(ScoreInput).filter(
            ScoreInput.framework_id == framework_id, ScoreInput.cycle_id == cycle_label,
            ScoreInput.programme_id == prog_val, ScoreInput.key == key,
        ).first()
        if row is not None:
            return row
    return db.query(ScoreInput).filter(
        ScoreInput.framework_id == framework_id, ScoreInput.cycle_id == cycle_label,
        ScoreInput.programme_id == "ALL", ScoreInput.key == key,
    ).first()


def _doc_ref(d: Document) -> dict:
    return {"id": d.id, "fileName": d.file_name, "status": d.status, "academicYear": d.academic_year,
            "subCode": doc_sub_code(d), "sha256": (d.sha256 or "")[:16]}


def _evaluate_rule_for_dept(db: Session, rule: dict, crit: FrameworkCriterion, dept_id: str, fw: FrameworkVersion,
                            cycle_label: str, programme_id: str, docs: list[Document], scenario_gap_ids: set[str],
                            kind: str) -> dict:
    institution = crit.kind == "institution"
    rtype = rule.get("type")
    max_marks = float(rule.get("maxMarks", 0))
    target = str(rule.get("target", crit.code)).upper()
    scope = rule.get("scope", "criterion")
    sub_code = target if scope == "subcriterion" else ""
    base = {
        "ruleId": rule.get("id"), "type": rtype, "title": rule.get("title", ""), "scope": scope,
        "target": target, "departmentId": dept_id, "maxMarks": max_marks,
        "sourceReference": rule.get("sourceReference", ""),
        "validationStatus": "demo_provisional" if fw.is_demo_configuration else rule.get("validationStatus", "source_declared"),
        "frameworkId": fw.id, "academicYears": rule.get("academicYears") or [],
        "assessmentCycles": rule.get("assessmentCycles") or [], "programmes": rule.get("programmes") or [],
    }
    if rtype == "evidence_requirement":
        required = [e for e in (rule.get("evidence") or []) if e.get("required", True)]
        items, satisfied_count, marks_fraction = [], 0, 0.0
        refs: list[dict] = []
        pending_refs: list[dict] = []
        duplicates_excluded = 0
        used_keys: set[str] = set()
        for e in required:
            e_sub = str(e.get("subCode", "") or sub_code).upper()
            verified_raw, pending, dups = _verified_docs_for(docs, crit.code, dept_id, institution, rule, cycle_label, e_sub)
            verified = []
            for d in verified_raw:
                key = _evidence_key(d)
                if key in used_keys:
                    dups = list(dups) + [d]
                    continue
                used_keys.add(key)
                verified.append(d)
            duplicates_excluded += len(dups)
            ok = len(verified) > 0
            if ok:
                satisfied_count += 1
                refs.extend(_doc_ref(d) for d in verified[:3])
            if pending:
                pending_refs.extend(_doc_ref(d) for d in pending[:3])
            items.append({
                "type": e.get("type"), "label": e.get("label", e.get("type")), "subCode": e_sub,
                "required": True, "satisfied": ok, "evidence": [_doc_ref(d) for d in verified[:5]],
                "pendingVerification": [_doc_ref(d) for d in pending[:5]],
            })
        total = max(1, len(required))
        marks_fraction = satisfied_count / total if rule.get("partialCredit", True) else (1.0 if satisfied_count == total else 0.0)
        marks = round(max_marks * marks_fraction, 2)
        complete = satisfied_count == len(required)
        status = "calculated" if complete else ("partial" if satisfied_count > 0 and rule.get("partialCredit", True) else "not_satisfied")
        return {
            **base, "status": status, "calculatedMarks": marks,
            "evidenceRequired": len(required), "evidenceSatisfied": satisfied_count,
            "evidenceCompleteness": round(satisfied_count / total * 100, 1),
            "evidenceItems": items, "evidenceRefs": refs[:15], "pendingVerification": pending_refs[:10],
            "duplicatesExcluded": duplicates_excluded,
            "method": "Verified evidence present for each required evidence type; the same content hash is counted once.",
            "formula": f"maxMarks × satisfied/total = {max_marks:g} × {satisfied_count}/{len(required)}" + ("" if rule.get("partialCredit", True) else " (all-or-nothing)"),
            "explanation": (
                f"{satisfied_count} of {len(required)} required evidence type(s) have verified evidence for {dept_id} in {cycle_label}."
                + (f" {duplicates_excluded} duplicate copy(ies) were excluded." if duplicates_excluded else "")
                + (" Pending review documents are listed but not counted." if pending_refs else "")
            ),
            "pendingVerificationInfo": bool(pending_refs),
        }
    if rtype == "qualitative":
        q = db.query(QualitativeAssessment).filter(
            QualitativeAssessment.framework_id == fw.id, QualitativeAssessment.cycle_id == cycle_label,
            QualitativeAssessment.criterion_id == crit.code,
        )
        if not institution and dept_id:
            q = q.filter(QualitativeAssessment.programme_id.in_([dept_id, programme_id if programme_id != "all" else dept_id, "ALL"]))
        else:
            q = q.filter(QualitativeAssessment.programme_id.in_([programme_id if programme_id != "all" else "ALL", "ALL"]))
        if sub_code:
            q = q.filter(QualitativeAssessment.sub_code == sub_code)
        assessment = q.order_by(QualitativeAssessment.created_at.desc()).first()
        allowed_roles = rule.get("reviewers") or ["coordinator", "admin"]
        verified, pending, _ = _verified_docs_for(docs, crit.code, dept_id, institution, rule, cycle_label, sub_code)
        if assessment is None:
            return {
                **base, "status": "pending_verification", "calculatedMarks": 0.0,
                "method": "Authorized human qualitative assessment required; no marks are awarded without a recorded review.",
                "formula": "maxMarks × (reviewer score / max_score)", "eligibility": [],
                "pendingVerification": [{"info": "qualitative_review_required", "criterionId": crit.code, "subCode": sub_code or None,
                                          "allowedRoles": allowed_roles}],
                "evidenceRefs": [_doc_ref(d) for d in verified[:10]],
                "explanation": "No authorized qualitative assessment has been recorded for this criterion/subcriterion.",
                "pendingVerificationInfo": True,
            }
        if assessment.reviewer_role not in allowed_roles:
            return {
                **base, "status": "pending_verification", "calculatedMarks": 0.0,
                "method": "Recorded qualitative assessment is by a role not allowed for this rule and is ignored.",
                "formula": "maxMarks × (reviewer score / max_score)", "eligibility": [],
                "pendingVerification": [{"info": "reviewer_role_not_allowed", "recordedRole": assessment.reviewer_role, "allowedRoles": allowed_roles}],
                "evidenceRefs": [_doc_ref(d) for d in verified[:10]],
                "explanation": "The recorded qualitative assessment is not authorized for this rule.",
                "pendingVerificationInfo": True,
            }
        ratio = max(0.0, min(1.0, float(assessment.score) / float(assessment.max_score or 100)))
        marks = round(max_marks * ratio, 2)
        return {
            **base, "status": "calculated", "calculatedMarks": marks,
            "method": "Authorized human qualitative assessment.",
            "formula": f"maxMarks × (reviewer score / max_score) = {max_marks:g} × ({assessment.score:g}/{assessment.max_score:g})",
            "eligibility": [],
            "qualitativeReview": {"id": assessment.id, "reviewerName": assessment.reviewer_name, "reviewerRole": assessment.reviewer_role,
                                   "score": assessment.score, "maxScore": assessment.max_score, "rationale": assessment.rationale,
                                   "recordedAt": assessment.created_at},
            "evidenceRefs": [_doc_ref(d) for d in verified[:10]],
            "explanation": f"Qualitative assessment recorded by {assessment.reviewer_name} ({assessment.reviewer_role}).",
            "pendingVerificationInfo": False,
        }
    # quantitative / attainment
    inputs_declared = rule.get("inputs") or []
    values: dict[str, float] = {}
    actual: dict[str, dict] = {}
    missing: list[str] = []
    for inp in inputs_declared:
        key = inp["key"]
        row = _lookup_input(db, fw.id, cycle_label, dept_id, programme_id, key)
        if row is not None:
            values[key] = float(row.value)
            actual[key] = {"value": float(row.value), "unit": inp.get("unit", row.unit or ""), "label": inp.get("label", key),
                           "required": bool(inp.get("required", True)), "source": row.source, "programmeId": row.programme_id}
        else:
            actual[key] = {"value": None, "unit": inp.get("unit", ""), "label": inp.get("label", key),
                           "required": bool(inp.get("required", True)), "source": "", "programmeId": None}
            if inp.get("required", True):
                missing.append(key)
    required_keys = [i["key"] for i in inputs_declared if i.get("required", True)]
    base.update({
        "method": (rule.get("calculation") or {}).get("method"),
        "inputsRequired": [{"key": i["key"], "label": i.get("label", i["key"]), "unit": i.get("unit", ""),
                            "required": bool(i.get("required", True))} for i in inputs_declared],
        "inputsActual": actual, "missingInputs": missing,
    })
    if missing:
        return {
            **base, "status": "not_calculable", "calculatedMarks": 0.0,
            "formula": "Not calculated: required input value(s) missing.",
            "eligibility": [], "eligibilityPassed": False,
            "pendingVerification": [{"info": "missing_inputs", "keys": missing, "deptId": dept_id}],
            "explanation": f"Required input value(s) missing for {dept_id}: {', '.join(missing)}. No score is assumed from missing data.",
            "pendingVerificationInfo": True,
        }
    elig_ok, elig_trace = eligibility_ok(rule, values)
    if not elig_ok:
        return {
            **base, "status": "not_eligible", "calculatedMarks": 0.0,
            "formula": "Not calculated: eligibility condition not met.",
            "eligibility": elig_trace, "eligibilityPassed": False,
            "pendingVerification": [],
            "explanation": "One or more configured eligibility conditions are not satisfied for the recorded input values.",
            "pendingVerificationInfo": False,
        }
    marks, formula, trace = evaluate_calculation(rule, values)
    if marks is None:
        return {
            **base, "status": "not_calculable", "calculatedMarks": 0.0, "formula": formula,
            "eligibility": elig_trace, "eligibilityPassed": True, "calculationTrace": trace,
            "pendingVerification": [{"info": "calculation_not_possible", "detail": trace.get("error", "")}],
            "explanation": trace.get("error", "The configured calculation could not be evaluated."),
            "pendingVerificationInfo": True,
        }
    verified, pending, _ = _verified_docs_for(docs, crit.code, dept_id, institution, rule, cycle_label, sub_code)
    return {
        **base, "status": "calculated", "calculatedMarks": marks, "formula": formula,
        "calculationTrace": trace, "eligibility": elig_trace, "eligibilityPassed": True,
        "evidenceRefs": [_doc_ref(d) for d in verified[:10]],
        "pendingVerification": [{"info": "evidence_pending_verification", "count": len(pending), "deptId": dept_id}] if pending else [],
        "explanation": (
            f"Calculated from recorded inputs for {dept_id} using {trace.get('method')} ({formula.split('=')[0].strip()}). "
            + ("Related evidence awaits human verification." if pending else "")
        ),
        "pendingVerificationInfo": bool(pending),
    }


def compute_scores(db: Session, *, kind: str = "readiness", persist: bool = True, created_by: str = "system",
                   scenario_resolved_gap_ids: list[str] | None = None, programme_id: str | None = None,
                   department_id: str | None = None) -> dict:
    """Deterministic scoring under the active working framework.

    Separate representations are returned: evidence completeness, internal readiness, provisional marks,
    validated marks, what-if projections and the (always null) official accreditation decision.
    Frameworks without typed rules keep the original demonstration baseline calculation unchanged.
    """
    fw = _framework_for_scoring(db)
    cycle_label = str(get_setting(db, "selectedAcademicYear", "2025-26"))
    programme_id = programme_id or str(get_setting(db, "selectedProgramId", "all") or "all")
    if not fw:
        return {"readiness": 0, "marks": 0, "maxMarks": 0, "provisional": True, "frameworkId": None,
                "criterionScores": {}, "criterionCoverage": {}, "projectedMax": 0, "breakdown": [],
                "cycleLabel": cycle_label, "programmeId": programme_id, "mode": "none",
                "officialDecision": None, "error": "No framework is configured."}
    criteria = framework_criteria(db, fw.id)
    institution_only = department_id == "INST"
    if department_id:
        criteria = [c for c in criteria if (c.kind == "institution") == institution_only]
    fw_status = framework_validation_status(fw)
    mode = "provisional_baseline" if not any(c.rules for c in criteria) else (
        "rule_based" if all(c.rules for c in criteria) else "hybrid")
    provisional = mode == "provisional_baseline" or not fw_status["official"]

    all_depts = [d.id for d in db.query(Department).all()]
    dept_scope = [department_id] if department_id else _dept_scope(db, programme_id)
    if not dept_scope:
        dept_scope = all_depts
    cells = {(c.department_id, c.criterion_id): c.value for c in db.query(CoverageCell).all()}
    shared = {s.criterion_id: s.value for s in db.query(SharedCoverage).all()}
    bases = {b.criterion_id: b.value for b in db.query(BaseMark).all()}
    gaps = db.query(Gap).all()
    docs_query = db.query(Document).filter(Document.deleted_at.is_(None))
    if department_id:
        docs_query = docs_query.filter(Document.department_id == department_id)
    docs = docs_query.all()
    scenario_ids = set(scenario_resolved_gap_ids or [])

    criterion_coverage: dict[str, float] = {}
    criterion_scores: dict[str, float] = {}
    breakdown: list[dict] = []
    evidence_total_required = 0
    evidence_total_satisfied = 0
    validated_marks_total = 0.0
    provisional_marks_total = 0.0

    for crit in criteria:
        code = crit.code
        if crit.rules:
            institution = crit.kind == "institution"
            base_depts = ["INST"] if institution else dept_scope
            rule_results: list[dict] = []
            applicable_rule_max = 0.0
            rule_marks_total = 0.0
            pending_all: list[dict] = []
            evidence_refs: list[dict] = []
            duplicates_excluded = 0
            for rule in crit.rules:
                rr: dict = {
                    "ruleId": rule.get("id"), "type": rule.get("type"), "title": rule.get("title", ""),
                    "scope": rule.get("scope"), "target": rule.get("target"), "maxMarks": float(rule.get("maxMarks", 0)),
                    "sourceReference": rule.get("sourceReference", ""),
                    "validationStatus": "demo_provisional" if fw.is_demo_configuration else rule.get("validationStatus", "source_declared"),
                    "frameworkId": fw.id, "calculatedMarks": 0.0, "status": "not_applicable",
                    "formula": "", "method": "", "inputsRequired": [], "inputsActual": {},
                    "evidenceRefs": [], "pendingVerification": [], "eligibility": [],
                    "explanation": "", "academicYears": rule.get("academicYears") or [],
                    "assessmentCycles": rule.get("assessmentCycles") or [], "programmes": rule.get("programmes") or [],
                }
                if not rule_applies_to_cycle(rule, cycle_label):
                    rr["explanation"] = f"Rule is scoped to academic years/cycles that do not include {cycle_label}."
                    rule_results.append(rr)
                    continue
                target_depts = list(base_depts)
                if rule.get("programmes"):
                    allowed_depts = _programme_dept_ids(db, rule["programmes"])
                    if institution:
                        target_depts = ["INST"] if allowed_depts or any(p.upper() in ("ALL", "INST") for p in rule["programmes"]) else []
                    else:
                        target_depts = [d for d in target_depts if d in allowed_depts]
                if not target_depts:
                    rr["explanation"] = "Rule is scoped to other programmes; it is not applicable to the selected programme."
                    rule_results.append(rr)
                    continue
                per_dept: list[dict] = []
                for dept_id in sorted(set(target_depts)):
                    dr = _evaluate_rule_for_dept(db, rule, crit, dept_id, fw, cycle_label, programme_id, docs, scenario_ids, kind)
                    per_dept.append(dr)
                # Aggregate per-department results (mean across applicable departments)
                marks_mean = round(sum(d["calculatedMarks"] for d in per_dept) / len(per_dept), 2)
                statuses = [d["status"] for d in per_dept]
                if all(s == "calculated" for s in statuses):
                    agg_status = "calculated"
                elif all(s in ("not_satisfied", "not_calculable", "not_eligible", "pending_verification") for s in statuses):
                    agg_status = statuses[0]
                else:
                    agg_status = "partial"
                rr.update({
                    "status": agg_status, "calculatedMarks": marks_mean,
                    "formula": per_dept[0].get("formula", ""), "method": per_dept[0].get("method", ""),
                    "inputsRequired": per_dept[0].get("inputsRequired", []),
                    "inputsActual": per_dept[0].get("inputsActual", {}),
                    "eligibility": per_dept[0].get("eligibility", []),
                    "explanation": " ".join(d.get("explanation", "") for d in per_dept[:4]),
                    "departments": per_dept,
                    "evidenceRefs": [r for d in per_dept for r in d.get("evidenceRefs", [])][:20],
                    "evidenceItems": [it for d in per_dept for it in d.get("evidenceItems", [])][:40],
                    "pendingVerification": [p for d in per_dept for p in d.get("pendingVerification", [])][:20],
                    "evidenceRequired": sum(d.get("evidenceRequired", 0) for d in per_dept),
                    "evidenceSatisfied": sum(d.get("evidenceSatisfied", 0) for d in per_dept),
                    "duplicatesExcluded": sum(d.get("duplicatesExcluded", 0) for d in per_dept),
                    "pendingVerificationInfo": any(d.get("pendingVerificationInfo") for d in per_dept),
                    "qualitativeReview": next((d.get("qualitativeReview") for d in per_dept if d.get("qualitativeReview")), None),
                    "missingInputs": sorted({m for d in per_dept for m in d.get("missingInputs", [])}),
                })
                applicable_rule_max += float(rule.get("maxMarks", 0))
                rule_marks_total += marks_mean
                if rr["validationStatus"] in ("externally_validated", "official_source_verified"):
                    validated_marks_total += marks_mean
                else:
                    provisional_marks_total += marks_mean
                pending_all.extend(rr["pendingVerification"])
                evidence_refs.extend(rr["evidenceRefs"])
                duplicates_excluded += rr.get("duplicatesExcluded", 0)
                if rule.get("type") == "evidence_requirement":
                    evidence_total_required += rr.get("evidenceRequired", 0)
                    evidence_total_satisfied += rr.get("evidenceSatisfied", 0)
                rule_results.append(rr)
            score = round(min(max(rule_marks_total, 0.0), crit.max_marks), 2)
            coverage = round(min(100.0, (score / applicable_rule_max * 100)) if applicable_rule_max else 0.0)
            if crit.kind == "institution" and not any(r["status"] != "not_applicable" for r in rule_results):
                coverage = 0
            criterion_coverage[code] = coverage
            criterion_scores[code] = score
            pending_review = sum(1 for d in docs if d.criterion_id == code and d.status == "review")
            rule_summary = (
                f"Rule-based calculation: sum of configured typed rules ({len(crit.rules)} rule(s), "
                f"applicable rule maximum {applicable_rule_max:g}). "
                + ("At least one rule is provisional/not officially validated; results are provisional." if any(
                    r["validationStatus"] not in ("externally_validated", "official_source_verified")
                    for r in rule_results if r["status"] != "not_applicable") else "")
            )
            breakdown.append({
                "criterionId": code, "name": crit.name, "maxMarks": crit.max_marks, "coverage": coverage,
                "coverageBasis": f"Rule achievement: {score:g} / {applicable_rule_max:g} configured marks (capped at criterion maximum).",
                "baseMarks": 0, "adjustments": [], "score": score, "rule": rule_summary,
                "mode": "rule_based", "rules": rule_results,
                "applicableRuleMax": applicable_rule_max,
                "evidence": evidence_refs[:30],
                "pendingReviewCount": pending_review, "manualVerificationPending": pending_review > 0 or bool(pending_all),
                "pendingVerification": pending_all[:20],
                "duplicatesExcluded": duplicates_excluded,
                "frameworkId": fw.id, "frameworkLabel": fw.label,
            })
            continue

        # Original demonstration baseline path (unchanged behaviour for frameworks without typed rules)
        if crit.kind == "institution":
            coverage = float(shared.get(code, 0))
            coverage_basis = f"Institution-level coverage cell {code} = {coverage:g}%"
        else:
            values = [cells.get((d, code), 0) for d in dept_scope]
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
            if g.department_id not in dept_scope and crit.kind != "institution":
                continue
            adjustments.append({"gapId": g.id, "marks": g.marks_potential, "status": "resolved (not in baseline)"})
        for g in gaps:
            if kind == "what_if" and g.id in scenario_ids and g.status != "resolved" and g.criterion_id == code:
                if g.department_id in dept_scope or crit.kind == "institution":
                    adjustments.append({"gapId": g.id, "marks": g.marks_potential, "status": "what-if: resolved"})
        bonus = sum(a["marks"] for a in adjustments)
        score = round(min(max(base + bonus, 0), crit.max_marks), 2)
        criterion_scores[code] = score
        if fw.is_demo_configuration:
            provisional_marks_total += score
        else:
            provisional_marks_total += score  # baseline gaps have no validated rule definition
        evidence = [
            {"id": d.id, "fileName": d.file_name, "status": d.status}
            for d in docs if d.criterion_id == code and d.status == "verified"
        ][:25]
        pending = sum(1 for d in docs if d.criterion_id == code and d.status == "review")
        breakdown.append({
            "criterionId": code, "name": crit.name, "maxMarks": crit.max_marks, "coverage": coverage,
            "coverageBasis": coverage_basis, "baseMarks": base, "adjustments": adjustments, "score": score,
            "rule": (
                "Provisional rule (demonstration configuration, not an official NBA formula): "
                "criterion score = baseline marks + marks of resolved gaps not yet in baseline, capped at criterion maximum. "
                "Evidence coverage = weighted criterion coverage cells. No typed scoring rules are configured for this criterion."
            ),
            "mode": "provisional_baseline", "rules": [],
            "evidence": evidence, "pendingReviewCount": pending,
            "manualVerificationPending": pending > 0, "frameworkId": fw.id, "frameworkLabel": fw.label,
        })

    actual_criterion_scores = dict(criterion_scores)
    scenario_adjustments: list[dict] = []
    if kind == "what_if" and scenario_ids and mode != "provisional_baseline":
        # Planning overlay for rule-based frameworks: selected gaps add their recorded planning
        # estimate, capped at each criterion maximum. Actual verified records are never changed.
        for g in gaps:
            if g.id not in scenario_ids or g.status == "resolved" or g.marks_potential <= 0:
                continue
            crit = next((c for c in criteria if c.code == g.criterion_id), None)
            if crit is None:
                continue
            if crit.kind != "institution" and g.department_id not in dept_scope:
                continue
            before = float(criterion_scores.get(crit.code, 0.0))
            applied = round(min(max(float(g.marks_potential), 0.0), max(float(crit.max_marks) - before, 0.0)), 2)
            if applied <= 0:
                continue
            after = round(before + applied, 2)
            criterion_scores[crit.code] = after
            scenario_adjustments.append({
                "gapId": g.id, "criterionId": crit.code, "departmentId": g.department_id,
                "requested": g.marks_potential, "applied": applied, "capped": applied < g.marks_potential,
                "assumption": "Hypothetical planner estimate only; requires verified evidence under the active framework.",
            })
            item = next((b for b in breakdown if b.get("criterionId") == crit.code), None)
            if item is not None:
                item["score"] = after
                item.setdefault("scenarioAdjustments", []).append(
                    {"gapId": g.id, "requested": g.marks_potential, "applied": applied}
                )

    total_max = sum(c.max_marks for c in criteria)
    weighted = sum(criterion_coverage.get(c.code, 0) * c.max_marks for c in criteria)
    readiness = round(weighted / total_max) if total_max else 0
    marks = round(sum(criterion_scores.values()), 2)
    validated_marks = round(validated_marks_total, 2)
    provisional_marks = round(provisional_marks_total, 2)
    if mode == "provisional_baseline":
        validated_marks = 0.0
        provisional_marks = marks
    evidence_completeness = (
        round(evidence_total_satisfied / evidence_total_required * 100, 1) if evidence_total_required else None
    )
    projected = 0.0
    for c in criteria:
        if c.rules:
            applicable_depts = ["INST"] if c.kind == "institution" else dept_scope
            depts_for_gap = set(applicable_depts)
            extra = sum(
                g.marks_potential for g in gaps
                if g.criterion_id == c.code and g.status != "resolved" and g.id not in scenario_ids
                and (c.kind == "institution" or g.department_id in depts_for_gap)
            )
            projected += min(max(criterion_scores[c.code] + extra, 0), c.max_marks)
        else:
            extra = sum(
                g.marks_potential for g in gaps
                if g.criterion_id == c.code and g.status != "resolved" and g.id not in scenario_ids
                and (c.kind == "institution" or g.department_id in dept_scope)
            )
            projected += min(max(criterion_scores[c.code] + extra, 0), c.max_marks)
    projected = round(projected, 2)

    # Framework-level eligibility inputs (if the active framework defines eligibility rules).
    eligibility_inputs: dict[str, float | None] = {}
    required_inputs = [] if department_id else (fw.eligibility_rules or {}).get("requiredInputs") or []
    for inp in required_inputs:
        key = str(inp.get("key") or "")
        if not key:
            continue
        row = db.query(ScoreInput).filter(
            ScoreInput.framework_id == fw.id, ScoreInput.cycle_id == cycle_label,
            ScoreInput.programme_id == (programme_id if programme_id != "all" else "ALL"), ScoreInput.key == key,
        ).first()
        if row is None and programme_id != "all":
            row = db.query(ScoreInput).filter(
                ScoreInput.framework_id == fw.id, ScoreInput.cycle_id == cycle_label,
                ScoreInput.programme_id == "ALL", ScoreInput.key == key,
            ).first()
        eligibility_inputs[key] = float(row.value) if row is not None else None
    if department_id:
        scope_name = "institution criteria" if institution_only else "department"
        outcome = f"Eligibility is not evaluated for a {scope_name} scope"
        eligibility = {
            "status": "not_applicable", "outcomeCode": "institution_criteria_scope" if institution_only else "department_scope",
            "expectedOutcome": outcome,
            "label": outcome,
            "reason": "Eligibility conditions apply to the full programme or institution score.",
            "missingInputs": [], "requiredInputs": (fw.eligibility_rules or {}).get("requiredInputs") or [],
            "inputs": eligibility_inputs, "outcomes": [], "selectedOutcomeId": None,
            "totalMarks": marks, "source": "Framework eligibility configuration",
            "officialDecision": None,
            "provisionalDisclaimer": "Use the full programme or institution scope for eligibility simulation.",
        }
    else:
        eligibility = evaluate_eligibility(
            fw.eligibility_rules or {}, total_marks=marks, criterion_scores=criterion_scores,
            criterion_max={c.code: float(c.max_marks) for c in criteria}, inputs=eligibility_inputs,
        )
    if kind == "what_if":
        eligibility["hypothetical"] = True
        if eligibility.get("status") == "evaluated":
            eligibility["reason"] = (
                "Based on the hypothetical scenario marks and recorded eligibility inputs. Not a current or official outcome. "
                + eligibility.get("reason", "")
            )

    marks_percent = round((marks / total_max * 100), 2) if total_max else 0.0
    if marks_percent >= 75:
        band = ("High internal readiness", "Estimated marks are at least 75% of the framework maximum.")
    elif marks_percent >= 60:
        band = ("Moderate internal readiness", "Estimated marks are 60% to below 75% of the framework maximum.")
    elif marks_percent >= 40:
        band = ("Developing internal readiness", "Estimated marks are 40% to below 60% of the framework maximum.")
    else:
        band = ("Early internal readiness", "Estimated marks are below 40% of the framework maximum.")
    result = {
        "frameworkId": fw.id,
        "frameworkLabel": fw.label,
        "readinessBand": {"label": band[0], "basis": band[1], "marksPercent": marks_percent,
                          "official": False, "note": "Internal preparation band derived from estimated marks. It is not an NBA grade, rating or accreditation decision."},
        "cycleLabel": cycle_label,
        "cycleId": cycle_label,
        "programmeId": programme_id,
        "scope": "institution_criteria" if institution_only else "department" if department_id else "institution_or_programme",
        "departmentId": department_id,
        "excludedCriteria": [c.code for c in framework_criteria(db, fw.id) if (c.kind == "institution") != institution_only] if department_id else [],
        "mode": mode,
        "provisional": provisional,
        "provisionalReason": (
            "Working framework is a demonstration configuration and has not been confirmed as the official NBA framework."
            if fw.is_demo_configuration else
            ("Typed rules are configured but have not been independently validated as the official NBA framework."
             if not fw_status["official"] else "All applicable rules carry external validation status.")
        ),
        "frameworkValidation": fw_status,
        "readiness": readiness,
        "internalReadiness": readiness,
        "evidenceCompleteness": evidence_completeness,
        "marks": marks,
        "provisionalMarks": provisional_marks,
        "validatedMarks": validated_marks,
        "officialDecision": None,
        "officialDecisionNote": "Evident never issues an official NBA accreditation decision. Use validated SAR results for official purposes.",
        "eligibility": eligibility,
        "expectedSimulatedOutcome": {
            "code": eligibility.get("outcomeCode"),
            "label": eligibility.get("expectedOutcome"),
            "status": eligibility.get("status"),
            "hypothetical": bool(eligibility.get("hypothetical")),
            "disclaimer": eligibility.get("provisionalDisclaimer"),
        },
        "maxMarks": total_max,
        "projectedMax": projected,
        "criterionScores": criterion_scores,
        "criterionCoverage": criterion_coverage,
        "breakdown": breakdown,
        "calculatedAt": now_iso(),
    }
    if kind == "what_if" and mode != "provisional_baseline":
        result["actualMarks"] = round(sum(actual_criterion_scores.values()), 2)
        result["actualCriterionScores"] = actual_criterion_scores
        result["scenarioAdjustments"] = scenario_adjustments
    if kind == "what_if":
        result["kind"] = "what_if"
        result["scenarioGapIds"] = sorted(scenario_ids)
        result["note"] = (
            "Hypothetical what-if projection only. Actual readiness, marks and stored assessments are not changed. "
            + ("For rule-based frameworks, scenario marks are planning estimates capped at criterion maxima; verified evidence is still required to make them real."
               if mode != "provisional_baseline" else "The projection assumes the selected gaps are resolved with verified evidence.")
        )
    if persist:
        calc = ScoreCalculation(
            id=f"SC-{uuid.uuid4().hex[:10]}", framework_id=fw.id, cycle_label=cycle_label, created_at=now_iso(),
            created_by=created_by, kind=kind, readiness=readiness, marks=marks, max_marks=total_max,
            provisional=provisional, breakdown=breakdown, programme_id=programme_id,
            basis="provisional_working" if provisional else "validated_working",
            framework_validation_status=fw_status["status"],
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


def automatic_reanalysis(db: Session, *, trigger: str, actor: User | None = None, doc: Document | None = None,
                         auto_resolve: bool = True) -> dict:
    """One automatic re-analysis path after upload processing, review, metadata edits or replacement.

    Re-checks linked gap eligibility, synchronises reminders, recalculates provisional readiness/marks
    and records the change in the audit trail. Unverified evidence is never treated as validated.
    """
    actor_name = actor.name if actor else "Evident automatic re-analysis"
    resolved: list[str] = []
    if auto_resolve and actor is not None and doc is not None and doc.status == "verified" and doc.supports_gap_id:
        gap = db.get(Gap, doc.supports_gap_id)
        if gap is not None and gap.status != "resolved":
            ok, _reason, _linked = gap_can_resolve(db, gap)
            if ok and gap.assigned_to:
                try:
                    resolve_gap_record(db, gap, actor)
                    resolved.append(gap.id)
                except ValueError:
                    pass
    try:
        reminder_result = generate_reminders(db)
    except Exception:
        db.rollback()
        reminder_result = {"error": "reminder synchronization failed"}
    # Recalculate without writing a duplicate history row when nothing moved.
    scores = compute_scores(db, kind="readiness", persist=False)
    last_calc = db.query(ScoreCalculation).filter(ScoreCalculation.kind == "readiness").order_by(
        ScoreCalculation.created_at.desc(), ScoreCalculation.id.desc()).first()
    if last_calc is None or float(last_calc.marks) != float(scores.get("marks") or 0) or float(last_calc.readiness) != float(scores.get("readiness") or 0):
        scores = compute_scores(db, kind="readiness", persist=True, created_by=actor_name)
    log_audit(
        db, actor, "Automatic re-analysis completed", "Evidence" if doc else "Scoring",
        doc.file_name if doc else (trigger or "workspace"),
        f"Trigger: {trigger}. Document: {doc.file_name if doc else 'n/a'} ({doc.status if doc else 'n/a'}). "
        f"Gaps auto-resolved: {', '.join(resolved) if resolved else 'none'}. "
        f"Reminders created {reminder_result.get('created', 0)}, reopened {reminder_result.get('reopened', 0)}, "
        f"resolved {reminder_result.get('resolved', 0)}. Provisional readiness {scores.get('readiness')}%, "
        f"marks {scores.get('marks')}/{scores.get('maxMarks')}. Unverified evidence is excluded from validated marks.",
        doc.department_id if doc else None,
    )
    db.commit()
    return {"trigger": trigger, "resolvedGaps": resolved, "reminders": reminder_result,
            "readiness": scores.get("readiness"), "marks": scores.get("marks"), "maxMarks": scores.get("maxMarks")}


# ===========================================================================
# Reminder engine (scheduled via DB jobs / worker thread)
# ===========================================================================

def email_configured() -> bool:
    s = get_settings()
    return bool(s.email_enabled and s.smtp_host and s.smtp_from)


def email_config_summary() -> dict:
    """Safe, non-secret SMTP status for the administrator UI. Credentials are never returned."""
    s = get_settings()
    return {
        "configured": email_configured(),
        "host": s.smtp_host or "",
        "port": s.smtp_port,
        "from": s.smtp_from or "",
        "usernameSet": bool(s.smtp_user),
        "passwordSet": bool(s.smtp_password),
        "starttls": bool(s.smtp_starttls),
        "ssl": bool(s.smtp_ssl),
        "timeoutSeconds": s.smtp_timeout_seconds,
        "missing": [name for name, val in (
            ("EVIDENT_EMAIL_ENABLED=true", s.email_enabled), ("EVIDENT_SMTP_HOST", bool(s.smtp_host)),
            ("EVIDENT_SMTP_FROM", bool(s.smtp_from)),
        ) if not val],
    }


def reminder_recipients(db: Session, reminder: Reminder) -> list[str]:
    """Pick the appropriate active faculty/HOD/coordinator recipients from real user records."""
    users = db.query(User).filter(User.status == "active").all()
    by_id = {u.id: u for u in users}
    picked: list[User] = []
    if reminder.assignee_id and reminder.assignee_id in by_id:
        picked = [by_id[reminder.assignee_id]]
    elif reminder.department_id and reminder.department_id != "INST":
        roles = []
        if bool(get_setting(db, "emailRecipientsHod", True)):
            roles.append("hod")
        if bool(get_setting(db, "emailRecipientsFaculty", True)):
            roles.append("faculty")
        picked = [u for u in users if u.department_id == reminder.department_id and u.role in roles]
        if not picked:
            picked = [u for u in users if u.department_id == reminder.department_id and u.role in ("hod", "faculty")]
    if not picked:
        picked = [u for u in users if u.role == "coordinator"]
    emails: list[str] = []
    for u in picked:
        if u.email and u.email not in emails:
            emails.append(u.email)
    return emails


def send_reminder_email(db: Session, reminder: Reminder, recipients: list[str] | None = None,
                        actor: User | None = None) -> tuple[bool, str]:
    """Send one reminder email through the configured SMTP server. Returns (sent, note). Never fakes success.

    email_status becomes 'sent' only after the configured SMTP server accepts the message.
    Failures are stored on the reminder and in the audit trail so an administrator can retry.
    """
    settings = get_settings()
    if not email_configured():
        return False, "Email delivery is not configured on the server (set EVIDENT_EMAIL_ENABLED, EVIDENT_SMTP_HOST and EVIDENT_SMTP_FROM)."
    if recipients is None:
        recipients = reminder_recipients(db, reminder)
    recipients = [r.strip() for r in recipients if r and r.strip()]
    if not recipients:
        return False, "No recipient email address is available for this reminder."
    reminder.email_attempts = int(reminder.email_attempts or 0) + 1
    reminder.email_last_attempt_at = now_iso()
    reminder.email_recipients = ", ".join(recipients)
    reminder.email_error = None
    actor_label = actor.name + f" ({actor.role})" if actor else "system"
    try:
        msg = EmailMessage()
        msg["Subject"] = f"[Evident reminder] {reminder.title}"
        msg["From"] = settings.smtp_from
        msg["To"] = ", ".join(recipients)
        msg.set_content(f"{reminder.body}\n\nDue: {reminder.due_date or 'not set'}\nOpen Evident > Reminders for details.")
        timeout = max(3, int(settings.smtp_timeout_seconds or 15))
        if settings.smtp_ssl:
            smtp_ctx = smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=timeout,
                                        context=ssl.create_default_context())
        else:
            smtp_ctx = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=timeout)
        with smtp_ctx as smtp:
            smtp.ehlo()
            if not settings.smtp_ssl and settings.smtp_starttls:
                smtp.starttls(context=ssl.create_default_context())
                smtp.ehlo()
            if settings.smtp_user:
                smtp.login(settings.smtp_user, settings.smtp_password)
            smtp.send_message(msg)
        reminder.email_status = "sent"
        reminder.email_sent_at = now_iso()
        reminder.email_error = None
        log_audit(db, actor, "Reminder email sent", "Reminder", reminder.title,
                  f"SMTP server {settings.smtp_host}:{settings.smtp_port} accepted the message for {len(recipients)} "
                  f"recipient(s): {', '.join(recipients)} (attempt {reminder.email_attempts}, by {actor_label}).")
        return True, f"Email accepted by {settings.smtp_host} for {', '.join(recipients)}."
    except Exception as exc:
        note = f"SMTP delivery failed: {exc.__class__.__name__}: {str(exc)[:160]}"
        reminder.email_status = "failed"
        reminder.email_error = note
        log_audit(db, actor, "Reminder email failed", "Reminder", reminder.title,
                  f"{note} Recipients: {', '.join(recipients)} (attempt {reminder.email_attempts}, by {actor_label}).")
        return False, note


def _send_email_reminder(db: Session, reminder: Reminder) -> None:
    if not email_configured() or not bool(get_setting(db, "emailReminders", False)):
        return
    if reminder.email_status == "sent":
        return
    send_reminder_email(db, reminder)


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
    raw_lead_days = get_setting(db, "reminderLeadDays", 3)
    lead_days = max(0, min(60, int(3 if raw_lead_days is None else raw_lead_days)))
    raw_expiry_days = get_setting(db, "reminderExpiryLeadDays", 30)
    expiry_lead_days = max(0, min(180, int(30 if raw_expiry_days is None else raw_expiry_days)))
    criteria = framework_criteria(db)
    depts = db.query(Department).all()
    docs = db.query(Document).filter(Document.deleted_at.is_(None)).all()
    gaps = db.query(Gap).all()
    tasks = db.query(Task).all()

    active: dict[str, dict] = {}

    def add(key, type_, title, body, priority, dept=None, crit=None, due=None, source=None, assignee=None,
            sub_code=None, evidence_type=None):
        active[key] = {
            "dedupe_key": key, "type": type_, "title": title[:260], "body": body, "priority": priority,
            "department_id": dept, "criterion_id": crit, "sub_code": sub_code, "evidence_type": evidence_type,
            "due_date": due, "source_record_id": source, "assignee_id": assignee,
        }

    # 1. Missing mandatory evidence at criterion level (only when no verified evidence exists at all)
    #    AND granular per mandatory subcriterion/evidence type so partial completion never hides missing records.
    for crit in criteria:
        required_subs = [s for s in (crit.subcriteria or []) if s.get("requiredEvidence", True)]
        if not required_subs:
            continue
        targets = [("INST", "Institution")] if crit.kind == "institution" else [(d.id, d.short_name) for d in depts]
        for dept_id, label in targets:
            verified = [
                d for d in docs
                if d.status == "verified" and d.criterion_id == crit.code and (crit.kind == "institution" or d.department_id == dept_id)
                and (not d.academic_year or d.academic_year == selected_year)
            ]
            if not verified:
                missing = ", ".join(s.get("code", "") for s in required_subs[:3])
                add(
                    f"missing_evidence:{dept_id}:{crit.code}:{selected_year}", "missing_document",
                    f"Missing mandatory evidence: {label} · {crit.code} {crit.short_name}",
                    f"No verified evidence is on record for {crit.code} ({crit.name}) in {label} for academic year {selected_year}. "
                    f"Required subcriteria: {missing}. Upload the mandatory records before {deadline}.",
                    "high", dept_id, crit.code, deadline, None,
                )
            covered = {doc_sub_code(d) for d in verified}
            for s in required_subs:
                sub_code = str(s.get("code", "")).upper()
                if not sub_code or sub_code in covered:
                    continue
                sub_label = s.get("label", sub_code)
                evidence_type = s.get("evidenceType") or sub_label
                add(
                    f"missing_subcriterion:{dept_id}:{crit.code}:{sub_code}:{selected_year}", "missing_subcriterion",
                    f"Missing mandatory evidence: {label} · {sub_code} {sub_label}",
                    f"Mandatory evidence '{evidence_type}' ({sub_code} {sub_label}) is not verified for {crit.code} ({crit.name}) "
                    f"in {label} for academic year {selected_year}. Other evidence for this criterion does not replace it. "
                    f"Upload and verify the required record before {deadline}.",
                    "high", dept_id, crit.code, deadline, None, sub_code=sub_code, evidence_type=evidence_type,
                )

    for d in docs:
        # 2. Outdated documents
        if d.flagged == "outdated" and d.status != "archived":
            add(f"outdated_doc:{d.id}", "outdated_document", f"Outdated document: {d.title}",
                f"{d.file_name} ({d.department_id}, {d.criterion_id}) is marked outdated and needs a current version before {deadline}.",
                "high", d.department_id, d.criterion_id, deadline, d.id)
        # 2b. Verified evidence from an outdated academic year
        if d.status == "verified" and d.academic_year and selected_year and d.academic_year != selected_year:
            add(f"outdated_year_doc:{d.id}", "outdated_academic_year", f"Evidence from outdated academic year: {d.title}",
                f"{d.file_name} ({d.department_id}, {d.criterion_id}) belongs to academic year {d.academic_year}, "
                f"not the selected year {selected_year}. Upload current-year evidence or confirm the year in metadata.",
                "high", d.department_id, d.criterion_id, deadline, d.id)
        # 3. Quality replacement required
        if d.status in ("review", "processing") and d.quality_status in ("needs_attention", "failed"):
            codes = ", ".join(sorted({i.get("code", "") for i in (d.quality_issues or [])}))[:160]
            add(f"quality_action:{d.id}", "replacement_required", f"Document needs attention: {d.title}",
                f"Quality check for {d.file_name} ({d.department_id}) reported: {codes or 'issues found'}. "
                "Review the issues, replace or reprocess the document.",
                "medium", d.department_id, d.criterion_id, deadline, d.id)
        # 4. Expired or expiring validity (configurable lead time)
        if d.expiry_date and d.status != "archived":
            try:
                exp = date.fromisoformat(d.expiry_date)
                days = (exp - today).days
                if days < 0:
                    add(f"expired_doc:{d.id}", "expired_document", f"Document expired on {d.expiry_date}: {d.title}",
                        f"{d.file_name} ({d.department_id}, {d.criterion_id}) had validity until {d.expiry_date} "
                        f"({-days} day(s) ago). Upload the renewed document or remove it from current evidence.",
                        "high", d.department_id, d.criterion_id, d.expiry_date, d.id)
                elif 0 <= days <= expiry_lead_days:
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
        elif days <= lead_days:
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
        elif days <= lead_days and g.priority in ("critical", "high"):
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
            try:
                _send_email_reminder(db, rem)
            except Exception:
                pass
        else:
            rem.title = item["title"]
            rem.body = item["body"]
            rem.priority = item["priority"]
            rem.due_date = item["due_date"]
            rem.sub_code = item.get("sub_code")
            rem.evidence_type = item.get("evidence_type")
            rem.assignee_id = item["assignee_id"] or rem.assignee_id
            rem.last_seen_at = now_iso()
            if rem.status == "resolved":
                rem.status = "open"
                rem.resolved_at = None
                rem.email_status = "not_sent"
                rem.email_sent_at = None
                rem.email_error = None
                reopened += 1
                notify(db, item["title"], item["body"], "evidence", "/reminders", None, item["department_id"], rem.id)
                try:
                    _send_email_reminder(db, rem)
                except Exception:
                    pass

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


def _pg_environment() -> dict:
    from psycopg.conninfo import conninfo_to_dict

    url = engine.url.set(drivername="postgresql").render_as_string(hide_password=False)
    options = conninfo_to_dict(url)
    env = {name: value for name, value in os.environ.items() if not name.startswith("PG")}
    names = {
        "host": "PGHOST", "port": "PGPORT", "dbname": "PGDATABASE", "user": "PGUSER", "password": "PGPASSWORD",
        "sslmode": "PGSSLMODE", "sslrootcert": "PGSSLROOTCERT", "connect_timeout": "PGCONNECT_TIMEOUT",
    }
    env.update({variable: str(options[key]) for key, variable in names.items() if key in options})
    return env


def backup_file(rec: BackupRecord) -> Path | None:
    if rec.path.startswith("supabase:"):
        key = object_storage.safe_key(rec.path.removeprefix("supabase:"))
        return object_storage.materialize(key, get_settings().backup_path / Path(key).name)
    path = Path(rec.path)
    return path if path.is_file() else None


def _backup_evidence_files(db: Session):
    if not object_storage.enabled():
        root = storage_root()
        yield from ((file.relative_to(root).as_posix(), file) for file in root.rglob("*") if file.is_file())
        return
    columns = (Document.storage_key, DocumentVersion.storage_key, FrameworkVersion.document_path,
               SupportTicket.attachment_path, AttainmentDataset.source_file_path)
    keys = {key for column in columns for (key,) in db.query(column).filter(column.is_not(None)).distinct() if key}
    for key in sorted(keys):
        file = storage_path(key)
        if file is None:
            raise RuntimeError(f"Cannot create a complete backup: stored evidence file {key} is missing.")
        yield key, file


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
        manifest["storage_files"] = 0
        schema = settings.postgres_schema if engine.url.get_backend_name() == "postgresql" else ""
        if schema:
            manifest["db_schema"] = schema

        with zipfile.ZipFile(tmp_zip, "w", zipfile.ZIP_DEFLATED) as zf:
            if engine.url.get_backend_name() == "sqlite":
                db.commit()
                db_file = _sqlite_db_file()
                if not db_file or not db_file.exists():
                    raise RuntimeError("SQLite database file not found for backup.")
                # Use SQLite's online backup API so WAL contents are included in a consistent snapshot.
                with tempfile.TemporaryDirectory() as snapdir:
                    snap = Path(snapdir) / "evident.db"
                    src = sqlite3.connect(str(db_file), timeout=30)
                    dst = sqlite3.connect(str(snap))
                    try:
                        src.backup(dst)
                    finally:
                        dst.close()
                        src.close()
                    zf.write(snap, "database/evident.db")
            else:
                pg_dump = _tool("pg_dump")
                if not pg_dump:
                    raise RuntimeError("pg_dump was not found. Set EVIDENT_PG_DUMP_PATH.")
                with tempfile.TemporaryDirectory() as tmpdir:
                    dump_file = Path(tmpdir) / "database.sql"
                    cmd = [pg_dump, "--format=plain", "--no-owner", "--no-privileges", "--file", str(dump_file)]
                    if schema:
                        cmd.extend(["--schema", schema])
                    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300, env=_pg_environment())
                    if proc.returncode != 0:
                        raise RuntimeError(f"pg_dump failed: {proc.stderr.strip()[:300]}")
                    zf.write(dump_file, "database/database.sql")
            for key, file in _backup_evidence_files(db):
                zf.write(file, "storage/" + key)
                manifest["storage_files"] += 1
            zf.writestr("manifest.json", json.dumps(manifest, indent=2))

        os.replace(tmp_zip, final_path)
        sha = _sha256_file(final_path)
        if object_storage.enabled():
            key = f"backups/{filename}"
            object_storage.upload(key, final_path)
            rec.path = f"supabase:{key}"
        else:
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
    path = backup_file(rec)
    checks: list[dict] = []
    ok = True

    def check(name: str, passed: bool, detail: str):
        nonlocal ok
        checks.append({"name": name, "passed": passed, "detail": detail})
        if not passed:
            ok = False

    check("file_exists", path is not None, f"{rec.filename} {'found' if path else 'missing'}")
    if path is None:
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
    raw_days = get_setting(db, "backupRetentionDays", settings.backup_retention_days)
    try:
        retain_days = max(1, min(365, int(raw_days)))
    except (TypeError, ValueError):
        retain_days = settings.backup_retention_days
    cutoff = datetime.now() - timedelta(days=retain_days)
    rows = db.query(BackupRecord).filter(BackupRecord.status == "success").all()
    for r in rows:
        try:
            created = datetime.fromisoformat(r.created_at)
            if created.tzinfo:
                created = created.replace(tzinfo=None)
        except Exception:
            continue
        if created < cutoff:
            if r.path.startswith("supabase:"):
                object_storage.remove(r.path.removeprefix("supabase:"))
                (settings.backup_path / r.filename).unlink(missing_ok=True)
            else:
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
            archive = backup_file(rec)
            if archive is None:
                raise ValueError("The verified backup file could not be opened.")
            with zipfile.ZipFile(archive) as zf:
                zf.extractall(tmpdir)
            manifest = json.loads((tmpdir / "manifest.json").read_text(encoding="utf-8"))
            expected_engine = manifest.get("db_engine")
            current_engine = engine.url.get_backend_name()
            if expected_engine != current_engine:
                raise ValueError(f"Backup was made with {expected_engine}, but this server uses {current_engine}.")
            schema = settings.postgres_schema if current_engine == "postgresql" else ""
            if (manifest.get("db_schema") or "") != schema:
                raise ValueError("The backup belongs to a different database schema.")
            src_storage = tmpdir / "storage"
            restored_files = 0
            if object_storage.enabled() and src_storage.exists():
                for file in src_storage.rglob("*"):
                    if file.is_file():
                        key = file.relative_to(src_storage).as_posix()
                        remote = storage_path(key)
                        if remote is None:
                            object_storage.upload(f"evidence/{key}", file)
                        elif _sha256_file(remote) != _sha256_file(file):
                            raise ValueError(f"Stored evidence no longer matches the backup at {key}.")
                        restored_files += 1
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
                if schema:
                    reset = f'SET lock_timeout TO \'10s\'; DROP SCHEMA IF EXISTS "{schema}" CASCADE;'
                else:
                    reset = "SET lock_timeout TO '10s'; DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
                restore_cmd = [psql, "-X", "-v", "ON_ERROR_STOP=1", "--single-transaction", "-c", reset, "-f", str(dump)]
                proc = subprocess.run(restore_cmd, capture_output=True, text=True, timeout=600, env=_pg_environment())
                if proc.returncode != 0:
                    raise ValueError(f"psql restore failed: {proc.stderr.strip()[:300]}")
            engine.dispose()  # drop any connection opened during the swap
            # Restore stored files
            if not object_storage.enabled():
                root = storage_root()
                for child in list(root.iterdir()):
                    if child.is_dir():
                        shutil.rmtree(child)
                    else:
                        child.unlink(missing_ok=True)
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
