"""Genuine model-based evidence classification: TF-IDF + logistic regression hybrid.

* The model is trained on a small curated SYNTHETIC labelled corpus (classification_corpus.py).
  It is a real trained scikit-learn model, not a pretrained transformer and not an accuracy claim
  for real institutional documents.
* The original keyword baseline is preserved as an explainable baseline, as a comparison in the
  evaluation report, and as a fallback when model training/inference is unavailable.
* Model probabilities are uncalibrated logistic-regression outputs. They are not calibrated
  prediction probabilities and not semantic similarity from a language model.
"""
from __future__ import annotations

import hashlib
import json
import re
import time
import unicodedata
from functools import lru_cache
from datetime import datetime
from pathlib import Path

from ..config import get_settings
from . import object_storage
from .classification_corpus_v2 import (
    CORPUS_VERSION, HELDOUT_GROUPS, HELDOUT_SAMPLES, OOD_HELDOUT_SAMPLES, OOD_TRAIN_SAMPLES,
    PROVENANCE, TRAIN_GROUPS, TRAIN_SAMPLES, corpus_stats,
)

CATEGORY_CUES: dict[str, list[str]] = {
    "Attainment sheet": ["co po", "attainment", "co po pso", "co attainment"],
    "Course file": ["lesson plan", "course file", "syllabus", "teaching plan", "course plan"],
    "Faculty record": ["faculty", "cv", "qualification", "appointment", "resume", "fdp", "publication"],
    "Student record": ["student", "attendance", "result", "marksheet", "enrolment", "placement", "internship"],
    "Laboratory record": ["lab", "laboratory", "inventory", "equipment", "calibration", "experiment"],
    "Policy document": ["policy", "vision", "mission", "minutes", "committee", "feedback", "report"],
}

STOPWORDS = {
    "the", "and", "for", "with", "from", "that", "this", "are", "was", "were", "have", "has", "not", "all", "any",
    "into", "per", "of", "in", "to", "on", "a", "an", "by", "as", "is", "at", "or", "be", "it", "its", "their",
    "record", "records", "document", "documents", "file", "copy", "uploaded", "upload", "pdf", "docx", "xlsx",
}

MODEL_NAME = "evident-tfidf-logreg"
MODEL_VERSION = "1.0.0"
MODEL_FEEDBACK_VERSION = "2.0.0-feedback"
CORPUS_NAME = "synthetic_curated_v1"
FEEDBACK_CORPUS_NAME = "synthetic_curated_v1+approved_reviewer_feedback"
ARTIFACT_FILENAME = "active_classifier.joblib"
HISTORY_FILENAME = "model_history.json"
HISTORY_DIR = "history"


def _artifact_path() -> Path:
    return get_settings().model_path / ARTIFACT_FILENAME


def _model_key(path: Path) -> str:
    return f"models/{path.relative_to(get_settings().model_path).as_posix()}"


def _materialize_model(path: Path) -> Path | None:
    return object_storage.materialize(_model_key(path), path)


def _publish_model(path: Path, temporary: Path) -> None:
    try:
        if object_storage.enabled():
            object_storage.upload(_model_key(path), temporary, replace=True)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def _write_artifact(path: Path, data: dict) -> None:
    import joblib

    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".joblib.tmp")
    joblib.dump(data, temporary)
    _publish_model(path, temporary)


def normalize_text(text: str) -> str:
    """Shared text normalisation for training, evaluation and inference.

    Unicode NFC, control-character removal, dash/quote folding and whitespace collapse.
    Devanagari characters and numerical values are preserved.
    """
    raw = unicodedata.normalize("NFC", str(text or ""))
    raw = raw.replace("\u200b", "").replace("\ufeff", "").replace("\u00ad", "")
    raw = re.sub(r"[\u2010-\u2015\u2212]", "-", raw)
    raw = raw.replace("\u2018", "'").replace("\u2019", "'").replace("\u201c", '"').replace("\u201d", '"')
    raw = raw.replace("\ufb01", "fi").replace("\ufb02", "fl")
    raw = "".join(ch if (ch.isprintable() or ch in "\n\t") else " " for ch in raw)
    raw = re.sub(r"[ \t]+", " ", raw)
    raw = re.sub(r"\n{3,}", "\n\n", raw)
    return raw.strip()


def tokenize(text: str) -> list[str]:
    raw = re.findall(r"[a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F0-9]{1,}", normalize_text(text).lower())
    out: list[str] = []
    for t in raw:
        if t in STOPWORDS or len(t) < 3:
            continue
        out.append(t)
        if t.endswith("s") and len(t) > 4:
            out.append(t[:-1])
    return out


def criteria_signature(criteria: list[dict]) -> str:
    parts = []
    for c in criteria:
        subs = c.get("subcriteria") or []
        parts.append("|".join([
            str(c.get("code", "")), str(c.get("name", "")), str(c.get("short_name", "")),
            str(c.get("description", ""))[:200], ",".join(str(s.get("code", "")) for s in subs),
        ]))
    return hashlib.sha1("||".join(parts).encode("utf-8")).hexdigest()[:16]


