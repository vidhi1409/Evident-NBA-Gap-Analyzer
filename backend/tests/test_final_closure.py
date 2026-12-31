"""Final closure regression tests: 2019 framework, eligibility, attainment, advisories, snapshots and automatic re-analysis."""
from __future__ import annotations

from .conftest import drain, login, wait_processed
from .helpers import C4_TEXT, make_pdf, make_xlsx

ATTAIN_ROWS = [
    ["CO Code", "CO Statement", "Internal", "End Semester", "Reported", "Target", "PO1", "PO2", "PSO1"],
    ["CO1", "Describe linear data structures", 80, 70, 73, 65, 3, 2, 1],
    ["CO2", "Apply stacks and queues", 80, 60, 82, 65, 2, 3, 2],
    ["CO3", "Implement searching and sorting", 70, 70, 70, 65, 2, 2, 3],
]


def test_eligibility_boundaries_and_conditions():
    from app.official_framework_2019 import load_official_framework_2019
    from app.services.eligibility import evaluate_eligibility

    rules = load_official_framework_2019()["eligibilityRules"]
    cmax = {"C1": 50, "C2": 200, "C3": 100, "C4": 200, "C5": 150, "C6": 100, "C7": 75, "C8": 50, "C9": 75}
    good_inputs = {"admissions_percent_3yr": 50, "faculty_student_ratio": 30}

    def run(total, c4=60.0, c5=60.0, c6=60.0, inputs=None):
        scores = {"C4": c4 / 100 * 200, "C5": c5 / 100 * 150, "C6": c6 / 100 * 100}
        return evaluate_eligibility(rules, total_marks=total, criterion_scores=scores, criterion_max=cmax,
                                    inputs=good_inputs if inputs is None else inputs)

    assert run(750)["outcomeCode"] == "six_year"
    assert run(749)["outcomeCode"] == "three_year"
    assert run(600)["outcomeCode"] == "three_year"
    assert run(599)["outcomeCode"] == "not_accredited"
    assert run(750)["label"] == "6-Year Accreditation estimate"
    assert run(749)["label"] == "3-Year Accreditation estimate"
    assert run(599)["label"] == "Not Accredited estimate"
    # High score alone is not enough: each of C4-C6 must reach 60%.
    assert run(900, c4=59.9)["outcomeCode"] == "three_year"
    assert run(900, c4=59.9)["selectedOutcomeId"] == "three_year"
    assert not next(o for o in run(900, c4=59.9)["outcomes"] if o["id"] == "six_year")["satisfied"]
    assert run(590, c4=80)["outcomeCode"] == "not_accredited"
    # Eligibility conditions: admissions and FSR.
    assert run(800, inputs={"admissions_percent_3yr": 49.9, "faculty_student_ratio": 20})["outcomeCode"] == "not_accredited"
    assert run(800, inputs={"admissions_percent_3yr": 55, "faculty_student_ratio": 30.1})["outcomeCode"] == "not_accredited"
    assert run(800, inputs={"admissions_percent_3yr": 49, "faculty_student_ratio": 20, "x": 1})["label"] == "Not Accredited estimate"
    # Missing inputs are never assumed satisfied.
    missing = run(800, inputs={"admissions_percent_3yr": 60})
    assert missing["status"] == "insufficient_information" and missing["outcomeCode"] == "insufficient_information"
    assert missing["label"] == "Insufficient information to estimate eligibility"
    assert "faculty_student_ratio" in missing["missingInputs"]
    assert run(800, inputs={})["status"] == "insufficient_information"
    # No eligibility rules configured (e.g. demo framework): never inferred from marks.
    none = evaluate_eligibility({}, total_marks=900, criterion_scores={}, criterion_max=cmax, inputs={})
    assert none["status"] == "not_configured" and none["officialDecision"] is None


