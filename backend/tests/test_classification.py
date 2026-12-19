"""Model-based classification: metrics, ranked candidates, uncertainty, feedback and fallback."""
from __future__ import annotations

from app.services import classifier

from .conftest import wait_processed
from .helpers import C3_TEXT, C5_TEXT, make_pdf


def _upload(client, headers, name, data):
    r = client.post(
        "/api/evidence/upload", headers=headers,
        files=[("files", (name, data, "application/pdf"))],
        data={"departmentId": "CSE", "academicYear": "2025-26", "category": "Other"},
    )
    assert r.status_code == 200, r.text
    entry = r.json()["results"][0]
    assert entry["ok"], entry
    return entry["docId"]


def test_model_evaluation_metrics_and_limitations(client, coord):
    r = client.get("/api/classification/model", headers=coord)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["available"] is True
    assert data["method"] == "tfidf_logreg_hybrid_v1"
    assert data["dataset"]["type"] == "synthetic_curated_templates"
    assert data["dataset"]["realInstitutionalData"] is False
    assert data["dataset"]["heldOutSamples"] > 0 and data["dataset"]["trainingSamples"] > 0
    metrics = data["metrics"]
    for key in ("accuracy", "macroPrecision", "macroRecall", "macroF1", "weightedF1"):
        assert 0.0 <= metrics[key] <= 1.0
    assert data["baselineComparison"]["method"] == "rule_based_keyword_baseline_v1"
    assert "accuracy" in data["baselineComparison"] and "delta" in data["baselineComparison"]
    # Both classifiers are scored on the same held-out synthetic split; the report must be honest either way.
    assert metrics["accuracy"] >= data["baselineComparison"]["accuracy"]
    assert data["baselineComparison"]["accuracy"] > 0.0
    labels = data["confusionMatrix"]["labels"]
    assert len(labels) >= 2 and len(data["confusionMatrix"]["matrix"]) == len(labels)
    assert len(data["perClass"]) == len(labels)
    assert any("synthetic" in lim.lower() for lim in data["limitations"])
    assert "not an accuracy guarantee" in " ".join(data["limitations"]).lower()
    assert isinstance(data["feedbackCount"], int)
    assert "not used for automatic retraining" in data["modelPolicy"]


def test_unseen_document_suggestion_ranked_candidates_and_review(client, coord):
    # Wording that is not copied from the training templates, but clearly about faculty records.
    text = (
        "Staff profile dossier for the polytechnic. This file lists teacher names, their highest degree, "
        "date of joining the institute, current position, service book entries and proof of refresher courses. "
        "Annual appraisal remarks and publication list are attached for 2025-26."
    )
    doc_id = _upload(client, coord, "staff_profile_dossier.pdf", make_pdf(text))
    st = wait_processed(client, coord, doc_id)
    assert st["status"] == "review"
    detail = client.get(f"/api/evidence/{doc_id}", headers=coord).json()
    cls = detail["classification"]
    assert cls["method"] == "tfidf_logreg_hybrid_v1" and cls["model_trained"] is True
    assert cls["human_review_required"] is True
    assert cls["calibrated_probability"] is None and cls["semantic_similarity"] is None
    assert cls["probability_kind"] == "uncalibrated_model_probability"
    assert detail["confidenceKind"] == "model_probability_uncalibrated"
    assert 0.0 <= cls["model_probability"] <= 1.0
    assert 0.0 <= cls["margin"] <= 1.0
    ranked = cls["ranked_candidates"]
    assert len(ranked) >= 2
    probabilities = [r["model_probability"] for r in ranked]
    assert probabilities == sorted(probabilities, reverse=True)
    assert ranked[0]["criterion_id"] == cls["criterion_id"]
    assert all(0.0 <= p <= 1.0 for p in probabilities)
    assert cls["supporting_text"] and "supporting_terms" in cls and "keyword_similarity" in cls
    assert cls["baseline_top"]["method"] == "rule_based_keyword_baseline_v1"
    # Uncertainty flag must follow the documented rule; status matches it.
    expected_uncertain = cls["model_probability"] < 0.5 or cls["margin"] < 0.08
    assert cls["uncertain"] == expected_uncertain
    assert cls["classification_status"] == ("uncertain" if expected_uncertain else "suggested")
    assert "synthetic" in cls["rationale"].lower()
    assert "human reviewer" in cls["rationale"].lower()
    # Realistic clearly-C3 content stays on C3.
    c3_id = _upload(client, coord, "attainment_register.pdf", make_pdf(C3_TEXT))
    wait_processed(client, coord, c3_id)
    c3_cls = client.get(f"/api/evidence/{c3_id}", headers=coord).json()["classification"]
    assert c3_cls["criterion_id"] == "C3" and c3_cls["sub_code"].startswith("C3.")
    assert c3_cls["supporting_terms"]


