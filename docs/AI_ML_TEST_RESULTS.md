# AI/ML Test Results

All results below are from executed commands on this Windows machine on 30 December 2026.

## Backend suites

| Suite | Command | Result |
|---|---|---|
| SQLite full backend suite | `cd backend && ./.venv/Scripts/python.exe -m pytest -q -p no:warnings` | Exit 0 — **98 tests** (93 previous + 5 new AI/ML v2 tests) |
| PostgreSQL full backend suite | `TEST_DATABASE_URL="postgresql+psycopg://postgres:@127.0.0.1:56115/evident_test" ... pytest -q -p no:warnings` | Exit 0 — **98 tests** |
| Focused classification/OCR tests | `tests/test_classification.py tests/test_classification_retrain.py tests/test_quality_ocr.py` | Exit 0 — 18 passed (including real Tesseract tests) |
| AI/ML v2 tests | `tests/test_ai_ml_v2.py` | Exit 0 — 5 passed |

Note: one existing task-workflow test used fixed due dates that became past dates on 30 December 2026.
The test dates were updated to January 2027 without changing any assertion intent. No assertions were weakened.

New v2 tests cover: corpus size/provenance/no split leakage; Unicode/Devanagari/number preservation;
evaluation fields (top-k, calibration disclosure, OOD, latency); OOD document review routing versus normal
evidence; model history, evaluator summary, role restrictions and rollback to base and archived versions.

## Frontend checks

| Check | Result |
|---|---|
| `npm run typecheck` | Exit 0 |
| `npm run i18n:extract` + translate + `npm run check:i18n` | Exit 0 — 2694/2694 static strings, 31/31 dynamic templates, 45 pattern rules, 0 uncovered; 228 curated HI/MR keys |
| `npm run build` | Exit 0 — Login chunk 20.95 kB (5.75 kB gzip), main 1,220.83 kB (296.45 kB gzip) |

## Actual OCR validation

`backend/scripts/evaluate_ocr.py` exit 0; Tesseract 5.4 with `eng`, `hin`, `mar` installed.
11 cases (clean EN/HI/MR/mixed, 50% low-resolution, mild blur, 4° rotation, low light, JPEG artifacts,
table/numeric records, 2-page scanned PDF): **CER 0.0000 and WER 0.0000 for all 11 cases**, real confidence
90.0–96.0, zero failed cases. See `OCR_VALIDATION_REPORT.md`. Handwriting is not supported.

## Model evaluation and comparison

`backend/scripts/evaluate_classifier.py` exit 0. Synthetic held-out split (189 samples) using the official
2019 framework criteria JSON:

- Active model: accuracy 0.9947, macro F1 0.995, weighted F1 0.995, top-2/top-3 1.0000/1.0000.
- Keyword baseline on the same split/config: 0.7302. (On the default seeded framework in a clean install,
  the measured baseline is 0.9418 while model accuracy stays 0.9947 — results are framework-version specific.)
- Candidates (5-fold CV macro F1 / held-out): LogReg C=6 balanced 1.000/1.000; LogReg C=6 unweighted 1.000/1.000;
  MultinomialNB 1.000/1.000; ComplementNB 1.000/1.000; SGD log_loss 1.000/1.000; LogReg C=1/C=3/C=10 and
  LinearSVC 1.000/0.9947.
- Calibration diagnostics: ECE 0.226, Brier 0.083 — uncalibrated, no calibration claim.
- OOD detector: 83.3% detection on 30 synthetic held-out OOD texts, 0% false positives on held-out relevant texts.
- Slices: Devanagari/mixed 90 samples accuracy 1.0000; OCR-noise English 27 samples accuracy 1.0000.
- Latency: mean ~3.3 ms/document, p95 ~4.8 ms/document on local CPU.
- One misclassification: true C5 predicted C2 at probability 0.273.

## Browser-based E2E check (Playwright, Edge headless)

Temporary copy of the demo database, application backend on 127.0.0.1:8012 with packaged model artifact,
Vite dev server on 127.0.0.1:5201. A newly generated PDF ("browser faculty evidence") was uploaded through the
API, processed by the worker (extraction → classification C5 at 97.2%, domain probability 0.989, status review),
then reviewed in the browser as the coordinator:

- Login worked; `/classification` loaded; uploaded record selected from the queue.
- Stored extracted text containing "Unique Accreditation Workshop Attendance 98765" was displayed (`hasExtractedText: true`).
- Forbidden fabricated content strings were absent (`forbidden: []`): no "synthetic supporting extract", no
  "No real OCR or language-model extraction", no "illustrative demonstration scores".
- "Classification explanation" tab showed the stored backend rationale ("Rationale stored by the backend" and
  "Trained TF-IDF + logistic-regression model" true); "Extraction & quality note" tab showed extraction and
  quality fields (`hasExtractionNote: true`); ranked candidates were present.
- Zero page errors. Screenshot inspected: layout, olive/cream styling, queue, explanation panel and quality note
  render correctly.

## Clean release extraction check

`release/Evident_AI_ML_Production_Release_v1.0.zip` was extracted to a fresh temp folder:

- `npm ci` exit 0; `npm run build` exit 0.
- Fresh SQLite database created and seeded in the extracted folder; packaged artifact
  `model_artifacts/active_classifier.joblib` copied to the configured model dir and **loaded successfully**
  (`artifactLoaded: true`, version 1.0.0, OOD model present).
- Newly uploaded PDF processed: extracted 283 characters, classified C5 at 96.0% confidence, domain probability
  0.9859, status `review`, human review required.
- Model endpoint available: held-out accuracy 0.9947 (default seeded framework baseline 0.9418); model history
  active version 1.0.0.
- Fresh virtualenv `pip install -r requirements.lock.txt` was not repeated in this pass; the existing project
  virtualenv interpreter was used against the clean extracted code folder.

## Not executed / pending external validation

- Real institutional labelled corpus evaluation (synthetic only).
- Live Docker Compose stack and live ClamAV daemon (Docker CLI unavailable); ClamAV covered by fake-server tests.
- Live SMTP and ERP credentials.
- Native Hindi/Marathi proofread; real scanned/handwritten document ground truth.
- Full accessibility audit, mobile device/camera test, load/latency benchmark on production hardware.
- 2026 C4.1 proportional assumption and 2019 eligibility thresholds await NBA authority confirmation.