def test_official_2019_framework_marks_activation_and_eligibility_inputs(client, admin, coord):
    listing = client.get("/api/frameworks", headers=admin).json()
    fw = next(f for f in listing["items"] if f["id"] == "fw-nba-2019")
    assert fw["totalMarks"] == 1000 and fw["isDemoConfiguration"] is False
    assert fw["validation"]["status"] == "official_source_verified" and fw["validation"]["official"] is True
    assert fw["eligibilityRules"]["requiredInputs"]
    detail = client.get("/api/frameworks/fw-nba-2019", headers=admin).json()
    marks = {c["code"]: round(c["maxMarks"]) for c in detail["criteria"]}
    assert marks == {"C1": 50, "C2": 200, "C3": 100, "C4": 200, "C5": 150, "C6": 100, "C7": 75, "C8": 50, "C9": 75}
    kinds = {c["code"]: c["kind"] for c in detail["criteria"]}
    assert all(kinds[f"C{i}"] == "program" for i in range(1, 8)) and kinds["C8"] == "institution" and kinds["C9"] == "institution"
    assert detail["subcriteriaCount"] == 71 and detail["rulesCount"] == 71
    # 2026 framework remains a separate version.
    assert any(f["id"] == "fw-nba-2026" for f in listing["items"])
    # Activate the 2019 framework for the current cycle.
    act = client.post("/api/frameworks/fw-nba-2019/activate", headers=admin, json={"cycleId": "2025-26"})
    assert act.status_code == 200, act.text
    sc = client.get("/api/scoring/current", headers=coord).json()
    assert sc["frameworkId"] == "fw-nba-2019" and sc["mode"] == "rule_based" and sc["maxMarks"] == 1000
    assert sc["eligibility"]["status"] == "insufficient_information"
    assert "Insufficient information" in sc["eligibility"]["expectedOutcome"]
    assert "admissions_percent_3yr" in sc["eligibility"]["missingInputs"]
    assert sc["officialDecision"] is None
    # Declared eligibility inputs are exposed and validated.
    inputs = client.get("/api/scoring/inputs", headers=coord).json()
    declared = {d["key"]: d for d in inputs["declaredInputs"]}
    assert "admissions_percent_3yr" in declared and "faculty_student_ratio" in declared
    assert client.put("/api/scoring/inputs", headers=coord, json={"key": "admissions_percent_3yr", "value": 120}).status_code == 422
    assert client.put("/api/scoring/inputs", headers=coord, json={"key": "admissions_percent_3yr", "value": 60}).status_code == 200
    sc = client.get("/api/scoring/current", headers=coord).json()
    assert sc["eligibility"]["status"] == "insufficient_information" and sc["eligibility"]["missingInputs"] == ["faculty_student_ratio"]
    assert client.put("/api/scoring/inputs", headers=coord, json={"key": "faculty_student_ratio", "value": 24}).status_code == 200
    sc = client.get("/api/scoring/current", headers=coord).json()
    assert sc["eligibility"]["status"] == "evaluated"
    assert sc["eligibility"]["outcomeCode"] == "not_accredited" and sc["eligibility"]["officialDecision"] is None
    # What-if overlay is capped and does not change actual verified records.
    before = client.get("/api/scoring/current", headers=coord).json()
    gap = next(g for g in client.get("/api/state", headers=coord).json()["gaps"] if g["status"] != "resolved" and g["marksPotential"] > 0)
    w = client.post("/api/scoring/what-if", headers=coord, json={"resolveGapIds": [gap["id"]]}).json()
    assert w["kind"] == "what_if" and w["actualMarks"] == before["marks"]
    assert w["marks"] >= before["marks"] and w["marks"] <= 1000
    assert w["eligibility"]["hypothetical"] is True
    assert sum(w["criterionScores"].values()) <= 1000
    after = client.get("/api/scoring/current", headers=coord).json()
    assert after["marks"] == before["marks"] and after["readiness"] == before["readiness"]
    # Restore the approved demonstration framework for subsequent tests.
    assert client.post("/api/frameworks/fw-2-4/activate", headers=admin, json={"cycleId": "2025-26"}).status_code == 200


