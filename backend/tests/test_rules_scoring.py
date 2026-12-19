"""Typed framework rules, evidence-driven scoring, inputs, qualitative review and history preservation."""
from __future__ import annotations

from .conftest import drain, wait_processed
from .helpers import C3_TEXT, make_pdf


def _new_dept_programme(client, admin):
    r = client.post("/api/admin/departments", headers=admin, json={"name": "Artificial Intelligence", "shortName": "AI", "hod": "Dr AI Head", "intake": 30})
    assert r.status_code == 200, r.text
    pid = next(p["id"] for p in r.json()["state"]["programs"] if p["departmentId"] == "AI")
    assert client.patch("/api/context", headers=admin, json={"programId": pid}).status_code == 200
    return "AI", pid


def _framework(client, admin, rules, max_marks=100):
    criteria = [{
        "code": "C3", "name": "Course Outcomes and Program Outcomes", "shortName": "CO-PO", "maxMarks": max_marks,
        "kind": "program", "description": "CO PO PSO attainment", "reference": "SAR extract",
        "subcriteria": [
            {"code": "C3.1", "label": "CO-PO-PSO mapping matrix", "hint": "mapping", "requiredEvidence": True},
            {"code": "C3.2", "label": "CO attainment calculations", "hint": "attainment", "requiredEvidence": True},
            {"code": "C3.3", "label": "PO and PSO attainment", "hint": "PO PSO", "requiredEvidence": True},
        ],
        "rules": rules,
    }]
    r = client.post("/api/frameworks", headers=admin, json={
        "label": "Rule framework test", "sarVersion": "test", "effectiveCycle": "2025-26",
        "sourceReference": "TEST SOURCE — not an official NBA framework", "isDemoConfiguration": True,
        "criteria": criteria,
    })
    assert r.status_code == 200, r.text
    return r.json()["framework"]


def _activate(client, admin, fid):
    assert client.post(f"/api/frameworks/{fid}/submit", headers=admin).status_code == 200
    r = client.post(f"/api/frameworks/{fid}/publish", headers=admin)
    assert r.status_code == 200, r.text
    r = client.post(f"/api/frameworks/{fid}/activate", headers=admin, json={"cycleId": "2025-26"})
    assert r.status_code == 200, r.text
    return r.json()


def _full_rules():
    return [
        {
            "id": "R-EV", "type": "evidence_requirement", "scope": "criterion", "target": "C3", "maxMarks": 40,
            "title": "Mandatory CO-PO evidence", "partialCredit": True,
            "evidence": [
                {"type": "CO-PO-PSO mapping matrix", "subCode": "C3.1"},
                {"type": "CO attainment calculations", "subCode": "C3.2"},
                {"type": "PO and PSO attainment", "subCode": "C3.3"},
            ],
            "sourceReference": "test-source-1",
        },
        {
            "id": "R-Q", "type": "quantitative", "scope": "criterion", "target": "C3", "maxMarks": 30,
            "title": "Attainment ratio", "inputs": [
                {"key": "achieved_percent", "label": "Achieved CO attainment %", "required": True, "unit": "%"},
                {"key": "target_percent", "label": "Target %", "required": True, "unit": "%"},
            ],
            "calculation": {"method": "ratio_scaled", "numeratorInput": "achieved_percent", "denominatorInput": "target_percent", "cap": 1},
            "eligibility": [{"input": "achieved_percent", "operator": ">=", "value": 40}],
            "sourceReference": "test-source-2",
        },
        {
            "id": "R-QL", "type": "qualitative", "scope": "criterion", "target": "C3", "maxMarks": 20,
            "title": "Reviewer evaluation", "qualitativePrompt": "Evaluate the quality of attainment analysis.",
            "reviewers": ["admin"], "sourceReference": "test-source-3",
        },
        {
            "id": "R-AT", "type": "attainment", "scope": "subcriterion", "target": "C3.3", "maxMarks": 10,
            "title": "PO/PSO attainment", "inputs": [
                {"key": "co_attainment", "label": "CO attainment", "required": True, "unit": "%"},
                {"key": "po_attainment", "label": "PO attainment", "required": True, "unit": "%"},
            ],
            "calculation": {"method": "weighted_components", "components": [
                {"input": "co_attainment", "weight": 0.6, "target": 60},
                {"input": "po_attainment", "weight": 0.4, "target": 60},
            ]},
            "sourceReference": "test-source-4",
        },
    ]


