# Evident development checkpoint — 18 December 2026

This file records the exact state of the Phase 2 work so development can resume tomorrow
without guessing what works and what does not.

## Baseline

- Last committed baseline before this checkpoint: `e125e27`
  (frontend connected to FastAPI backend, Phase 1 complete, 25/25 tests passed on SQLite and PostgreSQL).
- New dependency installed in `backend/.venv` and added to `backend/requirements.txt`:
  `scikit-learn>=1.5` (also installs numpy/scipy/joblib). No frontend dependency changes yet.

## Completed in this phase (code written, not all verified yet)

1. **Typed framework rules (backend)**
   - `backend/app/services/rules.py`: typed rule definitions and validation. Rule types:
     `evidence_requirement`, `quantitative`, `qualitative`, `attainment`. Calculation methods:
     `ratio_scaled`, `linear_scale`, `weighted_components`. Rules are validated data, not
     executable code. Unknown fields, unknown/undeclared inputs, unknown subcriterion targets,
     rule marks above the criterion maximum, and attempts to set `externally_validated` are rejected.
   - `framework_validation_status()` reports `demo_provisional`, `source_declared` or
     `unvalidated`; `official` is always false unless recorded as external. Admin publishing
     or entering a source reference never makes a framework official.
   - `FrameworkCriterion.rules` JSON column, `FrameworkVersion.validation_status` and
     `programme_scope` columns; framework create/update/submit/publish/activate include rules.
   - Impact preview now reports `rulesAdded`, `rulesRemoved`, `rulesChanged`.
   - Activation is scoped to the chosen cycle; it records `activationImpact` with newly missing
     evidence keys and preserves historical calculations and other cycles.

2. **Evidence-driven scoring (backend)**
   - `backend/app/services/engine.py` `compute_scores()` supports mixed/baseline/rule-based modes.
   - Criteria with rules execute typed rules per department/programme scope. Criteria without
     rules keep the original demonstration baseline (640/1000 behaviour preserved).
   - Separate outputs: `evidenceCompleteness`, `internalReadiness`/`readiness`, `provisionalMarks`,
     `validatedMarks`, what-if (`kind=what_if`), and `officialDecision` (always null).
   - Verified evidence only; pending/archived/rejected never count. Byte-identical content is
     counted once across evidence requirements of a rule (`duplicatesExcluded`).
   - Quantitative/attainment rules return `not_calculable` with `missingInputs` when required inputs
     are absent; eligibility conditions produce `not_eligible`; formulas and input traces are recorded.
   - Qualitative rules need an authorised recorded assessment; otherwise `pending_verification`.
   - New tables: `score_inputs`, `qualitative_assessments`, `classification_feedback`, `erp_sync_logs`.
   - New columns on `score_calculations`: `programme_id`, `basis`, `framework_validation_status`.
   - New endpoints in `operations.py`:
     `GET/PUT /api/scoring/inputs`, `GET/POST /api/scoring/qualitative`,
     `GET /api/scoring/current?programmeId=`, enriched history and what-if.

3. **Granular reminders (backend)**
   - `generate_reminders()` now creates per-subcriterion `missing_subcriterion` reminders with
     `sub_code` and `evidence_type`; criterion-level `missing_document` remains for completely
     empty criteria. Verified evidence must match the subcriterion code and academic year.
   - New conditions: `expired_document`, `outdated_academic_year`, configurable lead days for
     tasks/gaps (`reminderLeadDays`) and expiry (`reminderExpiryLeadDays`).
   - Reminder email uses real SMTP only when configured; `POST /api/reminders/test-email` added.
     Email delivery remains unverified because no SMTP server is configured here.
   - Reminder columns added: `sub_code`, `evidence_type`, `email_sent_at`.

4. **Document quality and OCR (backend)**
   - `backend/app/services/documents.py` rewritten pipeline:
     - Context-aware quality templates per document type (faculty record, student result,
       attendance, policy, attainment, course file, lab record, general), configurable through
       the `qualityTemplates` setting. Missing required content is reported with field-level
       recommendations. Short readable documents are no longer flagged as poor quality; only a
       low-severity `limited_text` note is added and status stays `passed` when nothing else fails.
     - OCR: orientation, grayscale, contrast, mild noise reduction, deskew preprocessing;
       language selection from real installed Tesseract languages; real mean confidence only when
       Tesseract returns it; page-wise OCR for long PDFs (no 12-page cap; bounded by
       `ocrMaxPages` default 100 and per-page timeout), failed/skipped pages recorded.
     - Scanned PDF pages that are successfully OCR'd are not counted as blank.
     - `Document.ocr_meta` and `Document.processing_history` record engine, languages,
       preprocessing, confidence, failed pages and reprocessing attempts.
     - `GET /api/system/ocr` and `/api/health` report real OCR availability and language data.
   - **Tesseract is still not installed on this Windows machine** (`ocrAvailable: false`).
     OCR code paths that need the engine were not verified with the real engine here.

5. **Model-based classification (backend)**
   - `backend/app/services/classifier.py` and `classification_corpus.py`:
     TF-IDF (word + char n-grams) with logistic regression, trained locally on a curated
     **synthetic** labelled corpus. Keyword baseline preserved as `rule_based_keyword_baseline_v1`
     for comparison and fallback.
   - Output includes predicted category, criterion, subcriterion, ranked candidates, uncalibrated
     model probabilities (explicitly not calibrated, not semantic similarity), keyword similarity,
     supporting text/terms, uncertainty flag (`classification_status`), and mandatory human review.
   - Human corrections are stored in `classification_feedback` on review `correct`.
   - Endpoints: `GET /api/classification/model` (real held-out evaluation metrics, confusion
     matrix, per-class metrics, baseline comparison, limitations), `GET /api/classification/feedback`.
   - Existing `test_documents.py` assertion was updated to the new model expectations.