def _criterion_blocks(c: dict) -> list[dict]:
    subs = c.get("subcriteria") or [{"code": f"{c.get('code', 'C1')}.1", "label": c.get("name", ""), "hint": "", "requiredEvidence": True}]
    return subs


def baseline_scores(text: str, criteria: list[dict]) -> list[dict]:
    """The original transparent keyword-overlap baseline (match score 0-100, not a probability)."""
    tokens = tokenize(text[:60_000])
    counts: dict[str, int] = {}
    for t in tokens:
        counts[t] = counts.get(t, 0) + 1
    scored = []
    hay = (text or "").lower()
    for crit in criteria:
        code = crit.get("code", "")
        subs = _criterion_blocks(crit)
        chunks = [(f"{code} {crit.get('name', '')} {crit.get('short_name', '')} {crit.get('description', '')} {crit.get('reference', '')}", 1.0)]
        for sub in subs:
            chunks.append((f"{sub.get('code','')} {sub.get('label','')} {sub.get('hint','')}", 2.0))
        corpus: dict[str, float] = {}
        for chunk, weight in chunks:
            for tok in tokenize(chunk):
                corpus[tok] = max(corpus.get(tok, 0.0), weight)
        matched: list[str] = []
        score = 0.0
        max_score = 0.0
        for tok, weight in corpus.items():
            max_score += weight
            if tok in counts:
                tf = 1 + min(counts[tok] - 1, 3) * 0.15
                score += weight * tf
                matched.append(tok)
        cat_boost = 0.0
        for cat, cues in CATEGORY_CUES.items():
            if any(cue in hay for cue in cues) and any(cue.split()[0] in " ".join(corpus.keys()).lower() for cue in cues):
                cat_boost += 0.5
        score += cat_boost
        normalized = 0.0 if max_score == 0 else min(100.0, round((score / max_score) * 260.0, 1))
        # best subcriterion
        best_sub = subs[0]
        best_sub_score = -1.0
        for sub in subs:
            terms = tokenize(f"{sub.get('code','')} {sub.get('label','')} {sub.get('hint','')}")
            s = sum(1 for t in set(terms) if t in hay)
            if s > best_sub_score:
                best_sub_score = s
                best_sub = sub
        sub_code = best_sub.get("code", f"{code}.1")
        scored.append({
            "criterion_id": code,
            "criterion_name": crit.get("name", ""),
            "score": normalized,
            "raw_matched": len(matched),
            "matched_terms": sorted(set(matched))[:12],
            "sub_code": sub_code,
            "sub_item": f"{sub_code} · {best_sub.get('label', crit.get('name', ''))}",
            "_subs": subs,
            "_text": text,
        })
    scored.sort(key=lambda x: (-x["score"], x["criterion_id"]))
    return scored


def _baseline_classification(text: str, criteria: list[dict], reason: str = "") -> dict:
    if not criteria:
        return {
            "criterion_id": "C1", "sub_item": "C1.1", "sub_code": "C1.1", "match_score": 0,
            "method": "rule_based_keyword_baseline_v1", "model_trained": False,
            "rationale": "No active framework criteria were found. A reviewer must classify this document.",
            "candidates": [], "matched_terms": [], "human_review_required": True,
            "uncertain": True, "classification_status": "uncertain",
        }
    scored = baseline_scores(text, criteria)
    top = scored[0]
    tie = len(scored) > 1 and scored[1]["score"] == top["score"]
    conf = 0.0 if top["raw_matched"] == 0 else top["score"]
    rationale = (
        f"Keyword baseline match score {int(conf)}% from term overlap. "
        + ("Top two criteria have equal scores. " if tie else "")
        + "This is a transparent keyword baseline, not a trained model and not a probability."
        + (f" {reason}" if reason else "")
    )
    return {
        "criterion_id": top["criterion_id"], "criterion_name": top["criterion_name"],
        "sub_item": top["sub_item"], "sub_code": top["sub_code"], "match_score": conf,
        "method": "rule_based_keyword_baseline_v1", "model_trained": False,
        "rationale": rationale, "matched_terms": top["matched_terms"],
        "candidates": [{"criterion_id": s["criterion_id"], "score": s["score"], "sub_item": s["sub_item"]} for s in scored[:4]],
        "human_review_required": True, "tie": tie, "uncertain": conf < 50,
        "classification_status": "uncertain" if conf < 50 else "suggested",
        "model_probability": None, "calibrated_probability": None, "semantic_similarity": None,
    }


def _criteria_from_key(criteria_key: tuple) -> list[dict]:
    return [
        {
            "code": c[0], "name": c[1], "short_name": c[2], "description": c[3], "reference": c[4],
            "subcriteria": [{"code": s[0], "label": s[1], "hint": s[2]} for s in c[5]],
        }
        for c in criteria_key
    ]


