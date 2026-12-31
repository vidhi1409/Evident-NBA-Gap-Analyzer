"""Evidence-driven recommendations, natural-language Q&A and grounded localisation.

Every output is computed from persisted records (gaps, documents, scoring rules,
attainment findings, tasks, reminders and eligibility inputs). No institutional fact is
invented. Answers are deterministic and traceable to database record ids.
"""
from __future__ import annotations

import re
from datetime import date, datetime
from typing import Any

from sqlalchemy.orm import Session

from ..models import (
    AttainmentDataset, AttainmentFinding, Document, Gap, Reminder, ScoreInput, Task, User,
)
from .engine import active_framework, compute_scores
from .attainment import normalize_digits_text


def _L(lang: str, en: str, hi: str, mr: str) -> str:
    return hi if lang == "hi" else mr if lang == "mr" else en


_DEV = str.maketrans("0123456789", "०१२३४५६७८९")


def localize_display(text: Any, lang: str) -> Any:
    """Convert display digits to Devanagari for hi/mr while leaving letter-prefixed codes (C4, CO1) intact."""
    if lang == "en" or not isinstance(text, str):
        return text
    import re
    return re.sub(r"(?<![A-Za-z])\d", lambda m: m.group(0).translate(_DEV), text)


def _localize_record(rec: dict, lang: str) -> dict:
    if lang == "en":
        return rec
    out = dict(rec)
    for key in ("title", "problem", "why", "evidenceMissing", "action", "documentToCollect", "urgency",
                "marksImpactNote", "affectedSubcriterion", "criterionName"):
        if isinstance(out.get(key), str):
            out[key] = localize_display(out[key], lang)
    out["weakEvidence"] = [localize_display(x, lang) for x in out.get("weakEvidence") or []]
    out["factors"] = {k: (localize_display(v, lang) if isinstance(v, str) else v) for k, v in (out.get("factors") or {}).items()}
    for t in out.get("tasks") or []:
        for key in ("title", "status", "assigneeName"):
            if isinstance(t.get(key), str):
                t[key] = localize_display(t[key], lang)
    for c in out.get("citations") or []:
        for key in ("label", "detail"):
            if isinstance(c.get(key), str):
                c[key] = localize_display(c[key], lang)
    return out


def _scope_department(user: User, department_id: str | None = None) -> str | None:
    if user.role in ("admin", "coordinator"):
        return department_id
    return user.department_id


def _today() -> date:
    return date.today()


def _parse_date(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value)[:10]).date()
    except ValueError:
        return None


def _criterion_index(fw) -> dict[str, dict]:
    if not fw:
        return {}
    return {c.code: {"id": c.code, "name": c.name, "shortName": c.short_name, "maxMarks": float(c.max_marks), "kind": c.kind} for c in fw.criteria}


def _template_document(criterion_id: str, text: str, lang: str) -> str:
    low = (text or "").lower()
    if any(k in low for k in ("faculty", "qualification", "fdp", "appraisal", "retention")):
        base = "Faculty qualification certificates, appointment and workload records, FDP participation certificates, and the approved faculty appraisal format."
        hi = "संकाय योग्यता प्रमाणपत्र, नियुक्ति एवं कार्यभार रिकॉर्ड, FDP सहभागिता प्रमाणपत्र और अनुमोदित संकाय मूल्यांकन प्रारूप।"
        mr = "शिक्षक पात्रता प्रमाणपत्रे, नियुक्ती व कार्यभार नोंदी, FDP सहभागिता प्रमाणपत्रे आणि मंजूर शिक्षक मूल्यमापन नमुना."
        return _L(lang, base, hi, mr)
    if any(k in low for k in ("lab", "equipment", "facility", "facilities", "computer", "workshop", "library")):
        base = "Laboratory/workshop inventory with equipment details, utilization register, maintenance log and photographs signed by the department head."
        hi = "उपकरण विवरण सहित प्रयोगशाला/कार्यशाला सूची, उपयोग रजिस्टर, रखरखाव लॉग और विभागाध्यक्ष द्वारा हस्ताक्षरित फोटोग्राफ।"
        mr = "उपकरण तपशीलासह प्रयोगशाळा/कार्यशाळा यादी, वापर नोंदवही, देखभाल लॉग आणि विभागप्रमुखांनी स्वाक्षरी केलेले छायाचित्र."
        return _L(lang, base, hi, mr)
    if any(k in low for k in ("student", "result", "placement", "admission", "enrol", "success", "academic performance")):
        base = "Approved university/board results, enrolment and admission statements, attendance records, placement and higher-study offer letters for the applicable academic years."
        hi = "संबंधित शैक्षणिक वर्षों के अनुमोदित विश्वविद्यालय/बोर्ड परिणाम, नामांकन एवं प्रवेश विवरण, उपस्थिति रिकॉर्ड, प्लेसमेंट और उच्च शिक्षा प्रस्ताव पत्र।"
        mr = "संबंधित शैक्षणिक वर्षांचे मंजूर विद्यापीठ/मंडळ निकाल, प्रवेश व नोंदणी विवरण, उपस्थिती नोंदी, प्लेसमेंट व उच्चशिक्षण ऑफर पत्रे."
        return _L(lang, base, hi, mr)
    if any(k in low for k in ("attainment", "co ", "po", "pso", "outcome")):
        base = "Corrected CO-PO-PSO attainment workbook with assessment tools, target levels, question-paper blueprints and verified supporting result records."
        hi = "मूल्यांकन उपकरण, लक्ष्य स्तर, प्रश्नपत्र ब्लूप्रिंट और सत्यापित परिणाम रिकॉर्ड सहित संशोधित CO-PO-PSO प्राप्ति कार्यपुस्तिका।"
        mr = "मूल्यमापन साधने, लक्ष्य पातळी, प्रश्नपत्रिका ब्ल्यूप्रिंट आणि सत्यापित निकाल नोंदींसह दुरुस्त CO-PO-PSO प्राप्ती कार्यपुस्तिका."
        return _L(lang, base, hi, mr)
    if any(k in low for k in ("curriculum", "syllabus", "teaching", "project", "industry", "internship")):
        base = "Approved curriculum copy, syllabus coverage record, teaching plan, internal test papers with evaluation rubrics, student project reports and industry interaction records."
        hi = "अनुमोदित पाठ्यक्रम प्रति, पाठ्यक्रम आवरण रिकॉर्ड, शिक्षण योजना, मूल्यांकन मानदंड सहित आंतरिक परीक्षा पत्र, छात्र परियोजना रिपोर्ट और उद्योग संवाद रिकॉर्ड।"
        mr = "मंजूर अभ्यासक्रम प्रत, अभ्यासक्रम पूर्तता नोंद, अध्यापन योजना, मूल्यमापन निकषांसह आंतरिक प्रश्नपत्रिका, विद्यार्थी प्रकल्प अहवाल व उद्योग संवाद नोंदी."
        return _L(lang, base, hi, mr)
    return _L(
        lang,
        f"NBA SAR template evidence for {criterion_id}: {text or 'supporting document'} — signed, dated and for the correct assessment cycle.",
        f"{criterion_id} के लिए NBA SAR प्रारूप साक्ष्य: {text or 'सहायक दस्तावेज़'} — हस्ताक्षरित, दिनांकित और सही मूल्यांकन चक्र का।",
        f"{criterion_id} साठी NBA SAR नमुना पुरावा: {text or 'सहायक दस्तऐवज'} — स्वाक्षरीकृत, दिनांकित आणि योग्य मूल्यांकन चक्राचा.",
    )


