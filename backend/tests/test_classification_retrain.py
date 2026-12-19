"""Governed feedback review and controlled retraining from approved corrections only."""
from __future__ import annotations

from app.services import classifier

from .conftest import wait_processed
from .helpers import C3_TEXT, make_pdf


def _upload_and_correct(client, headers, name: str, text: str, target: str, suffix: str) -> str:
    r = client.post(
        "/api/evidence/upload", headers=headers,
        files=[("files", (name, make_pdf(text + " " + suffix), "application/pdf"))],
        data={"departmentId": "CSE", "academicYear": "2025-26", "category": "Other"},
    )
    assert r.status_code == 200, r.text
    entry = r.json()["results"][0]
    assert entry["ok"], entry
    doc_id = entry["docId"]
    st = wait_processed(client, headers, doc_id)
    assert st["status"] == "review", st
    corr = client.post(f"/api/evidence/{doc_id}/review", headers=headers, json={
        "decision": "correct", "criterionId": target,
        "subItem": f"{target}.1 · Reviewer-confirmed classification", "note": f"Retraining feedback {suffix}",
    })
    assert corr.status_code == 200, corr.text
    return doc_id


def test_feedback_review_and_controlled_retraining(client, coord, admin, hod, monkeypatch):
    try:
        classifier.clear_active_artifact()
        docs = [
            _upload_and_correct(client, coord, f"feedback_doc_{i}.pdf", C3_TEXT, "C5", f"sample-{i}")
            for i in range(3)
        ]
        feedback = client.get("/api/classification/feedback", headers=coord).json()
        assert feedback["total"] >= 3
        items = [i for i in feedback["items"] if i["documentId"] in docs]
        assert len(items) == 3
        assert all(i["reviewStatus"] == "pending" and i["reviewedAt"] is None for i in items)

        # Only coordinator/admin can review feedback or retrain.
        assert client.post(f"/api/classification/feedback/{items[0]['id']}/review", headers=hod,
                           json={"decision": "approved"}).status_code == 403
        assert client.post("/api/classification/retrain", headers=hod, json={"confirm": True}).status_code == 403

        # Approve two, reject one. Rejected feedback must never be used.
        for item, decision in zip(items, ["approved", "approved", "rejected"]):
            r = client.post(f"/api/classification/feedback/{item['id']}/review", headers=coord,
                            json={"decision": decision, "note": "Reviewer checked against source document."})
            assert r.status_code == 200, r.text
            assert r.json()["item"]["reviewStatus"] == decision
            assert r.json()["item"]["reviewedBy"] == "Ananya Rao"
        feedback = client.get("/api/classification/feedback", headers=admin).json()
        assert feedback["approvedCount"] == 2 and feedback["pendingCount"] == 0

        model_before = client.get("/api/classification/model", headers=admin).json()
        assert model_before["modelVersion"] == classifier.MODEL_VERSION
        assert model_before["retrainedWithFeedback"] is False

        # Confirmation and minimum approved samples are enforced.
        assert client.post("/api/classification/retrain", headers=coord, json={"confirm": False}).status_code == 422
        too_few = client.post("/api/classification/retrain", headers=coord, json={"confirm": True, "minSamples": 3})
        assert too_few.status_code == 422 and "approved feedback" in too_few.json()["detail"].lower()

        r = client.post("/api/classification/retrain", headers=coord, json={"confirm": True, "minSamples": 2})
        assert r.status_code == 200, r.text
        out = r.json()
        assert out["ok"] is True
        meta = out["model"]
        assert meta["modelVersion"].startswith(classifier.MODEL_FEEDBACK_VERSION)
        assert meta["feedbackSamples"] == 2 and meta["trainingSamples"] > 2
        assert out["evaluation"]["retrainedWithFeedback"] is True
        assert out["evaluation"]["approvedFeedbackSamplesUsed"] == 2
        assert out["evaluation"]["dataset"]["approvedFeedbackIncluded"] is True
        assert out["evaluation"]["dataset"]["realInstitutionalData"] is False
        assert any("synthetic" in lim.lower() for lim in out["evaluation"]["limitations"])

        active = client.get("/api/classification/model", headers=admin).json()
        assert active["modelVersion"] == meta["modelVersion"]
        assert active["method"] == "tfidf_logreg_feedback_v2"
        assert active["approvedFeedbackCount"] == 2
        assert "controlled retraining" in active["modelPolicy"].lower()

        # New classification uses the active feedback artifact and still requires human review.
        up = client.post(
            "/api/evidence/upload", headers=coord,
            files=[("files", ("after_retrain.pdf", make_pdf(C3_TEXT + " post-retrain sample"), "application/pdf"))],
            data={"departmentId": "CSE", "academicYear": "2025-26", "category": "Other"},
        )
        doc_id = up.json()["results"][0]["docId"]
        st = wait_processed(client, coord, doc_id)
        assert st["status"] == "review"
        detail = client.get(f"/api/evidence/{doc_id}", headers=coord).json()
        cls = detail["classification"]
        assert cls["method"] == "tfidf_logreg_feedback_v2"
        assert cls["retrained_with_feedback"] is True
        assert cls["model_version"] == meta["modelVersion"]
        assert cls["human_review_required"] is True
        assert "approved reviewer feedback" in cls["rationale"]
        assert detail["status"] == "review"
        audit = client.get("/api/state", headers=coord).json()["audit"]
        assert any(a["action"] == "Classification model retrained" for a in audit)
    finally:
        classifier.clear_active_artifact()
        classifier._train_model.cache_clear()


def test_active_artifact_is_ignored_when_framework_criteria_change(coord, admin, client, monkeypatch):
    """A retrained artifact must not be applied to a different framework signature."""
    from app.services.documents import framework_criteria
    from app.database import SessionLocal
    try:
        docs = [_upload_and_correct(client, coord, f"sig_doc_{i}.pdf", C3_TEXT, "C5", f"sig-{i}") for i in range(3)]
        items = [i for i in client.get("/api/classification/feedback", headers=coord).json()["items"] if i["documentId"] in docs]
        for item in items:
            client.post(f"/api/classification/feedback/{item['id']}/review", headers=coord, json={"decision": "approved"})
        r = client.post("/api/classification/retrain", headers=coord, json={"confirm": True, "minSamples": 3})
        assert r.status_code == 200, r.text
        db = SessionLocal()
        try:
            criteria = [{"code": c.code, "name": c.name, "short_name": c.short_name, "description": c.description,
                         "reference": c.reference, "kind": c.kind, "subcriteria": c.subcriteria or []}
                        for c in framework_criteria(db)]
        finally:
            db.close()
        changed = [dict(c) for c in criteria]
        changed[0]["name"] = changed[0]["name"] + " (revised)"
        assert classifier._load_active_artifact(classifier.criteria_signature(changed), classifier._criteria_key(changed)) is None
        assert classifier._load_active_artifact(classifier.criteria_signature(criteria), classifier._criteria_key(criteria)) is not None
    finally:
        classifier.clear_active_artifact()
        classifier._train_model.cache_clear()