def _make_vectorizer(max_word: int = 12000, max_char: int = 16000):
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.pipeline import FeatureUnion
    return FeatureUnion([
        ("word", TfidfVectorizer(preprocessor=normalize_text, ngram_range=(1, 2), sublinear_tf=True,
                                 lowercase=False, stop_words="english", max_features=max_word)),
        ("char", TfidfVectorizer(preprocessor=normalize_text, analyzer="char_wb", ngram_range=(3, 5),
                                 sublinear_tf=True, lowercase=False, max_features=max_char)),
    ])


def _fit_models(texts: list[str], labels: list[str], cats: list[str], ood_texts: list[str] | None = None):
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import Pipeline

    if len(set(labels)) < 2:
        raise RuntimeError("Need at least two criteria with training samples to fit the classifier.")
    criterion_model = Pipeline([
        ("features", _make_vectorizer()),
        ("clf", LogisticRegression(max_iter=2000, C=6.0, class_weight="balanced", random_state=42)),
    ])
    criterion_model.fit(texts, labels)
    category_model = Pipeline([
        ("features", _make_vectorizer(4000, 4000)),
        ("clf", LogisticRegression(max_iter=1500, C=6.0, random_state=42)),
    ])
    category_model.fit(texts, cats)
    domain_model = None
    ood = list(ood_texts if ood_texts is not None else OOD_TRAIN_SAMPLES) + [""]
    if ood and len(set(labels)) >= 2:
        domain_model = Pipeline([
            ("features", _make_vectorizer(10000, 10000)),
            ("clf", LogisticRegression(max_iter=1500, C=4.0, class_weight="balanced", random_state=42)),
        ])
        domain_model.fit(texts + ood, ["relevant"] * len(texts) + ["out_of_domain"] * len(ood))
    return criterion_model, category_model, domain_model


def _synthetic_training_data(criteria: list[dict]) -> tuple[list[str], list[str], list[str]]:
    codes = {c.get("code") for c in criteria}
    texts, labels, cats = [], [], []
    for code, cat, text in TRAIN_SAMPLES:
        if code in codes:
            texts.append(text)
            labels.append(code)
            cats.append(cat)
    # Add framework criterion metadata as labelled training documents (domain vocabulary).
    for c in criteria:
        sub_text = " ".join(f"{s.get('label', '')} {s.get('hint', '')}" for s in (c.get("subcriteria") or []))
        doc = f"{c.get('name', '')} {c.get('short_name', '')} {c.get('description', '')} {c.get('reference', '')} {sub_text}"
        texts.append(doc)
        labels.append(c.get("code"))
        cats.append(_default_category_for(c.get("code", "")))
    return texts, labels, cats


@lru_cache(maxsize=2)
def _train_model(signature: str, criteria_key: tuple):
    criteria = _criteria_from_key(criteria_key)
    texts, labels, cats = _synthetic_training_data(criteria)
    return _fit_models(texts, labels, cats)


def _criteria_key(criteria: list[dict]) -> tuple:
    return tuple(
        (c.get("code"), c.get("name"), c.get("short_name") or c.get("shortName", ""), (c.get("description") or "")[:400],
         c.get("reference", ""), tuple(sorted((s.get("code"), s.get("label"), s.get("hint")) for s in (c.get("subcriteria") or []))))
        for c in criteria
    )


def _load_active_artifact(signature: str, criteria_key: tuple) -> dict | None:
    """Load the active retrained artifact only when it was trained for the current framework criteria."""
    path = _materialize_model(_artifact_path())
    if path is None:
        return None
    try:
        import joblib
        data = joblib.load(path)
        if not isinstance(data, dict):
            return None
        if data.get("signature") != signature:
            return None
        if tuple(data.get("criteria_key") or ()) != tuple(criteria_key):
            return None
        return data
    except Exception:
        return None


def clear_active_artifact() -> bool:
    path = _artifact_path()
    if _materialize_model(path) is not None:
        if object_storage.enabled():
            object_storage.remove(_model_key(path))
        path.unlink(missing_ok=True)
        _train_model.cache_clear()
        return True
    return False


def _history_path() -> Path:
    return get_settings().model_path / HISTORY_FILENAME


def _read_history() -> dict:
    path = _materialize_model(_history_path())
    if path is None:
        return {"activeVersion": MODEL_VERSION, "versions": [], "archived": {}}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            data.setdefault("activeVersion", MODEL_VERSION)
            data.setdefault("versions", [])
            data.setdefault("archived", {})
            return data
    except Exception:
        pass
    return {"activeVersion": MODEL_VERSION, "versions": [], "archived": {}}


def _write_history(data: dict) -> None:
    path = _history_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    _publish_model(path, tmp)


def record_evaluation(version: str, evaluation: dict) -> None:
    """Persist the latest evaluation summary for a model version in model history."""
    history = _read_history()
    summary = {
        "evaluatedAt": evaluation.get("evaluatedAt"),
        "accuracy": (evaluation.get("metrics") or {}).get("accuracy"),
        "macroF1": (evaluation.get("metrics") or {}).get("macroF1"),
        "baselineAccuracy": (evaluation.get("baselineComparison") or {}).get("accuracy"),
        "retrainedWithFeedback": evaluation.get("retrainedWithFeedback"),
    }
    for item in history.get("versions", []):
        if item.get("modelVersion") == version:
            item["evaluation"] = summary
    history.setdefault("evaluations", []).append({"modelVersion": version, **summary})
    _write_history(history)


