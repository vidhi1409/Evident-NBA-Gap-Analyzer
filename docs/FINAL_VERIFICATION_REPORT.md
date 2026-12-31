# Evident — Final Verification Report

Date: 29 December 2026 (final production release closure pass). This report lists only observed results. Earlier sections record the 28 December and 29 December startup passes.

## Final production release closure pass (29 December 2026)

Changes:
- **Professional login page:** `src/pages/Login.tsx` rewritten with empty email/password fields, professional placeholders, visibility toggle, validation, generic sign-in failure, forgot-password and recovery-code panels, and neutral product footer. Removed demo account cards, prefilled credentials, visible `evident2026`, `Sign in as …`, hardcoded readiness statistics and XMEGA/Team B branding. Split-screen design preserved. Demo quick-switch removed from the profile menu.
- **Branding cleanup:** `Demo Polytechnic`, `XMEGA`, `Team B`, `prototype` and demo-password references replaced with the configured institution name or neutral product copy in `Shell.tsx`, `App.tsx`, `Dashboard.tsx`, `Reports.tsx`, `lib/pdf.ts`, `SAR.tsx`, `Simulator.tsx`, `Classification.tsx`, `DesignSystem.tsx`, `lib/assistant.ts`, `Help.tsx`, `AdminUsers.tsx` and `package.json`.
- **Malware scanning:** `backend/app/services/malware.py` implements ClamAV `clamd` INSTREAM scanning over TCP. `POST /api/evidence/upload` scans after size/signature checks and before storage; infected files are rejected and audited; when enabled and unavailable the upload is refused. Production startup requires `EVIDENT_MALWARE_SCAN_ENABLED=true`; `/api/health` reports scanner configuration. `docker-compose.yml` adds a `clamav` service and backend/worker configuration. `.env.example` and `backend/.env.example` document the variables.
- **Code splitting:** `src/App.tsx` loads Login and all 30 workspace pages with `React.lazy` and `Suspense`.
- **Dependency lock:** `backend/requirements.lock.txt` (71 pinned versions from the tested venv).

Observed results:
- `npm run typecheck`: exit 0.
- `npm run check:i18n`: exit 0; 2723/2723 static strings, 31/31 dynamic templates, 228 curated HI/MR keys, 45 patterns, 0 uncovered.
- `npm run build`: exit 0. Main JS about 1,232 kB (about 299 kB gzip), down from 2,793.00 kB (713.51 kB gzip). Page chunks include Login 20.95 kB, Dashboard 68.56 kB, Reports 440.82 kB, Charts 435.87 kB. Chunk-size warning remains for the main and Reports chunks.
- Backend SQLite full suite: 93 passed, exit 0 (`backend/data/sqlite_final_release.log`).
- Backend PostgreSQL full suite: 93 passed, exit 0 (`backend/data/pg_final_release.log`).
- Malware tests (`tests/test_malware_scan.py`): 3 passed with a local fake clamd socket server: clean CSV accepted and scanned, EICAR test string rejected with signature and not stored, closed scanner port fails closed, disabled scanner reported. Production settings test now rejects `malware_scan_enabled=False`.
- Browser check on a fresh SQLite database (`EVIDENT_DEMO_ACCOUNTS=false`, Vite dev + backend on 127.0.0.1, Playwright + installed Edge headless): first-time setup page shown with no forbidden strings; `GET /api/auth/bootstrap` -> `{needsBootstrap: true, demoAccounts: false}`; bootstrap POST -> 200, admin role, institution saved; login form values empty with placeholders `Enter your institutional email` / `Enter your password`; empty submit -> `Enter your institutional email address.`; manual sign-in -> `/`, heading `Accreditation readiness`, institution name `Government Polytechnic Final Check` visible; footer `Evident — Accreditation Readiness Platform` and sidebar note present; no XMEGA/Team B/Demo Polytechnic text; wrong password -> `Incorrect email or password.` and stayed on `/login`; 0 page errors, 0 console errors (excluding one favicon-style 404). Screenshots saved during the run in the temp folder, not in the project.
- Limits: live ClamAV daemon and Docker Compose were not run (`docker: command not found`); scanner integration was tested against a protocol-compatible fake server. Browser verification covered the fresh-install login flow, not every page and role after the UI changes.

## Login role visibility refinement (29 December 2026)

