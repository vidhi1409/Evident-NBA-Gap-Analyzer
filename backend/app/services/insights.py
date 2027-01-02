"""Explainability, reliability, traceability, early-warning, planner and audit-pack services.

Everything here is computed from stored records and the active framework scoring engine.
No value is invented: missing measurements are returned as null with an explicit note.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import zipfile
from datetime import date, datetime, timedelta

from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from .. import models
from ..config import get_settings
from ..models import (
    AttainmentDataset, AttainmentFinding, AuditEvent, Document, DocumentVersion, Gap, Reminder, SarDraft,
    ScoreInput, Snapshot, Task, User, now_iso,
)
from ..security import allowed_department_ids
from . import get_setting, log_audit, set_setting
from .advisories import build_recommendations
from .attainment import _dataset_out
from .documents import framework_criteria, storage_path
from .engine import active_framework, compute_scores

LANG = ("en", "hi", "mr")
DEVANAGARI = str.maketrans("0123456789", "०१२३४५६७८९")


def _lang(value: str | None) -> str:
    v = (value or "en").lower()[:2]
    return v if v in LANG else "en"


def _num(value, lang: str = "en") -> str:
    text = str(value)
    return text.translate(DEVANAGARI) if lang in ("hi", "mr") else text


def _scope_department(user: User) -> str | None:
    if user.role in ("hod", "faculty"):
        return user.department_id
    return None


def _doc_allowed(user: User, doc: Document) -> bool:
    allowed = allowed_department_ids(user)
    return allowed is None or doc.department_id in allowed


def _doc_snippet(doc: Document, max_len: int = 280) -> str | None:
    text = (doc.extracted_text or "").strip()
    if not text:
        return None
    text = re.sub(r"\s+", " ", text)
    return text[:max_len] + ("…" if len(text) > max_len else "")


def _verification_at(db: Session, doc: Document) -> str | None:
    rows = db.query(AuditEvent).filter(
        AuditEvent.record_type == "Evidence",
        AuditEvent.action.in_(["Evidence verified", "Classification verified", "Document verified"]),
        AuditEvent.record_label.like(f"{doc.id}%"),
    ).order_by(AuditEvent.at.desc()).first()
    return rows.at if rows else None


def _handling(fw) -> str:
    return "person" if fw is not None else "none"


def score_explanation(db: Session, user: User, criterion_id: str | None = None,
                      programme_id: str | None = None, lang: str = "en",
                      department_id: str | None = None) -> dict:
    """UVP 1: Why this score? Actual rule inputs, evidence, pending checks and limitations."""
    lang = _lang(lang)
    fw = active_framework(db)
    dept = department_id if department_id and department_id.lower() != "all" else None
    scores = compute_scores(db, kind="readiness", persist=False, programme_id=programme_id or None,
                            department_id=dept)
    allowed = allowed_department_ids(user)
    dept_filter = _scope_department(user)
    wanted = (criterion_id or "").strip().upper()
    criteria_out: list[dict] = []
    for item in scores.get("breakdown", []):
        code = item.get("criterionId")
        if wanted and code != wanted:
            continue
        rules = []
        inputs_seen: list[dict] = []
        missing: list[str] = []
        evidence_refs: list[dict] = []
        quality_limits: list[str] = []
        pending_count = int(item.get("pendingReviewCount") or 0)
        for r in item.get("rules") or []:
            if dept_filter and r.get("scope") == "criterion" and item.get("rules"):
                # Rule results already contain per-department breakdown; expose only visible departments.
                drs = [d for d in (r.get("departments") or []) if d.get("departmentId") in (allowed or [d.get("departmentId")])]
                if allowed is not None and r.get("departments") and not drs:
                    continue
            rr = {
                "ruleId": r.get("ruleId"), "type": r.get("type"), "title": r.get("title"),
                "scope": r.get("scope"), "target": r.get("target"), "maxMarks": r.get("maxMarks"),
                "calculatedMarks": r.get("calculatedMarks"), "status": r.get("status"),
                "validationStatus": r.get("validationStatus"), "sourceReference": r.get("sourceReference"),
                "formula": r.get("formula") or "", "method": r.get("method") or "",
                "explanation": r.get("explanation") or "",
                "missingInputs": r.get("missingInputs") or [],
                "inputsActual": r.get("inputsActual") or {},
                "inputsRequired": r.get("inputsRequired") or [],
                "evidenceRequired": r.get("evidenceRequired"),
                "evidenceSatisfied": r.get("evidenceSatisfied"),
                "pendingVerification": r.get("pendingVerification") or [],
                "duplicatesExcluded": r.get("duplicatesExcluded") or 0,
            }
            rules.append(rr)
            missing.extend(rr["missingInputs"])
            for k, v in (rr["inputsActual"] or {}).items():
                inputs_seen.append({"key": k, "label": (v or {}).get("label") or k,
                                    "value": (v or {}).get("value"), "unit": (v or {}).get("unit") or "",
                                    "source": (v or {}).get("source") or "", "ruleId": rr["ruleId"]})
            for e in r.get("evidenceRefs") or []:
                ref = {"id": e.get("id"), "fileName": e.get("fileName"), "status": e.get("status"),
                       "academicYear": e.get("academicYear"), "subCode": e.get("subCode")}
                if ref["id"] and not any(x["id"] == ref["id"] for x in evidence_refs):
                    evidence_refs.append(ref)
                    d = db.get(Document, ref["id"])
                    if d is not None:
                        if d.quality_status in ("needs_attention", "failed"):
                            msg = f"{d.file_name}: quality status {d.quality_status}"
                            issues = d.quality_issues or []
                            if issues and isinstance(issues[0], dict) and issues[0].get("message"):
                                msg += f" ({issues[0]['message']})"
                            if msg not in quality_limits:
                                quality_limits.append(msg)
                        if allowed is not None and d.department_id not in allowed:
                            evidence_refs = [x for x in evidence_refs if x.get("id") != ref["id"]]
            for p in r.get("pendingVerification") or []:
                ref = {"id": p.get("id"), "fileName": p.get("fileName"), "status": p.get("status")}
                if ref["id"] and not any(x.get("id") == ref["id"] for x in evidence_refs):
                    evidence_refs.append(ref)
        max_marks = float(item.get("maxMarks") or 0)
        estimated = float(item.get("score") or 0)
        validated = round(sum(float(r["calculatedMarks"] or 0) for r in rules
                              if r["validationStatus"] in ("official_source_verified", "externally_validated")
                              and r["status"] not in ("not_applicable",)), 2)
        applicable_max = float(item.get("applicableRuleMax") or max_marks)
        missing_unique = sorted(set(missing))
        explanation_parts = []
        if missing_unique:
            explanation_parts.append(
                f"{code} has missing required inputs ({', '.join(missing_unique)}); no value is assumed for those rules."
            )
        if pending_count:
            explanation_parts.append(
                f"{code} has {pending_count} evidence record(s) pending human verification that are not counted yet."
            )
        if quality_limits:
            explanation_parts.append(
                f"{code} includes verified evidence with quality limitations: {'; '.join(quality_limits[:3])}."
            )
        if not explanation_parts:
            explanation_parts.append(
                f"{code} estimated marks come from {len(rules)} configured rule(s) applied to verified evidence and recorded inputs."
            )
        explicit_rule = (f"Configured typed rules: sum of rule marks, capped at the criterion maximum of {max_marks:g}. "
                         f"Applicable rule maximum: {applicable_max:g}." if rules else (item.get("rule") or ""))
        remaining = round(max(0.0, max_marks - estimated), 2)
        criteria_out.append({
            "criterionId": code, "name": item.get("name"), "maxMarks": max_marks,
            "estimatedMarks": round(estimated, 2), "applicableRuleMax": applicable_max,
            "validatedMarks": validated if rules else None,
            "validatedNote": None if rules else "No typed scoring rules are configured for this criterion; validated marks are not separable.",
            "coverage": item.get("coverage"), "mode": item.get("mode"),
            "rule": explicit_rule, "explanation": " ".join(explanation_parts),
            "inputs": inputs_seen, "missingRequirements": missing_unique,
            "missingEvidenceRequirements": [
                {"ruleId": r["ruleId"], "target": r["target"], "title": r["title"], "missingInputs": r["missingInputs"]}
                for r in rules if r["missingInputs"] or r["status"] in ("not_satisfied", "not_calculable", "pending_verification")
            ],
            "evidence": evidence_refs,
            "pendingVerificationCount": pending_count + len([e for e in evidence_refs if e.get("status") == "review"]),
            "qualityLimitations": quality_limits,
            "verificationLimitations": (
                "Some evidence records are not yet human-verified and do not count toward marks."
                if pending_count else "No pending verification is recorded for this criterion in the current scope."
            ),
            "calculation": rules,
            "remainingPotential": remaining,
            "remainingPotentialNote": (
                f"Arithmetic headroom to the criterion maximum ({remaining:g} marks). This is not a predicted gain; "
                "use the framework-aware what-if simulator for capped scenario estimates."
                if remaining > 0 else "The criterion is at its configured maximum in the current estimate."
            ),
        })
    if wanted and not criteria_out:
        return {"error": f"Criterion {wanted} is not present in active framework {fw.id if fw else 'none'}."}
    return {
        "frameworkId": scores.get("frameworkId"), "frameworkLabel": scores.get("frameworkLabel"),
        "cycleLabel": scores.get("cycleLabel"), "programmeId": programme_id or "all", "departmentId": dept,
        "mode": scores.get("mode"), "provisional": scores.get("provisional"),
        "marks": scores.get("marks"), "maxMarks": scores.get("maxMarks"), "readiness": scores.get("readiness"),
        "validatedMarks": scores.get("validatedMarks"), "provisionalMarks": scores.get("provisionalMarks"),
        "evidenceCompleteness": scores.get("evidenceCompleteness"),
        "officialDecision": None, "criteria": criteria_out,
        "disclaimer": "Internal readiness explanation only. Not an official NBA score or decision.",
    }


def traceability(db: Session, user: User, criterion_id: str | None = None,
                 programme_id: str | None = None) -> dict:
    """UVP 4: criterion -> rule -> evidence requirement -> document -> version -> verification -> marks."""
    fw = active_framework(db)
    scores = compute_scores(db, kind="readiness", persist=False, programme_id=programme_id or None)
    allowed = allowed_department_ids(user)
    wanted = (criterion_id or "").strip().upper()
    chains: list[dict] = []
    for b in scores.get("breakdown", []):
        code = b.get("criterionId")
        if wanted and code != wanted:
            continue
        rules_out = []
        for r in b.get("rules") or []:
            reqs = []
            refs = list(r.get("evidenceRefs") or [])
            for it in r.get("evidenceItems") or []:
                ev_docs = []
                for e in it.get("evidence") or []:
                    d = db.get(Document, e.get("id"))
                    if d is None or d.deleted_at or not _doc_allowed(user, d):
                        continue
                    versions = db.query(DocumentVersion).filter(DocumentVersion.document_id == d.id).order_by(DocumentVersion.version.desc()).all()
                    ev_docs.append({
                        "documentId": d.id, "title": d.title, "fileName": d.file_name,
                        "academicYear": d.academic_year, "departmentId": d.department_id,
                        "criterionId": d.criterion_id, "subCode": d.sub_code or d.sub_item or "",
                        "version": d.version, "status": d.status, "reviewer": d.reviewer,
                        "verifiedAt": _verification_at(db, d),
                        "pageCount": d.pages, "pageReference": None,
                        "pageReferenceNote": "Page-level references are not stored. Extracted text below is document-level evidence content.",
                        "extractedPassage": _doc_snippet(d),
                        "hasFile": bool(d.storage_key), "sha256": (d.sha256 or "")[:16],
                        "qualityStatus": d.quality_status,
                        "versions": [{"version": v.version, "fileName": v.file_name, "sha256": (v.sha256 or "")[:16],
                                      "replacedAt": v.replaced_at, "replacedBy": v.replaced_by, "note": v.note} for v in versions],
                        "route": f"/evidence?doc={d.id}",
                    })
                reqs.append({
                    "label": it.get("label"), "subCode": it.get("subCode"), "type": it.get("type"),
                    "satisfied": bool(it.get("satisfied")), "documents": ev_docs,
                })
            # If rule has evidenceRefs but no evidenceItems, expose verified refs as documents.
            if not reqs and refs:
                docs = []
                for e in refs:
                    d = db.get(Document, e.get("id"))
                    if d is None or d.deleted_at or not _doc_allowed(user, d):
                        continue
                    docs.append({
                        "documentId": d.id, "title": d.title, "fileName": d.file_name,
                        "academicYear": d.academic_year, "departmentId": d.department_id,
                        "criterionId": d.criterion_id, "subCode": d.sub_code or d.sub_item or "",
                        "version": d.version, "status": d.status, "reviewer": d.reviewer,
                        "verifiedAt": _verification_at(db, d), "pageCount": d.pages, "pageReference": None,
                        "pageReferenceNote": "Page-level references are not stored.",
                        "extractedPassage": _doc_snippet(d), "hasFile": bool(d.storage_key),
                        "sha256": (d.sha256 or "")[:16], "qualityStatus": d.quality_status, "versions": [], "route": f"/evidence?doc={d.id}",
                    })
                if docs:
                    reqs.append({"label": r.get("title"), "subCode": r.get("target"), "type": "evidence",
                                 "satisfied": r.get("status") == "calculated", "documents": docs})
            rules_out.append({
                "ruleId": r.get("ruleId"), "title": r.get("title"), "type": r.get("type"),
                "target": r.get("target"), "scope": r.get("scope"),
                "maxMarks": r.get("maxMarks"), "scoreContribution": r.get("calculatedMarks"),
                "status": r.get("status"), "validationStatus": r.get("validationStatus"),
                "sourceReference": r.get("sourceReference"),
                "formula": r.get("formula"), "explanation": r.get("explanation"),
                "requirements": reqs,
            })
        if not rules_out and b.get("mode") == "provisional_baseline":
            base_docs = []
            for e in b.get("evidence") or []:
                d = db.get(Document, e.get("id"))
                if d is None or d.deleted_at or not _doc_allowed(user, d):
                    continue
                versions = db.query(DocumentVersion).filter(DocumentVersion.document_id == d.id).order_by(DocumentVersion.version.desc()).all()
                base_docs.append({
                    "documentId": d.id, "title": d.title, "fileName": d.file_name,
                    "academicYear": d.academic_year, "departmentId": d.department_id,
                    "criterionId": d.criterion_id, "subCode": d.sub_code or d.sub_item or "",
                    "version": d.version, "status": d.status, "reviewer": d.reviewer,
                    "verifiedAt": _verification_at(db, d), "pageCount": d.pages, "pageReference": None,
                    "pageReferenceNote": "Page-level references are not stored. Extracted text below is document-level evidence content.",
                    "extractedPassage": _doc_snippet(d), "hasFile": bool(d.storage_key),
                    "sha256": (d.sha256 or "")[:16], "qualityStatus": d.quality_status,
                    "versions": [{"version": v.version, "fileName": v.file_name, "sha256": (v.sha256 or "")[:16],
                                  "replacedAt": v.replaced_at, "replacedBy": v.replaced_by, "note": v.note} for v in versions],
                    "route": f"/evidence?doc={d.id}",
                })
            rules_out.append({
                "ruleId": f"{code}-BASELINE", "title": "Provisional demonstration baseline",
                "type": "baseline", "target": code, "scope": "criterion",
                "maxMarks": b.get("maxMarks"), "scoreContribution": b.get("baseMarks", b.get("score")),
                "status": "provisional_baseline", "validationStatus": "demo_provisional",
                "sourceReference": "", "formula": "baseline marks + resolved gap marks not yet in baseline, capped at criterion maximum",
                "explanation": b.get("rule") or "",
                "requirements": [{"label": f"{code} verified evidence index", "subCode": code, "type": "evidence",
                                  "satisfied": bool(base_docs), "documents": base_docs}],
                "adjustments": b.get("adjustments") or [],
            })
        chains.append({
            "criterionId": code, "name": b.get("name"), "maxMarks": b.get("maxMarks"),
            "estimatedMarks": b.get("score"), "mode": b.get("mode"), "rules": rules_out,
        })
    if wanted and not chains:
        return {"error": f"Criterion {wanted} is not present in active framework {fw.id if fw else 'none'}."}
    return {
        "frameworkId": scores.get("frameworkId"), "cycleLabel": scores.get("cycleLabel"),
        "scopeNote": "Documents are filtered by your role and department permissions.",
        "chain": ["criterion", "rule/subcriterion", "evidence requirement", "document", "version", "extracted passage",
                  "human verification", "scoring rule", "calculated score contribution"],
        "criteria": chains,
        "limitations": [
            "Page references are shown only when stored; the current database stores document-level extracted text.",
            "Extracted passages are the start of stored extracted text, not a verified quotation of purpose.",
            "Historical assessment-to-version snapshots are not stored per scoring run; document version history is preserved on each record.",
        ],
        "generatedAt": now_iso(),
    }


def reliability_profile(db: Session, user: User, doc: Document) -> dict:
    """UVP 3: transparent evidence reliability components without mixing unlike measures."""
    text = doc.extracted_text or ""
    words = len(re.findall(r"\w+", text))
    issues = doc.quality_issues or []
    ocr_meta = doc.ocr_meta or {}
    meta_confidence = None
    for key in ("avgConfidence", "averageConfidence", "confidence", "meanConfidence"):
        if isinstance(ocr_meta.get(key), (int, float)):
            meta_confidence = float(ocr_meta[key])
            break
    metadata_fields = {
        "title": doc.title, "department": doc.department_id, "criterion": doc.criterion_id,
        "academicYear": doc.academic_year, "category": doc.category, "evidenceDate": doc.evidence_date,
    }
    missing_meta = [k for k, v in metadata_fields.items() if not str(v or "").strip()]
    meta_complete = round((len(metadata_fields) - len(missing_meta)) / len(metadata_fields) * 100)
    # Academic year validity is compared with the selected cycle; it flags but does not assume.
    cycle = str(get_setting(db, "selectedAcademicYear", "2025-26") or "2025-26")
    year_valid = None if not doc.academic_year else (True if doc.academic_year == cycle else False)
    expiry = None
    if doc.expiry_date:
        try:
            days = (date.fromisoformat(doc.expiry_date) - date.today()).days
            expiry = {"date": doc.expiry_date, "daysRemaining": days,
                      "status": "expired" if days < 0 else "expiring_soon" if days <= 45 else "valid"}
        except ValueError:
            expiry = {"date": doc.expiry_date, "daysRemaining": None, "status": "invalid_date"}
    dup_count = db.query(Document).filter(Document.deleted_at.is_(None), Document.sha256 == doc.sha256, Document.id != doc.id).count() if doc.sha256 else 0
    readability = {
        "status": doc.quality_status,
        "qualityIssues": issues,
        "wordCount": words,
        "characterCount": len(text),
        "pages": doc.pages,
        "extractionNote": doc.extraction_note or "",
        "note": "Readability uses stored extraction length and quality findings. Short valid documents are not judged unreadable by word count alone.",
    }
    components = {
        "readability": readability,
        "extractionQuality": {
            "status": "extracted" if text.strip() else "no_extracted_text",
            "method": (doc.extracted_meta or {}).get("method") or (doc.extracted_meta or {}).get("source") or doc.extraction_note or "not recorded",
            "hasStoredFile": bool(doc.storage_key),
            "fileType": doc.file_type,
            "ocrConfidence": meta_confidence,
            "ocrConfidenceNote": "OCR confidence is reported only when the OCR engine supplied it.",
        },
        "requiredInformationCompleteness": {
            "percent": meta_complete, "missingFields": missing_meta,
            "fields": list(metadata_fields.keys()),
        },
        "criterionRelevance": {
            "suggestedCriterion": doc.criterion_id,
            "confidence": doc.confidence,
            "confidenceKind": doc.confidence_kind,
            "classificationMethod": (doc.classification or {}).get("method"),
            "note": "Classifier confidence or keyword match score is a matching signal only. It is not proof of authenticity or correctness.",
        },
        "academicYearValidity": {
            "academicYear": doc.academic_year, "selectedCycle": cycle, "valid": year_valid,
            "note": None if doc.academic_year else "Academic year is not recorded.",
        },
        "expiry": expiry or {"status": "not_recorded", "note": "No expiry date is recorded for this document."},
        "duplicateOrVersionConflict": {
            "sha256": (doc.sha256 or "")[:16] or None, "sameHashRecords": dup_count,
            "version": doc.version, "flagged": doc.flagged, "reviewFlag": doc.review_flag,
            "note": "Same-hash records indicate identical file content. A version chain is listed separately.",
        },
        "humanVerification": {
            "status": doc.status, "reviewer": doc.reviewer, "verifiedAt": _verification_at(db, doc),
            "note": "Human verification is a separate reviewer decision. It is not derived from classifier confidence.",
        },
    }
    recommendations: list[str] = []
    if doc.status == "review":
        recommendations.append("Complete human verification in Classification review.")
    if doc.quality_status in ("needs_attention", "failed"):
        recommendations.append("Review quality findings and upload a readable replacement if needed.")
    if missing_meta:
        recommendations.append(f"Complete missing metadata: {', '.join(missing_meta)}.")
    if year_valid is False:
        recommendations.append(f"Academic year {doc.academic_year} differs from the selected cycle {cycle}; confirm applicability.")
    if expiry and expiry.get("status") in ("expired", "expiring_soon"):
        recommendations.append("Refresh the expiring or expired evidence.")
    if dup_count:
        recommendations.append(f"{dup_count} other record(s) share the same file hash; resolve the duplicate or version conflict.")
    fw = active_framework(db)
    return {
        "documentId": doc.id, "title": doc.title, "fileName": doc.file_name,
        "frameworkId": fw.id if fw else None, "components": components,
        "composite": None,
        "compositeNote": "No single composite reliability score is shown. OCR confidence, classifier matching, quality findings and human verification measure different things and must not be merged into one number.",
        "recommendations": recommendations,
        "disclaimer": "Reliability information supports human review. It does not authenticate a document.",
        "generatedAt": now_iso(),
    }


def early_warnings(db: Session, user: User) -> dict:
    """UVP 5: proactive warnings from actual data. Each warning disappears when its condition clears."""
    fw = active_framework(db)
    scores = compute_scores(db, kind="readiness", persist=False)
    dept = _scope_department(user)
    allowed = allowed_department_ids(user)
    crits = {c.code: c for c in (fw.criteria if fw else [])}
    warnings: list[dict] = []

    def add(kind: str, severity: str, title: str, triggered_by: str, why: str, action: str,
            criterion_id: str | None = None, department_id: str | None = None, records: list[dict] | None = None,
            group: str = "readiness"):
        key = f"ew-{kind}-{criterion_id or ''}-{department_id or ''}-{records[0]['id'] if records else ''}"
        warnings.append({
            "id": key, "kind": kind, "group": group, "severity": severity, "title": title,
            "triggeredBy": triggered_by, "whyItMatters": why, "criterionId": criterion_id,
            "departmentId": department_id, "recommendedAction": action, "records": records or [],
            "autoResolveNote": "This warning is computed from live records and disappears when the underlying condition is corrected.",
        })

    elig = scores.get("eligibility") or {}
    if elig.get("status") == "insufficient_information":
        add("eligibility_inputs_missing", "high", "Eligibility cannot be estimated: required inputs are missing",
            f"Missing inputs: {', '.join(elig.get('missingInputs') or []) or 'unknown'}.",
            "A high score alone cannot establish a 6-year or 3-year accreditation estimate.",
            "Enter the missing eligibility inputs from verified institutional records in Scoring.",
            group="eligibility", records=[{"type": "framework", "id": fw.id if fw else "", "label": fw.label if fw else "Framework"}])
    elif elig.get("status") == "evaluated" and elig.get("outcomeCode") not in ("six_year", "three_year"):
        failed = []
        for o in elig.get("outcomes") or []:
            for c in o.get("conditions") or []:
                if not c.get("passed"):
                    failed.append(f"{o.get('label')}: {c.get('label')} ({c.get('detail')})")
        add("eligibility_not_satisfied", "critical", f"Eligibility conditions are not satisfied ({elig.get('expectedOutcome')})",
            "; ".join(failed[:5]) or elig.get("reason") or "One or more conditions failed.",
            "Accreditation outcome is a gate, not only total marks.",
            "Address unmet eligibility conditions before claiming a 6-year or 3-year estimate.",
            group="eligibility", records=[{"type": "framework", "id": fw.id if fw else "", "label": fw.label if fw else "Framework"}])
    elif not elig or elig.get("status") == "not_configured":
        add("eligibility_not_configured", "medium", "Active framework has no eligibility rules",
            f"Framework {fw.id if fw else 'none'} has no configured eligibility rule set.",
            "Eligibility is not evaluated and cannot be assumed from marks.",
            "Verify the applicable framework and configure eligibility rules.", group="eligibility")

    # Missing required quantitative inputs and unsatisfied evidence rules, grouped per criterion.
    for b in scores.get("breakdown") or []:
        code = b.get("criterionId")
        if dept and crits.get(code) is not None and crits[code].kind == "institution":
            continue
        miss = sorted({m for r in b.get("rules") or [] for m in (r.get("missingInputs") or [])})
        if miss:
            add("quantitative_inputs_missing", "medium", f"{code}: missing scoring inputs", f"Missing: {', '.join(miss)}.",
                "Rules with missing inputs cannot be scored and no value is assumed.",
                f"Record the missing input(s) in Scoring for {code}.", criterion_id=code, group="scoring")
        unsatisfied = [r for r in b.get("rules") or [] if r.get("type") == "evidence_requirement"
                       and r.get("status") in ("not_satisfied", "partial", "pending_verification")]
        if unsatisfied:
            labels = []
            for r in unsatisfied[:3]:
                req = [i.get("label") for i in (r.get("evidenceItems") or []) if not i.get("satisfied")]
                labels.extend(req or [r.get("title") or r.get("ruleId")])
            add("evidence_rule_unsatisfied", "high" if float(b.get("maxMarks") or 0) >= 100 else "medium",
                f"{code} has missing required evidence", f"Unsatisfied rules: {', '.join(r.get('ruleId') or '' for r in unsatisfied)}. Missing: {'; '.join(labels[:5])}.",
                f"Criterion {code} carries {b.get('maxMarks')} maximum marks; verified evidence is required by its rules.",
                f"Collect and verify the missing {code} evidence, then re-run gap analysis.",
                criterion_id=code, group="evidence")

    # Open critical/high gaps with due proximity.
    q = db.query(Gap).filter(Gap.status != "resolved")
    if dept:
        q = q.filter(Gap.department_id == dept)
    gaps = q.all()
    for g in sorted(gaps, key=lambda x: x.marks_potential, reverse=True)[:4]:
        if g.priority not in ("critical", "high"):
            continue
        due_txt = f"due {g.due_date}" if g.due_date else "no due date recorded"
        add("high_weight_gap_open", "critical" if g.priority == "critical" else "high",
            f"Open {g.priority} gap {g.id}: {g.title}",
            f"{g.priority} priority gap affecting {g.criterion_id} ({g.department_id}), {due_txt}; recorded potential {g.marks_potential} marks.",
            f"Criterion {g.criterion_id} weight is {getattr(crits.get(g.criterion_id), 'max_marks', 'n/a')} marks and the evidence requirement is not yet satisfied.",
            g.recommended_action or "Assign the gap, collect verified evidence and resolve the gap.",
            criterion_id=g.criterion_id, department_id=g.department_id,
            records=[{"type": "gap", "id": g.id, "label": f"{g.id} · {g.title}"}], group="gaps")

    # Due proximity for overdue critical/high tasks.
    tq = db.query(Task).filter(Task.status.notin_(["completed", "approved", "cancelled"]))
    if dept:
        tq = tq.filter(Task.department_id == dept)
    deadline_txt = str(get_setting(db, "deadline", "") or "")
    for t in tq.all():
        if not t.due_date:
            continue
        try:
            d = date.fromisoformat(t.due_date)
        except ValueError:
            continue
        days = (d - date.today()).days
        if days < 0 or (days <= 3 and t.priority in ("critical", "high")):
            add("task_due_or_overdue", "high" if days < 0 else "medium",
                f"{'Overdue' if days < 0 else 'Due soon'}: {t.title}",
                f"Task {t.id} is {t.status}, due {t.due_date} ({abs(days)} day(s) {'overdue' if days < 0 else 'remaining'}), priority {t.priority}.",
                "Unfinished tasks can block evidence submission and gap closure before the accreditation deadline.",
                "Review the task with the assignee and submit or escalate it.",
                criterion_id=t.criterion_id, department_id=t.department_id,
                records=[{"type": "task", "id": t.id, "label": t.title}], group="tasks")

    # Pending verification close to the deadline.
    try:
        deadline = date.fromisoformat(deadline_txt) if deadline_txt else None
    except ValueError:
        deadline = None
    days_to_deadline = (deadline - date.today()).days if deadline else None
    dq = db.query(Document).filter(Document.deleted_at.is_(None), Document.status == "review")
    if allowed is not None:
        dq = dq.filter(Document.department_id.in_(allowed))
    pending_docs = dq.all()
    if pending_docs and days_to_deadline is not None and days_to_deadline <= 30:
        add("pending_verification_close", "high" if days_to_deadline <= 7 else "medium",
            f"{len(pending_docs)} evidence record(s) awaiting verification near the deadline",
            f"{len(pending_docs)} record(s) are in review with {max(0, days_to_deadline)} day(s) to the deadline ({deadline_txt}).",
            "Unverified evidence is excluded from readiness and validated marks.",
            "Complete human verification in Classification review.",
            records=[{"type": "document", "id": d.id, "label": d.file_name} for d in pending_docs[:5]], group="verification")

    # Evidence expiry within 45 days.
    dq2 = db.query(Document).filter(Document.deleted_at.is_(None), Document.expiry_date.isnot(None), Document.expiry_date != "")
    if allowed is not None:
        dq2 = dq2.filter(Document.department_id.in_(allowed))
    for d in dq2.all():
        try:
            exp = date.fromisoformat(d.expiry_date)
        except (ValueError, TypeError):
            continue
        days = (exp - date.today()).days
        if days <= 45:
            add("evidence_expiring", "high" if days < 0 else "medium",
                f"{'Expired' if days < 0 else 'Expiring soon'}: {d.file_name}",
                f"Expiry date {d.expiry_date}; {abs(days)} day(s) {'past expiry' if days < 0 else 'remaining'}.",
                "Outdated or expired evidence can be rejected during expert review.",
                "Refresh the evidence and upload the current version.", criterion_id=d.criterion_id,
                department_id=d.department_id, records=[{"type": "document", "id": d.id, "label": d.file_name}], group="evidence")

    # Unresolved high-severity attainment findings.
    aq = db.query(AttainmentFinding).filter(AttainmentFinding.severity.in_(["high", "critical"]))
    findings = aq.all()
    ds_cache: dict[str, AttainmentDataset | None] = {}
    visible_findings = []
    for f in findings:
        if f.dataset_id not in ds_cache:
            ds_cache[f.dataset_id] = db.get(AttainmentDataset, f.dataset_id)
        ds = ds_cache[f.dataset_id]
        if ds is None:
            continue
        if dept and ds.department_id != dept:
            continue
        if allowed is not None and ds.department_id not in allowed:
            continue
        visible_findings.append((ds, f))
    if visible_findings:
        first_ds, first_f = visible_findings[0]
        add("attainment_anomaly", "high", f"{len(visible_findings)} high-severity attainment finding(s) unresolved",
            f"{first_ds.course_code or first_ds.course_name or first_ds.id}: {first_f.message}",
            "Unsupported or inconsistent attainment values weaken Criterion 3 evidence.",
            "Correct the attainment record or mapping in Attainment validator and recalculate.",
            criterion_id="C3", department_id=first_ds.department_id,
            records=[{"type": "attainment", "id": first_ds.id, "label": f"{first_ds.course_code or first_ds.id}"}], group="attainment")

    # Progress stagnation between stored snapshots (or insufficient history).
    snaps = db.query(Snapshot).order_by(Snapshot.date, Snapshot.created_at).all()
    if dept:
        snaps = [s for s in snaps if (s.department_id == dept or (s.department_id is None and (s.payload or {}).get("departmentId") == dept))]
    if len(snaps) >= 2:
        prev, last = snaps[-2], snaps[-1]
        try:
            gap_days = (date.fromisoformat(last.date) - date.fromisoformat(prev.date)).days
        except (ValueError, TypeError):
            gap_days = None
        if gap_days is not None and gap_days >= 14 and (last.readiness - prev.readiness) <= 0:
            add("readiness_stagnation", "medium", "Readiness did not improve between the last two snapshots",
                f"Snapshot {last.id} ({last.date}) shows {last.readiness}% readiness vs {prev.readiness}% at {prev.id} ({prev.date}), {gap_days} days apart.",
                "Stagnant readiness between milestones can leave too much work for the final review.",
                "Review priority gaps and assign overdue actions.",
                records=[{"type": "snapshot", "id": last.id, "label": last.label}], group="progress")
    else:
        warnings.append({
            "id": "ew-progress-insufficient-history", "kind": "insufficient_history", "group": "progress",
            "severity": "info", "title": "Insufficient historical data to assess progress trend",
            "triggeredBy": f"{len(snaps)} saved snapshot(s) available for this scope; at least two are needed.",
            "whyItMatters": "A readiness trend cannot be estimated without two or more points in time.",
            "criterionId": None, "departmentId": dept,
            "recommendedAction": "Create a baseline or milestone snapshot in Milestone comparisons.",
            "records": [], "autoResolveNote": "This notice disappears after two snapshots exist.",
        })

    # Framework confirmation warning.
    if fw is not None and scores.get("provisional"):
        add("framework_provisional", "info", "Active framework results are provisional",
            (scores.get("frameworkValidation") or {}).get("reason") or f"Framework {fw.id} is not marked externally validated.",
            "Provisional rules must not be presented as an official NBA score.",
            "Confirm the applicable framework and validation status as administrator.",
            records=[{"type": "framework", "id": fw.id, "label": fw.label}], group="framework")

    order = {"critical": 0, "high": 1, "medium": 2, "info": 3}
    warnings.sort(key=lambda w: (order.get(w["severity"], 9), w["group"], w["id"]))
    counts = {s: sum(1 for w in warnings if w["severity"] == s) for s in ("critical", "high", "medium", "info")}
    return {
        "generatedAt": now_iso(), "frameworkId": fw.id if fw else None,
        "scope": "department" if dept else "institution",
        "warnings": warnings, "counts": counts,
        "dedupeNote": "Warnings are grouped and recomputed on each request. A corrected condition removes its warning automatically; no duplicate alerts are stored.",
        "predictiveLimitation": "No future readiness score is predicted. Trend warnings compare stored snapshots only.",
        "disclaimer": "Early warnings are internal preparation signals, not official NBA findings.",
    }


def _effort_map(db: Session) -> dict:
    raw = get_setting(db, "plannerEffort", {})
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            raw = {}
    return raw if isinstance(raw, dict) else {}


def planner(db: Session, user: User, lang: str = "en") -> dict:
    """UVP 2: intelligent action planner on top of live recommendations, with effort supplied by coordinators."""
    lang = _lang(lang)
    base = build_recommendations(db, user, lang)
    efforts = _effort_map(db)
    fw = active_framework(db)
    scores = compute_scores(db, kind="readiness", persist=False)
    items: list[dict] = []
    for rec in base["recommendations"]:
        rid = rec["id"]
        eff = efforts.get(rid) or {}
        level = eff.get("level") if eff.get("level") in ("low", "medium", "high") else None
        tags: list[str] = []
        if rec["sourceType"] == "eligibility":
            tags.append("mandatory_eligibility")
        if rec["priority"] in ("critical", "high") or rec["urgency"] in ("overdue", "urgent"):
            tags.append("high_impact_urgent")
        if level == "low":
            tags.append("low_effort")
        if rec.get("tasks"):
            tags.append("blocked_by_dependency")
        sim_gain = None
        sim_note = None
        if rec["sourceType"] == "gap" and rec["sourceId"]:
            gap = db.get(Gap, rec["sourceId"])
            if gap is not None and gap.status != "resolved" and gap.marks_potential > 0:
                try:
                    wi = compute_scores(db, kind="what_if", persist=False, scenario_resolved_gap_ids=[gap.id])
                    sim_gain = round(float(wi.get("marks") or 0) - float(scores.get("marks") or 0), 2)
                    sim_note = "Single-action scenario using the framework-aware simulation engine. Gains of different actions can overlap and must not be summed; simulate a combined selection in Score simulator."
                except Exception:
                    sim_gain = None
                    sim_note = "Scenario calculation was not available."
        items.append({
            **rec,
            "category": tags[0] if tags else "planned",
            "tags": tags,
            "effort": {"level": level, "note": eff.get("note") or "", "updatedBy": eff.get("updatedBy"), "updatedAt": eff.get("updatedAt"),
                       "unknown": level is None},
            "effortLabel": level or "unknown",
            "simulatedGain": sim_gain, "simulationNote": sim_note,
            "dependencyNote": ("Linked open task(s): " + "; ".join(f"{t['id']} {t['status']}" for t in rec.get("tasks") or [])) if rec.get("tasks") else None,
        })
    # Order: mandatory eligibility first, then high impact + urgency, then by effective effort if supplied.
    effort_rank = {"low": 0, "medium": 1, "high": 2, None: 1}
    items.sort(key=lambda r: (
        0 if "mandatory_eligibility" in r["tags"] else 1,
        0 if "high_impact_urgent" in r["tags"] else 1,
        -float(r.get("rankScore") or 0),
        effort_rank[r["effort"]["level"]],
    ))
    return {
        "generatedAt": now_iso(), "frameworkId": fw.id if fw else None,
        "frameworkLabel": fw.label if fw else None, "scores": base["scores"],
        "items": items, "counts": {
            "total": len(items),
            "mandatoryEligibility": sum(1 for r in items if "mandatory_eligibility" in r["tags"]),
            "highImpactUrgent": sum(1 for r in items if "high_impact_urgent" in r["tags"]),
            "lowEffort": sum(1 for r in items if "low_effort" in r["tags"]),
            "blocked": sum(1 for r in items if "blocked_by_dependency" in r["tags"]),
            "effortUnknown": sum(1 for r in items if r["effort"]["level"] is None),
        },
        "effortScaleNote": "Effort is unknown unless a coordinator records low, medium or high. No duration is invented.",
        "doubleCountingNote": "Potential gains shown per action are single-action scenarios and must not be summed. Use the Score simulator for a capped combined scenario.",
        "disclaimer": base.get("disclaimer"),
    }


def set_planner_effort(db: Session, user: User, recommendation_id: str, level: str | None, note: str = "") -> dict:
    efforts = _effort_map(db)
    rec_id = recommendation_id.strip()[:120]
    if not rec_id:
        raise ValueError("recommendationId is required.")
    if level is None or level == "":
        efforts.pop(rec_id, None)
    elif level in ("low", "medium", "high"):
        efforts[rec_id] = {"level": level, "note": (note or "").strip()[:240], "updatedBy": user.name, "updatedAt": now_iso()}
    else:
        raise ValueError("Effort must be low, medium, high or null.")
    set_setting(db, "plannerEffort", efforts)
    log_audit(db, user, "Planner effort recorded", "Planner", rec_id,
              f"Effort set to {level or 'unknown'}. Note: {note or 'none'}. Coordinator-supplied effort only; no duration is calculated.", None)
    db.commit()
    return {"ok": True, "recommendationId": rec_id, "effort": efforts.get(rec_id)}


# ---------------------------------------------------------------------------
# UVP 6: Smart audit pack
# ---------------------------------------------------------------------------

def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def audit_pack(db: Session, user: User, *, programme_id: str | None = None, department_id: str | None = None,
               cycle_label: str | None = None, framework_id: str | None = None,
               include_evidence: bool = True, include_audit: bool = True, include_sar: bool = True,
               lang: str = "en") -> tuple[bytes, str, dict]:
    """Build a ZIP accreditation preparation package with manifest checksums and scope enforcement."""
    if user.role not in ("coordinator", "admin"):
        raise PermissionError("Only coordinators and administrators can generate an audit pack.")
    if lang not in LANG:
        raise ValueError("Report language must be en, hi or mr.")
    fw = active_framework(db)
    cycle = str(get_setting(db, "selectedAcademicYear", "2025-26") or "2025-26")
    if (cycle_label and cycle_label != cycle) or (framework_id and (fw is None or framework_id != fw.id)):
        raise ValueError("Audit packs use the current workspace cycle and active framework. Refresh the workspace and check the report selections.")
    framework_crit = framework_criteria(db, fw.id) if fw else []
    framework_codes = {c.code for c in framework_crit}
    programme_codes = {c.code for c in framework_crit if c.kind != "institution"}
    if programme_id in ("all", "ALL", ""):
        programme_id = None
    dept = department_id if department_id and department_id.lower() != "all" else None
    if dept and dept != "INST" and db.get(models.Department, dept) is None:
        raise ValueError("Selected department does not exist.")
    if programme_id:
        prog = db.get(models.Program, programme_id)
        if prog is None:
            raise ValueError("Selected programme does not exist.")
        if db.get(models.Department, prog.department_id) is None:
            raise ValueError("Selected programme is not linked to a valid department.")
        if dept and prog.department_id != dept:
            raise ValueError("Selected programme does not belong to the selected department.")
        dept = prog.department_id
    full_diploma_programme = bool(programme_id and fw and fw.id == "fw-nba-2026")
    scores = compute_scores(db, kind="readiness", persist=False, programme_id=programme_id or "all",
                            department_id=None if full_diploma_programme else dept)

    dq = db.query(Document).filter(Document.deleted_at.is_(None), Document.status == "verified")
    if cycle and cycle not in ("all", "ALL"):
        dq = dq.filter(Document.academic_year == cycle)
    if full_diploma_programme:
        dq = dq.filter(Document.department_id.in_([dept, "INST"]))
    elif dept:
        dq = dq.filter(Document.department_id == dept)
    docs = dq.order_by(Document.criterion_id, Document.department_id, Document.file_name).all()

    gq = db.query(Gap)
    if full_diploma_programme:
        gq = gq.filter(Gap.department_id.in_([dept, "INST"]))
    elif dept:
        gq = gq.filter(Gap.department_id == dept)
    if framework_codes:
        # Only gaps for criteria that exist in the active framework version are in scope.
        scope_codes = framework_codes - programme_codes if dept == "INST" else programme_codes if dept and not full_diploma_programme else framework_codes
        gq = gq.filter(Gap.criterion_id.in_(sorted(scope_codes)))
    gaps = gq.order_by(Gap.criterion_id, Gap.id).all()

    aq = db.query(AttainmentDataset)
    if dept:
        aq = aq.filter(AttainmentDataset.department_id == dept)
    if cycle and cycle not in ("all", "ALL"):
        aq = aq.filter(AttainmentDataset.academic_year == cycle)
    if programme_id:
        aq = aq.filter(or_(AttainmentDataset.programme_id == programme_id, AttainmentDataset.programme_id == ""))
    if fw:
        aq = aq.filter(or_(AttainmentDataset.framework_id == fw.id, AttainmentDataset.framework_id == ""))
    attainment = [_dataset_out(db, d) for d in aq.order_by(AttainmentDataset.department_id, AttainmentDataset.course_code).all()]

    snap_q = db.query(Snapshot)
    snaps = snap_q.order_by(Snapshot.date, Snapshot.created_at).all()
    if cycle and cycle not in ("all", "ALL"):
        # Snapshots carry the cycle, programme and framework captured when they were recorded.
        snaps = [s for s in snaps if str(getattr(s, "cycle_label", "") or "") == cycle]
    if fw:
        snaps = [s for s in snaps if str(getattr(s, "framework_id", "") or "") in (fw.id, "")]
    if programme_id:
        snaps = [s for s in snaps if str(getattr(s, "programme_id", "all") or "all") in (programme_id, "all", "")]
    if dept:
        snaps = [s for s in snaps if s.department_id == dept or (s.department_id is None and (s.payload or {}).get("departmentId") == dept)]

    sar_rows = []
    if include_sar:
        sq = db.query(SarDraft)
        for s in sq.order_by(SarDraft.criterion_id).all():
            sar_dept = getattr(s, "department_id", None)
            # Include department drafts and shared institution-level drafts only; never another department.
            if dept and sar_dept not in (None, dept):
                continue
            if dept == "INST" and s.criterion_id in programme_codes:
                continue
            sar_rows.append({"criterionId": s.criterion_id, "text": s.text, "updatedAt": s.updated_at,
                             "updatedBy": s.updated_by, "departmentId": sar_dept})

    stamp = now_iso()
    file_stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    scope = f"{programme_id or 'all'}_{dept or 'institution'}"
    filename = f"evident_audit_pack_{scope}_{file_stamp}.zip"

    manifest: dict = {
        "packFormat": "evident-internal-audit-pack-v1",
        "label": "Internal accreditation preparation export — not an official NBA submission format",
        "generatedAt": stamp, "generatedBy": {"id": user.id, "name": user.name, "role": user.role},
        "framework": {"id": fw.id if fw else None, "label": fw.label if fw else None,
                      "status": fw.status if fw else None, "validation": scores.get("frameworkValidation")},
        "cycleLabel": cycle, "programmeId": programme_id or "all", "departmentId": dept, "locale": lang,
        "scope": "programme" if full_diploma_programme else "institution_criteria" if dept == "INST" else "department" if dept else "institution_programme",
        "files": [], "checksumAlgorithm": "SHA-256", "excluded": [],
    }
    buf = io.BytesIO()

    def add_text(zf: zipfile.ZipFile, path: str, text: str, mime: str = "text/plain; charset=utf-8"):
        data = text.encode("utf-8")
        zf.writestr(path, data)
        manifest["files"].append({"path": path, "sizeBytes": len(data), "sha256": _sha(data), "kind": mime})

    def add_bytes(zf: zipfile.ZipFile, path: str, data: bytes, kind: str):
        zf.writestr(path, data)
        manifest["files"].append({"path": path, "sizeBytes": len(data), "sha256": _sha(data), "kind": kind})

    from .readiness_pdf import build_readiness_pdf

    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        add_text(zf, "README.txt", (
            "EVIDENT — INTERNAL ACCREDITATION PREPARATION AUDIT PACK\n"
            f"Generated: {stamp}\nGenerated by: {user.name} ({user.role})\n"
            f"Framework: {fw.id if fw else 'none'} — {fw.label if fw else ''}\nCycle: {cycle}\n"
            f"Scope: programme {programme_id or 'all'}, department {dept or 'all / institution'}\n\n"
            "This package is an internal preparation export, not an official NBA submission format. "
            "Scores are provisional or rule-based internal estimates. Official decision: not issued.\n"
            "manifest.json lists SHA-256 checksums for every file in this package.\n"
            "Only verified evidence records in scope with a stored file are included under documents/.\n"
        ))
        # Human-readable readiness report PDF with the same scope as the data in this pack.
        report_scores = dict(scores)
        report_scores.setdefault("generatedAt", stamp)
        pdf_bytes = build_readiness_pdf(framework=fw, user=user, cycle=cycle, programme_id=programme_id, dept=dept,
                                        scores=report_scores, gaps=gaps, verified_docs=len(docs), lang=lang)
        add_bytes(zf, "readiness_report.pdf", pdf_bytes, "application/pdf")
        add_text(zf, "readiness_report.json", json.dumps({
            "generatedAt": stamp, "frameworkId": scores.get("frameworkId"), "frameworkLabel": scores.get("frameworkLabel"),
            "cycleLabel": cycle, "programmeId": programme_id or "all", "departmentId": dept,
            "readiness": scores.get("readiness"), "marks": scores.get("marks"), "maxMarks": scores.get("maxMarks"),
            "provisionalMarks": scores.get("provisionalMarks"), "validatedMarks": scores.get("validatedMarks"),
            "evidenceCompleteness": scores.get("evidenceCompleteness"),
            "eligibility": scores.get("eligibility"), "expectedSimulatedOutcome": scores.get("expectedSimulatedOutcome"),
            "officialDecision": None, "criterionScores": scores.get("criterionScores"),
            "criterionCoverage": scores.get("criterionCoverage"), "breakdown": scores.get("breakdown"),
            "explanation": score_explanation(db, user, programme_id=programme_id or "all",
                                             department_id=None if full_diploma_programme else dept, lang=lang),
            "disclaimer": "Internal readiness assessment only. Not an official NBA score or decision.",
        }, indent=2), "application/json")

        # Evidence index CSV.
        csv_buf = io.StringIO()
        writer = csv.writer(csv_buf)
        writer.writerow(["document_id", "title", "file_name", "criterion_id", "sub_code", "department_id", "academic_year",
                         "category", "version", "verified_by", "verified_status", "quality_status", "sha256", "file_in_pack"])
        included_docs = []
        for d in docs:
            in_pack = False
            if include_evidence and d.storage_key:
                p = storage_path(d.storage_key)
                if p is not None and p.exists() and p.is_file():
                    data = p.read_bytes()
                    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", d.file_name)[:140] or f"{d.id}.bin"
                    path = f"documents/{d.criterion_id}/{d.id}_v{d.version}_{safe_name}"
                    add_bytes(zf, path, data, d.mime or "application/octet-stream")
                    included_docs.append({"documentId": d.id, "path": path, "sha256": _sha(data), "version": d.version,
                                          "fileName": d.file_name})
                    in_pack = True
                else:
                    manifest["excluded"].append({"documentId": d.id, "reason": "stored file is missing"})
            elif include_evidence and not d.storage_key:
                manifest["excluded"].append({"documentId": d.id, "reason": "verified seed/demo record has no stored file"})
            writer.writerow([d.id, d.title, d.file_name, d.criterion_id, d.sub_code or "", d.department_id, d.academic_year,
                             d.category, d.version, d.reviewer or "", d.status, d.quality_status, (d.sha256 or "")[:16],
                             "yes" if in_pack else "no"])
        add_text(zf, "evidence_index.csv", csv_buf.getvalue(), "text/csv")
        add_text(zf, "evidence_index.json", json.dumps({
            "includedFiles": included_docs,
            "verifiedRecordsInScope": len(docs),
            "recordsWithFileIncluded": len(included_docs),
            "note": "Seed records without a stored file cannot be packed. Upload real documents for a complete evidence pack.",
        }, indent=2), "application/json")

        # Versions metadata.
        versions: list[dict] = []
        for d in docs:
            for v in db.query(DocumentVersion).filter(DocumentVersion.document_id == d.id).order_by(DocumentVersion.version.desc()).all():
                versions.append({"documentId": d.id, "version": v.version, "fileName": v.file_name, "sizeKb": v.size_kb,
                                 "sha256": v.sha256, "note": v.note, "replacedAt": v.replaced_at, "replacedBy": v.replaced_by,
                                 "stored": bool(v.storage_key)})
        add_text(zf, "document_versions.json", json.dumps({"versions": versions}, indent=2), "application/json")

        add_text(zf, "gaps.json", json.dumps({
            "items": [{"id": g.id, "criterionId": g.criterion_id, "departmentId": g.department_id, "title": g.title,
                       "requirement": g.requirement, "currentCondition": g.current_condition,
                       "recommendedAction": g.recommended_action, "priority": g.priority,
                       "marksPotential": g.marks_potential, "status": g.status, "assignedTo": g.assigned_to,
                       "dueDate": g.due_date, "resolvedAt": g.resolved_at} for g in gaps]
        }, indent=2), "application/json")

        add_text(zf, "attainment.json", json.dumps({"datasets": attainment}, indent=2), "application/json")

        add_text(zf, "progress_snapshots.json", json.dumps({
            "snapshots": [{"id": s.id, "label": s.label, "date": s.date, "readiness": s.readiness,
                           "marks": s.marks, "evidenceCount": s.evidence_count, "gapsOpen": s.gaps_open,
                           "gapsResolved": s.gaps_resolved, "frameworkId": getattr(s, "framework_id", None),
                           "cycleLabel": getattr(s, "cycle_label", None), "createdBy": getattr(s, "created_by", None),
                           "createdAt": getattr(s, "created_at", None)} for s in snaps]
        }, indent=2), "application/json")

        if include_audit:
            aq2 = db.query(AuditEvent)
            if dept:
                aq2 = aq2.filter((AuditEvent.department_id == dept) | (AuditEvent.department_id.is_(None)))
            if cycle and cycle not in ("all", "ALL"):
                # Events recorded in this assessment cycle, plus legacy system events without a cycle stamp.
                aq2 = aq2.filter(or_(
                    AuditEvent.cycle_label == cycle,
                    and_(AuditEvent.cycle_label == "", AuditEvent.department_id.is_(None), AuditEvent.user_id == "system"),
                ))
            rows = aq2.order_by(AuditEvent.at.desc()).limit(500).all()
            add_text(zf, "audit_history.json", json.dumps({
                "events": [{"id": a.id, "at": a.at, "user": a.user_name, "role": a.role, "action": a.action,
                            "recordType": a.record_type, "recordLabel": a.record_label,
                            "departmentId": a.department_id, "cycleLabel": getattr(a, "cycle_label", ""),
                            "details": a.details} for a in rows],
                "limitApplied": 500, "totalReturned": len(rows),
            }, indent=2), "application/json")
        if include_sar:
            add_text(zf, "sar_drafts.json", json.dumps({"drafts": sar_rows}, indent=2), "application/json")

        add_text(zf, "manifest.json", json.dumps(manifest, indent=2), "application/json")

    data = buf.getvalue()
    log_audit(db, user, "Audit pack generated", "Report", filename,
              f"Scope programme {programme_id or 'all'}, department {dept or 'all'}; verified evidence records {len(docs)}, "
              f"documents packed {len(manifest['files'])}, framework {fw.id if fw else 'none'}, cycle {cycle}. "
              "Internal preparation export with SHA-256 manifest.", dept)
    db.commit()
    return data, filename, manifest