def _gap_recommendation(db: Session, g: Gap, crit: dict | None, scores: dict, tasks: list[Task],
                        reminders: list[Reminder], docs: list[Document], deadline: date | None, lang: str) -> dict:
    today = _today()
    crit = crit or {"id": g.criterion_id, "name": g.criterion_id, "shortName": g.criterion_id, "maxMarks": 100.0, "kind": "program"}
    max_marks = float(crit.get("maxMarks") or 100.0)
    crit_now = float((scores.get("criterionScores") or {}).get(g.criterion_id, 0.0))
    crit_pct = round(crit_now / max_marks * 100, 1) if max_marks else 0.0
    due = _parse_date(g.due_date) or deadline
    days = (due - today).days if due else None
    base_priority_weight = {"critical": 100.0, "high": 72.0, "medium": 45.0, "low": 22.0}.get(g.priority, 40.0)
    marks = float(g.marks_potential or 0.0)
    weightage_factor = max_marks / 10.0
    eligibility_factor = 20.0 if g.criterion_id in ("C4", "C5", "C6") else 0.0
    deadline_factor = 0.0
    if days is not None:
        deadline_factor = 30.0 if days <= 0 else 22.0 if days <= 3 else 14.0 if days <= 7 else 8.0 if days <= 15 else 2.0
    dept_gap_factor = 0.0 if g.status == "in_progress" else 5.0
    rank = round(marks * 1.0 + weightage_factor + base_priority_weight * 0.35 + eligibility_factor + deadline_factor + dept_gap_factor
                 + (10.0 if crit_pct < 60 else 0.0), 2)
    urgency = _L(lang, "overdue", "अतिदेय", "मुदत संपली") if (days is not None and days < 0) else (
        _L(lang, "urgent", "तत्काल", "तातडीचे") if (days is not None and days <= 3) else
        _L(lang, "soon", "शीघ्र", "लवकरच") if (days is not None and days <= 10) else _L(lang, "planned", "नियोजित", "नियोजित"))
    linked_docs = [d for d in docs if d.id in (g.evidence_doc_ids or []) or d.supports_gap_id == g.id]
    missing_evidence = _L(
        lang,
        f"No verified evidence currently closes this gap. Gap record: {g.requirement or g.title}.",
        f"इस अंतर को बंद करने वाला कोई सत्यापित साक्ष्य वर्तमान में नहीं है। अंतर रिकॉर्ड: {g.requirement or g.title}।",
        f"हे अंतर बंद करणारा सत्यापित पुरावा सध्या नाही. अंतर नोंद: {g.requirement or g.title}.",
    )
    weak = []
    for d in linked_docs:
        if d.status != "verified":
            weak.append(f"{d.file_name} ({d.status})")
    problem_text = g.current_condition or g.requirement or g.title
    why_text = g.why_matters or _L(
        lang,
        f"Verified evidence for {g.criterion_id} ({crit.get('name')}) does not satisfy this requirement, so the criterion score and readiness remain reduced.",
        f"{g.criterion_id} ({crit.get('name')}) के लिए सत्यापित साक्ष्य इस आवश्यकता को पूरा नहीं करता, इसलिए मानदंड स्कोर और तैयारी कम है।",
        f"{g.criterion_id} ({crit.get('name')}) साठी सत्यापित पुरावा ही आवश्यकता पूर्ण करत नाही, त्यामुळे निकष गुण आणि तयारी कमी आहे.",
    )
    title = _L(lang, f"Close gap: {g.title}", f"अंतर बंद करें: {g.title}", f"अंतर बंद करा: {g.title}")
    action = g.recommended_action or _L(
        lang,
        "Collect the required evidence, upload it against this criterion, verify it in Classification review, and recalculate.",
        "आवश्यक साक्ष्य एकत्र करें, इस मानदंड के अंतर्गत अपलोड करें, वर्गीकरण समीक्षा में सत्यापित करें और पुनर्गणना करें।",
        "आवश्यक पुरावा गोळा करा, या निकषाखाली अपलोड करा, वर्गीकरण पुनरावलोकनात सत्यापित करा आणि पुनर्गणना करा.",
    )
    open_tasks = [t for t in tasks if t.gap_id == g.id and t.status not in ("approved", "completed", "cancelled")]
    relevant_reminders = [r for r in reminders if r.status == "open" and (r.source_record_id == g.id or (r.criterion_id == g.criterion_id and (r.department_id or g.department_id) == g.department_id))]
    return {
        "id": f"rec-gap-{g.id}", "sourceType": "gap", "sourceId": g.id, "title": title,
        "problem": problem_text,
        "why": why_text,
        "criterionId": g.criterion_id, "criterionName": crit.get("name", g.criterion_id),
        "criterionWeight": max_marks, "criterionReadinessPercent": crit_pct,
        "departmentId": g.department_id,
        "evidenceMissing": missing_evidence,
        "weakEvidence": weak,
        "action": action,
        "documentToCollect": _template_document(g.criterion_id, f"{g.title} {g.requirement} {g.recommended_action}", lang),
        "urgency": urgency, "priority": g.priority, "dueDate": (due.isoformat() if due else None),
        "daysUntilDue": days, "status": g.status,
        "estimatedMarksImpact": marks,
        "marksImpactNote": _L(lang, "Planning estimate recorded on the gap. Apply and verify evidence before it affects provisional marks.",
                              "अंतर रिकॉर्ड पर दर्ज नियोजन अनुमान। प्रभावी होने से पहले साक्ष्य सत्यापित करें।",
                              "अंतर नोंदीवरील नियोजन अंदाज. प्रभावी होण्यापूर्वी पुरावा सत्यापित करा."),
        "affectedSubcriterion": g.requirement or g.title,
        "rankScore": rank,
        "factors": {
            "criterionWeightage": round(weightage_factor, 2), "marksImpact": marks, "priorityBase": base_priority_weight,
            "eligibilityCondition": g.criterion_id in ("C4", "C5", "C6"), "deadlineProximity": deadline_factor,
            "departmentOrCriterionReadinessPercent": crit_pct, "openTaskCount": len(open_tasks),
            "openReminderCount": len(relevant_reminders),
        },
        "tasks": [{"id": t.id, "title": t.title, "status": t.status, "assigneeName": t.assignee_name, "dueDate": t.due_date} for t in open_tasks],
        "route": "/gaps", "citations": [{"type": "gap", "id": g.id, "label": g.title, "detail": f"{g.criterion_id} · {g.department_id} · {g.priority} · {g.status}"}],
    }


