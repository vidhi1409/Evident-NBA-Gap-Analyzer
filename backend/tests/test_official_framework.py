"""Official NBA Diploma Engineering SAR (January 2026) framework: source data, rules and manual calculations."""
from __future__ import annotations


def test_official_nba_2026_framework_seeded_with_verified_marks_and_rules(client, admin):
    listing = client.get("/api/frameworks", headers=admin).json()
    summary = next(f for f in listing["items"] if f["id"] == "fw-nba-2026")
    assert summary["status"] == "approved"
    assert summary["isDemoConfiguration"] is False
    assert summary["totalMarks"] == 1000
    assert summary["validation"]["status"] == "official_source_verified"
    assert summary["validation"]["official"] is True
    assert summary["validation"]["officialDecision"] is None
    assert "new-sar-diploma-eng-26-9-2025.pdf" in summary["sourceReference"]

    detail = client.get("/api/frameworks/fw-nba-2026", headers=admin).json()
    assert detail["criteriaCount"] == 9
    assert detail["subcriteriaCount"] == 76
    assert detail["rulesCount"] == 76
    criteria = {c["code"]: c for c in detail["criteria"]}
    expected = {"C1": 50, "C2": 200, "C3": 150, "C4": 150, "C5": 100, "C6": 100, "C7": 75, "C8": 75, "C9": 100}
    assert {code: round(c["maxMarks"]) for code, c in criteria.items()} == expected
    assert sum(c["maxMarks"] for c in criteria.values()) == 1000
    for code, crit in criteria.items():
        assert round(sum(s["maxMarks"] for s in []) or sum(r["maxMarks"] for r in crit["rules"]), 2) == expected[code]
        assert len(crit["rules"]) == len(crit["subcriteria"])
        assert crit["reference"].startswith("NBA SAR Diploma Engineering (January 2026)")
    assert criteria["C8"]["kind"] == "institution" and criteria["C9"]["kind"] == "institution"
    c4_rules = {r["id"]: r for r in criteria["C4"]["rules"]}
    assert c4_rules["NBA-4_1"]["validationStatus"] == "source_declared"
    assert "proportional" in c4_rules["NBA-4_1"]["description"].lower()
    assert c4_rules["NBA-4_2"]["validationStatus"] == "externally_validated"
    assert c4_rules["NBA-4_3"]["calculation"]["method"] == "mean_ratio_product"
    c5_rules = {r["id"]: r for r in criteria["C5"]["rules"]}
    assert c5_rules["NBA-5_2"]["calculation"]["method"] == "weighted_ratio"
    assert c5_rules["NBA-5_3"]["calculation"]["method"] == "weighted_ratio"
    # Existing demonstration configuration remains active until an administrator activates the official version.
    assert listing["activeFrameworkId"] == "fw-2-4"