def test_correction_stores_human_feedback_without_auto_retraining(client, coord, admin):
    before = client.get("/api/classification/feedback", headers=admin).json()["total"]
    doc_id = _upload(client, coord, "faculty_record_for_correction.pdf", make_pdf(C5_TEXT))
    wait_processed(client, coord, doc_id)
    original = client.get(f"/api/evidence/{doc_id}", headers=coord).json()
    predicted = original["classification"]["criterion_id"]
    corrected = "C6" if predicted != "C6" else "C5"
    r = client.post(f"/api/evidence/{doc_id}/review", headers=coord, json={
        "decision": "correct", "criterionId": corrected,
        "subItem": f"{corrected}.1 · Corrected evidence item", "note": "Reviewer correction for feedback test",
    })
    assert r.status_code == 200, r.text
    assert r.json()["doc"]["status"] == "verified"
    fb = client.get("/api/classification/feedback", headers=admin).json()
    assert fb["total"] == before + 1
    item = fb["items"][0]
    assert item["documentId"] == doc_id
    assert item["predictedCriterion"] == predicted
    assert item["correctedCriterion"] == corrected
    assert item["reviewerName"] == "Ananya Rao"
    assert "not applied to the model automatically" in fb["note"]
    model = client.get("/api/classification/model", headers=admin).json()
    assert model["feedbackCount"] == before + 1
    # Feedback is not used for automatic retraining: the model artifact version is unchanged.
    assert model["modelVersion"] == classifier.MODEL_VERSION


def test_keyword_baseline_is_fallback_when_model_unavailable(monkeypatch):
    criteria = [
        {"code": "C3", "name": "Course Outcomes and Program Outcomes", "short_name": "CO-PO",
         "description": "CO PO PSO attainment", "reference": "s", "subcriteria": [
             {"code": "C3.1", "label": "CO-PO-PSO mapping matrix", "hint": "mapping"}]},
        {"code": "C5", "name": "Faculty Information and Contributions", "short_name": "Faculty",
         "description": "faculty records", "reference": "s", "subcriteria": [
             {"code": "C5.1", "label": "Faculty qualification", "hint": "qualification"}]},
    ]

    def broken(*args, **kwargs):
        raise RuntimeError("simulated model failure")

    monkeypatch.setattr(classifier, "_train_model", broken)
    result = classifier.classify_with_model(C3_TEXT, "attainment.pdf", "Attainment sheet", criteria)
    assert result["method"] == "rule_based_keyword_baseline_v1"
    assert result["model_trained"] is False
    assert result["calibrated_probability"] is None
    assert "fallback_reason" in result and "RuntimeError" in result["fallback_reason"]
    assert "keyword baseline" in result["rationale"].lower()
    assert result["human_review_required"] is True
    # No criteria at all also returns a safe, reviewable result.
    empty = classifier.classify_with_model(C3_TEXT, "x.pdf", "Other", [])
    assert empty["method"] == "rule_based_keyword_baseline_v1" and empty["human_review_required"] is True