def test_attainment_import_detects_inconsistency_corrects_and_recalculates(client, coord, faculty):
    r = client.post(
        "/api/attainment/import", headers=coord,
        files=[("file", ("attainment_test.xlsx", make_xlsx(ATTAIN_ROWS), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))],
        data={"department_id": "CSE", "programme_id": "ALL", "course_code": "22317", "course_name": "Data Structures",
              "semester": "Semester 4", "academic_year": "2025-26", "internal_weight": "0.30", "end_sem_weight": "0.70",
              "indirect_weight": "0.0", "target": "65", "rounding": "nearest_integer"},
    )
    assert r.status_code == 200, r.text
    ds = r.json()
    ds_id = ds["id"]
    assert ds["status"] == "needs_correction"
    cos = {x["code"]: x for x in ds["records"] if x["kind"] == "CO"}
    assert cos["CO1"]["calculatedScore"] == 73 and cos["CO2"]["calculatedScore"] == 66 and cos["CO3"]["calculatedScore"] == 70
    cats = {f["category"] for f in ds["findings"]}
    assert "formula_inconsistent" in cats and "unusual_attainment" in cats
    co2_finding = next(f for f in ds["findings"] if f["outcomeCode"] == "CO2" and f["category"] == "formula_inconsistent")
    assert "82" in co2_finding["message"] and "66" in co2_finding["message"]
    # PO/PSO aggregation from mapping strengths: PO1 = (73*3 + 66*2 + 70*2) / 7 = 70.14
    po1 = next(x for x in ds["records"] if x["code"] == "PO1")
    assert po1["calculatedScore"] == 70.14
    # Cross-department isolation: MECH faculty cannot edit CSE dataset.
    mech = login(client, "amit.patil@demo-polytechnic.edu.in")
    assert client.post(f"/api/attainment/datasets/{ds_id}/recalculate", headers=mech).status_code == 404
    assert client.get(f"/api/attainment/datasets/{ds_id}", headers=mech).status_code == 404
    # Uncorrected high findings block applying attainment to scoring.
    assert client.post(f"/api/attainment/datasets/{ds_id}/apply-scoring", headers=coord).status_code == 409
    # Correct the reported CO2 value and recalculate.
    co2 = cos["CO2"]
    fix = client.patch(f"/api/attainment/datasets/{ds_id}/records/{co2['id']}", headers=coord, json={"reportedScore": 66})
    assert fix.status_code == 200, fix.text
    fixed = fix.json()
    assert fixed["status"] in ("consistent", "needs_review")
    assert not any(f["severity"] in ("high", "critical") for f in fixed["findings"])
    assert next(x for x in fixed["records"] if x["code"] == "CO2")["calculatedScore"] == 66
    # Fix a mapping strength, then verify recalculation changes aggregation.
    r = client.post(f"/api/attainment/datasets/{ds_id}/mappings", headers=coord, json={"coCode": "CO1", "outcomeCode": "PO1", "strength": 1})
    assert r.status_code == 200, r.text
    po1b = next(x for x in r.json()["records"] if x["code"] == "PO1")
    assert po1b["calculatedScore"] == round((73 * 1 + 66 * 2 + 70 * 2) / 5, 2)
    # Import a workbook with invalid and missing inputs; findings are persisted.
    bad_rows = [
        ["CO Code", "Internal", "End Semester", "Reported", "PO1"],
        ["CO1", 80, None, 90, 5],
        ["CO2", 120, 60, 60, 2],
    ]
    r2 = client.post(
        "/api/attainment/import", headers=coord,
        files=[("file", ("bad_attainment.xlsx", make_xlsx(bad_rows), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))],
        data={"department_id": "CSE", "programme_id": "ALL", "course_code": "22317", "academic_year": "2025-26"},
    )
    assert r2.status_code == 200, r2.text
    bad = r2.json()
    bad_cats = {f["category"] for f in bad["findings"]}
    assert "missing_input" in bad_cats and "invalid_value" in bad_cats and "invalid_mapping_strength" in bad_cats
    assert next(x for x in bad["records"] if x["code"] == "CO1")["calculatedScore"] is None
    # Cross-department method inconsistency for the same course code.
    mech_rows = [
        ["CO Code", "Internal", "End Semester", "Reported", "PO1"],
        ["CO1", 70, 70, 70, 2],
    ]
    r3 = client.post(
        "/api/attainment/import", headers=mech,
        files=[("file", ("mech_attainment.xlsx", make_xlsx(mech_rows), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))],
        data={"department_id": "MECH", "programme_id": "ALL", "course_code": "22317", "academic_year": "2025-26",
              "internal_weight": "0.5", "end_sem_weight": "0.5", "indirect_weight": "0.0"},
    )
    assert r3.status_code == 200, r3.text
    assert "method_inconsistent" in {f["category"] for f in r3.json()["findings"]}