Changes:
- `src/pages/Login.tsx`: added an informational `Authorized User Roles` section between the intro sentence and the institutional email field, with three non-clickable cards (Accreditation Coordinator, Department Head, Administrator), each with an olive/cream icon. Removed the redundant `Sign in · Language: हिन्दी / मराठी` text from the intro sentence. The split layout, palette, typography, empty fields, password toggle, forgot-password and recovery-code panels are unchanged. The language selector in `src/components/Shell.tsx` is unchanged.
- `src/lib/i18n.tsx`: added curated Hindi and Marathi labels for the two role names that the static extractor skips as two-word proper-noun patterns. `Authorized User Roles` and `Administrator` are in the generated catalog.
- No backend, database, authentication or permission code was changed.

Observed results (Vite dev + backend on 127.0.0.1, Playwright + installed Edge headless, copy of the local SQLite database in a temp folder):
- Login page: section visible with title `AUTHORIZED USER ROLES`; roles `Accreditation Coordinator`, `Department Head`, `Administrator`; 0 links, buttons, inputs or clickable elements inside the section; email and password empty with placeholders `Enter your institutional email` and `Enter your password`; intro text is exactly `Enter your institutional email address and password.`; no forbidden account names, emails, passwords, XMEGA or Team B text; password toggle, Forgot password? and Use a recovery code present. Empty submit stayed on `/login` with `Enter your institutional email address.` and both fields still empty.
- Localization (stored language set to hi/mr): title `अधिकृत उपयोगकर्ता भूमिकाएँ` / `अधिकृत वापरकर्ता भूमिका`; roles `प्रत्यायन समन्वयक`, `विभाग प्रमुख`, `प्रशासक` (HI) and `मान्यता समन्वयक`, `विभाग प्रमुख`, `प्रशासक` (MR).
- Responsive: 0 px horizontal overflow and all three cards visible at 1440, 1024, 768, 390 and 360 px. Screenshots reviewed for 1440 (EN/HI/MR), 768 and 390.
- Manual authentication through the real form worked for `ananya.rao@demo-polytechnic.edu.in` (coordinator), `rohan.mehta@demo-polytechnic.edu.in` (hod) and `meera.iyer@demo-polytechnic.edu.in` (admin). Each login reached `/` with 0 page errors, and the shell language selector was present. `POST /api/auth/login` returned the matching role for each account. `/admin/users` showed User management only for the admin account, not for coordinator or hod.
- `npm run check:i18n`: exit 0 (2723/2723 static strings, 31/31 templates, 228 curated HI/MR keys, 45 patterns, 0 uncovered). `npm run typecheck`: exit 0. `npm run build`: exit 0 (Login chunk 20.95 kB / 5.75 kB gzip).
- Not rerun: backend test suites (no backend files changed).

## Automated checks (28 December 2026 pass)

| Check | Command | Observed result |
|---|---|---|
| Frontend typecheck | `npm run typecheck` | Exit 0 |
| i18n coverage | `npm run check:i18n` | Exit 0: 2740/2740 static strings, 31/31 dynamic templates, 226 curated HI/MR keys, 45 patterns, 0 uncovered |
| Production build | `npm run build` | Exit 0; fresh `dist/`; main JS 2,793.00 kB (713.51 kB gzip); chunk-size warning only |
| SQLite suite | `cd backend && ./.venv/Scripts/python.exe -m pytest -q -p no:warnings` | 84 passed (`backend/data/sqlite_release_v1.log`) |
| PostgreSQL suite | same with `TEST_DATABASE_URL="postgresql+psycopg://postgres:@127.0.0.1:56115/evident_test"` | 84 passed (`backend/data/pg_release_v1.log`); server started in a background process |
| Alembic (fresh DB) | `DATABASE_URL=sqlite:///./data/_mig_test.db python -m alembic upgrade head` | Exit 0; revision `0006_release_v1`; `users.password_changed_at`, `audit_events.cycle_label`, `password_reset_tokens` present |
| Real OCR | `pytest tests/test_quality_ocr.py -k real_tesseract` (part of full suite) | Passed; engine Tesseract 5.4.0.20240606; `eng`, `hin`, `mar`, `osd` installed |
| Release regression tests | `backend/tests/test_release_v1.py` | 5 passed: production secret rules; localized audit-pack PDFs; audit scope/cycle/framework/explanation; attainment overview + institution settings; password change/recovery/session invalidation |

Note: an early PostgreSQL run produced connection errors because the local server was not accepting connections yet. After the server was confirmed running, the complete suite passed.

## Database startup and upgrade verification (29 December 2026)

Root cause fixed: application startup used `Base.metadata.create_all`, which creates missing tables but never adds new columns or records Alembic revisions. The Windows start script did not run migrations or check health. An older database therefore returned HTTP 500 until a manual migration was run.

