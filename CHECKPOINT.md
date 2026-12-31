# Evident final release checkpoint

Last updated: 29 December 2026 (final production release closure pass).

## Current status

- Requirement traceability matrix: `docs/REQUIREMENTS_TRACEABILITY.md`.
- Final verification report: `docs/FINAL_VERIFICATION_REPORT.md`.
- Presentation guide: `docs/PROJECT_UNDERSTANDING_GUIDE.md`.
- Deployment guide: `docs/DEPLOYMENT_GUIDE.md`.
- Clean production release archive: `release/Evident_Final_Production_Release.zip` (built by `scripts/build_submission.py`; excludes dependencies, caches, runtime databases, secrets and raw PostgreSQL data, while keeping frontend source such as `src/data/seed.ts`). The earlier `release/Evident_Production_Release_v1.0.zip` and `release/Evident_Final_Submission_2026-12-27.zip` are kept for reference.

## Final production release closure pass (29 December 2026)

- **Professional login page:** `src/pages/Login.tsx` now has empty email and password fields, placeholders `Enter your institutional email` and `Enter your password`, password visibility toggle, inline validation, generic invalid-credentials error, forgot-password and recovery-code panels. Demonstration account cards, prefilled credentials, the visible `evident2026` password, the `Sign in as …` button, hardcoded readiness percentages and the XMEGA/Team B footer were removed. The split-screen olive/cream layout is preserved. The demo quick-switch block was removed from the profile menu in `Shell.tsx`. A later refinement (same day) adds a non-interactive `Authorized User Roles` section (Accreditation Coordinator, Department Head, Administrator) between the intro text and the email field, localized in EN/HI/MR, and removes the redundant `Sign in · Language: हिन्दी / मराठी` text; the shell language selector is unchanged.
- **Branding removal:** user-facing `Demo Polytechnic`, `XMEGA`, `Team B`, `prototype` and demo-password copy were replaced in the login page, shell header/sidebar/footer, dashboard, reports, PDF footer, SAR drafts, simulator export, classification viewer, design-system footer, assistant answers, Help FAQ and User management placeholder. Institution names now come from `state.settings.institutionName`. XMEGA/Team B attribution stays in README and project documents.
- **Malware scanning:** new `backend/app/services/malware.py` scans upload bytes with ClamAV `clamd` INSTREAM after file-size and signature checks and before storage. Infected files are rejected and audited; an enabled-but-unavailable scanner fails closed. Production startup now requires `EVIDENT_MALWARE_SCAN_ENABLED=true`. `docker-compose.yml` adds a `clamav` service (`clamav/clamav:stable`, volume `evident_clamav`) and wires backend/worker env (`EVIDENT_CLAMAV_HOST=clamav`, port 3310). `/api/health` reports `malwareScan` configuration. New tests: `backend/tests/test_malware_scan.py` (clean upload passes, EICAR test string rejected and not stored, scanner outage fails closed, disabled scanner reported).
- **Frontend code splitting:** `src/App.tsx` uses `React.lazy` + `Suspense` for Login and all 30 workspace pages. Production build: main JS 1,231.82 kB (298.98 kB gzip), down from 2,793.00 kB (713.51 kB gzip); separate page chunks including Dashboard 68.56 kB, Reports 440.82 kB, Charts 435.87 kB, Login 19.54 kB.
- **Dependency lock:** `backend/requirements.lock.txt` records the 71 exact package versions from the tested virtual environment.