def build_recommendations(db: Session, user: User, lang: str = "en") -> dict:
    lang = lang if lang in ("en", "hi", "mr") else "en"
    fw = active_framework(db)
    scores = compute_scores(db, kind="readiness", persist=False, programme_id=None)
    crits = _criterion_index(fw)
    dept = _scope_department(user)
    gaps = db.query(Gap).filter(Gap.status != "resolved").all()
    if dept:
        gaps = [g for g in gaps if g.department_id == dept or (crits.get(g.criterion_id, {}).get("kind") == "institution")]
        # Institution-level gaps are shared: show them once, not per department.
        gaps = [g for g in gaps if g.department_id == dept]
    docs = db.query(Document).filter(Document.deleted_at.is_(None)).all()
    if dept:
        docs = [d for d in docs if d.department_id == dept]
    tasks = db.query(Task).order_by(Task.due_date).all()
    if dept:
        tasks = [t for t in tasks if t.department_id in (None, dept)]
    reminders = db.query(Reminder).filter(Reminder.status == "open").all()
    if dept:
        reminders = [r for r in reminders if r.department_id in (None, dept)]
    from ..services import get_setting
    deadline = _parse_date(str(get_setting(db, "deadline", "") or ""))
    recs: list[dict] = []

    for g in gaps:
        recs.append(_gap_recommendation(db, g, crits.get(g.criterion_id), scores, tasks, reminders, docs, deadline, lang))

    # Documents awaiting verification or carrying quality findings.
    for d in docs:
        if d.status == "review":
            crit = crits.get(d.criterion_id, {})
            days = None
            if deadline:
                days = (deadline - _today()).days
            rank = round(55.0 + float(crit.get("maxMarks") or 80) / 10.0 + (18.0 if d.quality_status in ("needs_attention", "failed") else 0.0)
                         + (10.0 if days is not None and days <= 7 else 0.0), 2)
            recs.append({
                "id": f"rec-doc-{d.id}", "sourceType": "document", "sourceId": d.id,
                "title": _L(lang, f"Verify evidence: {d.file_name}", f"साक्ष्य सत्यापित करें: {d.file_name}", f"पुरावा सत्यापित करा: {d.file_name}"),
                "problem": _L(lang, f"The document is in review status for {d.criterion_id} and is not counted as verified evidence.",
                              f"दस्तावेज़ {d.criterion_id} के लिए समीक्षा स्थिति में है और सत्यापित साक्ष्य के रूप में नहीं गिना जाता।",
                              f"दस्तऐवज {d.criterion_id} साठी पुनरावलोकन स्थितीत आहे आणि सत्यापित पुरावा म्हणून मोजला जात नाही."),
                "why": _L(lang, "Unverified evidence does not satisfy evidence requirements in the scoring engine until a reviewer verifies it.",
                          "समीक्षक द्वारा सत्यापन तक अग्रिम साक्ष्य स्कोरिंग इंजन की साक्ष्य आवश्यकताएँ पूरी नहीं करता।",
                          "पुनरावलोकनकर्त्याने सत्यापन करेपर्यंत अपरीक्षित पुरावा स्कोरिंग इंजिनच्या पुरावा आवश्यकता पूर्ण करत नाही."),
                "criterionId": d.criterion_id, "criterionName": crit.get("name", d.criterion_id),
                "criterionWeight": float(crit.get("maxMarks") or 0), "criterionReadinessPercent": None,
                "departmentId": d.department_id, "evidenceMissing": _L(lang, "Human verification is pending.", "मानवीय सत्यापन लंबित है।", "मानवीय पडताळणी प्रलंबित आहे."),
                "weakEvidence": list(d.quality_issues or []), "action": _L(lang, "Open Classification review, check the extracted text and classification suggestion, then verify or return the document with a reason.",
                                                                   "वर्गीकरण समीक्षा खोलें, निकाला गया पाठ और वर्गीकरण सुझाव जांचें, फिर सत्यापित करें या कारण सहित वापस भेजें।",
                                                                   "वर्गीकरण पुनरावलोकन उघडा, काढलेला मजकूर व वर्गीकरण सूचना तपासा, नंतर सत्यापित करा किंवा कारणासह परत पाठवा."),
                "documentToCollect": _template_document(d.criterion_id, f"{d.title} {d.category} {d.extraction_note}", lang),
                "urgency": _L(lang, "soon", "शीघ्र", "लवकरच"), "priority": "medium" if d.quality_status not in ("needs_attention", "failed") else "high",
                "dueDate": deadline.isoformat() if deadline else None, "daysUntilDue": days, "status": d.status,
                "estimatedMarksImpact": None, "marksImpactNote": _L(lang, "Verification unlocks the existing rule calculation; no separate mark is assumed.",
                                                                      "सत्यापन मौजूदा नियम गणना को सक्रिय करता है; अलग अंक नहीं माने जाते।",
                                                                      "सत्यापन विद्यमान नियम गणना सुरू करते; वेगळे गुण गृहीत धरले जात नाहीत."),
                "affectedSubcriterion": d.sub_code or d.sub_item or d.category, "rankScore": rank, "factors": {"qualityStatus": d.quality_status, "confidence": d.confidence},
                "tasks": [], "route": "/evidence", "citations": [{"type": "document", "id": d.id, "label": d.file_name, "detail": f"{d.criterion_id} · {d.status} · confidence {d.confidence:g}"}],
            })

    # Attainment findings.
    ds_rows = db.query(AttainmentDataset).all()
    if dept:
        ds_rows = [d for d in ds_rows if d.department_id == dept or d.programme_id == "ALL"]
    for ds in ds_rows:
        findings = db.query(AttainmentFinding).filter(
            AttainmentFinding.dataset_id == ds.id, AttainmentFinding.severity.in_(("high", "critical"))
        ).all()
        if not findings:
            continue
        rank = round(80.0 + len(findings) * 4.0, 2)
        recs.append({
            "id": f"rec-att-{ds.id}", "sourceType": "attainment", "sourceId": ds.id,
            "title": _L(lang, f"Correct attainment data: {ds.course_code} ({ds.semester or ds.academic_year})",
                        f"प्राप्ति डेटा सुधारें: {ds.course_code} ({ds.semester or ds.academic_year})",
                        f"प्राप्ती डेटा दुरुस्त करा: {ds.course_code} ({ds.semester or ds.academic_year})"),
            "problem": "; ".join(f.message for f in findings[:4]),
            "why": _L(lang, "The workbook contains values that do not match the configured weighted method, mapping aggregation or approved method used by other departments.",
                      "कार्यपुस्तिका में ऐसे मान हैं जो विन्यस्त भारित विधि, मैपिंग एकत्रीकरण या अन्य विभागों की अनुमोदित विधि से मेल नहीं खाते।",
                      "कार्यपुस्तिकेत अशी मूल्ये आहेत जी निर्धारित भारित पद्धत, मॅपिंग एकत्रीकरण किंवा इतर विभागांच्या मंजूर पद्धतीशी जुळत नाहीत."),
            "criterionId": "C3", "criterionName": crits.get("C3", {}).get("name", "Course Outcomes and Program Outcomes"),
            "criterionWeight": float(crits.get("C3", {}).get("maxMarks") or 100), "criterionReadinessPercent": None,
            "departmentId": ds.department_id, "evidenceMissing": _L(lang, f"{len(findings)} high-severity attainment finding(s) remain unresolved.",
                                                                   f"{len(findings)} उच्च-गंभीरता प्राप्ति निष्कर्ष अनसुलझे हैं।",
                                                                   f"{len(findings)} उच्च-तीव्रता प्राप्ती निष्कर्ष अनिराकारीत आहेत."),
            "weakEvidence": [], "action": findings[0].recommendation or _L(lang, "Open Attainment validation, correct the flagged CO values or mappings, then recalculate.",
                                                                       "प्राप्ति सत्यापन खोलें, चिह्नित CO मान या मैपिंग सुधारें, फिर पुनर्गणना करें।",
                                                                       "प्राप्ती पडताळणी उघडा, चिन्हांकित CO मूल्ये किंवा मॅपिंग दुरुस्त करा, नंतर पुनर्गणना करा."),
            "documentToCollect": _template_document("C3", "attainment", lang),
            "urgency": _L(lang, "urgent", "तत्काल", "तातडीचे"), "priority": "high", "dueDate": deadline.isoformat() if deadline else None,
            "daysUntilDue": (deadline - _today()).days if deadline else None, "status": ds.status,
            "estimatedMarksImpact": None, "marksImpactNote": _L(lang, "Correcting attainment enables an evidence-based attainment input for the active framework.",
                                                                  "प्राप्ति सुधारने से सक्रिय फ्रेमवर्क के लिए साक्ष्य-आधारित प्राप्ति इनपुट संभव होता है।",
                                                                  "प्राप्ती दुरुस्त केल्यास सक्रिय फ्रेमवर्कसाठी पुरावा-आधारित प्राप्ती इनपुट शक्य होते."),
            "affectedSubcriterion": findings[0].outcome_code or "CO-PO-PSO attainment", "rankScore": rank,
            "factors": {"highFindings": len(findings)}, "tasks": [], "route": "/attainment",
            "citations": [{"type": "attainment", "id": ds.id, "label": f"{ds.course_code} · {ds.department_id}", "detail": f"{len(findings)} high-severity finding(s)"}]
            + [{"type": "attainment_finding", "id": f.id, "label": f.outcome_code or ds.course_code, "detail": f.message} for f in findings[:4]],
        })

    # Eligibility inputs.
    elig = scores.get("eligibility") or {}
    if elig.get("missingInputs"):
        missing_ids = elig["missingInputs"]
        recs.append({
            "id": "rec-elig-inputs", "sourceType": "eligibility", "sourceId": fw.id if fw else "",
            "title": _L(lang, "Enter required eligibility inputs", "आवश्यक पात्रता इनपुट दर्ज करें", "आवश्यक पात्रता इनपुट नोंदवा"),
            "problem": elig.get("reason", ""),
            "why": _L(lang, "Without these inputs the engine cannot evaluate the 6-year or 3-year accreditation estimate; a high score alone is not enough.",
                      "इन इनपुट के बिना इंजन 6-वर्षीय या 3-वर्षीय मान्यता अनुमान का मूल्यांकन नहीं कर सकता; केवल उच्च स्कोर पर्याप्त नहीं है।",
                      "या इनपुटशिवाय इंजिन 6-वर्षीय किंवा 3-वर्षीय मान्यता अंदाज मूल्यमापन करू शकत नाही; केवळ उच्च गुण पुरेसे नाहीत."),
            "criterionId": "", "criterionName": fw.label if fw else "", "criterionWeight": 0, "criterionReadinessPercent": None,
            "departmentId": None, "evidenceMissing": ", ".join(missing_ids),
            "weakEvidence": [], "action": _L(lang, "Open Scoring inputs and enter the three-year average admissions percentage and faculty-student ratio from verified institutional records.",
                                             "स्कोरिंग इनपुट खोलें और सत्यापित संस्थागत रिकॉर्ड से तीन-वर्षीय औसत प्रवेश प्रतिशत और शिक्षक-छात्र अनुपात दर्ज करें।",
                                             "स्कोरिंग इनपुट उघडा आणि सत्यापित संस्थात्मक नोंदींवरून तीन वर्षांची सरासरी प्रवेश टक्केवारी व शिक्षक-विद्यार्थी प्रमाण नोंदवा."),
            "documentToCollect": _L(lang, "Approved admission statements for three years and faculty/student strength statements signed by the institution.",
                                    "तीन वर्षों के अनुमोदित प्रवेश विवरण और संस्थान द्वारा हस्ताक्षरित शिक्षक/छात्र संख्या विवरण।",
                                    "तीन वर्षांचे मंजूर प्रवेश विवरण आणि संस्थेने स्वाक्षरी केलेले शिक्षक/विद्यार्थी संख्या विवरण."),
            "urgency": _L(lang, "urgent", "तत्काल", "तातडीचे"), "priority": "high", "dueDate": deadline.isoformat() if deadline else None,
            "daysUntilDue": (deadline - _today()).days if deadline else None, "status": elig.get("status"),
            "estimatedMarksImpact": None, "marksImpactNote": _L(lang, "Eligibility is a gate, not extra marks.", "पात्रता एक शर्त है, अतिरिक्त अंक नहीं।", "पात्रता ही अट आहे, अतिरिक्त गुण नाहीत."),
            "affectedSubcriterion": ", ".join(missing_ids), "rankScore": 120.0,
            "factors": {"missingInputs": missing_ids, "currentMarks": scores.get("marks")}, "tasks": [], "route": "/scoring",
            "citations": [{"type": "framework", "id": fw.id if fw else "", "label": fw.label if fw else "Framework", "detail": elig.get("source", "")},
                          {"type": "score", "id": f"calc-{scores.get('frameworkId')}", "label": _L(lang, "Current provisional calculation", "वर्तमान अस्थायी गणना", "सध्याची तात्पुरती गणना"),
                           "detail": f"{scores.get('marks')}/{scores.get('maxMarks')} marks"}],
        })

    # Open/overdue tasks not already represented as gap recommendations.
    represented_gap_ids = {g.id for g in gaps}
    for t in tasks:
        if t.status in ("approved", "completed", "cancelled"):
            continue
        if t.gap_id and t.gap_id in represented_gap_ids:
            continue
        due = _parse_date(t.due_date) or deadline
        days = (due - _today()).days if due else None
        if days is None or days > 14:
            continue
        rank = round((70.0 if days < 0 else 50.0 if days <= 3 else 32.0) + (10.0 if t.priority == "high" else 0.0), 2)
        recs.append({
            "id": f"rec-task-{t.id}", "sourceType": "task", "sourceId": t.id,
            "title": _L(lang, f"Review task: {t.title}", f"कार्य की समीक्षा करें: {t.title}", f"कार्याचे पुनरावलोकन करा: {t.title}"),
            "problem": _L(lang, f"Task '{t.title}' is {t.status} and due on {t.due_date or 'no due date'}; assigned to {t.assignee_name or 'unassigned'}.",
                          f"कार्य '{t.title}' {t.status} है और {t.due_date or 'कोई नियत तिथि नहीं'} को देय है; {t.assignee_name or 'अनिर्धारित'} को सौंपा गया।",
                          f"कार्य '{t.title}' {t.status} आहे आणि {t.due_date or 'मुदत नाही'} रोजी देय आहे; {t.assignee_name or 'नियुक्त नाही'} यांना सोपवले."),
            "why": _L(lang, "Open tasks linked to accreditation evidence can block gap closure if they are not submitted and approved before the deadline.",
                      "मान्यता साक्ष्य से जुड़े खुले कार्य समय सीमा से पहले जमा और अनुमोदित न होने पर अंतर बंद होने में बाधा बन सकते हैं।",
                      "मान्यता पुराव्याशी जोडलेली खुली कार्ये मुदतीपूर्वी सादर व मंजूर न झाल्यास अंतर बंद होण्यास अडथळा ठरू शकतात."),
            "criterionId": t.criterion_id or "", "criterionName": crits.get(t.criterion_id or "", {}).get("name", t.criterion_id or ""),
            "criterionWeight": float(crits.get(t.criterion_id or "", {}).get("maxMarks") or 0), "criterionReadinessPercent": None,
            "departmentId": t.department_id, "evidenceMissing": _L(lang, "Task submission or coordinator approval is pending.", "कार्य जमा या समन्वयक अनुमोदन लंबित है।", "कार्य सादरीकरण किंवा समन्वयक मंजुरी प्रलंबित आहे."),
            "weakEvidence": [], "action": _L(lang, "Check the task, its evidence and comments; submit or approve it, or return it with a correction note.",
                                             "कार्य, उसके साक्ष्य और टिप्पणियाँ जांचें; जमा करें या अनुमोदित करें, या सुधार टिप्पणी सहित वापस भेजें।",
                                             "कार्य, त्याचे पुरावे व टिप्पण्या तपासा; सादर करा किंवा मंजूर करा, किंवा दुरुस्ती टिप्पणीसह परत पाठवा."),
            "documentToCollect": _template_document(t.criterion_id or "C3", t.title, lang),
            "urgency": _L(lang, "overdue", "अतिदेय", "मुदत संपली") if (days is not None and days < 0) else _L(lang, "urgent", "तत्काल", "तातडीचे"),
            "priority": t.priority, "dueDate": due.isoformat() if due else None, "daysUntilDue": days, "status": t.status,
            "estimatedMarksImpact": None, "marksImpactNote": _L(lang, "Task evidence must be verified before marks can change.", "अंक बदलने से पहले कार्य साक्ष्य सत्यापित होना चाहिए।", "गुण बदलण्यापूर्वी कार्य पुरावा सत्यापित असावा."),
            "affectedSubcriterion": "", "rankScore": rank, "factors": {"taskStatus": t.status, "priority": t.priority},
            "tasks": [{"id": t.id, "title": t.title, "status": t.status, "assigneeName": t.assignee_name, "dueDate": t.due_date}],
            "route": "/tasks", "citations": [{"type": "task", "id": t.id, "label": t.title, "detail": f"{t.status} · {t.assignee_name or 'unassigned'} · due {t.due_date or 'n/a'}"}],
        })

    recs.sort(key=lambda r: (-float(r.get("rankScore") or 0), r.get("criterionId") or "zz", r.get("id") or ""))
    counts = {
        "total": len(recs),
        "bySource": {k: sum(1 for r in recs if r["sourceType"] == k) for k in ("gap", "document", "attainment", "eligibility", "task")},
        "highPriority": sum(1 for r in recs if r["priority"] in ("critical", "high") or r["urgency"] in ("overdue", "urgent")),
        "openGaps": len(gaps), "unverifiedDocs": sum(1 for d in docs if d.status == "review"),
        "attainmentCorrections": sum(1 for r in recs if r["sourceType"] == "attainment"),
    }
    ranking_text = _L(lang, "Ranked from recorded gap priority, criterion weightage, recorded marks potential, C4-C6 eligibility conditions, deadline proximity, current criterion readiness and task/reminder state.",
                      "अंतर प्राथमिकता, मानदंड भारांक, दर्ज अंक संभावना, C4-C6 पात्रता शर्तें, समय सीमा निकटता, वर्तमान मानदंड तैयारी और कार्य/अनुस्मारक स्थिति से क्रमबद्ध।",
                      "अंतर प्राधान्य, निकष भारांक, नोंदवलेली गुण क्षमता, C4-C6 पात्रता अटी, मुदत जवळीक, सध्याची निकष तयारी आणि कार्य/स्मरण स्थितीवरून क्रमवारी.")
    disclaimer_text = _L(lang, "Internal readiness guidance only. No recommendation or estimate is an official NBA decision.",
                         "केवल आंतरिक तैयारी मार्गदर्शन। कोई सिफारिश या अनुमान आधिकारिक NBA निर्णय नहीं है।",
                         "केवळ आंतरिक तयारी मार्गदर्शन. कोणतीही शिफारस किंवा अंदाज अधिकृत NBA निर्णय नाही.")
    if lang != "en":
        recs = [_localize_record(r, lang) for r in recs]
        ranking_text = localize_display(ranking_text, lang)
        disclaimer_text = localize_display(disclaimer_text, lang)
    return {
        "generatedAt": datetime.now().astimezone().isoformat(timespec="seconds"), "language": lang,
        "frameworkId": fw.id if fw else None, "frameworkLabel": localize_display(fw.label, lang) if fw else None,
        "scores": {"readiness": scores.get("readiness"), "marks": scores.get("marks"), "maxMarks": scores.get("maxMarks"),
                   "provisional": scores.get("provisional"), "expectedSimulatedOutcome": scores.get("expectedSimulatedOutcome"),
                   "eligibility": scores.get("eligibility")},
        "recommendations": recs, "counts": counts,
        "rankingBasis": ranking_text,
        "disclaimer": disclaimer_text,
    }