Changes:
- `backend/app/startup.py`: waits for database connectivity, takes a migration lock (PostgreSQL advisory lock; SQLite lock file), applies pending Alembic migrations (`upgrade head`), stamps legacy databases without `alembic_version` at baseline `0001_initial` before upgrading, verifies the recorded revision equals head and that every table and column in the models exists. A valid database already at head returns immediately.
- `backend/app/main.py` lifespan calls `prepare_database(engine)`; `/api/health` now includes `schemaRevision`.
- `backend/alembic/env.py` accepts the engine URL passed by startup while keeping CLI behaviour.
- `scripts/start-windows.ps1`: runs `python -m app.startup` first (connectivity, migrations, schema check), aborts before Uvicorn on failure, then starts Uvicorn and polls `/api/health` (up to 30 s), printing backend log lines on failure. `scripts/setup-windows.ps1` uses the same check. `backend/Dockerfile` runs `python -m app.startup` before Uvicorn; `backend/scripts/seed_demo.py` uses it too.
- New tests `backend/tests/test_startup_migrations.py` (6 tests). `backend/tests/test_final_closure.py` due date fixture changed from `2026-12-28` to `2099-12-28` because the old date had passed.

Observed results:
- Full backend suite on SQLite: 90 passed, exit 0 (`backend/data/sqlite_startup_fix.log`).
- Full backend suite on PostgreSQL: 90 passed, exit 0 (`backend/data/pg_startup_fix.log`).
- PowerShell syntax check: `start-windows.ps1` and `setup-windows.ps1` parsed with no errors.
- Fresh installation through `scripts/start-windows.ps1` with a new temp SQLite database: script exit 0; output `Database ready (schema revision 0006_release_v1)` and `Backend health check passed (... schema revision: 0006_release_v1)`; health endpoint returned `schemaRevision: 0006_release_v1`; DB had 11 users, 50 documents and `users.password_changed_at`. Playwright with installed Edge signed in as the coordinator and reached `/` with heading `Accreditation readiness`; no HTTP 5xx responses or page errors.
- Upgrade through `scripts/start-windows.ps1` with an existing revision-`0005_nba2019_attain` SQLite database (missing `password_reset_tokens`, `users.password_changed_at`, `audit_events.cycle_label`, with demo records): script upgraded to `0006_release_v1`, health passed, records preserved (users 11, departments 5, documents 50, gaps 21, framework_versions 4, snapshots 3 before and after), new column/table present; Edge browser login reached the dashboard, no HTTP 5xx responses or page errors.
- Both browser checks logged one HTTP 404 console message (static asset); no page errors and no 500 responses.

Limit: the startup script was verified with SQLite on Windows. The PostgreSQL migration path is covered by the 90-test PostgreSQL suite; Docker runtime was still not available.

## Production-mode clean-start smoke test

Environment: `EVIDENT_ENVIRONMENT=production`, `EVIDENT_DEMO_ACCOUNTS=false`, random 48-byte JWT secret, fresh SQLite database and storage paths, empty site data.

Observed (`backend/data/_prod_smoke.py`):
1. `GET /api/health` → 200, `environment: production`, OCR available with `eng`, `hin`, `mar`.
2. `GET /api/auth/bootstrap` → `needsBootstrap: true`, `demoAccounts: false`.
3. `POST /api/auth/bootstrap` with institution, first administrator, cycle `2026-27`, framework `fw-nba-2019`, department CSE → 200.
4. State after bootstrap: 1 user, 1 department, 0 documents, active framework `fw-nba-2019`, institution name saved.
5. `POST /api/auth/demo-login` → 403.
6. Change password → 200; old token → 401; token returned by change → 200.
7. Forgot password → generic message.
8. Admin recovery code → 200; reset password → 200; token from before the reset → 401; login with the new password → 200.

The smoke database and files were removed afterwards. `validate_production_settings` also rejects empty, short, default and highly repetitive secrets and demo accounts in production (unit test).

## Localized PDF verification

- The audit pack was generated for department CSE in `en`, `hi` and `mr` from the same scoped data.
- Each pack contained `readiness_report.pdf`; manifest `locale` matched the request.
- Hindi and Marathi PDFs contain Devanagari digits and an embedded `Noto Serif Devanagari` font; the English PDF has no Devanagari digits.
- PDFs were rendered to PNG and visually inspected: correct conjunct shaping, readable tables, no missing glyphs, no clipped columns, page footer present.
- An invalid language value returns 422.
- PDF sizes were about 39 kB (English), 60 kB (Hindi) and 60 kB (Marathi).
- JSON and CSV inside the pack stay canonical.