def get_model_history() -> dict:
    """Return persisted model version and activation history (file-backed, transparent)."""
    history = _read_history()
    active = _load_active_artifact_for_any()
    active_version = active.get("modelVersion") if active else MODEL_VERSION
    return {
        "activeVersion": active_version,
        "baseVersion": MODEL_VERSION,
        "versions": list(reversed(history.get("versions", []))),
        "archivedVersions": sorted(history.get("archived", {}).keys()),
        "historyFile": HISTORY_FILENAME,
        "rollbackSupported": True,
    }


def _load_active_artifact_for_any() -> dict | None:
    path = _materialize_model(_artifact_path())
    if path is None:
        return None
    try:
        import joblib
        data = joblib.load(path)
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def rollback_model(version: str) -> dict:
    """Activate an archived artifact or restore the base synthetic model. Caller logs/audits."""
    import joblib
    history = _read_history()
    target = str(version or "").strip()
    if target in (MODEL_VERSION, "base", "default"):
        current = _load_active_artifact_for_any()
        if current is not None:
            cur_version = str(current.get("modelVersion") or "previous")
            hist_dir = get_settings().model_path / HISTORY_DIR
            hist_dir.mkdir(parents=True, exist_ok=True)
            archive = hist_dir / f"{re.sub(r'[^A-Za-z0-9_.-]', '_', cur_version)}.joblib"
            if _materialize_model(archive) is None:
                _write_artifact(archive, current)
            history.setdefault("archived", {})[cur_version] = archive.name
        clear_active_artifact()
        history["activeVersion"] = MODEL_VERSION
        history.setdefault("activations", []).append({
            "at": datetime.now().astimezone().isoformat(timespec="seconds"),
            "modelVersion": MODEL_VERSION, "action": "rollback_to_base",
        })
        _write_history(history)
        return {"activeVersion": MODEL_VERSION, "restored": "base"}
    archive_name = (history.get("archived") or {}).get(target)
    if not archive_name:
        raise ValueError("That model version is not archived and cannot be rolled back to.")
    archive = get_settings().model_path / HISTORY_DIR / archive_name
    if _materialize_model(archive) is None:
        raise ValueError("The archived artifact file is missing from storage.")
    data = joblib.load(archive)
    if not isinstance(data, dict) or data.get("modelVersion") != target:
        raise ValueError("The archived artifact is invalid or does not match the requested version.")
    current = _load_active_artifact_for_any()
    if current is not None and current.get("modelVersion") not in (None, target):
        cur_version = str(current.get("modelVersion"))
        hist_dir = get_settings().model_path / HISTORY_DIR
        hist_dir.mkdir(parents=True, exist_ok=True)
        cur_archive = hist_dir / f"{re.sub(r'[^A-Za-z0-9_.-]', '_', cur_version)}.joblib"
        if _materialize_model(cur_archive) is None:
            _write_artifact(cur_archive, current)
        history.setdefault("archived", {})[cur_version] = cur_archive.name
    _write_artifact(_artifact_path(), data)
    history["activeVersion"] = target
    history.setdefault("activations", []).append({
        "at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "modelVersion": target, "action": "rollback_to_archived",
    })
    _write_history(history)
    _train_model.cache_clear()
    return {"activeVersion": target, "restored": archive_name}