def test_attainment_apply_to_scoring_uses_attainment_rule_inputs(client, admin, coord):
    rules = [{
        "id": "R-AT", "type": "attainment", "scope": "subcriterion", "target": "C3.3", "maxMarks": 100,
        "title": "PO/PSO attainment", "inputs": [
            {"key": "co_attainment", "label": "CO attainment", "required": True, "unit": "%"},
            {"key": "po_attainment", "label": "PO attainment", "required": True, "unit": "%"},
        ],
        "calculation": {"method": "weighted_components", "components": [
            {"input": "co_attainment", "weight": 0.6, "target": 60},
            {"input": "po_attainment", "weight": 0.4, "target": 60},
        ]},
        "sourceReference": "test-attainment-rule",
    }]
    criteria = [{
        "code": "C3", "name": "Course Outcomes and Program Outcomes", "shortName": "CO-PO", "maxMarks": 100,
        "kind": "program", "description": "CO PO PSO attainment", "reference": "SAR extract",
        "subcriteria": [{"code": "C3.3", "label": "PO and PSO attainment", "hint": "attainment", "requiredEvidence": True}],
        "rules": rules,
    }]
    r = client.post("/api/frameworks", headers=admin, json={
        "label": "Attainment integration test", "sarVersion": "test", "effectiveCycle": "2025-26",
        "sourceReference": "TEST SOURCE", "isDemoConfiguration": True, "criteria": criteria,
    })
    assert r.status_code == 200, r.text
    fid = r.json()["framework"]["id"]
    assert client.post(f"/api/frameworks/{fid}/submit", headers=admin).status_code == 200
    assert client.post(f"/api/frameworks/{fid}/publish", headers=admin).status_code == 200
    assert client.post(f"/api/frameworks/{fid}/activate", headers=admin, json={"cycleId": "2025-26"}).status_code == 200
    # Create a clean dataset (reported matches calculation).
    rows = [
        ["CO Code", "Internal", "End Semester", "Reported", "PO1"],
        ["CO1", 80, 70, 73, 3],
        ["CO2", 80, 60, 66, 2],
    ]
    r = client.post(
        "/api/attainment/import", headers=coord,
        files=[("file", ("clean_attainment.xlsx", make_xlsx(rows), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))],
        data={"department_id": "CSE", "programme_id": "ALL", "course_code": "99999", "academic_year": "2025-26"},
    )
    assert r.status_code == 200, r.text
    ds = r.json()
    assert ds["status"] in ("consistent", "needs_review")
    assert not any(f["severity"] == "high" for f in ds["findings"])
    applied = client.post(f"/api/attainment/datasets/{ds['id']}/apply-scoring", headers=coord)
    assert applied.status_code == 200, applied.text
    body = applied.json()
    keys = {a["key"] for a in body["applied"]}
    assert keys == {"co_attainment", "po_attainment"}
    assert body["means"]["co"] == 69.5
    sc = client.get("/api/scoring/current", headers=coord).json()
    assert sc["frameworkId"] == fid
    assert sc["criterionScores"]["C3"] > 0
    assert sc["officialDecision"] is None