## Browser smoke test (Playwright with installed Microsoft Edge, headless)

Environment: isolated demo SQLite database, backend `127.0.0.1:8011`, Vite dev server `127.0.0.1:5199`, viewport 1440×900 for the route pass. Script: `scripts/browser-smoke.mjs` (optional; needs `playwright` and Edge).

Observed:
- Coordinator sign-in succeeded; 24 coordinator routes loaded with a visible heading and content, no blank pages: `/`, `/departments`, `/evidence`, `/upload`, `/queue`, `/classification`, `/conflicts`, `/criteria`, `/gaps`, `/recommendations`, `/attainment`, `/scoring`, `/simulator`, `/tasks`, `/reminders`, `/notifications`, `/progress`, `/progress/milestones`, `/reports`, `/sar`, `/mock-visit`, `/audit`, `/settings`, `/help`.
- The only HTTP 500 found was `GET /api/attainment/overview`; it was fixed (see below) and covered by a regression test.
- Language switch through the UI selector: English → Hindi → Marathi → English; selection persisted after reload. Hindi/Marathi dashboard text contained Devanagari characters (4473 / 4420) and Devanagari digits.
- Change-password dialog opened from the profile menu.
- Forgot-password panel and recovery-code panel opened on the login page.
- Administrator issued a 32-character one-time recovery code in User management; the user reset the password through the browser form; the notice was shown; sign-in with the new password succeeded.
- Six widths checked on the dashboard: 1440, 1280, 1024, 768, 390 and 360 px. Horizontal overflow was 0 px for 1440–390 px and 13 px at 360 px (top-bar wordmark). The wordmark is now hidden below `sm`; the 360 px width was not re-measured after that CSS change.

Limits of this browser pass: it did not click every button or form in every role; it did not test file upload through the browser; only the coordinator and admin flows listed above were exercised in a real browser.

## Audit pack verification

`test_insights_and_scope.py` and `test_release_v1.py` verify:
- faculty gets 403; invalid department/programme gets 422; mismatched programme/department gets 422; invalid language gets 422;
- ZIP contains README, manifest, `readiness_report.pdf`, readiness JSON, evidence index CSV/JSON, versions, gaps, attainment, snapshots, audit history and SAR drafts;
- every file checksum in `manifest.json` matches SHA-256 of the archive member;
- only scope-consistent records are included: other-cycle datasets, other-framework datasets, other-cycle/other-framework snapshots, other-cycle audit events, other-department documents and institution-level gaps are excluded;
- readiness JSON explanation reports the same department scope (`maxMarks` 875 for department scope);
- only CSE verified documents appear in department scope; an uploaded real PDF is included as a file;
- second scoped pack with `programmeId=cse-dip` reports department CSE and contains a PDF;
- audit log records “Audit pack generated”.

## OCR verification

Real Tesseract tests cover rendered English, Hindi, Marathi, mixed-language images, scanned PDF, skewed scan and blurred image checks. Tesseract 5.4.0 is installed on this machine with `eng`, `hin`, `mar`, `osd`. Unit tests cover OCR language metadata, preprocessing, confidence and reprocessing.

## AI evaluation

The existing TF-IDF + logistic regression classifier is preserved. Tests verify evaluation metrics (accuracy, macro precision/recall/F1, weighted F1, confusion matrix output, baseline comparison) on the curated **synthetic** dataset and verify that limitations state the dataset is synthetic and not an accuracy guarantee. No real institutional labelled corpus was available; no real-world accuracy is claimed.

## Attainment, scoring and eligibility verification

- Attainment tests cover import, calculation, inconsistency detection, correction, recalculation and applying attainment inputs to scoring rules; the overview endpoint now has its own regression test.
- Official 2019 framework tests verify criterion marks total 1000, activation, department scoring scope (C1–C7, max 875), eligibility input handling, and official decision null.
- Eligibility boundary tests cover 599/600/749/750, 60% mandatory-criterion boundary, missing admissions, missing FSR, invalid inputs, and maximum marks.
- UVP tests cover explainability, traceability, reliability separation and permissions, early warnings, planner effort and simulation, department snapshot scope, audit pack scope and PDF.

## Defects fixed in this pass

