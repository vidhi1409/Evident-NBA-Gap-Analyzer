"""Regression tests for the AI/ML v2 corpus, OOD routing, evaluation and model rollback."""
from __future__ import annotations

import re

from app.services import classifier
from app.services.classification_corpus_v2 import (
    HELDOUT_SAMPLES, OOD_HELDOUT_SAMPLES, TRAIN_SAMPLES, corpus_stats,
)

from .conftest import wait_processed
from .helpers import C3_TEXT, make_pdf


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9\u0900-\u097F]+", " ", text.lower()).strip()


def test_corpus_v2_size_provenance_and_no_split_leakage():
    stats = corpus_stats()
    assert stats["train"]["total"] >= 500
    assert stats["heldout"]["total"] >= 150
    assert len(OOD_HELDOUT_SAMPLES) >= 20
    train_keys = {_norm(t) for _, _, t in TRAIN_SAMPLES}
    held_keys = {_norm(t) for _, _, t in HELDOUT_SAMPLES}
    assert len(train_keys) == len(TRAIN_SAMPLES), "training samples must be unique"
    assert len(held_keys) == len(HELDOUT_SAMPLES), "held-out samples must be unique"
    assert not (train_keys & held_keys), "no exact document may appear in both splits"
    assert stats["train"]["byLanguage"].get("hi_mr", 0) > 0
    assert stats["heldout"]["byLanguage"].get("hi_mr", 0) > 0
    assert {code for code, _, _ in TRAIN_SAMPLES} >= {f"C{i}" for i in range(1, 10)}


def test_normalize_text_preserves_devanagari_numbers_and_codes():
    raw = "  CO\u2011PO  2025\u201326 \u2014 छात्र परिणाम ८०%  \n\n\n"
    out = classifier.normalize_text(raw)
    assert "CO-PO" in out
    assert "2025-26" in out
    assert "छात्र परिणाम ८०%" in out
    assert "\u2014" not in out and "\u2011" not in out
    assert "  " not in out


def test_model_evaluation_includes_topk_calibration_ood_and_latency(client, coord):
    data = client.get("/api/classification/model", headers=coord).json()
    assert data["available"] is True
    assert 0 <= data["topKAccuracy"]["top1"] <= data["topKAccuracy"]["top2"] <= data["topKAccuracy"]["top3"] <= 1
    assert data["confidenceAnalysis"]["calibration"]["calibrated"] is False
    assert data["confidenceAnalysis"]["calibration"]["expectedCalibrationError"] >= 0
    assert data["outOfDomainDetection"]["available"] is True
    assert data["outOfDomainDetection"]["heldOutOodSamples"] >= 20
    assert data["inferenceLatency"]["meanMs"] > 0
    assert data["dataset"]["corpusVersion"] == "2.0.0"
    assert data["dataset"]["realInstitutionalData"] is False
    assert data["metrics"]["accuracy"] >= data["baselineComparison"]["accuracy"]


def test_ood_document_is_flagged_for_review_without_changing_policy(client, coord):
    recipe = (
        "Recipe for vegetable biryani with basmati rice and whole spices. Cook the onions until golden, "
        "add tomatoes and simmer for twenty minutes. Serve hot with yoghurt and fresh coriander."
    )
    up = client.post(
        "/api/evidence/upload", headers=coord,
        files=[("files", ("family_recipe.pdf", make_pdf(recipe), "application/pdf"))],
        data={"departmentId": "CSE", "academicYear": "2025-26", "category": "Other"},
    )
    assert up.status_code == 200, up.text
    doc_id = up.json()["results"][0]["docId"]
    st = wait_processed(client, coord, doc_id)
    assert st["status"] == "review"
    cls = client.get(f"/api/evidence/{doc_id}", headers=coord).json()["classification"]
    assert cls["human_review_required"] is True
    assert cls["irrelevant_likely"] is True
    assert cls["review_reason"] in ("out_of_domain_likely", "low_confidence_or_margin", "insufficient_text")
    assert cls["domain_prediction"] in ("out_of_domain", "relevant")
    assert cls["calibrated_probability"] is None
    assert cls["subcriterion_method"] == "deterministic_tfidf_cosine_checklist_match"
    # Normal evidence is not flagged as out-of-domain.
    ok = client.post(
        "/api/evidence/upload", headers=coord,
        files=[("files", ("attainment_register_v2.pdf", make_pdf(C3_TEXT), "application/pdf"))],
        data={"departmentId": "CSE", "academicYear": "2025-26", "category": "Attainment sheet"},
    )
    ok_id = ok.json()["results"][0]["docId"]
    wait_processed(client, coord, ok_id)
    ok_cls = client.get(f"/api/evidence/{ok_id}", headers=coord).json()["classification"]
    assert ok_cls["irrelevant_likely"] is False
    assert ok_cls["criterion_id"] == "C3"