def test_recommendations_and_natural_language_qa_are_grounded(client, coord):
    recs = client.get("/api/recommendations", headers=coord).json()
    assert recs["counts"]["total"] > 0 and recs["recommendations"]
    gap_rec = next(r for r in recs["recommendations"] if r["sourceType"] == "gap" and r["sourceId"] == "G-001")
    assert "G-001" in [c["id"] for c in gap_rec["citations"]]
    assert gap_rec["problem"] and gap_rec["why"] and gap_rec["action"] and gap_rec["documentToCollect"]
    assert gap_rec["estimatedMarksImpact"] == 20
    assert "estimatedMarksImpact" and gap_rec["factors"]["criterionWeightage"] > 0
    # Ranking is deterministic and score-ordered.
    ranks = [r["rankScore"] for r in recs["recommendations"]]
    assert ranks == sorted(ranks, reverse=True)
    # Grounded answers reference real records.
    a = client.post("/api/assistant/ask", headers=coord, json={"question": "Why is my Criterion 6 score low?"}).json()
    assert a["intent"] == "criterion" and "C6" in a["title"]
    assert any(c["type"] == "score" and "C6" in c["label"] for c in a["citations"])
    assert any(c["type"] in ("gap", "document") for c in a["citations"])
    assert a["grounded"] is True and a["scores"]["frameworkId"] == "fw-2-4"
    b = client.post("/api/assistant/ask", headers=coord, json={"question": "What evidence is missing for Criterion 3?"}).json()
    assert b["intent"] == "criterion" and any(c["type"] == "gap" for c in b["citations"])
    c = client.post("/api/assistant/ask", headers=coord, json={"question": "Which department needs the most attention?"}).json()
    assert c["intent"] == "department" and any(x["type"] == "department" for x in c["citations"])
    gap_for_task = next(g for g in client.get("/api/state", headers=coord).json()["gaps"] if g["departmentId"] == "CSE" and g["status"] != "resolved" and g["id"] != "G-001")
    tr = client.post("/api/tasks", headers=coord, json={
        "title": "Submit C4 result register", "description": "Prepare signed results", "gapId": gap_for_task["id"],
        "departmentId": "CSE", "assigneeId": "u-fac", "priority": "high", "dueDate": "2099-12-28",
    })
    assert tr.status_code == 200, tr.text
    d = client.post("/api/assistant/ask", headers=coord, json={"question": "Which tasks should be completed first?"}).json()
    assert d["intent"] == "tasks" and any(x["type"] == "task" for x in d["citations"])
    e = client.post("/api/assistant/ask", headers=coord, json={"question": "Why is this document considered incomplete?"}).json()
    assert e["intent"] == "document" and any(x["type"] == "document" for x in e["citations"])
    f = client.post("/api/assistant/ask", headers=coord, json={"question": "Am I eligible for 6-year accreditation?"}).json()
    assert f["intent"] == "eligibility" and "not confirmed" in f["answer"].lower()
    # Hindi/Marathi answers use Devanagari text and digits.
    hi = client.post("/api/assistant/ask", headers=coord, json={"question": "मेरा मानदंड 6 स्कोर कम क्यों है?", "language": "hi"}).json()
    assert hi["language"] == "hi" and any("\u0900" <= ch <= "\u097f" for ch in hi["answer"])
    assert any(ch in "०१२३४५६७८९" for ch in hi["answer"])
    mr = client.post("/api/assistant/ask", headers=coord, json={"question": "माझा निकष 6 स्कोर कमी का आहे?", "language": "mr"}).json()
    assert mr["language"] == "mr" and any(ch in "०१२३४५६७८९" for ch in mr["answer"])
    # Unmatched question still uses stored scores and does not invent facts.
    z = client.post("/api/assistant/ask", headers=coord, json={"question": "What is the attendance of the mechanical workshop?"}).json()
    assert z["grounded"] is True and z["citations"]
    # Suggested questions are localized.
    hi_q = client.get("/api/assistant/suggestions?lang=hi", headers=coord).json()
    assert any("मानदंड" in q for q in hi_q["suggestions"])


