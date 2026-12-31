"""Train and save the validated base evidence classifier artifact.

Run from backend/: ./.venv/Scripts/python.exe scripts/train_classifier.py
Uses the currently active framework criteria from the configured database and
the synthetic v2 corpus. The saved artifact is accepted at runtime only when its
framework signature matches the active framework; otherwise the backend trains
in memory from the same deterministic corpus.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import SessionLocal  # noqa: E402
from app.services import classifier  # noqa: E402
from app.services.classification_corpus_v2 import CORPUS_VERSION, corpus_stats  # noqa: E402
from app.services.documents import framework_criteria  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=str(ROOT / "backend/model_artifacts"))
    args = parser.parse_args()
    db = SessionLocal()
    try:
        rows = framework_criteria(db)
        criteria = [{
            "code": c.code, "name": c.name, "short_name": c.short_name, "description": c.description,
            "reference": c.reference, "kind": c.kind, "subcriteria": c.subcriteria or [],
        } for c in rows]
    finally:
        db.close()
    if not criteria:
        raise SystemExit("No active framework criteria found. Run the app startup or seed first.")
    import joblib
    texts, labels, cats = classifier._synthetic_training_data(criteria)
    criterion_model, category_model, domain_model = classifier._fit_models(texts, labels, cats)
    artifact = {
        "signature": classifier.criteria_signature(criteria),
        "criteria_key": classifier._criteria_key(criteria),
        "criterion_model": criterion_model, "category_model": category_model, "domain_model": domain_model,
        "modelVersion": classifier.MODEL_VERSION, "trainedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "feedbackIds": [], "feedbackSamples": 0, "trainingSamples": len(texts),
        "corpusVersion": CORPUS_VERSION, "method": "tfidf_logreg_hybrid_v1", "isBase": True,
    }
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / classifier.ARTIFACT_FILENAME
    tmp = path.with_suffix(".joblib.tmp")
    joblib.dump(artifact, tmp)
    tmp.replace(path)
    loaded = joblib.load(path)
    summary = {
        "artifact": str(path), "modelVersion": loaded["modelVersion"], "method": loaded["method"],
        "signature": loaded["signature"], "criteria": [c["code"] for c in criteria],
        "trainingSamples": len(texts), "classes": list(loaded["criterion_model"].classes_),
        "hasDomainModel": loaded.get("domain_model") is not None, "corpusStats": corpus_stats(),
    }
    (out_dir / "model_artifact_metadata.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({k: v for k, v in summary.items() if k != "corpusStats"}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