def retrain_from_feedback(criteria: list[dict], feedback_samples: list[dict]) -> dict:
    """Controlled retraining from APPROVED reviewer corrections only.

    feedback_samples: [{'feedback_id', 'text', 'criterion', 'category'}]. The synthetic held-out split
    stays untouched and separate so evaluation remains honest and has no training leakage.
    """
    signature = criteria_signature(criteria)
    criteria_key = _criteria_key(criteria)
    codes = {c.get("code") for c in criteria}
    texts, labels, cats = _synthetic_training_data(criteria)
    valid_cats = set(cats)
    used_ids: list[str] = []
    added = 0
    for item in feedback_samples:
        code = str(item.get("criterion") or "").strip()
        text = str(item.get("text") or "").strip()
        if code not in codes or len(text) < 20:
            continue
        cat = str(item.get("category") or "").strip()
        if cat not in valid_cats:
            cat = _default_category_for(code)
        texts.append(text[:40_000])
        labels.append(code)
        cats.append(cat)
        used_ids.append(str(item.get("feedback_id") or ""))
        added += 1
    if added == 0:
        raise ValueError("No approved feedback samples have usable text and a valid criterion.")
    criterion_model, category_model, domain_model = _fit_models(texts, labels, cats)
    trained_at = datetime.now().astimezone().isoformat(timespec="seconds")
    version = f"{MODEL_FEEDBACK_VERSION}-{len(used_ids)}-{hashlib.sha1((trained_at + ','.join(used_ids)).encode()).hexdigest()[:6]}"
    artifact = {
        "signature": signature, "criteria_key": criteria_key, "criterion_model": criterion_model,
        "category_model": category_model, "domain_model": domain_model, "modelVersion": version,
        "trainedAt": trained_at, "feedbackIds": used_ids, "feedbackSamples": added,
        "trainingSamples": len(texts), "corpusVersion": CORPUS_VERSION, "method": "tfidf_logreg_feedback_v2",
    }
    history = _read_history()
    old = _load_active_artifact_for_any()
    if old is not None:
        old_version = str(old.get("modelVersion") or "previous")
        hist = get_settings().model_path / HISTORY_DIR
        archive = hist / f"{re.sub(r'[^A-Za-z0-9_.-]', '_', old_version)}.joblib"
        if _materialize_model(archive) is None:
            _write_artifact(archive, old)
        history.setdefault("archived", {})[old_version] = archive.name
    _write_artifact(_artifact_path(), artifact)
    history["activeVersion"] = version
    history.setdefault("versions", []).append({
        "modelVersion": version, "trainedAt": trained_at, "feedbackSamples": added,
        "feedbackIds": used_ids, "trainingSamples": len(texts), "corpusVersion": CORPUS_VERSION,
        "method": "tfidf_logreg_feedback_v2", "signature": signature, "status": "active",
    })
    _write_history(history)
    _train_model.cache_clear()
    return {
        "modelVersion": version, "trainedAt": trained_at, "feedbackSamples": added,
        "feedbackIds": used_ids, "trainingSamples": len(texts), "artifact": ARTIFACT_FILENAME,
    }


def _default_category_for(code: str) -> str:
    return {
        "C1": "Policy document", "C2": "Course file", "C3": "Attainment sheet", "C4": "Student record",
        "C5": "Faculty record", "C6": "Laboratory record", "C7": "Policy document", "C8": "Policy document",
        "C9": "Policy document",
    }.get(code, "Policy document")


def _get_models(criteria: list[dict]):
    criteria_key = _criteria_key(criteria)
    artifact = _load_active_artifact(criteria_signature(criteria), criteria_key)
    if artifact is not None:
        return artifact["criterion_model"], artifact["category_model"], artifact.get("domain_model")
    return _train_model(criteria_signature(criteria), criteria_key)


def _sub_for(text: str, subs: list[dict], fallback_name: str, code: str) -> tuple[dict, float]:
    if not subs:
        return {"code": f"{code}.1", "label": fallback_name}, 0.0
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.metrics.pairwise import cosine_similarity
    docs = [f"{s.get('code', '')} {s.get('label', '')} {s.get('hint', '')}" for s in subs]
    try:
        vec = TfidfVectorizer(ngram_range=(1, 2), lowercase=True, stop_words="english").fit(docs + [text[:20_000]])
        sims = cosine_similarity(vec.transform([text[:20_000]]), vec.transform(docs))[0]
        idx = int(sims.argmax())
        return subs[idx], float(round(sims[idx], 4))
    except Exception:
        return subs[0], 0.0