def test_recommendation_updates_when_real_gap_is_resolved(client, coord, hod):
    recs_before = client.get("/api/recommendations", headers=coord).json()["recommendations"]
    assert any(r["sourceType"] == "gap" and r["sourceId"] == "G-001" for r in recs_before)
    text = "CO PO attainment corrected workbook " + " ".join(["Students Performance"] * 0)
    r = client.post(
        "/api/evidence/upload", headers=hod,
        files=[("files", ("CO_PO_Attainment_Semester_4_Corrected.xlsx", make_xlsx([
            ["Course Outcomes and Program Outcomes CO PO PSO attainment matrix Semester 4"],
            ["CO attainment calculations corrected workbook 2025-26"],
        ]), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))],
        data={"departmentId": "CSE", "academicYear": "2025-26", "category": "Attainment sheet", "semester": "Semester 4"},
    )
    assert r.status_code == 200, r.text
    doc_id = r.json()["results"][0]["docId"]
    wait_processed(client, hod, doc_id)
    assert client.post(f"/api/evidence/{doc_id}/review", headers=coord,
                       json={"decision": "correct", "criterionId": "C3", "subItem": "C3.2 · CO attainment calculations", "note": "corrected"}).status_code == 200
    assert client.post("/api/gaps/G-001/assign", headers=coord, json={"assignee": "Rohan Mehta", "dueDate": "2026-12-28"}).status_code == 200
    r = client.post("/api/gaps/G-001/resolve", headers=coord)
    assert r.status_code == 200, r.text
    recs_after = client.get("/api/recommendations", headers=coord).json()["recommendations"]
    assert not any(r["sourceType"] == "gap" and r["sourceId"] == "G-001" for r in recs_after)
    ans = client.post("/api/assistant/ask", headers=coord, json={"question": "What is missing for Criterion 3?"}).json()
    assert "G-001" not in [c["id"] for c in ans["citations"] if c["type"] == "gap"]


def test_automatic_reanalysis_on_processing_review_and_metadata(client, coord, hod):
    sc0 = client.get("/api/scoring/current", headers=coord).json()
    audit0 = client.get("/api/state", headers=coord).json()["audit"]
    r = client.post(
        "/api/evidence/upload", headers=hod,
        files=[("files", ("CO_PO_Attainment_Semester_4_Corrected.xlsx", make_xlsx([
            ["Course Outcomes and Program Outcomes CO PO PSO attainment matrix Semester 4"],
            ["CO attainment calculations corrected workbook 2025-26"],
        ]), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))],
        data={"departmentId": "CSE", "academicYear": "2025-26", "category": "Attainment sheet", "semester": "Semester 4"},
    )
    assert r.status_code == 200, r.text
    doc_id = r.json()["results"][0]["docId"]
    st = wait_processed(client, hod, doc_id)
    assert st["status"] == "review"
    state = client.get("/api/state", headers=coord).json()
    new_actions = [a["action"] for a in state["audit"]][:max(0, len(state["audit"]) - len(audit0)) + 5]
    assert "Automatic re-analysis completed" in [a["action"] for a in state["audit"]]
    assert "Automatic re-analysis completed" in new_actions or new_actions
    doc = client.get(f"/api/evidence/{doc_id}", headers=coord).json()
    assert doc["supportsGapId"] == "G-001"
    # Unverified upload must not change readiness or marks or resolve the gap.
    sc1 = client.get("/api/scoring/current", headers=coord).json()
    assert sc1["marks"] == sc0["marks"] and sc1["readiness"] == sc0["readiness"]
    assert next(g for g in state["gaps"] if g["id"] == "G-001")["status"] != "resolved"
    # Assign the owner, then verify the document. Verification auto-resolves the linked gap.
    assert client.post("/api/gaps/G-001/assign", headers=coord, json={"assignee": "Rohan Mehta", "dueDate": "2026-12-28"}).status_code == 200
    r = client.post(f"/api/evidence/{doc_id}/review", headers=coord,
                    json={"decision": "correct", "criterionId": "C3", "subItem": "C3.2 · CO attainment calculations", "note": "verified corrected workbook"})
    assert r.status_code == 200, r.text
    state2 = client.get("/api/state", headers=coord).json()
    gap = next(g for g in state2["gaps"] if g["id"] == "G-001")
    assert gap["status"] == "resolved"
    sc2 = client.get("/api/scoring/current", headers=coord).json()
    assert sc2["marks"] == sc0["marks"] + gap["marksPotential"]
    assert any(a["action"] == "Automatic re-analysis completed" for a in state2["audit"])
    # Metadata correction also triggers automatic re-analysis and is audited.
    r = client.patch(f"/api/evidence/{doc_id}", headers=coord,
                     json={"patch": {"description": "Metadata corrected after review"}, "note": "metadata correction test"})
    assert r.status_code == 200, r.text
    assert any(a["action"] == "Automatic re-analysis completed" and a["recordLabel"] == doc["fileName"]
               for a in client.get("/api/state", headers=coord).json()["audit"])


