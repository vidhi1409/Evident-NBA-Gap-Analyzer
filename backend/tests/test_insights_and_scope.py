"""Regression tests for UVPs, department-scoped snapshots and audit-pack permissions."""
from __future__ import annotations

import io
import json
import zipfile

from .conftest import wait_processed
from .helpers import C4_TEXT, make_pdf


def test_score_explanation_traceability_and_warnings(client, coord, hod, faculty):
    ex = client.get("/api/scoring/explain", headers=coord)
    assert ex.status_code == 200, ex.text
    body = ex.json()
    assert body["officialDecision"] is None and len(body["criteria"]) == 9
    c4 = next(c for c in body["criteria"] if c["criterionId"] == "C4")
    assert c4["maxMarks"] == 200 and 0 <= c4["estimatedMarks"] <= 200
    assert c4["rule"] and c4["explanation"] and c4["remainingPotentialNote"]
    assert c4["verificationLimitations"] and c4["remainingPotentialNote"]
    assert c4["qualityLimitations"] is not None and c4["calculation"] is not None
    one = client.get("/api/scoring/explain?criterionId=C4", headers=coord).json()
    assert len(one["criteria"]) == 1 and one["criteria"][0]["criterionId"] == "C4"
    assert client.get("/api/scoring/explain?criterionId=C99", headers=coord).status_code == 404

    tr = client.get("/api/scoring/traceability?criterionId=C3", headers=coord)
    assert tr.status_code == 200, tr.text
    tbody = tr.json()
    chain = tbody["criteria"][0]
    assert chain["criterionId"] == "C3" and chain["rules"]
    rule = chain["rules"][0]
    assert "scoreContribution" in rule and "requirements" in rule
    # Faculty cannot access the coordinator/HOD traceability endpoint.
    assert client.get("/api/scoring/traceability?criterionId=C3", headers=faculty).status_code == 403

    ew = client.get("/api/early-warnings", headers=coord)
    assert ew.status_code == 200, ew.text
    w = ew.json()
    assert "warnings" in w and "counts" in w
    # Warnings are deduped and each has an explanation/action.
    ids = [x["id"] for x in w["warnings"]]
    assert len(ids) == len(set(ids))
    assert all(x["triggeredBy"] and x["whyItMatters"] and x["recommendedAction"] for x in w["warnings"])
    # HOD warnings are department-scoped.
    hw = client.get("/api/early-warnings", headers=hod).json()
    assert hw["scope"] == "department"
    assert all(x["departmentId"] in (None, "CSE") for x in hw["warnings"])


def test_reliability_profile_keeps_measures_separate_and_enforces_department(client, coord, hod):
    doc = client.get("/api/evidence/d-cse-attain-4", headers=coord)
    assert doc.status_code == 200
    rel = client.get("/api/evidence/d-cse-attain-4/reliability", headers=hod)
    assert rel.status_code == 200, rel.text
    r = rel.json()
    assert r["composite"] is None and "must not be merged" in r["compositeNote"].lower()
    comp = r["components"]
    assert comp["readability"]["qualityIssues"] is not None
    assert comp["criterionRelevance"]["confidenceKind"]
    assert comp["humanVerification"]["status"] in ("verified", "review")
    # A HOD from another department cannot read this CSE record.
    other_hod = client.get("/api/evidence/d-cse-attain-4/reliability", headers=client_headers_faculty_or_none(client))
    assert other_hod.status_code in (403, 404)


def client_headers_faculty_or_none(client):
    from .conftest import login
    # E&TC HOD is a different department from CSE.
    return login(client, "amit.patil@demo-polytechnic.edu.in")


def test_department_snapshot_uses_department_score_scope(client, coord):
    r = client.post("/api/snapshots", headers=coord, json={"type": "baseline", "label": "CSE scoped baseline", "departmentId": "CSE"})
    assert r.status_code == 200, r.text
    snap = r.json()["snapshot"]
    payload = snap["payload"]
    assert snap["departmentId"] == "CSE"
    assert payload["scope"] == "department" and payload["departmentIdForScore"] == "CSE"
    assert payload["maxMarks"] == 875 and payload["maxMarks"] != 1000
    assert payload["excludedCriteria"] == ["C8", "C9"]
    assert "C8" not in payload["criterionScores"] and "C9" not in payload["criterionScores"]
    assert payload["eligibility"]["status"] == "not_applicable"
    assert payload["eligibility"]["officialDecision"] is None
    # Document counts are for CSE only and match the score scope.
    cse_docs = [d for d in client.get("/api/state", headers=coord).json()["docs"] if d["departmentId"] == "CSE"]
    assert payload["evidenceCount"] == len(cse_docs)
    # Institution snapshot still covers all 1000 marks.
    full = client.post("/api/snapshots", headers=coord, json={"type": "manual", "label": "Institution check"}).json()["snapshot"]
    assert full["payload"]["maxMarks"] == 1000 and "C8" in full["payload"]["criterionScores"]
    assert full["payload"]["scope"] == "institution_or_programme"