def test_official_calculation_methods_match_manual_examples():
    from app.services.rules import evaluate_calculation, normalise_rules

    def rule(raw, max_marks=20):
        entries = normalise_rules([raw], "C4", ["C4.1", "C4.2", "C4.3", "C4.4", "C4.5", "C4.6"], max_marks, False, allow_external=True)
        return entries[0]

    sr = rule({
        "id": "R-SR", "type": "quantitative", "scope": "subcriterion", "target": "C4.2", "maxMarks": 20,
        "inputs": [{"key": "average_sr_percent"}],
        "calculation": {"method": "linear_scale", "input": "average_sr_percent", "min": 0, "max": 100},
    })
    marks, formula, trace = evaluate_calculation(sr, {"average_sr_percent": 82.0})
    # SAR 4.2: SR Points = 2.0 × Average SR / 10 = 2.0 × 82 / 10 = 16.4
    assert marks == 16.4 and trace["ratio"] == 0.82 and "maxMarks" in formula

    api = rule({
        "id": "R-API", "type": "quantitative", "scope": "subcriterion", "target": "C4.3", "maxMarks": 20,
        "inputs": [{"key": k} for k in ("x1", "y1", "z1", "x2", "y2", "z2", "x3", "y3", "z3")],
        "calculation": {"method": "mean_ratio_product", "target": 10, "components": [
            {"factorInput": "x1", "numeratorInput": "y1", "denominatorInput": "z1"},
            {"factorInput": "x2", "numeratorInput": "y2", "denominatorInput": "z2"},
            {"factorInput": "x3", "numeratorInput": "y3", "denominatorInput": "z3"},
        ]},
    })
    api_values = {"x1": 8.0, "y1": 45, "z1": 50, "x2": 7.5, "y2": 48, "z2": 50, "x3": 8.0, "y3": 50, "z3": 50}
    # API values: 7.2, 7.2, 8.0 => average 7.4667; Academic Performance = 2.0 × 7.4667 = 14.9333 => 14.93
    marks, formula, trace = evaluate_calculation(api, api_values)
    assert marks == 14.93 and trace["meanProduct"] == 7.4667 and "mean(" in formula
    assert evaluate_calculation(api, {**api_values, "z1": 0})[0] is None

    fqi = rule({
        "id": "R-FQI", "type": "quantitative", "scope": "subcriterion", "target": "C4.6", "maxMarks": 20,
        "inputs": [{"key": k} for k in ("phd_faculty", "mtech_faculty", "btech_faculty", "required_faculty")],
        "calculation": {"method": "weighted_ratio", "factor": 4.0, "target": 20,
                        "terms": [{"input": "phd_faculty", "weight": 2}, {"input": "mtech_faculty", "weight": 3}, {"input": "btech_faculty", "weight": 5}],
                        "denominatorInput": "required_faculty"},
    })
    # SAR 5.2: 4.0 × (2×2 + 3×6 + 5×4) / 12 = 4.0 × 42 / 12 = 14.0
    marks, _, trace = evaluate_calculation(fqi, {"phd_faculty": 2, "mtech_faculty": 6, "btech_faculty": 4, "required_faculty": 12})
    assert marks == 14.0 and trace["rawPoints"] == 14.0
    # Capped at 20 marks.
    assert evaluate_calculation(fqi, {"phd_faculty": 0, "mtech_faculty": 0, "btech_faculty": 20, "required_faculty": 10})[0] == 20.0
    # Zero or missing denominator is not calculable.
    assert evaluate_calculation(fqi, {"phd_faculty": 2, "mtech_faculty": 6, "btech_faculty": 4, "required_faculty": 0})[0] is None

    retention = rule({
        "id": "R-FR", "type": "quantitative", "scope": "subcriterion", "target": "C4.6", "maxMarks": 10,
        "inputs": [{"key": k} for k in ("faculty_b", "faculty_c", "faculty_d", "faculty_e", "required_faculty")],
        "calculation": {"method": "weighted_ratio", "factor": 2.5, "target": 10,
                        "terms": [{"input": "faculty_b", "weight": 1}, {"input": "faculty_c", "weight": 2}, {"input": "faculty_d", "weight": 3}, {"input": "faculty_e", "weight": 4}],
                        "denominatorInput": "required_faculty"},
    })
    # SAR 5.3: ((2×1)+(3×2)+(4×3)+(5×4))/12 × 2.5 = 40/12×2.5 = 8.3333 => 8.33 marks (capped at 10)
    marks, _, trace = evaluate_calculation(retention, {"faculty_b": 2, "faculty_c": 3, "faculty_d": 4, "faculty_e": 5, "required_faculty": 12})
    assert marks == 8.33 and trace["rawPoints"] == 8.3333
    assert evaluate_calculation(retention, {"faculty_b": 0, "faculty_c": 0, "faculty_d": 0, "faculty_e": 12, "required_faculty": 12})[0] == 10.0

    fyi = rule({
        "id": "R-FYF", "type": "quantitative", "scope": "subcriterion", "target": "C4.6", "maxMarks": 10,
        "inputs": [{"key": k} for k in ("phd_faculty", "mtech_faculty", "btech_faculty", "required_faculty")],
        "calculation": {"method": "weighted_ratio", "factor": 3.5, "target": 10,
                        "terms": [{"input": "phd_faculty", "weight": 2}, {"input": "mtech_faculty", "weight": 3}, {"input": "btech_faculty", "weight": 5}],
                        "denominatorInput": "required_faculty"},
    })
    # SAR 8.2: 3.5 × (2×1 + 3×2 + 5×3) / 12 = 3.5 × 23 / 12 = 6.7083 => 6.71 marks
    assert evaluate_calculation(fyi, {"phd_faculty": 1, "mtech_faculty": 2, "btech_faculty": 3, "required_faculty": 12})[0] == 6.71