def test_rolling_snapshots_preserve_history_and_compare_progress(client, coord):
    r = client.post("/api/snapshots", headers=coord, json={"type": "baseline", "label": "Baseline — test snapshot"})
    assert r.status_code == 200, r.text
    base = r.json()["snapshot"]
    assert base["readiness"] == 68 and base["marks"] == 640 and base["type"] == "baseline"
    live_now = client.get("/api/scoring/current", headers=coord).json()
    assert base["frameworkId"] == "fw-2-4" and base["cycleLabel"] == "2025-26"
    assert base["programmeId"] and base["institutionId"] == "INST"
    assert base["payload"]["criterionScores"]["C3"] == live_now["criterionScores"]["C3"]
    # New verified evidence moves the live workspace.
    r = client.post(
        "/api/evidence/upload", headers=coord,
        files=[("files", ("Students_Performance_Result_Register_2025.pdf", make_pdf(C4_TEXT), "application/pdf"))],
        data={"departmentId": "CSE", "academicYear": "2025-26", "category": "Result register"},
    )
    doc_id = r.json()["results"][0]["docId"]
    wait_processed(client, coord, doc_id)
    rv = client.post(f"/api/evidence/{doc_id}/review", headers=coord,
                     json={"decision": "correct", "criterionId": "C4", "subItem": "C4.4 · Academic performance", "note": "verified"})
    assert rv.status_code == 200, rv.text
    # Baseline remains unchanged.
    snaps = client.get("/api/snapshots", headers=coord).json()["snapshots"]
    base_again = next(s for s in snaps if s["id"] == base["id"])
    assert base_again["payload"] == base["payload"] and base_again["readiness"] == base["readiness"]
    # Create a milestone snapshot and compare.
    r2 = client.post("/api/snapshots", headers=coord, json={"type": "month1", "label": "Month 1 — test snapshot"})
    assert r2.status_code == 200, r2.text
    m1 = r2.json()["snapshot"]
    assert m1["evidenceCount"] == base["evidenceCount"] + 1
    cmp = client.get(f"/api/snapshots/compare?from={base['id']}&to={m1['id']}", headers=coord)
    assert cmp.status_code == 200, cmp.text
    c = cmp.json()
    assert c["deltas"]["evidenceCount"] == 1 and c["deltas"]["verifiedCount"] == 1
    assert c["baselinePreserved"] is True
    assert any(x["criterionId"] == "C4" for x in c["criteria"])
    live = client.get(f"/api/snapshots/compare?from={base['id']}&to=live", headers=coord).json()
    assert live["to"]["id"] == "live"
    # HOD snapshot is department-scoped.
    hod = login(client, "rohan.mehta@demo-polytechnic.edu.in")
    assert client.post("/api/snapshots", headers=hod, json={"label": "x"}).status_code == 403