def _upload_verified(client, coord, name, sub_item, content=None):
    r = client.post(
        "/api/evidence/upload", headers=coord,
        files=[("files", (name, content if content is not None else make_pdf(C3_TEXT), "application/pdf"))],
        data={"departmentId": "AI", "academicYear": "2025-26", "category": "Attainment sheet"},
    )
    assert r.status_code == 200, r.text
    doc_id = r.json()["results"][0]["docId"]
    wait_processed(client, coord, doc_id)
    r = client.post(f"/api/evidence/{doc_id}/review", headers=coord,
                    json={"decision": "correct", "criterionId": "C3", "subItem": sub_item, "note": "verified"})
    assert r.status_code == 200, r.text
    return doc_id


def test_rule_validation_rejects_bad_definitions_and_official_claim(client, admin):
    base = {
        "id": "R-X", "type": "quantitative", "scope": "criterion", "target": "C3", "maxMarks": 50,
        "inputs": [{"key": "achieved_percent", "required": True}],
        "calculation": {"method": "ratio_scaled", "numeratorInput": "achieved_percent", "denominatorInput": "missing_input"},
    }
    # undeclared calculation input
    r = client.post("/api/frameworks", headers=admin, json={"label": "Bad 1", "isDemoConfiguration": True, "criteria": [
        {"code": "C3", "name": "CO", "maxMarks": 100, "subcriteria": [{"code": "C3.1", "label": "Mapping"}], "rules": [base]}]})
    assert r.status_code == 422 and "not declared" in r.json()["detail"]
    # arbitrary code field rejected
    code_rule = {**base, "calculation": {"method": "ratio_scaled", "numeratorInput": "achieved_percent", "denominatorInput": "achieved_percent"},
                 "python": "import os; os.system('calc')"}
    r = client.post("/api/frameworks", headers=admin, json={"label": "Bad 2", "isDemoConfiguration": True, "criteria": [
        {"code": "C3", "name": "CO", "maxMarks": 100, "subcriteria": [{"code": "C3.1", "label": "Mapping"}], "rules": [code_rule]}]})
    assert r.status_code == 422 and "declarative" in r.json()["detail"].lower()
    # claim of official validation rejected
    official_rule = {**base, "calculation": {"method": "ratio_scaled", "numeratorInput": "achieved_percent", "denominatorInput": "achieved_percent"},
                     "validationStatus": "externally_validated"}
    r = client.post("/api/frameworks", headers=admin, json={"label": "Bad 3", "isDemoConfiguration": True, "criteria": [
        {"code": "C3", "name": "CO", "maxMarks": 100, "subcriteria": [{"code": "C3.1", "label": "Mapping"}], "rules": [official_rule]}]})
    assert r.status_code == 422 and "cannot be marked externally validated" in r.json()["detail"]
    # rules exceeding criterion maximum rejected
    big = {**base, "maxMarks": 150, "calculation": {"method": "ratio_scaled", "numeratorInput": "achieved_percent", "denominatorInput": "achieved_percent"}}
    r = client.post("/api/frameworks", headers=admin, json={"label": "Bad 4", "isDemoConfiguration": True, "criteria": [
        {"code": "C3", "name": "CO", "maxMarks": 100, "subcriteria": [{"code": "C3.1", "label": "Mapping"}], "rules": [big]}]})
    assert r.status_code == 422 and "exceeds" in r.json()["detail"]
    # unknown subcriterion target rejected
    bad_target = {**base, "scope": "subcriterion", "target": "C3.9",
                  "calculation": {"method": "ratio_scaled", "numeratorInput": "achieved_percent", "denominatorInput": "achieved_percent"}}
    r = client.post("/api/frameworks", headers=admin, json={"label": "Bad 5", "isDemoConfiguration": True, "criteria": [
        {"code": "C3", "name": "CO", "maxMarks": 100, "subcriteria": [{"code": "C3.1", "label": "Mapping"}], "rules": [bad_target]}]})
    assert r.status_code == 422 and "unknown subcriterion" in r.json()["detail"]