# ---------------------------------------------------------------------------
# Natural-language Q&A (grounded, retrieval + rule-based)
# ---------------------------------------------------------------------------

def _criterion_from_question(text: str) -> str | None:
    t = normalize_digits_text(text).lower()
    m = re_search(r"\bc\s*[-]?\s*([1-9])\b", t)
    if m:
        return f"C{m.group(1)}"
    m = re_search(r"criterion\s*[-]?\s*([1-9])\b", t)
    if m:
        return f"C{m.group(1)}"
    words = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
             "first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5, "sixth": 6, "seventh": 7, "eighth": 8, "ninth": 9}
    m = re_search(r"criterion\s+([a-z]+)", t)
    if m and m.group(1) in words:
        return f"C{words[m.group(1)]}"
    return None


def re_search(pattern: str, text: str):
    import re
    return re.search(pattern, text)


def _citation(kind: str, rid: str, label: str, detail: str) -> dict:
    return {"type": kind, "id": rid, "label": label, "detail": detail}


def _num_fmt(value: Any) -> str:
    if value is None:
        return "—"
    if isinstance(value, float):
        return f"{value:g}"
    return str(value)


def answer_question(db: Session, user: User, question: str, lang: str = "en") -> dict:
    lang = lang if lang in ("en", "hi", "mr") else "en"
    q = normalize_digits_text(question or "").strip()
    low = q.lower()
    fw = active_framework(db)
    crits = _criterion_index(fw)
    scores = compute_scores(db, kind="readiness", persist=False, programme_id=None)
    dept_scope = _scope_department(user)
    gaps = db.query(Gap).all()
    if dept_scope:
        gaps = [g for g in gaps if g.department_id == dept_scope]
    docs = db.query(Document).filter(Document.deleted_at.is_(None)).all()
    if dept_scope:
        docs = [d for d in docs if d.department_id == dept_scope]
    tasks = db.query(Task).order_by(Task.due_date).all()
    if dept_scope:
        tasks = [t for t in tasks if t.department_id in (None, dept_scope)]
    crit = _criterion_from_question(q)
    dept = None
    from ..models import Department
    departments = db.query(Department).all()
    for d in departments:
        if d.id.lower() in low or d.name.lower() in low or (d.short_name or "").lower() in low:
            dept = d.id
            break
    if dept_scope and dept and dept != dept_scope:
        dept = dept_scope
    if dept is None and dept_scope is None:
        # Detect a department by token even if the full name is not used.
        for d in departments:
            if re_search(rf"\b{re.escape(d.id.lower())}\b", low):
                dept = d.id
                break

    intent = "general"
    if re_search(r"attainment|co[\s-]?po|pso|internal score|end semester|spreadsheet|workbook", low):
        intent = "attainment"
    elif re_search(r"eligib|accredit|6[\s-]?year|3[\s-]?year|six year|three year|outcome|threshold|750|600", low):
        intent = "eligibility"
    elif re_search(r"task|first|priority|prioriti[sz]e|assign|deadline|before|next milestone|improve|focus", low):
        intent = "tasks"
    elif re_search(r"document|file|incomplete|quality|blur|unreadable|pending|verify|verification", low):
        intent = "document"
    elif re_search(r"which department|most attention|weakest department|department needs|department.*attention", low):
        intent = "department"
    elif re_search(r"missing|gap|evidence|why|low|score|readiness", low):
        intent = "gaps"
    if re_search(r"which department|most attention|department needs|department.*attention", low):
        intent = "department"
    if re_search(r"task|complete first|should be completed|next milestone|improve before", low):
        intent = "tasks"
    if crit and re_search(r"missing|evidence|gap|low|score|why", low) and intent in ("general", "gaps"):
        intent = "criterion"

    citations: list[dict] = []
    facts: list[dict] = []
    actions: list[dict] = []
    answer = ""
    title = ""

    def add_fact(label: str, value: str, source: str = "") -> None:
        facts.append({"label": label, "value": value, "source": source})

    if intent == "department":
        from ..models import CoverageCell, Department
        depts = db.query(Department).all()
        per = []
        if dept_scope:
            depts = [d for d in depts if d.id == dept_scope]
        for d in depts:
            dg = [g for g in gaps if g.department_id == d.id and g.status != "resolved"]
            cells = {c.criterion_id: c.value for c in db.query(CoverageCell).filter(CoverageCell.department_id == d.id).all()}
            prog_crits = [c for c in (fw.criteria if fw else []) if c.kind != "institution"] or []
            if cells and prog_crits:
                total = sum(float(c.max_marks) for c in prog_crits)
                readiness = round(sum(cells.get(c.code, 0) * c.max_marks for c in prog_crits) / total) if total else 0
            else:
                readiness = 0
            unverified = sum(1 for x in docs if x.department_id == d.id and x.status == "review")
            per.append({"id": d.id, "name": d.name, "readiness": readiness, "openGaps": len(dg), "unverified": unverified,
                        "marksAtRisk": sum(float(g.marks_potential or 0) for g in dg)})
        per.sort(key=lambda x: (x["readiness"], -x["openGaps"], -x["marksAtRisk"]))
        add_fact(_L(lang, "Departments compared", "तुलना किए गए विभाग", "तुलना केलेली विभाग"), str(len(per)), "CoverageCell, Gap, Document")
        dept_names = ", ".join(p["id"] for p in per[:3])
        title = _L(lang, "Department attention ranking from stored readiness data", "संग्रहीत तैयारी डेटा से विभाग ध्यान क्रम", "साठवलेल्या तयारी डेटावरून विभाग लक्ष क्रम")
        if per:
            worst = per[0]
            answer = _L(
                lang,
                f"{worst['name']} ({worst['id']}) needs the most attention: its programme-criterion readiness is {worst['readiness']}%, with {worst['openGaps']} open gap(s), {worst['unverified']} document(s) awaiting verification and {worst['marksAtRisk']:g} marks of recorded gap potential. This is computed from CoverageCell, Gap and Document records; department averages are compared only to rank attention, not to assert equal performance.",
                f"{worst['name']} ({worst['id']}) को सर्वाधिक ध्यान की आवश्यकता है: इसकी कार्यक्रम-मानदंड तैयारी {worst['readiness']}% है, {worst['openGaps']} खुले अंतर, {worst['unverified']} दस्तावेज़ सत्यापन लंबित और {worst['marksAtRisk']:g} अंकों की दर्ज अंतर संभावना है। यह CoverageCell, Gap और Document रिकॉर्ड से गणना है; विभाग औसत केवल ध्यान क्रम के लिए हैं, समान प्रदर्शन का दावा नहीं।",
                f"{worst['name']} ({worst['id']}) यांना सर्वाधिक लक्ष आवश्यक आहे: त्यांची कार्यक्रम-निकष तयारी {worst['readiness']}% आहे, {worst['openGaps']} खुली अंतरे, {worst['unverified']} दस्तऐवज पडताळणी प्रलंबित आणि {worst['marksAtRisk']:g} गुणांची नोंदवलेली अंतर क्षमता आहे. हे CoverageCell, Gap आणि Document नोंदींवरून गणले आहे; विभाग सरासरी केवळ लक्ष क्रमासाठी आहे, समान कामगिरीचा दावा नाही.",
            )
            for p in per[:5]:
                add_fact(p["name"], _L(lang, f"readiness {p['readiness']}%, {p['openGaps']} open gap(s), {p['unverified']} unverified", f"तैयारी {p['readiness']}%, {p['openGaps']} खुले अंतर, {p['unverified']} असत्यापित", f"तयारी {p['readiness']}%, {p['openGaps']} खुली अंतरे, {p['unverified']} अपरीक्षित"), f"department:{p['id']}")
                citations.append(_citation("department", p["id"], p["name"], f"readiness {p['readiness']}% · open gaps {p['openGaps']} · marks potential {p['marksAtRisk']:g}"))
            actions.append({"label": _L(lang, "Open weakest department gaps", "सबसे कमजोर विभाग के अंतर खोलें", "सर्वात कमकुवत विभागाची अंतरे उघडा"), "route": "/gaps"})
        else:
            answer = _L(lang, "No department readiness cells are stored for the current scope.", "वर्तमान दायरे के लिए कोई विभाग तैयारी सेल संग्रहीत नहीं है।", "सध्याच्या व्याप्तीसाठी कोणतेही विभाग तयारी सेल साठवलेले नाहीत.")
        return _answer_out(intent, title, answer, facts, citations, actions, lang, scores)

    if intent == "tasks":
        open_tasks = [t for t in tasks if t.status not in ("approved", "completed", "cancelled")]
        open_tasks.sort(key=lambda t: (t.due_date or "9999-12-31", 0 if t.priority == "high" else 1 if t.priority == "medium" else 2))
        overdue = [t for t in open_tasks if t.due_date and t.due_date < _today().isoformat()]
        top = open_tasks[:5]
        title = _L(lang, "Tasks to complete first, from stored task and gap data", "संग्रहीत कार्य और अंतर डेटा से पहले पूरे करने योग्य कार्य", "साठवलेल्या कार्य व अंतर डेटावरून प्रथम पूर्ण करण्याची कार्ये")
        if open_tasks:
            answered = _L(lang, f"There are {len(open_tasks)} open task(s), of which {len(overdue)} are overdue. Complete these first, ordered by due date and priority: ",
                          f"{len(open_tasks)} खुले कार्य हैं, जिनमें {len(overdue)} अतिदेय हैं। नियत तिथि और प्राथमिकता के क्रम में पहले ये पूरे करें: ",
                          f"{len(open_tasks)} खुली कार्ये आहेत, त्यापैकी {len(overdue)} मुदत संपली आहेत. मुदत व प्राधान्यक्रमाने प्रथम ही पूर्ण करा: ")
            answered += "; ".join(f"{t.title} ({t.assignee_name or 'unassigned'}, due {t.due_date or 'n/a'}, {t.status})" for t in top) + "."
            answer = answered
            add_fact(_L(lang, "Open tasks", "खुले कार्य", "खुली कार्ये"), f"{len(open_tasks)} ({len(overdue)} overdue)", "Task")
            for t in top:
                citations.append(_citation("task", t.id, t.title, f"{t.status} · {t.assignee_name or 'unassigned'} · due {t.due_date or 'n/a'} · priority {t.priority}"))
            # Also mention highest-ranked gap not yet tasked.
            gap_ids = {t.gap_id for t in open_tasks if t.gap_id}
            untasked = sorted([g for g in gaps if g.status != "resolved" and g.id not in gap_ids], key=lambda g: -float(g.marks_potential or 0))
            if untasked:
                g = untasked[0]
                answered += _L(lang, f" The highest-impact open gap without a task is {g.id}: {g.title} ({g.criterion_id}, {g.department_id}, {g.marks_potential:g} marks potential).",
                               f" कार्य के बिना सर्वाधिक प्रभाव वाला खुला अंतर {g.id} है: {g.title} ({g.criterion_id}, {g.department_id}, {g.marks_potential:g} अंक संभावना)।",
                               f" कार्याशिवाय सर्वाधिक प्रभावाचे खुले अंतर {g.id} आहे: {g.title} ({g.criterion_id}, {g.department_id}, {g.marks_potential:g} गुण क्षमता).")
                answer = answered
                citations.append(_citation("gap", g.id, g.title, f"{g.criterion_id} · {g.department_id} · {g.priority} · marks potential {g.marks_potential:g}"))
        else:
            answer = _L(lang, "No open tasks are stored for your scope.", "आपके दायरे में कोई खुला कार्य संग्रहीत नहीं है।", "तुमच्या व्याप्तीत कोणतेही खुले कार्य साठवलेले नाहीत.")
            gap_ids = set()
            untasked = sorted([g for g in gaps if g.status != "resolved" and g.id not in gap_ids], key=lambda g: -float(g.marks_potential or 0))
            if untasked:
                g = untasked[0]
                answer += _L(lang, f" The highest-impact open gap without a task is {g.id}: {g.title} ({g.criterion_id}, {g.department_id}, {g.marks_potential:g} marks potential). Create a task for it first.",
                              f" कार्य के बिना सर्वाधिक प्रभाव वाला खुला अंतर {g.id} है: {g.title} ({g.criterion_id}, {g.department_id}, {g.marks_potential:g} अंक संभावना)। पहले इसके लिए कार्य बनाएं।",
                              f" कार्याशिवाय सर्वाधिक प्रभावाचे खुले अंतर {g.id} आहे: {g.title} ({g.criterion_id}, {g.department_id}, {g.marks_potential:g} गुण क्षमता). प्रथम त्यासाठी कार्य तयार करा.")
                citations.append(_citation("gap", g.id, g.title, f"{g.criterion_id} · {g.department_id} · {g.priority} · marks potential {g.marks_potential:g}"))
        actions.append({"label": _L(lang, "Open tasks", "कार्य खोलें", "कार्ये उघडा"), "route": "/tasks"})
        return _answer_out(intent, title, answer, facts, citations, actions, lang, scores)

    if intent == "eligibility":
        elig = scores.get("eligibility") or {}
        title = _L(lang, "Eligibility estimate from the active framework rules", "सक्रिय फ्रेमवर्क नियमों से पात्रता अनुमान", "सक्रिय फ्रेमवर्क नियमांवरून पात्रता अंदाज")
        if elig.get("status") == "not_configured":
            answer = _L(lang, f"The active framework ({scores.get('frameworkLabel')}) has no eligibility rules configured. The current provisional marks are {scores.get('marks')}/{scores.get('maxMarks')}; marks alone never establish eligibility, so eligibility is not confirmed.",
                          f"सक्रिय फ्रेमवर्क ({scores.get('frameworkLabel')}) में पात्रता नियम विन्यस्त नहीं हैं। वर्तमान अस्थायी अंक {scores.get('marks')}/{scores.get('maxMarks')} हैं; केवल अंक पात्रता सिद्ध नहीं करते, इसलिए पात्रता निश्चित नहीं है।",
                          f"सक्रिय फ्रेमवर्क ({scores.get('frameworkLabel')}) मध्ये पात्रता नियम निर्धारित नाहीत. सध्याचे तात्पुरते गुण {scores.get('marks')}/{scores.get('maxMarks')} आहेत; केवळ गुण पात्रता सिद्ध करत नाहीत, त्यामुळे पात्रता निश्चित नाही.")
            add_fact(_L(lang, "Expected estimate", "अपेक्षित अनुमान", "अपेक्षित अंदाज"), _L(lang, "Eligibility not confirmed", "पात्रता निश्चित नहीं", "पात्रता निश्चित नाही"), scores.get("frameworkId") or "")
        else:
            status_note = _L(lang, "insufficient information", "अपर्याप्त जानकारी", "अपुरी माहिती") if elig.get("status") == "insufficient_information" else elig.get("expectedOutcome", "")
            answer = _L(lang,
                        f"Under {scores.get('frameworkLabel')}, the current provisional score is {scores.get('marks')}/{scores.get('maxMarks')}. The simulated outcome is: {elig.get('expectedOutcome')}. {elig.get('reason', '')} This is an internal estimate, not an official NBA decision.",
                        f"{scores.get('frameworkLabel')} के अंतर्गत वर्तमान अस्थायी स्कोर {scores.get('marks')}/{scores.get('maxMarks')} है। अनुकरणीय परिणाम: {elig.get('expectedOutcome')}। {elig.get('reason', '')} यह आंतरिक अनुमान है, आधिकारिक NBA निर्णय नहीं।",
                        f"{scores.get('frameworkLabel')} अंतर्गत सध्याचा तात्पुरता स्कोर {scores.get('marks')}/{scores.get('maxMarks')} आहे. अनुकरण परिणाम: {elig.get('expectedOutcome')}. {elig.get('reason', '')} हा आंतरिक अंदाज आहे, अधिकृत NBA निर्णय नाही.")
            add_fact(_L(lang, "Simulated outcome", "अनुकरणीय परिणाम", "अनुकरण परिणाम"), str(elig.get("expectedOutcome") or status_note), scores.get("frameworkId") or "")
            add_fact(_L(lang, "Status", "स्थिति", "स्थिती"), str(elig.get("status") or ""), "eligibility rules")
            for outcome in elig.get("outcomes") or []:
                add_fact(str(outcome.get("label")), _L(lang, "conditions passed", "शर्तें पूरी", "अटी पूर्ण") if outcome.get("satisfied") else _L(lang, "not satisfied yet", "अभी पूरी नहीं", "अजून पूर्ण नाही"),
                         "; ".join(f"{c.get('detail')} → {'✓' if c.get('passed') else '✗'}" for c in outcome.get("conditions") or []))
            if fw:
                citations.append(_citation("framework", fw.id, fw.label, fw.source_reference or fw.sar_version or ""))
            citations.append(_citation("score", f"calc-{scores.get('frameworkId')}", _L(lang, "Current provisional calculation", "वर्तमान अस्थायी गणना", "सध्याची तात्पुरती गणना"),
                                       f"{scores.get('marks')}/{scores.get('maxMarks')} marks · readiness {scores.get('readiness')}%"))
            if elig.get("missingInputs"):
                actions.append({"label": _L(lang, "Enter eligibility inputs", "पात्रता इनपुट दर्ज करें", "पात्रता इनपुट नोंदवा"), "route": "/scoring"})
        actions.append({"label": _L(lang, "Open scoring", "स्कोरिंग खोलें", "स्कोरिंग उघडा"), "route": "/scoring"})
        return _answer_out(intent, title, answer, facts, citations, actions, lang, scores)

    if intent == "attainment":
        ds_rows = db.query(AttainmentDataset).all()
        if dept_scope:
            ds_rows = [d for d in ds_rows if d.department_id == dept_scope]
        title = _L(lang, "Attainment validation status from stored datasets", "संग्रहीत डेटासेट से प्राप्ति सत्यापन स्थिति", "साठवलेल्या डेटासेटवरून प्राप्ती पडताळणी स्थिती")
        if not ds_rows:
            answer = _L(lang, "No attainment datasets are stored for your scope. Import a CO-PO-PSO workbook in Attainment validation to begin.",
                        "आपके दायरे में कोई प्राप्ति डेटासेट संग्रहीत नहीं है। शुरू करने के लिए प्राप्ति सत्यापन में CO-PO-PSO कार्यपुस्तिका आयात करें।",
                        "तुमच्या व्याप्तीत कोणतेही प्राप्ती डेटासेट साठवलेले नाही. सुरुवात करण्यासाठी प्राप्ती पडताळणीत CO-PO-PSO कार्यपुस्तिका आयात करा.")
        else:
            parts = []
            for ds in ds_rows:
                fs = db.query(AttainmentFinding).filter(AttainmentFinding.dataset_id == ds.id).all()
                high = [f for f in fs if f.severity in ("high", "critical")]
                parts.append(_L(lang, f"{ds.course_code or ds.id} ({ds.department_id}, {ds.semester or ds.academic_year}) is '{ds.status}' with {len(high)} high-severity finding(s) out of {len(fs)} total.",
                                f"{ds.course_code or ds.id} ({ds.department_id}, {ds.semester or ds.academic_year}) '{ds.status}' स्थिति में है, कुल {len(fs)} में {len(high)} उच्च-गंभीरता निष्कर्ष हैं।",
                                f"{ds.course_code or ds.id} ({ds.department_id}, {ds.semester or ds.academic_year}) '{ds.status}' स्थितीत आहे, एकूण {len(fs)} पैकी {len(high)} उच्च-तीव्रता निष्कर्ष आहेत."))
                for f in high[:3]:
                    parts.append(f.message)
                citations.append(_citation("attainment", ds.id, f"{ds.course_code} · {ds.department_id}", f"status {ds.status} · {len(high)} high findings"))
                for f in fs[:4]:
                    citations.append(_citation("attainment_finding", f.id, f.outcome_code or ds.course_code, f"[{f.severity}] {f.message}"))
                add_fact(f"{ds.course_code or ds.id}", _L(lang, f"{ds.status}; {len(high)} high findings", f"{ds.status}; {len(high)} उच्च निष्कर्ष", f"{ds.status}; {len(high)} उच्च निष्कर्ष"), f"attainment:{ds.id}")
            answer = " ".join(parts)
        actions.append({"label": _L(lang, "Open attainment validation", "प्राप्ति सत्यापन खोलें", "प्राप्ती पडताळणी उघडा"), "route": "/attainment"})
        return _answer_out(intent, title, answer, facts, citations, actions, lang, scores)

    if intent == "document":
        # Find a named document, or fall back to the first document needing attention.
        target = None
        for d in docs:
            if d.file_name.lower() in low or d.title.lower() in low or d.id.lower() in low:
                target = d
                break
        if target is None and crit:
            cand = [d for d in docs if d.criterion_id == crit and d.status != "verified"]
            target = cand[0] if cand else None
        if target is None:
            cand = [d for d in docs if d.status == "review" or d.quality_status in ("needs_attention", "failed")]
            target = cand[0] if cand else None
        title = _L(lang, "Document status from stored quality and review records", "संग्रहीत गुणवत्ता और समीक्षा रिकॉर्ड से दस्तावेज़ स्थिति", "साठवलेल्या गुणवत्ता व पुनरावलोकन नोंदींवरून दस्तऐवज स्थिती")
        if target is None:
            verified = sum(1 for d in docs if d.status == "verified")
            answer = _L(lang, f"No document in your scope is currently awaiting verification or carrying quality findings. {verified} verified document(s) are stored. Name a file to inspect a specific record.",
                        f"आपके दायरे में कोई दस्तावेज़ वर्तमान में सत्यापन लंबित या गुणवत्ता निष्कर्ष वाला नहीं है। {verified} सत्यापित दस्तावेज़ संग्रहीत हैं। किसी विशेष रिकॉर्ड के लिए फ़ाइल का नाम बताएं।",
                        f"तुमच्या व्याप्तीत कोणताही दस्तऐवज सध्या पडताळणी प्रलंबित किंवा गुणवत्ता निष्कर्ष असलेला नाही. {verified} सत्यापित दस्तऐवज साठवलेले आहेत. विशिष्ट नोंदीसाठी फाइलचे नाव सांगा.")
        else:
            issues = target.quality_issues or []
            issue_text = "; ".join(
                (i.get("message") if isinstance(i, dict) else str(i)) for i in issues
            ) if issues else _L(lang, "No quality warnings are stored for this file.", "इस फ़ाइल के लिए कोई गुणवत्ता चेतावनी संग्रहीत नहीं है।", "या फाइलसाठी कोणतीही गुणवत्ता चेतावणी साठवलेली नाही.")
            answer = _L(lang,
                        f"{target.file_name} is in status '{target.status}' for {target.criterion_id} ({target.department_id}) with quality status '{target.quality_status}' and a {target.confidence:g}% classification confidence ({target.confidence_kind}). Quality findings: {issue_text} It is not counted as verified evidence until a reviewer verifies it; extracted text length is {len(target.extracted_text or '')} characters.",
                        f"{target.file_name} {target.criterion_id} ({target.department_id}) के लिए '{target.status}' स्थिति में है, गुणवत्ता स्थिति '{target.quality_status}' और {target.confidence:g}% वर्गीकरण विश्वास ({target.confidence_kind}) है। गुणवत्ता निष्कर्ष: {issue_text} समीक्षक द्वारा सत्यापन तक इसे सत्यापित साक्ष्य नहीं गिना जाता; निकाला गया पाठ {len(target.extracted_text or '')} अक्षरों का है।",
                        f"{target.file_name} {target.criterion_id} ({target.department_id}) साठी '{target.status}' स्थितीत आहे, गुणवत्ता स्थिती '{target.quality_status}' आणि {target.confidence:g}% वर्गीकरण विश्वास ({target.confidence_kind}) आहे. गुणवत्ता निष्कर्ष: {issue_text} पुनरावलोकनकर्त्याने सत्यापन करेपर्यंत हे सत्यापित पुरावा म्हणून मोजले जात नाही; काढलेला मजकूर {len(target.extracted_text or '')} अक्षरांचा आहे.")
            add_fact(_L(lang, "Document", "दस्तावेज़", "दस्तऐवज"), target.file_name, f"document:{target.id}")
            add_fact(_L(lang, "Review status", "समीक्षा स्थिति", "पुनरावलोकन स्थिती"), target.status, f"document:{target.id}")
            add_fact(_L(lang, "Quality status", "गुणवत्ता स्थिति", "गुणवत्ता स्थिती"), target.quality_status, f"document:{target.id}")
            citations.append(_citation("document", target.id, target.file_name, f"{target.criterion_id} · {target.status} · quality {target.quality_status} · confidence {target.confidence:g}%"))
            actions.append({"label": _L(lang, "Review document", "दस्तावेज़ की समीक्षा करें", "दस्तऐवजाचे पुनरावलोकन करा"), "route": "/evidence"})
        return _answer_out(intent, title, answer, facts, citations, actions, lang, scores)

    # criterion / gaps / general
    if crit:
        c = crits.get(crit, {"id": crit, "name": crit, "maxMarks": 0.0})
        max_marks = float(c.get("maxMarks") or 0)
        cscore = float((scores.get("criterionScores") or {}).get(crit, 0.0))
        cpct = round(cscore / max_marks * 100, 1) if max_marks else 0.0
        cgaps = [g for g in gaps if g.criterion_id == crit and g.status != "resolved"]
        if dept:
            cgaps = [g for g in cgaps if g.department_id == dept]
        cdocs = [d for d in docs if d.criterion_id == crit]
        verified = [d for d in cdocs if d.status == "verified"]
        pending = [d for d in cdocs if d.status == "review"]
        title = _L(lang, f"Criterion {crit}: {c.get('name')} — grounded analysis",
                   f"मानदंड {crit}: {c.get('name')} — साक्ष्य-आधारित विश्लेषण",
                   f"निकष {crit}: {c.get('name')} — पुरावा-आधारित विश्लेषण")
        if dept and dept != "ALL":
            title += f" · {dept}"
        gap_text = "; ".join(f"{g.id}: {g.title} ({g.priority}, {g.marks_potential:g} marks potential, due {g.due_date or 'n/a'})" for g in sorted(cgaps, key=lambda x: -float(x.marks_potential or 0))[:5])
        if not gap_text:
            gap_text = _L(lang, "No open gaps are recorded for this criterion in your scope.", "आपके दायरे में इस मानदंड के लिए कोई खुला अंतर दर्ज नहीं है।", "तुमच्या व्याप्तीत या निकषासाठी कोणतेही खुले अंतर नोंदवलेले नाही.")
        answer = _L(lang,
                    f"For {crit} ({c.get('name')}), the current engine calculation gives {cscore:g}/{max_marks:g} marks ({cpct}% of the criterion maximum). The mode is '{scores.get('mode')}', and the calculation is provisional. Stored evidence for this criterion: {len(cdocs)} document(s), of which {len(verified)} verified and {len(pending)} awaiting verification. Open gaps: {gap_text}",
                    f"{crit} ({c.get('name')}) के लिए वर्तमान इंजन गणना {cscore:g}/{max_marks:g} अंक देती है (मानदंड अधिकतम का {cpct}%)। मोड '{scores.get('mode')}' है और गणना अस्थायी है। इस मानदंड के लिए संग्रहीत साक्ष्य: {len(cdocs)} दस्तावेज़, जिनमें {len(verified)} सत्यापित और {len(pending)} सत्यापन लंबित हैं। खुले अंतर: {gap_text}",
                    f"{crit} ({c.get('name')}) साठी सध्याची इंजिन गणना {cscore:g}/{max_marks:g} गुण देते (निकष कमालच्या {cpct}%). मोड '{scores.get('mode')}' आहे व गणना तात्पुरती आहे. या निकषासाठी साठवलेले पुरावे: {len(cdocs)} दस्तऐवज, त्यांपैकी {len(verified)} सत्यापित व {len(pending)} पडताळणी प्रलंबित. खुली अंतरे: {gap_text}",
        )
        add_fact(_L(lang, "Criterion", "मानदंड", "निकष"), f"{crit} · {c.get('name')}", scores.get("frameworkId") or "")
        add_fact(_L(lang, "Provisional marks", "अस्थायी अंक", "तात्पुरते गुण"), f"{cscore:g}/{max_marks:g} ({cpct}%)", f"score:{scores.get('frameworkId')}:{crit}")
        add_fact(_L(lang, "Verified / pending evidence", "सत्यापित / लंबित साक्ष्य", "सत्यापित / प्रलंबित पुरावे"), f"{len(verified)} / {len(pending)}", f"criterion:{crit}")
        if max_marks:
            citations.append(_citation("score", f"calc-{scores.get('frameworkId')}", f"{crit} provisional marks", f"{cscore:g}/{max_marks:g} marks · {cpct}% · mode {scores.get('mode')}"))
        for g in sorted(cgaps, key=lambda x: -float(x.marks_potential or 0))[:5]:
            citations.append(_citation("gap", g.id, g.title, f"{g.department_id} · {g.priority} · marks potential {g.marks_potential:g} · due {g.due_date or 'n/a'}"))
        for d in pending[:3]:
            citations.append(_citation("document", d.id, d.file_name, f"status {d.status} · confidence {d.confidence:g}% · quality {d.quality_status}"))
        for d in verified[:2]:
            citations.append(_citation("document", d.id, d.file_name, f"verified · confidence {d.confidence:g}%"))
        if cgaps:
            actions.append({"label": _L(lang, "Open gaps for this criterion", "इस मानदंड के अंतर खोलें", "या निकषाची अंतरे उघडा"), "route": "/gaps"})
            all_recs = build_recommendations(db, user, lang)
            relevant = [r for r in all_recs["recommendations"] if r.get("criterionId") == crit][:1]
            if relevant:
                add_fact(_L(lang, "Top corrective action", "शीर्ष सुधारात्मक क्रिया", "प्रमुख सुधारात्मक कृती"), relevant[0]["action"], relevant[0]["sourceType"])
        actions.append({"label": _L(lang, "Open criterion scoring", "मानदंड स्कोरिंग खोलें", "निकष स्कोरिंग उघडा"), "route": "/scoring"})
        return _answer_out(intent if intent != "general" else "criterion", title, answer, facts, citations, actions, lang, scores)

    # General / missing evidence / priority gap answer.
    open_gaps = [g for g in gaps if g.status != "resolved"]
    if dept:
        open_gaps = [g for g in open_gaps if g.department_id == dept]
    open_gaps.sort(key=lambda g: (-float(g.marks_potential or 0), g.due_date or "9999-12-31"))
    top = open_gaps[:4]
    title = _L(lang, "Current evidence gaps and readiness, from stored records", "संग्रहीत रिकॉर्ड से वर्तमान साक्ष्य अंतर और तैयारी", "साठवलेल्या नोंदींवरून सध्याची पुरावा अंतरे व तयारी")
    if open_gaps:
        gap_text = "; ".join(f"{g.id}: {g.title} ({g.criterion_id}, {g.department_id}, {g.priority}, {g.marks_potential:g} marks potential)" for g in top)
        answer = _L(lang,
                    f"The live provisional readiness is {scores.get('readiness')}% with {scores.get('marks')}/{scores.get('maxMarks')} estimated marks under {scores.get('frameworkLabel')}. There are {len(open_gaps)} open gap(s) in your scope. Highest recorded potential: {gap_text}. Unverified documents: {sum(1 for d in docs if d.status == 'review')}. Expected simulated outcome: {(scores.get('eligibility') or {}).get('expectedOutcome', 'not evaluated')}.",
                    f"वर्तमान अस्थायी तैयारी {scores.get('readiness')}% है और {scores.get('frameworkLabel')} के अंतर्गत {scores.get('marks')}/{scores.get('maxMarks')} अनुमानित अंक हैं। आपके दायरे में {len(open_gaps)} खुले अंतर हैं। सर्वाधिक दर्ज संभावना: {gap_text}। असत्यापित दस्तावेज़: {sum(1 for d in docs if d.status == 'review')}। अपेक्षित अनुकरणीय परिणाम: {(scores.get('eligibility') or {}).get('expectedOutcome', 'मूल्यांकित नहीं')}।",
                    f"सध्याची तात्पुरती तयारी {scores.get('readiness')}% आहे आणि {scores.get('frameworkLabel')} अंतर्गत {scores.get('marks')}/{scores.get('maxMarks')} अंदाजित गुण आहेत. तुमच्या व्याप्तीत {len(open_gaps)} खुली अंतरे आहेत. सर्वाधिक नोंदवलेली क्षमता: {gap_text}. अपरीक्षित दस्तऐवज: {sum(1 for d in docs if d.status == 'review')}. अपेक्षित अनुकरण परिणाम: {(scores.get('eligibility') or {}).get('expectedOutcome', 'मूल्यांकन नाही')}.",
        )
        add_fact(_L(lang, "Readiness", "तैयारी", "तयारी"), f"{scores.get('readiness')}%", scores.get("frameworkId") or "")
        add_fact(_L(lang, "Provisional marks", "अस्थायी अंक", "तात्पुरते गुण"), f"{scores.get('marks')}/{scores.get('maxMarks')}", scores.get("frameworkId") or "")
        add_fact(_L(lang, "Open gaps in scope", "दायरे में खुले अंतर", "व्याप्तीत खुली अंतरे"), str(len(open_gaps)), "Gap")
        for g in top:
            citations.append(_citation("gap", g.id, g.title, f"{g.criterion_id} · {g.department_id} · {g.priority} · marks potential {g.marks_potential:g} · due {g.due_date or 'n/a'}"))
        pending = [d for d in docs if d.status == "review"]
        for d in pending[:3]:
            citations.append(_citation("document", d.id, d.file_name, f"{d.criterion_id} · status {d.status} · quality {d.quality_status}"))
        citations.append(_citation("score", f"calc-{scores.get('frameworkId')}", _L(lang, "Current provisional calculation", "वर्तमान अस्थायी गणना", "सध्याची तात्पुरती गणना"),
                                   f"{scores.get('marks')}/{scores.get('maxMarks')} marks · readiness {scores.get('readiness')}%"))
        actions.extend([
            {"label": _L(lang, "Open priority recommendations", "प्राथमिकता सिफारिशें खोलें", "प्राधान्य शिफारसी उघडा"), "route": "/recommendations"},
            {"label": _L(lang, "Open gaps", "अंतर खोलें", "अंतरे उघडा"), "route": "/gaps"},
        ])
    else:
        answer = _L(lang, f"No matching gaps or evidence records were found in your scope. Current provisional readiness is {scores.get('readiness')}% ({scores.get('marks')}/{scores.get('maxMarks')} marks). Try naming a criterion (C1-C9) or a department.",
                     f"आपके दायरे में मेल खाते अंतर या साक्ष्य रिकॉर्ड नहीं मिले। वर्तमान अस्थायी तैयारी {scores.get('readiness')}% ({scores.get('marks')}/{scores.get('maxMarks')} अंक) है। C1-C9 मानदंड या विभाग का नाम बताएं।",
                     f"तुमच्या व्याप्तीत जुळणारी अंतरे किंवा पुरावा नोंदी सापडल्या नाहीत. सध्याची तात्पुरती तयारी {scores.get('readiness')}% ({scores.get('marks')}/{scores.get('maxMarks')} गुण) आहे. C1-C9 निकष किंवा विभागाचे नाव सांगा.")
        citations.append(_citation("score", f"calc-{scores.get('frameworkId')}", _L(lang, "Current provisional calculation", "वर्तमान अस्थायी गणना", "सध्याची तात्पुरती गणना"),
                                   f"{scores.get('marks')}/{scores.get('maxMarks')} marks"))
    return _answer_out(intent, title, answer, facts, citations, actions, lang, scores)