def test_clone_edit_official_framework_resets_rule_validation_stamp(client, admin):
    r = client.post("/api/frameworks", headers=admin, json={
        "label": "NBA SAR 2026 local draft", "cloneFromId": "fw-nba-2026", "isDemoConfiguration": False,
        "sourceReference": "NBA SAR January 2026 (local revision draft)",
    })
    assert r.status_code == 200, r.text
    draft = r.json()["framework"]
    assert draft["id"] != "fw-nba-2026" and draft["status"] == "draft"
    detail = client.get(f"/api/frameworks/{draft['id']}", headers=admin).json()
    c4 = next(c for c in detail["criteria"] if c["code"] == "C4")
    assert all(rule["validationStatus"] in ("source_declared", "demo_seed") for rule in c4["rules"])
    # Edit one rule mark and confirm the draft saves, submits and publishes as a new version.
    c4["rules"][1]["maxMarks"] = 18
    upd = client.put(f"/api/frameworks/{draft['id']}", headers=admin, json={"criteria": detail["criteria"], "notes": "Local C4.2 mark draft."})
    assert upd.status_code == 200, upd.text
    assert client.post(f"/api/frameworks/{draft['id']}/submit", headers=admin).status_code == 200
    pub = client.post(f"/api/frameworks/{draft['id']}/publish", headers=admin)
    assert pub.status_code == 200, pub.text
    # The original official framework was not modified and the demo framework remains active.
    listing = client.get("/api/frameworks", headers=admin).json()
    assert listing["activeFrameworkId"] == "fw-2-4"
    original = client.get("/api/frameworks/fw-nba-2026", headers=admin).json()
    original_c4 = next(c for c in original["criteria"] if c["code"] == "C4")
    assert original_c4["rules"][1]["maxMarks"] == 20
    assert original["validation"]["status"] == "official_source_verified"


def _new_dept_programme(client, admin):
    r = client.post("/api/admin/departments", headers=admin, json={"name": "Robotics", "shortName": "ROBO", "hod": "Dr ROBO Head", "intake": 30})
    assert r.status_code == 200, r.text
    pid = next(p["id"] for p in r.json()["state"]["programs"] if p["departmentId"] == "ROBO")
    assert client.patch("/api/context", headers=admin, json={"programId": pid}).status_code == 200
    return "ROBO", pid