def test_planner_effort_is_coordinator_supplied_and_simulates_with_engine(client, coord, hod):
    p = client.get("/api/planner", headers=coord)
    assert p.status_code == 200, p.text
    data = p.json()
    assert data["items"] and data["effortScaleNote"]
    assert all(i["effort"]["level"] is None or i["effort"]["level"] in ("low", "medium", "high") for i in data["items"])
    gap_item = next(i for i in data["items"] if i["sourceType"] == "gap" and i["simulatedGain"] is not None)
    assert gap_item["simulatedGain"] >= 0
    assert "must not be summed" in data["doubleCountingNote"].lower()
    r = client.post("/api/planner/effort", headers=coord, json={"recommendationId": gap_item["id"], "level": "low", "note": "One afternoon"})
    assert r.status_code == 200, r.text
    data2 = client.get("/api/planner", headers=coord).json()
    updated = next(i for i in data2["items"] if i["id"] == gap_item["id"])
    assert updated["effort"]["level"] == "low" and "low_effort" in updated["tags"]
    assert client.post("/api/planner/effort", headers=hod, json={"recommendationId": gap_item["id"], "level": "high"}).status_code == 403
    assert client.post("/api/planner/effort", headers=coord, json={"recommendationId": gap_item["id"], "level": "extreme"}).status_code == 422
    # Clear effort back to unknown.
    assert client.post("/api/planner/effort", headers=coord, json={"recommendationId": gap_item["id"], "level": None}).status_code == 200
    cleared = next(i for i in client.get("/api/planner", headers=coord).json()["items"] if i["id"] == gap_item["id"])
    assert cleared["effort"]["level"] is None and cleared["effort"]["unknown"] is True


def test_audit_pack_has_manifest_checksums_scope_and_permissions(client, coord, hod, faculty):
    assert client.post("/api/reports/audit-pack", headers=faculty, json={}).status_code == 403
    assert client.post("/api/reports/audit-pack", headers=coord, json={"departmentId": "NOPE"}).status_code == 422
    assert client.post("/api/reports/audit-pack", headers=coord, json={"programmeId": "no-such-programme"}).status_code == 422
    # A programme from another department must be rejected when a department is selected.
    assert client.post("/api/reports/audit-pack", headers=coord, json={"programmeId": "mech-dip", "departmentId": "CSE"}).status_code == 422
    scoped = client.post("/api/reports/audit-pack", headers=coord, json={"programmeId": "cse-dip", "includeEvidence": False})
    assert scoped.status_code == 200
    scoped_manifest = json.loads(zipfile.ZipFile(io.BytesIO(scoped.content)).read("manifest.json"))
    assert scoped_manifest["programmeId"] == "cse-dip" and scoped_manifest["departmentId"] == "CSE"
    scoped_pdf = zipfile.ZipFile(io.BytesIO(scoped.content)).read("readiness_report.pdf")
    assert scoped_pdf.startswith(b"%PDF-")
    # Upload and verify one real document so the pack includes an actual file.
    up = client.post(
        "/api/evidence/upload", headers=coord,
        files=[("files", ("Students_Performance_Result_Register_2025.pdf", make_pdf(C4_TEXT), "application/pdf"))],
        data={"departmentId": "CSE", "academicYear": "2025-26", "category": "Result register"},
    )
    assert up.status_code == 200, up.text
    doc_id = up.json()["results"][0]["docId"]
    wait_processed(client, coord, doc_id)
    rv = client.post(f"/api/evidence/{doc_id}/review", headers=coord,
                     json={"decision": "correct", "criterionId": "C4", "subItem": "C4.4 · Academic performance", "note": "verified for audit pack"})
    assert rv.status_code == 200, rv.text

    resp = client.post("/api/reports/audit-pack", headers=coord, json={"departmentId": "CSE", "includeEvidence": True, "includeAudit": True, "includeSar": True})
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"].startswith("application/zip")
    zf = zipfile.ZipFile(io.BytesIO(resp.content))
    names = set(zf.namelist())
    for required in ("README.txt", "manifest.json", "readiness_report.pdf", "readiness_report.json", "evidence_index.csv", "gaps.json", "attainment.json", "audit_history.json"):
        assert required in names, required
    manifest = json.loads(zf.read("manifest.json"))
    assert manifest["packFormat"] == "evident-internal-audit-pack-v1"
    assert "not an official nba submission format" in manifest["label"].lower()
    assert manifest["departmentId"] == "CSE" and manifest["framework"]["id"] == "fw-2-4"
    pdf_bytes = zf.read("readiness_report.pdf")
    assert pdf_bytes.startswith(b"%PDF-") and len(pdf_bytes) > 1000
    assert any(e["path"] == "readiness_report.pdf" and e["kind"] == "application/pdf" for e in manifest["files"])
    import hashlib
    for entry in manifest["files"]:
        assert hashlib.sha256(zf.read(entry["path"])).hexdigest() == entry["sha256"], entry["path"]
    doc_file = next((e for e in manifest["files"] if e["path"].startswith("documents/")), None)
    assert doc_file is not None, manifest["excluded"][:5]
    idx = json.loads(zf.read("evidence_index.json"))
    assert idx["recordsWithFileIncluded"] >= 1 and any(x["documentId"] == doc_id for x in idx["includedFiles"])
    # Pack only includes CSE verified docs when department scope is CSE.
    csv_text = zf.read("evidence_index.csv").decode("utf-8")
    assert "ECE" not in csv_text and "CSE" in csv_text
    # Audit log records the pack generation.
    actions = [a["action"] for a in client.get("/api/state", headers=coord).json()["audit"]]
    assert "Audit pack generated" in actions
    # HOD is not allowed to create a pack.
    assert client.post("/api/reports/audit-pack", headers=hod, json={}).status_code == 403