def _answer_out(intent: str, title: str, answer: str, facts: list[dict], citations: list[dict], actions: list[dict],
                lang: str, scores: dict) -> dict:
    if lang != "en":
        title = localize_display(title, lang)
        answer = localize_display(answer, lang)
        facts = [{k: (localize_display(v, lang) if isinstance(v, str) and k != "source" else v) for k, v in f.items()} for f in facts]
        citations = [{k: (localize_display(v, lang) if isinstance(v, str) and k != "id" else v) for k, v in c.items()} for c in citations]
        actions = [{**a, "label": localize_display(a.get("label", ""), lang)} for a in actions]
    return {
        "intent": intent, "title": title, "answer": answer, "facts": facts, "citations": citations,
        "suggestedActions": actions, "language": lang, "grounded": True,
        "generatedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "frameworkId": scores.get("frameworkId"), "frameworkLabel": scores.get("frameworkLabel"),
        "scores": {"frameworkId": scores.get("frameworkId"), "readiness": scores.get("readiness"),
                   "marks": scores.get("marks"), "maxMarks": scores.get("maxMarks"),
                   "mode": scores.get("mode"), "provisional": scores.get("provisional")},
        "disclaimer": _L(lang, "Answer generated only from stored Evident records and framework rules. No institutional fact is invented. Not an official NBA decision.",
                         "उत्तर केवल संग्रहीत Evident रिकॉर्ड और फ्रेमवर्क नियमों से बना है। कोई संस्थागत तथ्य गढ़ा नहीं गया। आधिकारिक NBA निर्णय नहीं।",
                         "उत्तर केवळ साठवलेल्या Evident नोंदी व फ्रेमवर्क नियमांवरून तयार आहे. कोणतेही संस्थात्मक तथ्य रचलेले नाही. अधिकृत NBA निर्णय नाही."),
    }