def test_activate_and_score_official_framework_with_manual_inputs_and_assessment(client, admin, coord, hod):
    import io
    import json
    import zipfile

    dept, prog = _new_dept_programme(client, admin)
    act = client.post("/api/frameworks/fw-nba-2026/activate", headers=admin, json={"cycleId": "2025-26"})
    assert act.status_code == 200, act.text
    assert act.json()["framework"]["isActive"] is True

    values = {
        "average_er_percent": 75, "average_sr_percent": 80,
        "phd_faculty": 2, "mtech_faculty": 6, "btech_faculty": 4, "required_faculty": 12,
        "faculty_1_to_2_years": 2, "faculty_2_to_3_years": 3, "faculty_3_to_4_years": 4, "faculty_over_4_years": 5,
    }
    for cohort_year, mean in (("first", 8), ("second", 7), ("third", 6)):
        for index in range(1, 4):
            values.update({f"api_{cohort_year}_x{index}": mean, f"api_{cohort_year}_y{index}": 45,
                           f"api_{cohort_year}_z{index}": 50})
    for key, value in values.items():
        r = client.put("/api/scoring/inputs", headers=coord, json={
            "frameworkId": "fw-nba-2026", "cycleId": "2025-26", "programmeId": prog,
            "key": key, "value": value, "unit": "%" if key.endswith("_percent") else "", "source": "manual verification example",
        })
        assert r.status_code == 200, (key, r.text)
    q = client.post("/api/scoring/qualitative", headers=coord, json={
        "frameworkId": "fw-nba-2026", "cycleId": "2025-26", "programmeId": prog,
        "criterionId": "C4", "subCode": "C4.6", "score": 24, "maxScore": 30,
        "rationale": "Placement and higher-studies records reviewed against the SAR subcriterion.",
    })
    assert q.status_code == 200, q.text

    sc = client.get(f"/api/scoring/current?programmeId={prog}", headers=coord).json()
    assert sc["frameworkId"] == "fw-nba-2026"
    assert sc["mode"] == "rule_based"
    assert sc["officialDecision"] is None
    assert sc["frameworkValidation"]["status"] == "official_source_verified"
    assert sc["frameworkValidation"]["official"] is True
    breakdown = {c["criterionId"]: c for c in sc["breakdown"]}
    assert breakdown["C4"]["maxMarks"] == 150
    rules4 = {r["ruleId"]: r for r in breakdown["C4"]["rules"]}
    assert rules4["NBA-4_1"]["status"] == "calculated" and rules4["NBA-4_1"]["calculatedMarks"] == 18.75
    assert rules4["NBA-4_1"]["validationStatus"] == "source_declared"
    assert rules4["NBA-4_2"]["calculatedMarks"] == 16.0
    assert rules4["NBA-4_3"]["calculatedMarks"] == 14.4
    assert rules4["NBA-4_4"]["calculatedMarks"] == 12.6
    assert rules4["NBA-4_5"]["calculatedMarks"] == 10.8
    assert rules4["NBA-4_6"]["status"] == "calculated" and rules4["NBA-4_6"]["calculatedMarks"] == 24.0
    assert breakdown["C4"]["score"] == 96.55
    rules5 = {r["ruleId"]: r for r in breakdown["C5"]["rules"]}
    assert rules5["NBA-5_2"]["status"] == "calculated" and rules5["NBA-5_2"]["calculatedMarks"] == 14.0
    assert rules5["NBA-5_3"]["status"] == "calculated" and rules5["NBA-5_3"]["calculatedMarks"] == 8.33
    assert rules5["NBA-5_1"]["status"] == "pending_verification"
    assert breakdown["C5"]["score"] == 22.33
    assert sc["provisional"] is False
    assert sc["validatedMarks"] > 0
    assert sc["readiness"] < 100

    other_programme = "mech-dip"
    baseline = client.get("/api/scoring/programmes", headers=coord).json()["items"]
    totals = {item["programmeId"]: item for item in baseline}
    assert totals[prog]["maxMarks"] == 1000 and len(totals[prog]["criterionScores"]) == 9
    assert totals[prog]["marks"] == sc["marks"]
    changed = client.put("/api/scoring/inputs", headers=coord, json={
        "programmeId": prog, "key": "api_first_x1", "value": 9.5,
    })
    assert changed.status_code == 200
    final = {item["programmeId"]: item for item in client.get("/api/scoring/programmes", headers=coord).json()["items"]}
    assert final[prog]["marks"] > totals[prog]["marks"]
    assert final[other_programme]["marks"] == totals[other_programme]["marks"]
    own_programmes = client.get("/api/scoring/programmes", headers=hod).json()["items"]
    assert own_programmes and prog not in {item["programmeId"] for item in own_programmes}
    own_score = client.get(f"/api/scoring/current?programmeId={own_programmes[0]['programmeId']}", headers=hod)
    assert own_score.status_code == 200 and own_score.json()["maxMarks"] == 1000
    assert client.get(f"/api/scoring/current?programmeId={prog}", headers=hod).status_code == 403
    exported = client.post("/api/reports/audit-pack", headers=coord, json={
        "programmeId": prog, "departmentId": dept, "includeEvidence": False,
    })
    assert exported.status_code == 200
    with zipfile.ZipFile(io.BytesIO(exported.content)) as pack:
        report = json.loads(pack.read("readiness_report.json"))
        assert report["maxMarks"] == 1000 and report["marks"] == final[prog]["marks"]
        assert len(report["explanation"]["criteria"]) == 9