def classify_with_model(text: str, file_name: str, category: str, criteria: list[dict],
                        threshold: float = 0.50, margin_threshold: float = 0.08) -> dict:
    """Classify extracted content. Model suggestions always require human review."""
    clean_text = normalize_text(text)[:40_000]
    combined = normalize_text(f"{file_name}\n{clean_text}")
    if not criteria:
        return _baseline_classification(combined, criteria, "No active framework criteria.")
    try:
        artifact = _load_active_artifact(criteria_signature(criteria), _criteria_key(criteria))
        criterion_model, category_model, domain_model = _get_models(criteria)
    except Exception as exc:
        result = _baseline_classification(combined, criteria, f"Model unavailable, keyword baseline used ({exc.__class__.__name__}).")
        result["fallback_reason"] = f"{exc.__class__.__name__}: {str(exc)[:160]}"
        return result

    baseline = baseline_scores(combined, criteria)
    baseline_by_code = {b["criterion_id"]: b for b in baseline}
    meaningful_chars = len(re.sub(r"\s+", "", clean_text))
    insufficient_text = meaningful_chars < 40
    model_input = combined.strip() or "empty document"
    probs = criterion_model.predict_proba([model_input])[0]
    classes = list(criterion_model.classes_)
    order = sorted(range(len(classes)), key=lambda i: -probs[i])
    top_idx = order[0]
    top_code = classes[top_idx]
    top_prob = float(probs[top_idx])
    second_prob = float(probs[order[1]]) if len(order) > 1 else 0.0
    margin = top_prob - second_prob
    crit_by_code = {c.get("code"): c for c in criteria}
    top_crit = crit_by_code.get(top_code, {})
    try:
        cat_probs = category_model.predict_proba([model_input])[0]
        cat_classes = list(category_model.classes_)
        pred_cat = cat_classes[int(cat_probs.argmax())]
        cat_prob = float(cat_probs.max())
    except Exception:
        pred_cat, cat_prob = category or "Other", None

    top_subs = top_crit.get("subcriteria") or []
    best_sub, sub_sim = _sub_for(combined, top_subs, top_crit.get("name", ""), top_code)
    sub_code = best_sub.get("code", f"{top_code}.1")
    sub_item = f"{sub_code} · {best_sub.get('label', top_crit.get('name', ''))}"

    ranked = []
    for idx in order[:4]:
        code = classes[idx]
        crit = crit_by_code.get(code, {})
        subs = crit.get("subcriteria") or []
        sub, _ = _sub_for(combined, subs, crit.get("name", ""), code)
        b = baseline_by_code.get(code)
        ranked.append({
            "criterion_id": code,
            "criterion_name": crit.get("name", ""),
            "sub_code": sub.get("code", f"{code}.1"),
            "sub_item": f"{sub.get('code', f'{code}.1')} · {sub.get('label', crit.get('name', ''))}",
            "model_probability": round(float(probs[idx]), 4),
            "score": round(float(probs[idx]) * 100, 1),
            "keyword_overlap_score": b["score"] if b else 0.0,
            "supporting_terms": b["matched_terms"][:8] if b else [],
        })

    using_feedback = artifact is not None and int(artifact.get("feedbackSamples") or 0) > 0
    domain_probability = None
    ood_prediction = None
    if domain_model is not None:
        try:
            dprobs = domain_model.predict_proba([model_input])[0]
            dclasses = list(domain_model.classes_)
            dmap = {str(c): float(p) for c, p in zip(dclasses, dprobs)}
            domain_probability = round(dmap.get("relevant", max(dmap.values())), 4)
            ood_prediction = "out_of_domain" if dmap.get("out_of_domain", 0.0) >= 0.70 else "relevant"
        except Exception:
            domain_probability, ood_prediction = None, None
    top_baseline = baseline[0]
    # OOD is a review routing signal only; human review is always required.
    irrelevant_likely = bool(
        (domain_probability is not None and domain_probability < 0.45)
        or (top_prob < threshold and top_baseline["score"] < 25 and insufficient_text is False)
    )
    uncertain = bool(top_prob < threshold or margin < margin_threshold)
    supporting_terms = ranked[0]["supporting_terms"]
    snippet = re.sub(r"\s+", " ", clean_text[:500]).strip()
    explanation = (
        f"Trained TF-IDF + logistic-regression model selected {top_code} with an uncalibrated model probability of "
        f"{top_prob * 100:.1f}% (margin over next criterion {margin * 100:.1f}%). "
        f"Leading supporting terms in the extracted content: {', '.join(supporting_terms[:6]) or 'none'}. "
        f"Predicted document category: {pred_cat}. "
        + ("The model is uncertain; human classification is required. " if uncertain else "")
        + ("The extracted text is very short; manual classification is required. " if insufficient_text else "")
        + (f"The out-of-domain detector rates this text relevant to accreditation evidence at {domain_probability * 100:.1f}% "
           f"and flags it as {ood_prediction}. " if domain_probability is not None else "")
        + f"Keyword baseline independently suggested {top_baseline['criterion_id']} at {top_baseline['score']}% overlap. "
        + ("The model was retrained on the synthetic labelled corpus plus approved reviewer feedback; this is a suggestion, not an accuracy guarantee. "
           if using_feedback else
           "The model was trained on a small synthetic labelled corpus; this is a suggestion, not an accuracy guarantee. ")
        + "A human reviewer must verify the mapping before the document counts as evidence."
    )
    return {
        "criterion_id": top_code,
        "criterion_name": top_crit.get("name", ""),
        "sub_item": sub_item,
        "sub_code": sub_code,
        "subcriterion_similarity": sub_sim,
        "predicted_category": pred_cat,
        "document_category": category,
        "category_probability": round(cat_prob, 4) if cat_prob is not None else None,
        "match_score": round(top_prob * 100, 1),
        "model_probability": round(top_prob, 4),
        "probability_kind": "uncalibrated_model_probability",
        "calibrated_probability": None,
        "semantic_similarity": None,
        "keyword_similarity": top_baseline["score"],
        "margin": round(margin, 4),
        "method": "tfidf_logreg_feedback_v2" if using_feedback else "tfidf_logreg_hybrid_v1",
        "model_name": "evident-tfidf-logreg-feedback" if using_feedback else MODEL_NAME,
        "model_version": artifact["modelVersion"] if using_feedback else MODEL_VERSION,
        "training_corpus": FEEDBACK_CORPUS_NAME if using_feedback else CORPUS_NAME,
        "retrained_with_feedback": using_feedback,
        "model_trained": True,
        "rationale": explanation,
        "explanation": explanation,
        "supporting_text": snippet,
        "supporting_terms": supporting_terms,
        "matched_terms": supporting_terms,
        "ranked_candidates": ranked,
        "candidates": [{"criterion_id": r["criterion_id"], "score": r["score"], "sub_item": r["sub_item"]} for r in ranked],
        "human_review_required": True,
        "uncertain": uncertain,
        "insufficient_text": insufficient_text,
        "meaningful_characters": meaningful_chars,
        "domain_probability": domain_probability,
        "domain_prediction": ood_prediction,
        "irrelevant_likely": irrelevant_likely,
        "review_reason": (
            "insufficient_text" if insufficient_text else
            "out_of_domain_likely" if irrelevant_likely else
            "low_confidence_or_margin" if uncertain else "model_suggestion"
        ),
        "subcriterion_method": "deterministic_tfidf_cosine_checklist_match",
        "preprocessing": "unicode_nfc_whitespace_normalisation",
        "classification_status": "uncertain" if uncertain else "suggested",
        "tie": margin < 0.02,
        "baseline_top": {
            "criterion_id": top_baseline["criterion_id"], "score": top_baseline["score"],
            "method": "rule_based_keyword_baseline_v1",
        },
        "probabilities_note": "Scores are uncalibrated logistic-regression probabilities, not calibrated confidence and not semantic similarity.",
    }