def suggested_questions(lang: str = "en") -> list[str]:
    if lang == "hi":
        return [
            "मेरा मानदंड 6 स्कोर कम क्यों है?",
            "किस विभाग को सर्वाधिक ध्यान चाहिए?",
            "मानदंड 3 के लिए कौन सा साक्ष्य गायब है?",
            "कौन से कार्य पहले पूरे करने चाहिए?",
            "यह दस्तावेज़ अधूरा क्यों माना गया है?",
            "मान्यता समय सीमा से पहले क्या सुधारें?",
            "क्या मैं 6-वर्षीय मान्यता के लिए पात्र हूँ?",
        ]
    if lang == "mr":
        return [
            "माझा निकष 6 स्कोर कमी का आहे?",
            "कोणत्या विभागाला सर्वाधिक लक्ष आवश्यक आहे?",
            "निकष 3 साठी कोणता पुरावा गहाळ आहे?",
            "कोणती कार्ये प्रथम पूर्ण करावीत?",
            "हा दस्तऐवज अपूर्ण का मानला गेला?",
            "मान्यता मुदतीपूर्वी काय सुधारावे?",
            "मी 6-वर्षीय मान्यतेसाठी पात्र आहे का?",
        ]
    return [
        "Why is my Criterion 6 score low?",
        "Which department needs the most attention?",
        "What evidence is missing for Criterion 3?",
        "Which tasks should be completed first?",
        "Why is this document considered incomplete?",
        "What should we improve before the accreditation deadline?",
        "Am I eligible for 6-year accreditation?",
    ]