| Check (29 December 2026) | Result |
|---|---|
| SQLite full suite | 93 passed, exit 0 (`backend/data/sqlite_final_release.log`) |
| PostgreSQL full suite | 93 passed, exit 0 (`backend/data/pg_final_release.log`) |
| New malware tests | 3 passed; `test_release_v1.py` updated for mandatory production malware scanning (8 tests total in the two targeted runs) |
| Frontend | `npm run typecheck` exit 0; `npm run check:i18n` exit 0 (2723/2723 static, 31/31 dynamic templates, 228 curated HI/MR keys, 45 patterns); `npm run build` exit 0 (Login chunk 20.95 kB / 5.75 kB gzip) |
| Browser, fresh database (Edge headless, Playwright) | First-time setup page shown; no forbidden demo strings; bootstrap 200 (admin, institution saved); login form values empty; placeholders correct; empty submit -> `Enter your institutional email address.`; manual login -> `/` heading `Accreditation readiness`; institution name shown; footer/sidebar neutral; wrong password -> `Incorrect email or password.` and stays on `/login`; 0 page errors, 0 console errors (404 excluded) |
| Login role visibility refinement (29 December 2026) | `Authorized User Roles` section visible with 3 informational cards and 0 clickable elements; fields still empty with correct placeholders; intro text `Enter your institutional email address and password.`; no role names, emails or passwords shown; HI/MR labels localized (प्रत्यायन समन्वयक / मान्यता समन्वयक, विभाग प्रमुख, प्रशासक); 0 px horizontal overflow at 1440, 1024, 768, 390 and 360 px; manual form login worked for coordinator, hod and admin; `/api/auth/login` returned the matching role; only admin could open User management. |
| Docker / live ClamAV daemon | Not run: Docker CLI unavailable (`docker: command not found`). Scanning protocol verified with a local fake clamd server, not a live ClamAV engine. |
| Final archive | `release/Evident_Final_Production_Release.zip`; exact byte size and SHA-256 are in `release/Evident_Final_Production_Release.sha256` (written after packaging). Package check clean (80 dist files, 52 src files, seed present, no leaks); clean extraction `npm ci` exit 0, `npm run build` exit 0, fresh venv `pip install -r requirements.lock.txt` exit 0, fresh SQLite Alembic exit 0; extracted backend pytest result in the verification report. |

## Startup and schema safety pass (29 December 2026)

- `backend/app/startup.py` is the single database startup path: connectivity check with retries, cross-worker migration lock (PostgreSQL advisory lock, SQLite lock file), pending Alembic migrations, baseline stamp for legacy databases without `alembic_version`, schema verification against all models, and head-revision check. A database already at head with a valid schema returns immediately.
- The FastAPI lifespan calls `prepare_database(engine)` on every start, so no route serves requests before the schema is current. `GET /api/health` reports `schemaRevision`.
- `scripts/start-windows.ps1` runs `python -m app.startup` before Uvicorn, starts Uvicorn, polls `/api/health` until it passes, and reports failure with the last log lines. `scripts/setup-windows.ps1` uses the same check. The Docker backend CMD runs `python -m app.startup` before Uvicorn. No manual migration command is needed after an update.
- New tests: `backend/tests/test_startup_migrations.py` (6 tests): fresh database, upgrade from revision `0005_nba2019_attain` with records preserved, legacy database without `alembic_version` stamped and upgraded, idempotent start, schema mismatch detection, health schema revision.
- Fixed a date-expired test fixture in `backend/tests/test_final_closure.py` (task due date `2026-12-28` was in the past).

| Check (29 December 2026) | Result |
|---|---|
| SQLite full suite | 90 passed (`backend/data/sqlite_startup_fix.log`), then 93 passed in the final pass |
| PostgreSQL full suite | 90 passed (`backend/data/pg_startup_fix.log`) |
| Startup script + fresh database + browser | `scripts/start-windows.ps1`: `Database ready (schema revision 0006_release_v1)`; health ok with `schemaRevision`; Edge login reached coordinator dashboard (`Accreditation readiness`), no HTTP 500. Fresh DB had 11 users and 50 documents (demo accounts enabled for the isolated test). |
| Startup script + old revision-0005 database + browser | Auto-upgraded to `0006_release_v1`; records preserved before/after: users 11, departments 5, documents 50, gaps 21, framework_versions 4, snapshots 3; new column and table present; Edge login reached the dashboard, no HTTP 500. |
| PowerShell syntax | `start-windows.ps1` and `setup-windows.ps1` parse with no errors |
| Browser console note | A single HTTP 404 console message appeared (static asset/favicon); no 5xx responses and no page errors. |

## Verified results in this pass (28 December 2026)