def evaluate_model(criteria: list[dict]) -> dict:
    """Evaluate the trained model and keyword baseline on the disjoint synthetic held-out split."""
    from sklearn.metrics import accuracy_score, confusion_matrix, precision_recall_fscore_support

    codes = [c.get("code") for c in criteria]
    code_set = set(codes)
    held = [(code, text) for code, _, text in HELDOUT_SAMPLES if code in code_set]
    if not criteria or not held:
        return {"available": False, "reason": "No active criteria with held-out evaluation samples."}
    try:
        artifact = _load_active_artifact(criteria_signature(criteria), _criteria_key(criteria))
        criterion_model, _, domain_model = _get_models(criteria)
    except Exception as exc:
        return {"available": False, "reason": f"Model unavailable: {exc.__class__.__name__}: {str(exc)[:160]}"}
    using_feedback = artifact is not None and int(artifact.get("feedbackSamples") or 0) > 0
    texts = [normalize_text(t) for _, t in held]
    y_true = [code for code, _ in held]
    y_pred_model = list(criterion_model.predict(texts))
    y_pred_base = []
    for _, text in held:
        scored = baseline_scores(text, criteria)
        y_pred_base.append(scored[0]["criterion_id"] if scored else "C1")
    labels = sorted(code_set)
    acc = float(accuracy_score(y_true, y_pred_model))
    prec, rec, f1, support = precision_recall_fscore_support(y_true, y_pred_model, labels=labels, zero_division=0)
    per_class = [
        {"criterionId": labels[i], "precision": round(float(prec[i]), 3), "recall": round(float(rec[i]), 3),
         "f1": round(float(f1[i]), 3), "support": int(support[i])}
        for i in range(len(labels))
    ]
    macro = precision_recall_fscore_support(y_true, y_pred_model, average="macro", zero_division=0)
    weighted = precision_recall_fscore_support(y_true, y_pred_model, average="weighted", zero_division=0)
    cm = confusion_matrix(y_true, y_pred_model, labels=labels)
    base_acc = float(accuracy_score(y_true, y_pred_base))

    # Probabilities, top-k, rejection and calibration diagnostics on the held-out split.
    classes = list(criterion_model.classes_)
    probs = criterion_model.predict_proba(texts)
    max_probs = [float(max(row)) for row in probs]
    order = [sorted(range(len(classes)), key=lambda i: -row[i]) for row in probs]
    top3 = sum(1 for t, o in zip(y_true, order) if t in [classes[i] for i in o[:3]]) / len(y_true)
    top2 = sum(1 for t, o in zip(y_true, order) if t in [classes[i] for i in o[:2]]) / len(y_true)
    thresholds = {}
    for thr in (0.40, 0.50, 0.60, 0.70):
        accepted = [i for i, p in enumerate(max_probs) if p >= thr]
        correct = sum(1 for i in accepted if y_pred_model[i] == y_true[i])
        thresholds[str(thr)] = {
            "accepted": len(accepted), "coverage": round(len(accepted) / len(y_true), 3),
            "acceptedAccuracy": round(correct / len(accepted), 3) if accepted else None,
            "rejectedForReview": len(y_true) - len(accepted),
        }
    # Expected calibration error (10 bins) and Brier score. Reported as diagnostics only.
    bins: list[list[float]] = [[] for _ in range(10)]
    for p, yp, yt in zip(max_probs, y_pred_model, y_true):
        bins[min(9, int(p * 10))].append((p, 1.0 if yp == yt else 0.0))
    ece = 0.0
    for bucket in bins:
        if bucket:
            ece += len(bucket) / len(y_true) * abs(sum(p for p, _ in bucket) / len(bucket) - sum(c for _, c in bucket) / len(bucket))
    brier = sum((p - (1.0 if yp == yt else 0.0)) ** 2 for p, yp, yt in zip(max_probs, y_pred_model, y_true)) / len(y_true)

    ood_info = {"available": False, "reason": "Out-of-domain model not loaded."}
    if domain_model is not None:
        ood_texts = [normalize_text(t) for t in OOD_HELDOUT_SAMPLES]
        dprob = domain_model.predict_proba(ood_texts + texts)
        dcls = list(domain_model.classes_)
        ood_idx = dcls.index("out_of_domain") if "out_of_domain" in dcls else None
        if ood_idx is not None:
            ood_scores = [float(row[ood_idx]) for row in dprob]
            ood_flagged = sum(1 for p in ood_scores[:len(ood_texts)] if p >= 0.70)
            false_pos = sum(1 for p in ood_scores[len(ood_texts):] if p >= 0.70)
            ood_info = {
                "available": True,
                "heldOutOodSamples": len(ood_texts),
                "oodDetectionRate": round(ood_flagged / len(ood_texts), 3),
                "relevantFalsePositiveRate": round(false_pos / len(texts), 3),
                "threshold": 0.70,
                "note": "Binary TF-IDF + logistic regression relevance detector trained on synthetic out-of-domain text. Routing signal only.",
            }

    # Inference latency: mean and p95 per document (single-threaded, local CPU).
    import statistics
    timings = []
    for t in texts[:40]:
        start = time.perf_counter()
        criterion_model.predict_proba([t])
        timings.append((time.perf_counter() - start) * 1000.0)
    latency = {
        "samplesMeasured": len(timings),
        "meanMs": round(statistics.mean(timings), 2) if timings else None,
        "p95Ms": round(sorted(timings)[max(0, int(len(timings) * 0.95) - 1)], 2) if timings else None,
    }
    errors = [
        {"true": yt, "predicted": yp, "confidence": round(max(p, 0.0), 3)}
        for yt, yp, p in zip(y_true, y_pred_model, max_probs) if yt != yp
    ]
    return {
        "available": True,
        "evaluatedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "model": "evident-tfidf-logreg-feedback" if using_feedback else MODEL_NAME,
        "modelVersion": artifact["modelVersion"] if using_feedback else MODEL_VERSION,
        "method": "tfidf_logreg_feedback_v2" if using_feedback else "tfidf_logreg_hybrid_v1",
        "retrainedWithFeedback": using_feedback,
        "approvedFeedbackSamplesUsed": artifact.get("feedbackSamples", 0) if using_feedback else 0,
        "dataset": {
            "name": FEEDBACK_CORPUS_NAME if using_feedback else CORPUS_NAME,
            "type": "synthetic_curated_templates_plus_approved_feedback" if using_feedback else "synthetic_curated_templates",
            "corpusVersion": CORPUS_VERSION,
            "trainingSamples": len([1 for c, _, _ in TRAIN_SAMPLES if c in code_set]) + len(criteria)
                              + (int(artifact.get("feedbackSamples", 0)) if using_feedback else 0),
            "heldOutSamples": len(held),
            "split": "disjoint wording phrase pools; no document appears in both splits",
            "realInstitutionalData": False,
            "approvedFeedbackIncluded": bool(using_feedback),
            "feedbackReviewedOutOfSample": True,
            "provenance": PROVENANCE,
            "distribution": corpus_stats(),
        },
        "metrics": {
            "accuracy": round(acc, 4),
            "macroPrecision": round(float(macro[0]), 3), "macroRecall": round(float(macro[1]), 3),
            "macroF1": round(float(macro[2]), 3),
            "weightedPrecision": round(float(weighted[0]), 3), "weightedRecall": round(float(weighted[1]), 3),
            "weightedF1": round(float(weighted[2]), 3),
        },
        "perClass": per_class,
        "confusionMatrix": {"labels": labels, "matrix": cm.tolist()},
        "baselineComparison": {
            "method": "rule_based_keyword_baseline_v1",
            "accuracy": round(base_acc, 4),
            "delta": round(acc - base_acc, 4),
            "note": "Both classifiers were scored on the same held-out synthetic split.",
        },
        "topKAccuracy": {"top1": round(acc, 4), "top2": round(top2, 4), "top3": round(top3, 4)},
        "confidenceAnalysis": {
            "reviewThreshold": 0.5,
            "marginThreshold": 0.08,
            "thresholdSweep": thresholds,
            "calibration": {
                "expectedCalibrationError": round(ece, 4), "brierScore": round(brier, 4),
                "calibrated": False,
                "note": "Uncalibrated logistic-regression outputs. Diagnostics only; no post-hoc calibration is applied.",
            },
        },
        "outOfDomainDetection": ood_info,
        "inferenceLatency": latency,
        "misclassifiedSamples": errors[:20],
        "limitations": [
            ("The model includes approved reviewer feedback, but held-out evaluation samples are still author-written synthetic wording, not an independent real institutional test set."
             if using_feedback else
             "Training and evaluation use author-written synthetic samples, not real institutional documents."),
            "Held-out samples test wording variation only; they do not estimate accuracy on real scanned or multilingual institutional records.",
            "Probabilities are uncalibrated logistic-regression outputs and are not an accuracy guarantee.",
            "Criterion metadata from the active framework was added to training, so results are version-specific.",
            "The out-of-domain detector is a synthetic binary relevance model, not a guarantee that an irrelevant file will be rejected.",
        ],
    }