- Audit pack scope: gaps restricted to active framework criteria; attainment filtered by cycle/programme/framework; snapshots filtered by cycle/framework/programme; audit history filtered by cycle; score explanation receives department scope and permission checks.
- `GET /api/attainment/overview` HTTP 500 fixed (department code and missing course table).
- 360 px top-bar overflow reduced by hiding the mobile wordmark.
- Password-change session invalidation is now deterministic (`pwc` session stamp), including changes within the same second.
- Institution name is exposed and editable by administrators.
- Stale "prototype/browser-only authentication" copy corrected on User management and Settings.

## Independent archive verification

Archive: `release/Evident_Production_Release_v1.0.zip` (194 files, 5,979,818 bytes).

- File-list check (`backend/data/_verify_pkg.py`): no absolute, parent or backslash paths; no leaked `node_modules`, `.venv`, caches, `.env`, logs, databases, `backend/data` or `release` files; no missing required files; 22 `dist/` files including `dist/index.html`; 52 `src/` files including `src/data/seed.ts`.
- Extracted to `C:/Users/Vidhi Daryani/AppData/Local/Temp/evident_release_check`.
- Frontend in the extracted folder: `npm ci` exit 0; `npm run build` exit 0 (main JS 2,797.88 kB / 714.46 kB gzip; chunk-size warning only).
- Backend in the extracted folder with a brand-new virtual environment (`python -m venv` in a temp folder): `pip install -r backend/requirements.txt` exit 0; fresh SQLite `DATABASE_URL=sqlite:///./data/_fresh_check.sqlite python -m alembic upgrade head` exit 0; `pytest -q -p no:warnings` ran 84 tests, exit 0.
- Limit: the checks ran on the same Windows machine as the workspace, not on a separate clean operating system or clean Docker host.
- Defect found and fixed during this check: the builder excluded `src/data` because the folder was named `data`; the exclusion rule now removes only root `data/` and `backend/data/`.

## Final archive verification (29 December 2026)

Archive: `release/Evident_Final_Production_Release.zip`. Exact byte size and SHA-256 are recorded in `release/Evident_Final_Production_Release.sha256`, written after the final archive build (the archive contains this report, so the checksum is kept outside it).

- File-list check: no absolute, parent or backslash paths; no leaked `node_modules`, `.venv`, caches, `.env`, logs, databases, `backend/data` or `release` files; no missing required files; 80 `dist/` files including `dist/index.html`; 52 `src/` files including `src/data/seed.ts`; includes `backend/requirements.lock.txt`, `backend/app/services/malware.py` and `backend/tests/test_malware_scan.py`.
- Extracted to `C:/Users/Vidhi Daryani/AppData/Local/Temp/evident_release_check`.
- Frontend in the extracted folder: `npm ci` exit 0; `npm run build` exit 0; main JS 1,231.82 kB (299.00 kB gzip); Reports chunk 440.82 kB.
- Backend in the extracted folder with a brand-new virtual environment: `pip install -r backend/requirements.lock.txt` exit 0; fresh SQLite `alembic upgrade head` exit 0; full `pytest -q -p no:warnings` ran 93 tests, exit 0.
- Limit: checks ran on the same Windows machine, not on a separate clean operating system or clean Docker host.

## What was not verified

- **Docker Compose runtime:** Docker CLI is not available in this environment (`docker: command not found`). Compose, Dockerfiles and nginx config were reviewed; the frontend production build and production-mode native start were verified separately.
- **Live SMTP delivery:** no institutional SMTP account supplied. Reset-code email sending was not exercised against a live server. Configuration, scheduling, test message and logging paths exist; live delivery awaits credentials.
- **Live ERP sync:** no institutional ERP endpoint or credentials supplied. Connector is tested with controlled test data only.
- **Native translation quality:** generated Hindi/Marathi strings passed coverage checks, not certified human proofreading. Some backend-generated narratives and stored seed content still appear in English in Hindi/Marathi views (for example long warning descriptions and gap titles).
- **Remaining interaction browser audit:** not every button, form, role, upload or dialog was exercised in a real browser. Mobile upload through a physical camera was not tested.
- **Performance benchmarks:** no network latency or throughput measurements were taken. Bundle size was measured (main JS 1,231.82 kB / 298.98 kB gzip after code splitting); the Vite chunk-size warning remains for the main and Reports chunks.
- **Live malware scanner:** ClamAV integration was verified with a protocol-compatible local fake clamd server, not a live ClamAV daemon (Docker unavailable).
- **Restore drill on production volumes:** backup/restore is covered by tests in isolated storage; no production volume restore was run.
- **360 px wordmark fix:** the header CSS change was made after the 13 px overflow measurement and was not re-measured in a browser. The archive-independent build and the earlier 390–1440 px measurements remain valid.