6. **ERP REST connector foundation (backend)**
   - `backend/app/services/erp_connector.py`: read-only GET sync with page/offset/cursor/no
     pagination, field mapping validation, incremental watermark support, preview import (never
     auto-commit), sync logs, failure messages, retry, cancellation.
   - SSRF protection: private/loopback/link-local/reserved addresses, non-http(s) schemes,
     embedded credentials and redirects are blocked by default. `EVIDENT_ERP_ALLOW_PRIVATE_HOSTS`
     exists only for isolated synthetic test services.
   - Endpoints: `GET /api/erp/syncs`, `POST /api/erp/connections/{id}/sync`,
     `GET /api/erp/syncs/{id}`, `POST /api/erp/syncs/{id}/retry`,
     `POST /api/erp/syncs/{id}/cancel`. Existing `/api/erp/connections/{id}/test` now validates URLs.
   - No real ERP vendor was connected; this is a generic connector tested only when tests run.

7. **Non-destructive migration**
   - `backend/alembic/versions/0002_phase2_rules_ai_connector.py` adds new tables and nullable/
     defaulted columns only. It has **not yet been applied** to the local development SQLite or
     PostgreSQL databases.

8. **Tests**
   - `backend/tests/test_documents.py` updated for the model classifier.
   - New `backend/tests/test_rules_scoring.py` covers rule validation, rule-based scoring, partial
     evidence, duplicate exclusion, quantitative inputs/eligibility/attainment, qualitative roles,
     what-if separation, rule diff, cycle scope and validation status.

## Verification status (be honest)

- Baseline 25 tests passed on SQLite before classifier got activated.
- After fixing classifier training, a full run showed **one failure**: the old
  `test_documents.py` assertion expecting the keyword baseline method. That assertion was then
  updated and `test_rules_scoring.py` was added, but the suite has **not been rerun since**.
- The new `test_rules_scoring.py` has never been executed yet.
- PostgreSQL tests have not been rerun after these changes.
- Local dev SQLite/PostgreSQL databases need `alembic upgrade head` before the app runs again.
- Frontend has not been changed yet; production `dist/` is still from the previous phase.
- Tesseract OCR with real English/Hindi/Marathi samples was not verified in this environment.

## Pending work for the next session

1. Apply migration 0002 to local dev SQLite and PostgreSQL; restart backend/frontend if needed.
2. Run backend tests on SQLite, fix failures (likely `test_rules_scoring.py` details), then run
   the same suite on PostgreSQL.
3. Write remaining automated tests still required:
   - granular reminders (partial subcriteria, expired/outdated, auto-resolve, dedupe, lead days);
   - quality and OCR (short clear document passes, missing content fields, low-res/blurry,
     corrupted/encrypted, long multi-page scanned PDF, OCR failure/retry, mocked languages,
     real Tesseract test skipped when engine is missing);
   - AI classification (unseen content, ranked candidates, uncertain state, human correction
     feedback, metrics vs keyword baseline);
   - ERP REST connector against an in-test synthetic HTTP service (pagination, incremental,
     SSRF block, failure, retry, cancellation, authorization);
   - optional frontend i18n coverage check.
4. Frontend work:
   - Framework page: edit typed rules (evidence requirements, quantitative inputs, qualitative
     reviewer settings, eligibility, scope), show validation status and rule diff;
   - Scoring pages: show rule results, missing inputs, inputs entry, qualitative assessment form,
     separate readiness/evidence completeness/provisional/validated/what-if labels;
   - Classification page: show model method, uncalibrated probability warning, ranked candidates,
     supporting text, uncertainty, model evaluation metrics and feedback count;
   - OCR status display (engine/languages/missing language data) and new quality issue fields;
   - Reminders: subcriterion/evidence type display, expiry/outdated filters, lead-day settings;
   - ERP page: REST sync form, sync logs, preview/commit/retry/cancel, SSRF note;
   - i18n: extend dictionaries and `t()` usage across all pages, add translation coverage script,
     verify Hindi/Marathi layouts. This is still largely undone.
   - Update Help content for OCR/AI/rules/multilingual/scoring.
5. Update `README.md`, `.env.example` files and implementation summary.
6. Rebuild `dist/` (fresh production build), run browser smoke checks, commit final state.
7. Commit/push: not pushed; only local commits.

## Environment notes

- Workspace: `C:\Users\Vidhi Daryani\.config\freebuff-desktop\local-projects\ec26150c-cab5-4127-9adf-e7234a4c131a`
- Backend tests (SQLite): `cd backend && ./.venv/Scripts/python.exe -m pytest -q`
- PostgreSQL test run:
  `export TEST_DATABASE_URL="$(cat backend/data/postgres_uri.txt | sed 's#/evident#/evident_test#')"`
- PostgreSQL dev URI: `backend/data/postgres_uri.txt` (port 55793).
- The desktop connection dropped several times; background dev servers may have stopped.
  Restart commands are in the earlier summary/README:
  - backend: `cd backend && DATABASE_URL="$(cat data/postgres_uri.txt)" ./.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000`
  - frontend: `npm run dev -- --port 5180 --host 127.0.0.1`
