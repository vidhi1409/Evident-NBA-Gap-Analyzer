# AI/ML Technical Report

Version: AI/ML v2.0 (30 December 2026). All numbers below come from executed runs on this machine,
not from estimates. The training and evaluation data is **synthetic**; no real institutional records
were available. Results are not a real-world accuracy claim.

## 1. Architecture

| Component | Type | Implementation |
|---|---|---|
| Text preprocessing | Deterministic | `app/services/classifier.py::normalize_text` (Unicode NFC, control/zero-width removal, dash/quote/ligature folding, whitespace collapse; keeps Devanagari and numbers) |
| Evidence classifier | Trained ML | TF-IDF word (1,2) + char_wb (3,5) features, Logistic Regression (C=6, class_weight=balanced) |
| Category classifier | Trained ML | Same feature family, Logistic Regression |
| Out-of-domain detector | Trained ML | Binary TF-IDF + Logistic Regression relevance model (relevant vs out_of_domain) used as a review routing signal only |
| Keyword baseline | Deterministic | Preserved `rule_based_keyword_baseline_v1` (term overlap, not a probability) and fallback when the model is unavailable |
| Subcriterion suggestion | Deterministic | TF-IDF cosine similarity between text and active framework subcriterion checklist wording (`subcriterion_method = deterministic_tfidf_cosine_checklist_match`) |
| Probability meaning | Uncalibrated | Logistic-regression outputs, labelled `uncalibrated_model_probability`; never presented as calibrated accuracy or semantic similarity |
| OCR | Deterministic engine | Tesseract via `app/services/documents.py::ocr_image_advanced` (eng+hin+mar), preprocessing and real confidence when returned |
| Document quality | Deterministic rules | `assess_quality`, persisted findings with category, severity, message, recommendation |
| Attainment validation | Deterministic | `app/services/attainment.py`; configurable weights (default 30/70 is a configurable policy, not claimed as universal NBA method) |
| Gap detection | Deterministic rules | `app/services/engine.py`, `automatic_reanalysis`, verified-replacement requirement |
| Recommendations | Deterministic, DB-grounded | `app/services/advisories.py::build_recommendations` |
| Evidence-linked assistant | Deterministic intent matching + DB-grounded answer generation | `app/services/advisories.py::answer_question`; no external LLM |
| Governance / retraining | Controlled pipeline | Approved feedback only, artifact versioning, history, rollback |

## 2. Preprocessing and multilingual handling

- Same `normalize_text` is applied inside the model pipeline (`preprocessor=normalize_text`) for training,
  evaluation and inference, so preprocessing is consistent.
- The tokenizer keeps Latin and Devanagari characters and numerical values/codes.
- Hindi/Marathi phrases are included in the synthetic corpus; the model uses character n-grams, which help
  Devanagari spelling variation. English stop-word removal is applied to the word n-gram branch; the
  character branch preserves Devanagari tokens.
- `insufficient_text` is flagged when meaningful extracted characters are below 40.
- Long documents are truncated to 40,000 characters for classification (documented bound).

## 3. Uncertainty, thresholds and human review

- Existing review threshold 0.50 and margin threshold 0.08 are preserved for API/frontend compatibility.
- Evaluation at 0.50: 87.8% of held-out synthetic samples accepted, accepted accuracy 100%, 23 sent to review.
- Evaluation at 0.70: 73.0% accepted, accepted accuracy 100%, 51 sent to review.
- Probability calibration was measured (ECE 0.226, Brier 0.083) and is poor; **no post-hoc calibration is applied**.
  Uncalibrated probability disclosure is preserved everywhere.
- Out-of-domain detection: 83.3% of held-out synthetic OOD texts flagged at threshold 0.70; 0% false positives
  on held-out relevant texts. This is a routing signal, not a rejection guarantee.
- Human review is mandatory for every upload. A model score never verifies evidence.

## 4. Model selection and training

- Baseline TF-IDF + Logistic Regression architecture preserved.
- Nine lightweight candidates were compared with 5-fold stratified CV on the training split and the disjoint
  held-out split (see `MODEL_EVALUATION_REPORT.md`). Logistic Regression C=6 balanced was retained because it
  matches the best held-out result, keeps probability output for ranking, and preserves API compatibility.
- Training uses the synthetic corpus plus active framework criterion metadata (9 documents). Model artifact is
  signature-checked against the active framework criteria; a mismatch safely falls back to in-memory training.
- Saved base artifact: `backend/model_artifacts/active_classifier.joblib` (3.1 MB, version 1.0.0, 603 training
  samples, includes domain model). Build with `backend/scripts/train_classifier.py`.

## 5. Human-in-the-loop and controlled retraining

- Correction creates a `ClassificationFeedback` row; model is unchanged.
- Coordinator/admin approves or rejects feedback. Rejected feedback is excluded.
- Retraining requires `confirm=true` and at least `minSamples` approved samples.
- New artifact is saved atomically; prior active artifact is archived under `model_path/history/`.
- Model history is stored in `model_path/model_history.json` with version, timestamp, feedback IDs, training
  sample count and latest evaluation summary. History/rollback endpoints:
  `GET /api/classification/models`, `POST /api/classification/rollback`.
- Rollback restores an archived artifact or clears to the base model. All retrain/rollback actions write audit
  events. A degraded synthetic score is reported as a warning (`degradedWarning`) while explicit confirmation
  remains the authorization.
- Retrained artifacts are used only for the exact framework criteria signature they were trained on.

## 6. Deployment and security

- No external AI APIs or LLM calls. All inference is local CPU.
- Model loading uses joblib from the configured model directory; corrupted/incompatible artifacts are ignored
  and the deterministic in-memory model is trained instead.
- Role checks: classification feedback/retrain/history/rollback are coordinator/admin only.
- Files remain in protected storage; extracted text is only returned by department-scoped evidence endpoints.
- Reproduce: `backend/scripts/train_classifier.py`, `backend/scripts/evaluate_classifier.py`,
  `backend/scripts/evaluate_ocr.py`.

## 7. Known limitations

- Corpus is synthetic and generated from curated phrase pools; near-duplicate checks show zero exact overlap
  and zero cross-split 5-word shingle Jaccard > 0.6, but it is not real institutional data.
- Held-out accuracy (~99.5%) reflects clean synthetic wording and must not be quoted as real-world accuracy.
- Hindi/Marathi evaluation is a subset of the synthetic held-out split; no native-proofread real corpus exists.
- No labelled scanned/handwritten corpus; OCR validation uses fixtures and derived degraded images.
- Probabilities are uncalibrated; no post-hoc calibration is claimed.
- Out-of-domain model is synthetic and catches 83.3% of held-out synthetic OOD texts.
- Subcriterion selection is deterministic checklist matching, not a trained multi-label model.
- Real-world deployment requires institution-approved labelled documents and a fresh evaluation.
