"""Reproducible model comparison and evaluation for the evidence classifier.

Run from backend/:  ./.venv/Scripts/python.exe scripts/evaluate_classifier.py
Writes docs/model_evaluation_results.json and docs/MODEL_EVALUATION_REPORT.md.
All numbers are measured on the synthetic v2 held-out split; they are not a
real institutional accuracy claim.
"""
from __future__ import annotations

import json
import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sklearn.linear_model import LogisticRegression, SGDClassifier  # noqa: E402
from sklearn.model_selection import StratifiedKFold, cross_val_score  # noqa: E402
from sklearn.naive_bayes import ComplementNB, MultinomialNB  # noqa: E402
from sklearn.pipeline import Pipeline  # noqa: E402
from sklearn.svm import LinearSVC  # noqa: E402

from app.services import classifier  # noqa: E402
from app.services.classification_corpus_v2 import (  # noqa: E402
    CORPUS_VERSION, HELDOUT_SAMPLES, OOD_HELDOUT_SAMPLES, PROVENANCE, TRAIN_SAMPLES, corpus_stats,
)


def load_criteria() -> list[dict]:
    data = json.loads((ROOT / "backend/app/official_framework_2019.json").read_text(encoding="utf-8"))
    out = []
    for c in data["criteria"]:
        out.append({
            "code": c["code"], "name": c["name"], "short_name": c.get("shortName") or c["code"],
            "description": c.get("description", ""), "reference": c.get("reference", ""),
            "subcriteria": [{"code": s.get("code"), "label": s.get("label", ""), "hint": s.get("hint", "")}
                            for s in c.get("subcriteria") or []],
        })
    return out