def _upload_correct(client, headers, name: str, text: str, target: str, tag: str) -> str:
    r = client.post(
        "/api/evidence/upload", headers=headers,
        files=[("files", (name, make_pdf(text + " " + tag), "application/pdf"))],
        data={"departmentId": "CSE", "academicYear": "2025-26", "category": "Other"},
    )
    assert r.status_code == 200, r.text
    doc_id = r.json()["results"][0]["docId"]
    wait_processed(client, headers, doc_id)
    corr = client.post(f"/api/evidence/{doc_id}/review", headers=headers, json={
        "decision": "correct", "criterionId": target,
        "subItem": f"{target}.1 · Reviewer-confirmed classification", "note": f"Rollback feedback {tag}",
    })
    assert corr.status_code == 200, corr.text
    return doc_id


def test_model_history_and_rollback_to_archived_and_base(client, coord, admin, hod):
    try:
        classifier.clear_active_artifact()
        docs = [_upload_correct(client, coord, f"rollback_doc_{i}.pdf", C3_TEXT, "C5", f"rb-{i}") for i in range(2)]
        items = [i for i in client.get("/api/classification/feedback", headers=coord).json()["items"]
                 if i["documentId"] in docs]
        for item in items:
            assert client.post(f"/api/classification/feedback/{item['id']}/review", headers=coord,
                               json={"decision": "approved"}).status_code == 200
        assert client.post("/api/classification/retrain", headers=coord, json={"confirm": True, "minSamples": 2}).status_code == 200
        first = client.get("/api/classification/model", headers=admin).json()
        first_version = first["modelVersion"]
        assert first_version.startswith(classifier.MODEL_FEEDBACK_VERSION)
        assert client.get("/api/classification/models", headers=hod).status_code == 403

        hist = client.get("/api/classification/models", headers=admin).json()
        assert hist["activeVersion"] == first_version
        assert any(v["modelVersion"] == first_version and v.get("evaluation") for v in hist["versions"])

        # Rollback to base clears the active artifact.
        assert client.post("/api/classification/rollback", headers=coord, json={"version": "1.0.0", "confirm": False}).status_code == 422
        r = client.post("/api/classification/rollback", headers=coord, json={"version": "1.0.0", "confirm": True})
        assert r.status_code == 200, r.text
        assert r.json()["rollback"]["activeVersion"] == classifier.MODEL_VERSION
        active = client.get("/api/classification/model", headers=admin).json()
        assert active["modelVersion"] == classifier.MODEL_VERSION and active["retrainedWithFeedback"] is False

        # Retrain a second version; the first becomes archived and can be restored.
        assert client.post("/api/classification/retrain", headers=coord, json={"confirm": True, "minSamples": 2}).status_code == 200
        second_version = client.get("/api/classification/model", headers=admin).json()["modelVersion"]
        assert second_version != first_version
        hist2 = client.get("/api/classification/models", headers=admin).json()
        assert hist2["activeVersion"] == second_version
        r2 = client.post("/api/classification/rollback", headers=coord, json={"version": first_version, "confirm": True})
        assert r2.status_code == 200, r2.text
        assert r2.json()["rollback"]["activeVersion"] == first_version
        restored = client.get("/api/classification/model", headers=admin).json()
        assert restored["modelVersion"] == first_version and restored["retrainedWithFeedback"] is True
        assert client.post("/api/classification/rollback", headers=coord, json={"version": "not-a-version", "confirm": True}).status_code == 422
        audit = client.get("/api/state", headers=coord).json()["audit"]
        assert any(a["action"] == "Classification model rolled back" for a in audit)
    finally:
        classifier.clear_active_artifact()
        classifier._train_model.cache_clear()