| Check | Result |
|---|---|
| Backend pytest — SQLite | 84 passed |
| Backend pytest — PostgreSQL | 84 passed |
| Alembic upgrade head on fresh SQLite | exit 0; revision `0006_release_v1`; new columns and table present |
| Real OCR | Tesseract 5.4.0.20240606, `eng`, `hin`, `mar`, `osd` installed; real OCR tests passed |
| `npm run typecheck` | passed |
| `npm run check:i18n` | 2740/2740 static, 31/31 dynamic templates, 226 curated HI/MR keys, 45 patterns, 0 uncovered |
| `npm run build` | passed; fresh `dist/` (main JS 2,793.00 kB / 713.51 kB gzip; chunk-size warning only) |
| Production clean-start smoke | `/api/health` 200 production; bootstrap needed; first-admin bootstrap 200; active framework `fw-nba-2019`; institution name saved; demo login 403; password change/reset flow; old session tokens 401 after change and after reset |
| Localized audit-pack PDF | English, Hindi and Marathi PDFs generated from the scoped pack; Devanagari font embedded; Devanagari digits present; pages rendered and visually inspected |
| Browser smoke (Playwright + installed Edge, demo database) | 24 coordinator routes loaded with no blank page; language switch EN→HI→MR→EN; Devanagari digits in HI/MR; change-password dialog; forgot/recovery panels; admin recovery code → browser reset → login; six viewport widths checked (overflow 0 px from 1440 to 390; 13 px at 360 before header fix) |
| Independent archive install (extracted to a clean temp folder) | Frontend `npm ci` exit 0; `npm run build` exit 0 (main JS 2,797.88 kB / 714.46 kB gzip); fresh Python venv `pip install -r backend/requirements.txt` exit 0; fresh SQLite `alembic upgrade head` exit 0; `pytest -q` 84 tests exit 0 |
| Docker | Docker CLI still unavailable (`docker: command not found`); compose not executed |

## Changes in this pass

### Smart audit pack scoping
- `audit_pack` now validates language (`en`/`hi`/`mr`, else 422).
- Gaps are limited to criteria in the active framework version and to programme criteria for department scope.
- Attainment datasets are filtered by department, selected cycle (`academic_year`), programme and active framework.
- Snapshots are filtered by exact cycle label, active framework, programme and department.
- Audit history is filtered by cycle label (plus legacy cycle-less system events), in addition to department.
- Score explanation receives the same department scope as the main score calculation; `/api/scoring/explain` accepts `departmentId`, checks role/department permission and returns 403/404 as appropriate.
- `AuditEvent` now stores `cycle_label` (migration `0006_release_v1`).

### Localized downloadable PDF
- `backend/app/services/readiness_pdf.py` rewritten: PyMuPDF HTML layout with automatic Noto Serif Devanagari embedding and shaping.
- Report headings, summary labels, criterion names (C1–C9), priorities, statuses, eligibility/outcome labels, modes, disclaimers and numerals are localized for English, Hindi and Marathi.
- Devanagari digits are used in Hindi/Marathi PDFs. Institutional data (gap titles, framework label) stays as recorded.
- The audit pack accepts `lang` and stores `locale` in the manifest. JSON/CSV stay canonical.
- Generated PDFs are compact (about 39–60 kB) and paginate with repeated page footers.

### Account security
- `POST /api/auth/change-password`: requires current password, rejects reuse, updates Argon2 hash, invalidates earlier sessions, writes audit.
- `POST /api/auth/forgot-password`: generic response for known and unknown addresses, rate limited, sends a one-time code only when institutional SMTP is configured; records the request.
- `POST /api/auth/reset-password`: verifies hashed one-time token, expiry and single use, updates password, invalidates all earlier sessions and all unused tokens.
- `POST /api/admin/users/{id}/recovery-code`: administrator-only assisted recovery when SMTP is unavailable; token stored only as SHA-256 hash, valid 30 minutes, shown once.
- JWT now carries a password-change session stamp (`pwc`); any change or recovery ends older sessions even within the same second.
- New table `password_reset_tokens` and `users.password_changed_at` (migration `0006_release_v1`).
- Frontend: Change password dialog in the profile menu; Forgot password and recovery-code forms on the login page; Issue recovery code action in User management with a one-time code dialog.

### Production hardening
- `validate_production_settings` now requires a JWT secret of at least 32 characters, rejects the development default, empty/short secrets and highly repetitive secrets, and refuses demo accounts in production.
- Institution name is exposed in the workspace state and editable by administrators in Application settings; non-admin updates are ignored by the API.
- Settings and account copy that described browser-only demo authentication was corrected.

### Defect found by independent archive check and fixed
- `scripts/build_submission.py` excluded every folder named `data`, which removed `src/data/seed.ts` from the ZIP and broke a fresh frontend build from the archive. The rule now excludes only runtime data folders (`data/` at the root and `backend/data/`). The rebuilt archive includes 52 `src/` files (including `src/data/seed.ts`) and passed a clean extraction install and build. The verification script `backend/data/_verify_pkg.py` (`data` path rule) was corrected the same way.