def main() -> int:
    criteria = load_criteria()
    codes = {c["code"] for c in criteria}
    texts_t, labels_t, cats_t = classifier._synthetic_training_data(criteria)
    train_texts = [t for c, _, t in TRAIN_SAMPLES if c in codes]
    train_labels = [c for c, _, _ in TRAIN_SAMPLES if c in codes]
    held = [(c, t) for c, _, t in HELDOUT_SAMPLES if c in codes]
    y_held = [c for c, _ in held]
    x_held = [classifier.normalize_text(t) for _, t in held]

    def candidate(name: str, params: dict, kind: str):
        if kind == "logreg":
            clf = LogisticRegression(max_iter=2500, random_state=42, **params)
        elif kind == "mnb":
            clf = MultinomialNB(**params)
        elif kind == "cnb":
            clf = ComplementNB(**params)
        elif kind == "svm":
            clf = LinearSVC(random_state=42, **params)
        else:
            clf = SGDClassifier(loss="log_loss", max_iter=2500, random_state=42, **params)
        return name, Pipeline([("features", classifier._make_vectorizer()), ("clf", clf)])

    candidates = [
        candidate("Tfidf+LogReg C=6 balanced (active)", {"C": 6.0, "class_weight": "balanced"}, "logreg"),
        candidate("Tfidf+LogReg C=1 balanced", {"C": 1.0, "class_weight": "balanced"}, "logreg"),
        candidate("Tfidf+LogReg C=3 balanced", {"C": 3.0, "class_weight": "balanced"}, "logreg"),
        candidate("Tfidf+LogReg C=10 balanced", {"C": 10.0, "class_weight": "balanced"}, "logreg"),
        candidate("Tfidf+LogReg C=6 unweighted", {"C": 6.0}, "logreg"),
        candidate("Tfidf+MultinomialNB alpha=0.3", {"alpha": 0.3}, "mnb"),
        candidate("Tfidf+ComplementNB alpha=0.5", {"alpha": 0.5}, "cnb"),
        candidate("Tfidf+LinearSVC C=1 (decision)", {"C": 1.0, "class_weight": "balanced"}, "svm"),
        candidate("Tfidf+SGD log_loss alpha=1e-4", {"alpha": 1e-4, "class_weight": "balanced"}, "sgd"),
    ]
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    comparison = []
    for name, model in candidates:
        cv_scores = cross_val_score(model, train_texts, train_labels, cv=cv, scoring="f1_macro")
        model.fit(train_texts, train_labels)
        pred = model.predict(x_held)
        ok = sum(1 for a, b in zip(pred, y_held) if a == b)
        wrong = [i for i, (a, b) in enumerate(zip(pred, y_held)) if a != b]
        comparison.append({
            "name": name, "cvMacroF1Mean": round(float(statistics.mean(cv_scores)), 4),
            "cvMacroF1Std": round(float(statistics.stdev(cv_scores)), 4),
            "heldOutAccuracy": round(ok / len(y_held), 4),
            "heldOutErrors": len(wrong),
        })
    comparison.sort(key=lambda r: (-r["heldOutAccuracy"], -r["cvMacroF1Mean"]))

    evaluation = classifier.evaluate_model(criteria)

    # Language and OCR-noise slices of the same held-out split (measured separately).
    model = classifier._train_model(classifier.criteria_signature(criteria), classifier._criteria_key(criteria))[0]
    preds = list(model.predict(x_held))
    deva_idx = [i for i, t in enumerate(x_held) if any("\u0900" <= ch <= "\u097F" for ch in t)]
    ocr_tokens = ("attainrnent", "lab0ratory", "facultyy", "curricuIum".lower(), "examinatlon", "caIibration".lower(),
                  "maintenancc", "grievanc", "acadernic", "publication", "qualification".lower(), "rnission",
                  "programrne", "assessrnent", "departrnent", "cornmittee", "p1acement")
    ocr_idx = [i for i, t in enumerate(x_held) if any(tok in t for tok in ocr_tokens)]
    slices = {}
    for label, idx in (("devanagari_or_mixed", deva_idx), ("ocr_noise_english", ocr_idx)):
        if idx:
            ok = sum(1 for i in idx if preds[i] == y_held[i])
            slices[label] = {"samples": len(idx), "accuracy": round(ok / len(idx), 4)}
    evaluation["sliceEvaluation"] = {
        "slices": slices,
        "note": "Slices are subsets of the same synthetic held-out split; no separate real multilingual or scanned test set exists.",
    }
    evaluation["candidateComparison"] = comparison
    out = {
        "corpusVersion": CORPUS_VERSION, "provenance": PROVENANCE, "distribution": corpus_stats(),
        "criteriaFramework": "official_framework_2019.json (9 criteria)",
        "candidates": comparison, "activeModelEvaluation": evaluation,
    }
    (ROOT / "docs").mkdir(exist_ok=True)
    (ROOT / "docs/model_evaluation_results.json").write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")

    ev = evaluation
    lines = [
        "# Model Evaluation Report",
        "",
        "This report is generated by `backend/scripts/evaluate_classifier.py` from real training and",
        "evaluation runs on the synthetic corpus. It is **not** a claim of accuracy on real institutional records.",
        "",
        "## Dataset",
        f"- Corpus version: {CORPUS_VERSION} (synthetic, {ev['dataset']['trainingSamples']} training + {len(criteria)} framework metadata docs, "
        f"{ev['dataset']['heldOutSamples']} held-out).",
        f"- Train/held-out policy: {ev['dataset']['split']}.",
        f"- Language distribution: {json.dumps(corpus_stats()['train']['byLanguage'], ensure_ascii=False)} (train), "
        f"{json.dumps(corpus_stats()['heldout']['byLanguage'], ensure_ascii=False)} (held-out).",
        "- Real institutional data used: no. Out-of-domain samples: "
        f"{len(OOD_HELDOUT_SAMPLES)} held-out synthetic non-accreditation texts.",
        "",
        "## Candidate comparison (5-fold stratified CV on train; held-out test)",
        "| Model | CV macro F1 (mean ± std) | Held-out accuracy | Errors |",
        "|---|---|---|---|",
    ]
    for row in comparison:
        lines.append(f"| {row['name']} | {row['cvMacroF1Mean']:.4f} ± {row['cvMacroF1Std']:.4f} | "
                     f"{row['heldOutAccuracy']:.4f} | {row['heldOutErrors']} |")
    lines += [
        "",
        "The active TF-IDF + Logistic Regression configuration is preserved as required. Alternatives were",
        "compared only as experiments; no hybrid or external model is used.",
        "",
        "## Active model held-out results",
        f"- Accuracy: {ev['metrics']['accuracy']:.4f}",
        f"- Macro precision / recall / F1: {ev['metrics']['macroPrecision']:.3f} / {ev['metrics']['macroRecall']:.3f} / {ev['metrics']['macroF1']:.3f}",
        f"- Weighted F1: {ev['metrics']['weightedF1']:.3f}",
        f"- Top-2 / Top-3 accuracy: {ev['topKAccuracy']['top2']:.4f} / {ev['topKAccuracy']['top3']:.4f}",
        f"- Keyword baseline accuracy: {ev['baselineComparison']['accuracy']:.4f} (delta {ev['baselineComparison']['delta']:+.4f})",
        "",
        "### Per-class results",
        "| Criterion | Precision | Recall | F1 | Support |",
        "|---|---|---|---|---|",
    ]
    for p in ev["perClass"]:
        lines.append(f"| {p['criterionId']} | {p['precision']:.3f} | {p['recall']:.3f} | {p['f1']:.3f} | {p['support']} |")
    lines += ["", "### Confusion matrix", "Labels: " + ", ".join(ev["confusionMatrix"]["labels"]), "", "```"]
    for lab, row in zip(ev["confusionMatrix"]["labels"], ev["confusionMatrix"]["matrix"]):
        lines.append(f"{lab}: {row}")
    lines += ["```", "", "### Misclassified held-out samples"]
    if ev["misclassifiedSamples"]:
        for e in ev["misclassifiedSamples"]:
            lines.append(f"- True {e['true']}, predicted {e['predicted']}, confidence {e['confidence']:.3f}")
    else:
        lines.append("- None.")
    lines += ["", "### Confidence handling (uncalibrated)", "| Threshold | Accepted | Coverage | Accepted accuracy | Sent to review |", "|---|---|---|---|---|"]
    for thr, v in ev["confidenceAnalysis"]["thresholdSweep"].items():
        lines.append(f"| {thr} | {v['accepted']} | {v['coverage']:.3f} | {v['acceptedAccuracy']} | {v['rejectedForReview']} |")
    cal = ev["confidenceAnalysis"]["calibration"]
    lines += [
        "",
        f"Calibration diagnostics: ECE {cal['expectedCalibrationError']:.4f}, Brier {cal['brierScore']:.4f}.",
        "Probabilities are **uncalibrated** logistic-regression outputs; no post-hoc calibration is applied, and",
        "a high score never marks a document verified without human review.",
        "",
        "### Out-of-domain detection",
        f"- Held-out OOD detection rate: {ev['outOfDomainDetection'].get('oodDetectionRate')} "
        f"(threshold {ev['outOfDomainDetection'].get('threshold')})",
        f"- Relevant held-out false-positive rate: {ev['outOfDomainDetection'].get('relevantFalsePositiveRate')}",
        "- Routing signal only; human review is always mandatory.",
        "",
        "### Multilingual and OCR-noise slices",
        "| Slice | Samples | Accuracy |", "|---|---|---|",
    ]
    for k, v in slices.items():
        lines.append(f"| {k} | {v['samples']} | {v['accuracy']:.4f} |")
    lines += [
        "",
        "These slices are subsets of the synthetic held-out corpus. They show wording robustness only and do not",
        "measure real scanned, handwritten or real Hindi/Marathi institutional documents.",
        "",
        "### Inference latency",
        f"- Mean: {ev['inferenceLatency']['meanMs']} ms/document, p95: {ev['inferenceLatency']['p95Ms']} ms/document "
        f"({ev['inferenceLatency']['samplesMeasured']} samples, local CPU, single thread).",
        "",
        "## Known limitations",
    ] + [f"- {lim}" for lim in ev["limitations"]] + [
        "- Dataset is synthetic and generated from curated phrase pools; near-duplicate checks found zero exact overlap",
        "  and zero 5-word shingle Jaccard pairs above 0.6 across splits.",
        "",
    ]
    (ROOT / "docs/MODEL_EVALUATION_REPORT.md").write_text("\n".join(lines), encoding="utf-8")
    print(json.dumps({"metrics": ev["metrics"], "baseline": ev["baselineComparison"]["accuracy"],
                      "candidates": comparison, "ood": ev["outOfDomainDetection"],
                      "slices": slices, "latency": ev["inferenceLatency"]}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
