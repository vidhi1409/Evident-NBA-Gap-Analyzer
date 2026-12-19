# Evident Phase 2 — final status

Last updated: 19 December 2026.

## What is complete and verified

- Typed framework rules (`backend/app/services/rules.py`): declarative validation for
  `evidence_requirement`, `quantitative`, `qualitative` and `attainment`; unknown fields/inputs
  rejected; `externally_validated` cannot be set from the framework editor; validation status is
  `demo_provisional`, `source_declared` or `externally_validated`. Rule diff (`rulesAdded`,
  `rulesRemoved`, `rulesChanged`) and cycle-scoped activation impact are implemented.
- Evidence-driven scoring (`backend/app/services/engine.py`): rule-based, hybrid and baseline
  modes; separate `evidenceCompleteness`, internal readiness, provisional marks, validated marks,
  what-if (`kind=what_if`) and `officialDecision: null`; verified evidence only; duplicate content
  counted once; missing inputs produce `not_calculable` with missing input names; eligibility,
  weighted/ratio calculations, qualitative reviewer authorisation, score inputs and qualitative
  assessments per framework/cycle/programme.
- Granular reminders: `missing_subcriterion` with `subCode`/`evidenceType`, criterion-level
  `missing_document` only when no verified evidence exists, expired/expiring documents, outdated
  academic year, configurable due-soon and expiry lead days (including `0`), auto-resolve and
  dedupe. Email is real SMTP only when configured; delivery is unverified because no SMTP server
  is configured.
- Quality and OCR: configurable document-type content templates, short readable documents pass
  with a low-severity note, OCR preprocessing/deskew/language capability, page-wise OCR up to
  `EVIDENT_OCR_MAX_PAGES`, real confidence only when returned by Tesseract, failed/skipped pages
  recorded, processing history stored, `GET /api/system/ocr` and `/api/health` report real
  capability. Tesseract is still not installed on this machine, so real OCR remains unverified.
- Model-based classification: local scikit-learn TF-IDF (word + char n-grams) + logistic
  regression trained on an author-written **synthetic** corpus; keyword baseline preserved as
  comparison and fallback; ranked candidates, supporting terms/text, uncalibrated probability,
  uncertainty flag, human corrections stored as feedback (not auto-retrained); model evaluation
  endpoint reports held-out metrics, confusion matrix and limitations.
- ERP REST connector: read-only GET sync with page/offset/cursor/none pagination, incremental
  watermark, mapping validation, preview-only import, sync logs, retry, cancellation, and SSRF
  protection (private/loopback/link-local/reserved hosts, credentials in URL, redirects and
  non-http(s) schemes blocked by default). Verified only against in-test synthetic HTTP services;
  no live ERP vendor connection exists.
- Frontend: Scoring & evidence readiness page (rule results, inputs, qualitative form, what-if),
  framework typed-rule JSON editor with templates and validation status/rule diff display,
  classification model panel/candidates/uncertainty, reminder subcriterion/evidence type and
  expiry lead days, OCR capability panel in Settings, ERP REST sync tab with logs/preview/retry/
  cancel, updated Help content, expanded Hindi/Marathi dictionaries and `npm run check:i18n`.
- Migration `0002_phase2_rules_ai_connector.py` is non-destructive and is applied to the local
  development SQLite database (`backend/data/evident.db`) and local development PostgreSQL
  database (bundled pgserver, current port in `backend/data/postgres_uri.txt`).

## Test and build results

- Backend SQLite: `47 passed, 1 skipped` (skipped test requires a real Tesseract engine).
- Backend PostgreSQL (test database): `47 passed, 1 skipped`.
- Frontend: `npm run typecheck` passed; `npm run build` passed (existing large-chunk warning);
  `node scripts/check-i18n.mjs` passed.

## Remaining limits (honest)

- Official NBA diploma framework and SAR documentation were not supplied. Scoring is provisional
  and the default framework is labelled as a demonstration configuration.
- Tesseract is absent locally. Real English/Hindi/Marathi OCR and real confidence values were not
  verified with the engine; OCR paths were tested with mocks and the real-engine test skips.
- The classifier is trained only on a small synthetic corpus. Its metrics do not estimate accuracy
  on real institutional or scanned multilingual documents.
- Deep explanatory text on older frontend pages still uses English; navigation, shell, shared
  statuses, the Scoring page and updated controls are translated.
- SMTP is not configured; reminder email delivery is unverified.
- No live ERP vendor credentials exist; the REST connector is tested only against synthetic
  in-process services.
- Screenshots/browser click-through of the updated UI were not part of the automated checks.
  Run `npm run dev -- --port 5180 --host 127.0.0.1` with the backend on port 8000 to inspect it.