### Defect found by browser smoke and fixed
- `GET /api/attainment/overview` returned HTTP 500 (`Department` has no `code`; `models.Course` did not exist). Fixed to use department IDs and derive courses from recorded attainment datasets. Regression test added.
- Top bar at 360 px overflowed by 13 px because of the brand wordmark; the wordmark is now hidden below `sm`.

## Earlier verified work retained

- Official 2019 and 2026 frameworks, attainment service and UI, automatic re-analysis, department-scoped snapshots, UVP1–6, task focus fix, reminders, backup/restore, ERP/SMTP integration, reporting, SAR drafting, mock visit, localization and Devanagari numerals.
- Clean production onboarding, demo data opt-in, official reference frameworks only.

## AI/ML v2 upgrade (30 December 2026)

- Synthetic corpus expanded from 54 train / 27 held-out to 594 train (+9 framework metadata = 603 used) / 189 held-out, plus 32/30 out-of-domain texts. Languages: English, Hindi/Marathi Devanagari, mixed; OCR-noise variants; document forms include short, long, bullets, tables and letters. Split phrase pools are disjoint; 0 exact overlap and max 5-word shingle Jaccard 0.25 across splits. See `docs/DATASET_DOCUMENTATION.md`.
- Classifier: preserved TF-IDF + Logistic Regression; added shared NFC/whitespace normalization inside the model pipeline, class-balanced weighting, binary out-of-domain relevance model, insufficient-text flag and explicit deterministic subcriterion method. Base artifact trained at `backend/model_artifacts/active_classifier.joblib` (version 1.0.0, includes OOD model).
- Actual held-out evaluation (synthetic): accuracy 0.9947, macro F1 0.995, weighted F1 0.995, baseline 0.7302, top-2/top-3 1.0/1.0; one error C5→C2 at probability 0.273; ECE 0.226/Brier 0.083 (uncalibrated, no calibration claim); threshold sweep reported; OOD detection 83.3% with 0% false positives; mean latency ~3.3 ms/document. Candidate comparison (MNb, ComplementNB, LinearSVC, SGD, LogReg variants) in `docs/MODEL_EVALUATION_REPORT.md`.
- Real OCR validation (Tesseract 5.4, eng+hin+mar): 11 cases incl. low-res, blur, 4° rotation, low light, JPEG, table/numbers, multilingual and 2-page scanned PDF; CER/WER 0.0 on all fixtures; real confidence 90–96; handwriting unsupported. See `docs/OCR_VALIDATION_REPORT.md`.
- Controlled retraining: added persisted model history and evaluation summaries (`model_history.json`) plus `GET /api/classification/models` and `POST /api/classification/rollback` (coordinator/admin, audited); rollback restores archived or base model; retrain response reports before/after held-out accuracy and `degradedWarning`.
- Frontend Classification review no longer fabricates preview extracts or alternative similarity scores. It fetches stored extracted text from `/api/evidence/{id}`, shows the stored backend rationale, real ranked candidates and OCR/quality notes. Removed unused legacy mock assistant `src/lib/assistant.ts`; corrected stale “demonstration similarity” copy.
- Regression tests added in `backend/tests/test_ai_ml_v2.py` (corpus size/no-leakage, normalization, evaluation fields, OOD routing, history/rollback, role checks). Updated stale fixed due dates in one task test that fell into the past on 30 Dec 2026.
- New docs: `AI_ML_TECHNICAL_REPORT.md`, `MODEL_EVALUATION_REPORT.md`, `DATASET_DOCUMENTATION.md`, `OCR_VALIDATION_REPORT.md`, `AI_ML_TEST_RESULTS.md`, `MODEL_CARD.md`. Release archive: `release/Evident_AI_ML_Production_Release_v1.0.zip`.

## Remaining external dependencies and honest limits

1. Institutional SMTP account and real ERP test endpoint.
2. Labelled institutional document corpus for independent classifier evaluation (current evaluation is synthetic).
3. Native Hindi/Marathi proofreading; some backend-generated narrative text (gap titles, recommendation sentences, seed content) is shown in English after DOM translation coverage ends.
4. NBA authority confirmation for the 2026 C4.1 proportional assumption and company-specified 2019 eligibility thresholds.
5. Docker host run (`docker compose up -d --build`) because Docker CLI is unavailable in this environment.
6. Real mobile camera/low-bandwidth device test and assistive-technology audit were not performed.
7. Performance benchmarks were not measured; the main JS chunk is large.
