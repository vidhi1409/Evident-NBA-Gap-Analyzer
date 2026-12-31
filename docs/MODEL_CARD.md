# Model Card — Evident Evidence Classifier

## Model details

- Name: `evident-tfidf-logreg` (base) / `evident-tfidf-logreg-feedback` (feedback-retrained)
- Version: `1.0.0` base; feedback versions `2.0.0-feedback-<n>-<hash>`
- Type: TF-IDF (word 1-2 grams + character 3-5 grams) + Logistic Regression (C=6, class_weight=balanced)
- Companion models: category classifier (same family), binary out-of-domain relevance detector
- Output: criterion suggestion (C1-C9), subcriterion via deterministic checklist cosine match, ranked candidates,
  predicted category, uncalibrated probabilities, margin, explanation, supporting terms, OOD routing flag
- Runtime: local CPU, scikit-learn 1.9.1, joblib artifact; no external API

## Intended use

Suggest an NBA criterion for uploaded accreditation evidence so a coordinator can review it faster.
Suggestions never verify evidence and never assign marks. Human review is mandatory.

## Out-of-scope use

- Official NBA scoring or accreditation decisions
- Automatic approval or verification of evidence
- Evaluating staff or students
- Handwriting recognition
- Any use on real documents without institutional validation of accuracy

## Training data

Synthetic v2 corpus: 594 corpus documents (9 criteria) + 9 active framework metadata documents = 603 training
samples; 189 held-out samples from disjoint phrase pools; 32 out-of-domain train and 30 held-out texts.
English, Hindi/Marathi Devanagari and mixed records; some OCR-noise examples. See `DATASET_DOCUMENTATION.md`.

## Evaluation (synthetic held-out split)

- Accuracy 0.9947; macro F1 0.995; weighted F1 0.995
- Top-2 / Top-3 accuracy 1.0000 / 1.0000
- Keyword baseline accuracy 0.7302 (delta +0.2646)
- Per-class F1: C1 1.000, C2 0.977, C3 1.000, C4 1.000, C5 0.976, C6 1.000, C7 1.000, C8 1.000, C9 1.000
- One misclassification: true C5 predicted C2 at probability 0.273
- Calibration diagnostics: ECE 0.226, Brier 0.083 — probabilities are uncalibrated and not calibrated confidence
- Out-of-domain: 83.3% detection on synthetic held-out OOD; 0% false positives on held-out relevant texts
- Latency: mean ~3.3 ms/document, p95 ~4.8 ms/document on local CPU
- The active model includes framework metadata, which is why the deployed evaluation shows 0.9947 rather than
  the 1.000 of the comparison candidate without metadata.

## Limitations and risks

- Synthetic training and evaluation data; real institutional accuracy is unknown.
- Vocabulary overlap across criteria in real documents will be harder than the synthetic split.
- Probabilities are uncalibrated; do not treat high probability as certainty.
- Hindi/Marathi handling relies on Devanagari terms and character n-grams; no real multilingual evaluation.
- OOD detector misses some out-of-domain texts (16.7% on synthetic held-out OOD).
- Feedback retraining uses small approved sets; degraded synthetic scores are warned but activated only by
  explicit coordinator/admin confirmation. Rollback is available.

## Ethical, privacy and security notes

- No institutional documents leave the server; no external LLM or paid AI API.
- Model artifacts are version-signature checked and loaded locally; corrupt artifacts are ignored.
- Feedback, retraining, history and rollback require coordinator or administrator role.
- No personal data in the synthetic corpus.

## Reproduce

From `backend/`:
```
.venv/Scripts/python.exe scripts/train_classifier.py
.venv/Scripts/python.exe scripts/evaluate_classifier.py
.venv/Scripts/python.exe scripts/evaluate_ocr.py
```