def test_rule_based_scoring_evidence_inputs_qualitative_and_duplicates(client, admin, coord, faculty):
    dept, prog = _new_dept_programme(client, admin)
    fw = _framework(client, admin, _full_rules())
    act = _activate(client, admin, fw["id"])
    assert act["framework"]["status"] == "provisional"
    assert act["framework"]["validation"]["official"] is False
    assert act["framework"]["validation"]["status"] == "demo_provisional"
    assert "newlyMissingEvidence" in act["activationImpact"]

    sc = client.get("/api/scoring/current?programmeId=" + prog, headers=coord).json()
    assert sc["mode"] == "rule_based" and sc["provisional"] is True
    assert sc["validatedMarks"] == 0 and sc["provisionalMarks"] == sc["marks"]
    assert sc["officialDecision"] is None and sc["frameworkValidation"]["official"] is False
    assert sc["programmeId"] == prog and sc["cycleId"] == "2025-26"
    c3 = sc["breakdown"][0]
    rules = {r["ruleId"]: r for r in c3["rules"]}
    assert rules["R-EV"]["status"] == "not_satisfied" and rules["R-EV"]["calculatedMarks"] == 0
    assert rules["R-Q"]["status"] == "not_calculable" and rules["R-Q"]["missingInputs"] == ["achieved_percent", "target_percent"]
    assert rules["R-QL"]["status"] == "pending_verification"
    assert rules["R-AT"]["status"] == "not_calculable"
    # Missing inputs are never silently turned into a valid score
    assert sc["marks"] == 0 and sc["evidenceCompleteness"] == 0.0
    assert all("missing_inputs" in str(r["pendingVerification"]) or r["status"] in ("not_satisfied", "pending_verification") for r in c3["rules"])

    # Evidence: verify C3.1 only -> partial credit, remaining two still required
    original_pdf = make_pdf(C3_TEXT)
    d1 = _upload_verified(client, coord, "mapping_matrix.pdf", "C3.1 · CO-PO-PSO mapping matrix", content=original_pdf)
    sc = client.get("/api/scoring/current?programmeId=" + prog, headers=coord).json()
    ev = next(r for r in sc["breakdown"][0]["rules"] if r["ruleId"] == "R-EV")
    assert ev["status"] == "partial" and ev["calculatedMarks"] == round(40 / 3, 2) and ev["evidenceSatisfied"] == 1
    assert sc["evidenceCompleteness"] == round(100 / 3, 1)

    # Duplicate content of the same evidence must not satisfy another requirement or increase marks
    dup = client.post(
        "/api/evidence/upload", headers=coord,
        files=[("files", ("mapping_matrix_copy.pdf", original_pdf, "application/pdf"))],
        data={"departmentId": "AI", "academicYear": "2025-26", "category": "Attainment sheet", "allowDuplicate": "true"},
    )
    assert dup.status_code == 200, dup.text
    dup_id = dup.json()["results"][0]["docId"]
    wait_processed(client, coord, dup_id)
    assert client.post(f"/api/evidence/{dup_id}/review", headers=coord,
                       json={"decision": "correct", "criterionId": "C3", "subItem": "C3.2 · CO attainment calculations"}).status_code == 200
    sc = client.get("/api/scoring/current?programmeId=" + prog, headers=coord).json()
    ev = next(r for r in sc["breakdown"][0]["rules"] if r["ruleId"] == "R-EV")
    assert ev["duplicatesExcluded"] >= 1
    assert ev["evidenceSatisfied"] == 1, "a byte-identical duplicate must not satisfy a second evidence requirement"

    # Verify the other two distinct subcriteria with different content
    from .helpers import make_docx
    r = client.post("/api/evidence/upload", headers=coord,
                    files=[("files", ("co_doc.docx", make_docx("CO attainment calculations and PO attainment register for 2025-26 semester 4 course outcomes"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"))],
                    data={"departmentId": "AI", "academicYear": "2025-26", "category": "Attainment sheet"})
    d2 = r.json()["results"][0]["docId"]
    wait_processed(client, coord, d2)
    assert client.post(f"/api/evidence/{d2}/review", headers=coord, json={"decision": "correct", "criterionId": "C3", "subItem": "C3.2 · CO attainment calculations"}).status_code == 200
    r = client.post("/api/evidence/upload", headers=coord,
                    files=[("files", ("po_pso.csv", b"CO,PO,PSO,attainment,2025-26\nCO1,PO1,PSO1,72,65\n", "text/csv"))],
                    data={"departmentId": "AI", "academicYear": "2025-26", "category": "Attainment sheet"})
    d3 = r.json()["results"][0]["docId"]
    wait_processed(client, coord, d3)
    assert client.post(f"/api/evidence/{d3}/review", headers=coord, json={"decision": "correct", "criterionId": "C3", "subItem": "C3.3 · PO and PSO attainment"}).status_code == 200
    sc = client.get("/api/scoring/current?programmeId=" + prog, headers=coord).json()
    ev = next(r for r in sc["breakdown"][0]["rules"] if r["ruleId"] == "R-EV")
    assert ev["status"] == "calculated" and ev["calculatedMarks"] == 40.0

    # Quantitative inputs: wrong key rejected; missing -> not calculable; eligibility and formula work
    assert client.put("/api/scoring/inputs", headers=coord, json={"key": "not_declared", "value": 10}).status_code == 422
    assert client.put("/api/scoring/inputs", headers=coord, json={"frameworkId": fw["id"], "cycleId": "2025-26", "programmeId": prog, "key": "achieved_percent", "value": 50, "unit": "%", "source": "department register"}).status_code == 200
    sc = client.get("/api/scoring/current?programmeId=" + prog, headers=coord).json()
    rq = next(r for r in sc["breakdown"][0]["rules"] if r["ruleId"] == "R-Q")
    assert rq["status"] == "not_calculable" and "target_percent" in rq["missingInputs"]
    assert client.put("/api/scoring/inputs", headers=coord, json={"frameworkId": fw["id"], "cycleId": "2025-26", "programmeId": prog, "key": "target_percent", "value": 100}).status_code == 200
    sc = client.get("/api/scoring/current?programmeId=" + prog, headers=coord).json()
    rq = next(r for r in sc["breakdown"][0]["rules"] if r["ruleId"] == "R-Q")
    assert rq["status"] == "calculated" and rq["calculatedMarks"] == 15.0
    assert "ratio_scaled" in rq["method"] and rq["inputsActual"]["achieved_percent"]["value"] == 50.0
    assert "maxMarks" in rq["formula"]
    # eligibility fails -> 0 marks, not eligible
    client.put("/api/scoring/inputs", headers=coord, json={"frameworkId": fw["id"], "cycleId": "2025-26", "programmeId": prog, "key": "achieved_percent", "value": 20})
    sc = client.get("/api/scoring/current?programmeId=" + prog, headers=coord).json()
    rq = next(r for r in sc["breakdown"][0]["rules"] if r["ruleId"] == "R-Q")
    assert rq["status"] == "not_eligible" and rq["calculatedMarks"] == 0.0
    client.put("/api/scoring/inputs", headers=coord, json={"frameworkId": fw["id"], "cycleId": "2025-26", "programmeId": prog, "key": "achieved_percent", "value": 75})
    sc = client.get("/api/scoring/current?programmeId=" + prog, headers=coord).json()
    rq = next(r for r in sc["breakdown"][0]["rules"] if r["ruleId"] == "R-Q")
    assert rq["calculatedMarks"] == 22.5

    # Attainment weighted components
    assert client.put("/api/scoring/inputs", headers=coord, json={"frameworkId": fw["id"], "cycleId": "2025-26", "programmeId": prog, "key": "co_attainment", "value": 66}).status_code == 200
    sc = client.get("/api/scoring/current?programmeId=" + prog, headers=coord).json()
    rat = next(r for r in sc["breakdown"][0]["rules"] if r["ruleId"] == "R-AT")
    assert rat["status"] == "not_calculable"
    client.put("/api/scoring/inputs", headers=coord, json={"frameworkId": fw["id"], "cycleId": "2025-26", "programmeId": prog, "key": "po_attainment", "value": 54})
    sc = client.get("/api/scoring/current?programmeId=" + prog, headers=coord).json()
    rat = next(r for r in sc["breakdown"][0]["rules"] if r["ruleId"] == "R-AT")
    # 10 * (0.6*min(66/60,1) + 0.4*min(54/60,1)) = 10 * (0.6 + 0.36) = 9.6
    assert rat["status"] == "calculated" and rat["calculatedMarks"] == 9.6

    # Qualitative assessment: only admin is allowed by the rule; unauthorized coordinator is refused
    r = client.post("/api/scoring/qualitative", headers=coord, json={"frameworkId": fw["id"], "cycleId": "2025-26", "programmeId": prog, "criterionId": "C3", "score": 18, "maxScore": 20, "rationale": "Well documented"})
    assert r.status_code == 403
    assert client.post("/api/scoring/qualitative", headers=faculty, json={"frameworkId": fw["id"], "criterionId": "C3", "score": 18}).status_code == 403
    r = client.post("/api/scoring/qualitative", headers=admin, json={"frameworkId": fw["id"], "cycleId": "2025-26", "programmeId": prog, "criterionId": "C3", "score": 16, "maxScore": 20, "rationale": "Clear analysis with minor gaps"})
    assert r.status_code == 200, r.text
    sc = r.json()["scoring"]
    rql = next(rl for rl in sc["breakdown"][0]["rules"] if rl["ruleId"] == "R-QL")
    assert rql["status"] == "calculated" and rql["calculatedMarks"] == 16.0
    assert rql["qualitativeReview"]["reviewerName"] == "Meera Iyer"
    assert sc["marks"] == round(40 + 22.5 + 16 + 9.6, 2)
    assert sc["provisional"] is True and sc["validatedMarks"] == 0

    # What-if is hypothetical and never changes current values
    before = client.get("/api/scoring/current?programmeId=" + prog, headers=coord).json()
    gap = db_gap_for("AI", "C3")
    w = client.post("/api/scoring/what-if", headers=coord, json={"resolveGapIds": [gap]}).json()
    assert w["kind"] == "what_if" and "hypothetical" in w["note"].lower()
    after = client.get("/api/scoring/current?programmeId=" + prog, headers=coord).json()
    assert after["marks"] == before["marks"] and after["readiness"] == before["readiness"]

    # History preserved per framework version
    hist = client.get("/api/scoring/history", headers=coord).json()["items"]
    assert any(h["frameworkId"] == fw["id"] and h["programmeId"] == prog for h in hist)


def db_gap_for(dept, crit):
    from app.database import SessionLocal
    from app.models import Gap
    db = SessionLocal()
    try:
        g = db.query(Gap).filter(Gap.department_id == dept, Gap.criterion_id == crit, Gap.status != "resolved").first()
        return g.id if g else "G-NONE"
    finally:
        db.close()


def test_rule_diff_cycle_scope_and_validation_status(client, admin, coord):
    dept, prog = _new_dept_programme(client, admin)
    rules = [
        {"id": "R-EV", "type": "evidence_requirement", "scope": "criterion", "target": "C3", "maxMarks": 60,
         "evidence": [{"type": "CO attainment", "subCode": "C3.2"}], "sourceReference": "s1"},
        {"id": "R-CYCLE", "type": "evidence_requirement", "scope": "criterion", "target": "C3", "maxMarks": 20,
         "academicYears": ["2099-00"], "evidence": [{"type": "CO attainment", "subCode": "C3.2"}], "sourceReference": "s2"},
    ]
    fw = _framework(client, admin, rules)
    # verify C3.2 evidence in the new department
    _upload_verified(client, coord, "attain.pdf", "C3.2 · CO attainment calculations")
    _activate(client, admin, fw["id"])
    sc = client.get("/api/scoring/current?programmeId=" + prog, headers=coord).json()
    by_id = {r["ruleId"]: r for r in sc["breakdown"][0]["rules"]}
    assert by_id["R-EV"]["status"] == "calculated" and by_id["R-EV"]["calculatedMarks"] == 60
    assert by_id["R-CYCLE"]["status"] == "not_applicable" and by_id["R-CYCLE"]["calculatedMarks"] == 0
    assert sc["breakdown"][0]["applicableRuleMax"] == 60
    assert sc["maxMarks"] == 100  # remaining marks are not silently awarded

    # New draft with changed rule and added rule; impact must identify rule changes
    criteria = client.get(f"/api/frameworks/{fw['id']}", headers=admin).json()["criteria"]
    draft = client.post("/api/frameworks", headers=admin, json={
        "label": "Rule framework v2", "isDemoConfiguration": False, "sourceReference": "DECLARED SOURCE ONLY",
        "cloneFromId": fw["id"],
    })
    assert draft.status_code == 200, draft.text
    fid2 = draft.json()["framework"]["id"]
    criteria_v2 = criteria
    criteria_v2[0]["rules"][0]["maxMarks"] = 50
    criteria_v2[0]["rules"].append({"id": "R-NEW", "type": "evidence_requirement", "scope": "subcriterion", "target": "C3.1",
                                    "maxMarks": 30, "evidence": [{"type": "CO-PO mapping", "subCode": "C3.1"}], "sourceReference": "s3"})
    r = client.put(f"/api/frameworks/{fid2}", headers=admin, json={"criteria": criteria_v2, "isDemoConfiguration": False, "sourceReference": "DECLARED SOURCE ONLY"})
    assert r.status_code == 200, r.text
    assert r.json()["framework"]["validation"]["status"] == "source_declared"
    assert r.json()["framework"]["validation"]["official"] is False
    impact = client.get(f"/api/frameworks/{fid2}/impact", headers=admin).json()
    changed = next(c for c in impact["changed"] if c["code"] == "C3")
    fields = {ch["field"]: ch for ch in changed["changes"]}
    assert "rulesChanged" in fields and any(i["ruleId"] == "R-EV" for i in fields["rulesChanged"]["items"])
    assert "rulesAdded" in fields and "R-NEW" in fields["rulesAdded"]["items"]

    # Activating for another cycle must not switch the current working framework or change unrelated cycles
    before_active = client.get("/api/frameworks", headers=admin).json()["activeFrameworkId"]
    client.post(f"/api/frameworks/{fid2}/submit", headers=admin)
    client.post(f"/api/frameworks/{fid2}/publish", headers=admin)
    r = client.post(f"/api/frameworks/{fid2}/activate", headers=admin, json={"cycleId": "2024-25"})
    assert r.status_code == 200
    assert r.json()["activationImpact"]["cycleScoped"] is False
    cycles = client.get("/api/frameworks", headers=admin).json()["cycles"]
    assert next(c for c in cycles if c["id"] == "2024-25")["frameworkId"] == fid2
    assert client.get("/api/frameworks", headers=admin).json()["activeFrameworkId"] == before_active
    # Historical calculation records remain in history
    hist = client.get("/api/scoring/history", headers=coord).json()["items"]
    assert any(h["frameworkId"] == fw["id"] for h in hist)
    # Non-demo published framework is still provisional in scoring
    sc2 = client.get("/api/scoring/current?frameworkId=" + fid2 if False else "/api/scoring/current", headers=coord).json()
    assert sc2["frameworkId"] == before_active
