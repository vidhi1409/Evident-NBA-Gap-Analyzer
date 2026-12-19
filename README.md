# Evident — NBA Evidence Gap Analyzer

Evident is an accreditation-readiness workspace for polytechnic institutions, built for **Demo Polytechnic** as part of the **XMEGA Internship Program · Team B**. It started as an approved React front-end prototype and now runs on a real **FastAPI + PostgreSQL** backend with real document storage, extraction, quality checks, typed framework rules, evidence-driven provisional scoring, reminders, tasks, backup/restore, an ERP REST connector and support tickets.

> **Demonstration data and provisional scoring.** Institutions, people, seed evidence, marks and readiness values are synthetic. Evident is an internal readiness assistant and not an official NBA tool. The official NBA framework and SAR rules were **not supplied**, so the active framework is an explicitly labelled demonstration configuration and every score is **provisional**. Eligibility is **not confirmed**.

## Stack

- **Frontend:** React 19, TypeScript, Vite 7, Tailwind CSS v4, React Router, Recharts, jsPDF. Same approved olive/cream design system, layout, branding and navigation as the prototype.
- **Backend:** Python 3.11+, FastAPI, SQLAlchemy 2, Alembic, Pydantic, PyJWT, Argon2 password hashing, PyMuPDF, pypdf, python-docx, openpyxl, Pillow, pytesseract (Tesseract adapter), scikit-learn (local TF-IDF + logistic regression classifier), psycopg 3, httpx, cryptography.
- **Database:** PostgreSQL in production. SQLite is a development fallback when `DATABASE_URL` is not set.
- **Jobs:** a DB-backed `jobs` table with a background scheduler thread in the API process and a standalone worker (`backend/app/worker.py`). No extra broker is needed.

## Local development

### 1. Backend

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate      macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env                  # edit secrets and DATABASE_URL (Windows: copy .env.example .env)
alembic upgrade head                  # create/upgrade schema
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

- On first start the backend seeds the synthetic workspace (departments, 11 users, frameworks `fw-2-4` demo/provisional active and `fw-2-3` archived, 50 seed evidence records, gaps, milestones, settings, baseline score calculation). Subsequent starts do not reseed.
- API docs: `http://127.0.0.1:8000/docs` (disabled only if you disable it in settings). Health check: `GET /api/health`.
- Without PostgreSQL you can run with the SQLite fallback: set `DATABASE_URL=sqlite:///./data/evident.db` (default in `.env.example`).
- This machine has no system PostgreSQL or Docker. Local PostgreSQL is provided through the `pgserver` Python package:

  ```bash
  cd backend
  .venv/Scripts/python.exe scripts/dev_postgres.py        # keeps running; prints data/postgres_uri.txt
  DATABASE_URL="$(cat data/postgres_uri.txt)" .venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
  ```

- **OCR:** Tesseract is optional. The OCR adapter calls the `tesseract` binary (configure `EVIDENT_TESSERACT_CMD` or put it on `PATH`). It preprocesses images (grayscale, contrast, mild noise reduction, deskew, orientation), uses only installed language data from `EVIDENT_OCR_LANGUAGES`, runs page-wise OCR on long scanned PDFs up to `EVIDENT_OCR_MAX_PAGES` and reports real mean confidence only when Tesseract returns it. Tesseract is **not installed on this machine**, so real OCR is unverified here. Without it image-only uploads end with a real failure or quality finding (`ocr_unavailable_or_failed`, `ocr_error`); nothing is faked. Digital PDF, DOCX, XLSX and CSV extraction works without Tesseract. `GET /api/system/ocr` and the Application settings page show the real engine and language capability.

### 2. Frontend

```bash
npm install
npm run dev -- --port 5180 --host 127.0.0.1
```

Open `http://127.0.0.1:5180`. Vite proxies `/api` to `http://127.0.0.1:8000` in development. For a non-default backend target set `EVIDENT_API_TARGET`. Port 5173 was already used by another project on this machine, so 5180 is used here.

Other scripts: `npm run typecheck`, `npm run build`, `npm run preview`, `npm run check:i18n` (checks that every literal key passed to `t('...')` exists in both Hindi and Marathi dictionaries).

### Demo accounts

All demo accounts use the password **`evident2026`**. The login page also has one-click buttons for the three main accounts. Passwords are stored only as Argon2 hashes and are never returned by the API.

| Role | Name | Email |
| --- | --- | --- |
| Accreditation Coordinator | Ananya Rao | `ananya.rao@demo-polytechnic.edu.in` |
| Department Head (Computer Engineering) | Rohan Mehta | `rohan.mehta@demo-polytechnic.edu.in` |
| Administrator | Meera Iyer | `meera.iyer@demo-polytechnic.edu.in` |
| Faculty (Computer Engineering) | Priya Sharma | `priya.sharma@demo-polytechnic.edu.in` |

Signed-in users can switch between the three main accounts from the profile menu. To see the Faculty experience, sign out and sign in as Priya Sharma (or add a faculty user in User management and sign in with the same default password).

## Environment variables

### Backend (`backend/.env`, see `backend/.env.example`)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` (also accepted as `EVIDENT_DATABASE_URL`) | PostgreSQL DSN (`postgresql+psycopg://user:pass@host:5432/evident`) or SQLite fallback |
| `EVIDENT_JWT_SECRET` | Long random secret for signing access tokens |
| `EVIDENT_JWT_EXPIRE_MINUTES` | Token lifetime (default 480) |
| `EVIDENT_CORS_ORIGINS` | Comma-separated allowed browser origins (include the Vercel URL in production) |
| `EVIDENT_MAX_UPLOAD_MB` | Per-file upload limit (default 25) |
| `EVIDENT_STORAGE_DIR`, `EVIDENT_BACKUP_DIR` | Protected storage and backup folders (must be outside any public web root) |
| `EVIDENT_TESSERACT_CMD`, `EVIDENT_OCR_LANGUAGES` | Optional OCR binary path and requested languages (`eng+hin+mar` by default) |
| `EVIDENT_OCR_MAX_PAGES`, `EVIDENT_OCR_PAGE_TIMEOUT_SECONDS` | Page-wise OCR limit for long scanned PDFs (default 100) and per-page timeout (default 45s) |
| `EVIDENT_ERP_ALLOW_PRIVATE_HOSTS` | Keep `false` in production. Only set `true` for an isolated synthetic test ERP on a private address; the REST connector blocks private/internal targets by default (SSRF protection) |
| `EVIDENT_SCHEDULER_ENABLED`, `EVIDENT_REMINDER_INTERVAL_SECONDS` | In-process background scheduler and reminder check interval |
| `EVIDENT_BACKUP_INTERVAL_HOURS`, `EVIDENT_BACKUP_RETENTION_DAYS` | Automatic backup policy defaults |
| `EVIDENT_EMAIL_ENABLED`, `EVIDENT_SMTP_HOST`, `EVIDENT_SMTP_PORT`, `EVIDENT_SMTP_FROM` | Optional email reminders. In-app reminders work without SMTP; the email toggle and send/test buttons stay disabled until the server is configured with `EVIDENT_EMAIL_ENABLED=true`, a host and a from address |
| `EVIDENT_SMTP_USER`, `EVIDENT_SMTP_PASSWORD` | Optional SMTP login credentials. Keep these in server environment variables only; they are never returned to the browser or saved in the database |
| `EVIDENT_SMTP_STARTTLS`, `EVIDENT_SMTP_SSL`, `EVIDENT_SMTP_TIMEOUT_SECONDS` | Transport security. STARTTLS is used when the server offers it (default true); set `EVIDENT_SMTP_SSL=true` for implicit TLS on port 465. Timeout defaults to 15 seconds |
| `EVIDENT_MODEL_DIR` | Local folder for the classifier artifact created by controlled retraining from approved reviewer feedback (default `./data/models`) |
| `EVIDENT_PG_DUMP_PATH`, `EVIDENT_PSQL_PATH` | Optional explicit paths to PostgreSQL client tools |
| `EVIDENT_DEMO_DATE` | Reference date used by the seeded demo cycle |

### Frontend (root `.env`, see `.env.example`)

| Variable | Purpose |
| --- | --- |
| `VITE_API_URL` | Public origin of the FastAPI backend for production builds (empty in local development; Vite proxies `/api`) |
| `EVIDENT_API_TARGET` | Local development proxy target (default `http://127.0.0.1:8000`) |

## Production deployment

### Backend (PostgreSQL + FastAPI + worker)

1. Create a PostgreSQL database and set `DATABASE_URL` in the service environment. Set a long random `EVIDENT_JWT_SECRET`.
2. Install dependencies and run `alembic upgrade head`.
3. Run the API with a production server, e.g. `uvicorn app.main:app --host 0.0.0.0 --port 8000` (or behind Gunicorn/Nginx). Ensure `EVIDENT_STORAGE_DIR` and `EVIDENT_BACKUP_DIR` are on persistent storage and outside the web root.
4. Install the PostgreSQL client tools (`pg_dump`, `psql`) on the server so **Backup & recovery** can dump and restore PostgreSQL. Without them the backup screen reports that backups cannot complete; it never marks a failed backup as successful.
5. Optional: run `python -m app.worker` as a separate worker process. The API also runs a scheduler thread unless `EVIDENT_SCHEDULER_ENABLED=false`.
6. Set `EVIDENT_CORS_ORIGINS` to the deployed frontend origin(s).
7. Optional: install Tesseract on the server for image OCR.
8. Download important backups off-server from **Backup & recovery**. The default local backup folder is on the same machine as the database.

### Frontend (Vercel)

1. Import the repository in Vercel (framework preset: Vite; build command `npm run build`; output `dist`). `vercel.json` already rewrites SPA routes to `/index.html`.
2. Set `VITE_API_URL` to the public backend origin, for example `https://evident-api.example.org`.
3. Deploy. The frontend uses bearer tokens in `sessionStorage`; no secrets are embedded in the build.

## Tests and checks

```bash
npm run typecheck
npm run build

cd backend
./.venv/Scripts/python.exe -m pytest -q          # SQLite: 56 passed, 1 skipped
TEST_DATABASE_URL="$(cat data/postgres_uri.txt | sed 's#/evident#/evident_test#')" ./.venv/Scripts/python.exe -m pytest -q   # PostgreSQL: 56 passed, 1 skipped
```

The skipped test needs a real Tesseract engine (absent on this machine). One test also starts an in-process synthetic HTTP server for the ERP REST connector; it never contacts a live ERP.

Backend tests cover authentication, role and department access, upload validation, duplicate and replace flows, extraction/quality/OCR (with mocked OCR and a skipped real-Tesseract check), model-based classification (metrics, ranked candidates, uncertainty, feedback, fallback), review workflow, typed rule validation, rule-based scoring, quantitative inputs/eligibility/attainment, qualitative authorisation, what-if separation, granular reminders (subcriterion, expired/outdated, lead days, auto-resolve, dedupe), gap rules, framework draft/approval/publish/activation/history, tasks, backup/verify/restore, ERP CSV/XLSX parse/preview/commit and the REST connector against an isolated synthetic HTTP service (pagination, incremental watermark, SSRF block, failure, retry, cancellation, authorisation), support tickets and audit logging.

## What is implemented

- **Framework version management:** version list, clone-to-draft, edit criteria/sub-criteria/maximum marks and typed scoring rules (evidence requirement, quantitative, qualitative, attainment) as validated declarative JSON (draft only), validation status (`demo_provisional`, `source_declared`; administrators cannot mark rules externally validated), supporting document upload, advisory impact preview against the active framework including rule changes (affected evidence/gaps, provisional estimate), submit for approval, publish, activate per chosen cycle, archive, version timeline and preserved score-calculation history. Existing assessments are never overwritten by a draft; activation is explicit. The default framework is clearly labelled as a demonstration configuration.
- **Evidence-driven provisional scoring:** rule-based/mixed/baseline modes; criteria without typed rules keep the original demonstration baseline. Separate evidence completeness, internal readiness, provisional marks, validated marks, what-if projections and an always-null official decision. Verified evidence only; byte-identical copies are counted once (`duplicatesExcluded`). Missing quantitative inputs produce `not_calculable` with missing input names; eligibility conditions produce `not_eligible`; qualitative rules need an authorised recorded assessment. Scoring & evidence readiness page shows rule results, formulas, inputs entry, qualitative assessment form and what-if preview. Scoring inputs and qualitative assessments are stored per framework, cycle and programme.
- **Document reminders:** automatic reminder engine driven by real conditions: missing mandatory evidence per subcriterion (`missing_subcriterion` with `subCode`/`evidenceType`) plus criterion-level `missing_document` only when no verified evidence exists for the criterion, overdue/upcoming tasks and gaps, pending reviews, stale backups, expired/expiring documents, outdated academic year and low-quality evidence. Reminders reopen/resolve as conditions change, can be reassigned/re-prioritised, and have schedule, due-soon lead-day and expiry lead-day preferences. Optional SMTP email with STARTTLS/implicit TLS, non-secret configuration status, test-email, send/retry and delivery log endpoints. Recipients are active HODs/faculty of the department (configurable), assigned owners, or coordinators for institution reminders. A reminder is marked `sent` only after the SMTP server accepts the message; failures store the error, increment the attempt count and stay retryable. Delivery was verified against a controlled local SMTP test server, not a live institutional SMTP service.
- **Bulk upload:** multi-file drag-and-drop and picker, per-batch metadata, optional gap link, per-file validation and results, partial success, per-file error details, duplicate handling (reject or keep as a new version with a conflict logged), upload progress, cancel and retry, completion summary.
- **Advanced search:** server-side full-text search over titles, file names, descriptions, uploader, category and extracted document text, with filters (department, academic year, category, criterion, verification status, quality status), sorting, pagination and highlighted content snippets. Department scoping is enforced by the API.
- **Document quality checks:** real checks on the stored file and extracted text with configurable document-type content templates (faculty record, student result, attendance, policy, attainment, course file, lab record, general). Reports missing required content fields with field-level recommendations; short readable documents get only a low-severity note and still pass. Checks cover empty/corrupt/encrypted files, blank pages, unreadable text, OCR availability/failure/failed pages/page limit, low resolution/blur, academic year/dates and duplicate content. Fine OCR/text metadata and processing history are stored on the document.
- **Task assignment:** coordinator creates tasks for a department, assignee, criterion, gap, priority and deadline; faculty/HOD work on their own department/tasks; assignees start work, upload or link evidence (min. one evidence item to submit), comment and submit; coordinator approves or returns with a note. Completing a task resolves a linked gap only when an owner and verified replacement evidence exist.
- **Backup and recovery:** real archive containing a PostgreSQL `pg_dump` (or consistent SQLite copy) plus stored files, SHA-256 checksum and manifest; integrity verification; restore with typed confirmation, automatic pre-restore safety backup, integrity gate and session invalidation; backup download; retention and automatic interval policy; real capability reporting.
- **Model-based classification:** genuine local scikit-learn TF-IDF (word + char n-grams) + logistic regression model trained on a small author-written **synthetic** labelled corpus; keyword baseline preserved as `rule_based_keyword_baseline_v1` for comparison and fallback. Output shows predicted criterion/category/subcriterion, ranked candidates, supporting terms/text, uncalibrated model probabilities (explicitly not calibrated and not semantic similarity), uncertainty flag and mandatory human review. Classification review shows model method, evaluation metrics against the keyword baseline on a disjoint synthetic held-out split, confusion matrix, limitations and feedback count. Human corrections are stored in `classification_feedback` and are not used for automatic retraining. Coordinators/administrators can approve or reject feedback; an explicit controlled retraining endpoint trains a new local artifact from the synthetic corpus plus approved feedback only (rejected feedback excluded). The artifact is bound to the framework criteria signature and ignored when criteria change. Held-out metrics remain a synthetic wording test and do not claim real-world accuracy.
- **Multi-language:** English, Hindi and Marathi selector in the top bar, persisted per user on the server. Navigation, shell, all page titles and eyebrow labels, common statuses/actions, the Login page, the Scoring & evidence readiness page and new controls are translated; `npm run check:i18n` checks dictionary parity, literal `t()` keys and PageHead titles/eyebrows, and reports untranslated PageHead descriptions and literal JSX/interface strings (use `--strict` to fail on them). Deep explanatory copy on older pages, form labels, tables and official NBA terminology remain English; full translation of every legacy page is still pending.
- **ERP integration:** ERP import entities (students, faculty, departments, courses, results, attendance); CSV/XLSX parsing, automatic column mapping with common header aliases plus explicit JSON mapping, validated preview (valid/error/duplicate rows), commit/cancel, imported-records browser and history. Generic read-only REST connector: GET only, page/offset/cursor/no pagination, incremental watermark, mapping validation, preview-only import (never auto-commit), sync logs, failure messages, retry and cancellation. SSRF protection blocks private/loopback/link-local/reserved targets, non-http(s) schemes, embedded credentials and redirects by default. Encrypted API keys with a connectivity test. No live ERP vendor is connected; the REST connector is tested against isolated synthetic HTTP services.
- **Help and support:** searchable guides and FAQ, support tickets with category, priority, optional attachment, conversation thread, and admin review/resolve/reopen.
- **Real backend:** JWT auth with Argon2 hashes and login throttling, role- and department-scoped API access, audit trail for every action, notifications, seeded database, Alembic migration, protected file storage served only through authenticated endpoints, and real extraction/quality/classification pipeline with retry/reprocess.

## What is partial, simulated or pending

- **Official NBA framework/SAR rules were not supplied.** Scoring (weighted readiness, provisional marks, gaps, coverage matrix, attainment validator, simulator, recommendations, SAR drafts, mock visit) remains an explicitly provisional demonstration model on a demo framework. Eligibility is not evaluated.
- **OCR binary is not installed locally.** The Tesseract adapter is implemented, but image OCR could not be tested against a real Tesseract engine here. Image-only documents are flagged honestly until Tesseract is installed on the server.
- **Classifier limits.** The model is real trained scikit-learn code, but it is trained only on a small synthetic corpus written for this project. Its held-out metrics measure wording variation on synthetic templates, not accuracy on real institutional or scanned multilingual documents. Probabilities are uncalibrated and every suggestion needs human review.
- **Deep-page translations are partial.** English is the default. Navigation, shell, shared statuses, the new Scoring page and updated controls have Hindi/Marathi strings; deep explanatory copy on older pages and official NBA terminology remain English.
- **ERP vendor not finalised.** CSV/XLSX import is fully tested and the read-only REST connector was verified only against a synthetic in-test service. A live ERP connection still needs the vendor API docs, base URL, authorised credentials and pagination/mapping configuration.
- **Live SMTP email not verified.** SMTP delivery, failure handling, retry and duplicate prevention were verified against a controlled local SMTP test server. No institutional SMTP account or approved SMTP credentials were supplied, so real external delivery remains unverified.
- **Backup restore tested only in isolated test environments.** Automated tests restore the temporary SQLite/PostgreSQL test database and temp storage, including file content checks and a pre-restore safety backup. Do not run restore tests against the development or institutional data; the manual procedure is in `CHECKPOINT.md`.
- **Bulk queue reliability improved.** SQLite now uses WAL with a 15s busy timeout; upload draining uses one worker that waits for any busy worker instead of leaving jobs queued; transient database-busy failures retry up to 3 attempts; stale `running` jobs are recovered to `queued`; job-level errors requeue before failing. All supported formats (PDF, DOCX, XLSX, CSV, image) are tested together.
- **Some legacy prototype features remain browser-side or illustrative:** report PDF generation runs in the browser from live API data; the attainment validator and mock visit screens are still demonstration logic; seed evidence records have no stored file (upload real files to test protected download/versioning); department/user editing and deletion are limited to the implemented create/toggle/role actions; no virus scanning or multi-institution tenancy; no SSO/password reset.
- **PWA offline support is not provided.** The app needs the backend API.

## Demo walkthrough (real backend)

1. Sign in as **Ananya Rao** (Coordinator). The dashboard loads live state from PostgreSQL: 68% readiness, 640/1000 provisional marks, 50 seed records, 17 open gaps at baseline.
2. Open **Upload evidence**, add several files (for example a CSV or PDF plus one unsupported file), choose CSE and upload. The batch reports partial success: invalid files fail individually. Accepted files appear in **Processing queue** and move through queued → extracting → quality check → classifying → needs review.
3. Open **Classification review**, inspect extracted text and quality findings, then Accept or Correct the suggestion. The document becomes verified and the audit trail records it.
4. Open **Gap analysis**: assign an owner, link verified replacement evidence, then resolve the gap. Provisional marks and readiness recalculate.
5. Create a task on **Tasks & assignments** for Priya Sharma (Faculty, CSE). Sign in as Priya (`priya.sharma@demo-polytechnic.edu.in`), start the task, upload evidence, submit. Sign back in as Ananya and approve it in the task panel.
6. Review **Reminders & deadlines** (real conditions, regenerate, assign/priority) and **Evidence library** (server search, filters, detail modal, metadata correction, file download, version history, replace/reprocess/archive).
7. Open **Scoring & evidence readiness** to see rule results, missing inputs, formula traces, separate readiness/evidence completeness/provisional/validated marks and the what-if preview. As a coordinator or administrator, record quantitative inputs and qualitative assessments when a framework has typed rules.
8. Sign in as **Meera Iyer** (Administrator) and open **Accreditation framework**: create a draft clone, edit marks and typed rules (declarative JSON), preview impact including rule changes, submit, publish, activate for a cycle and archive (the active framework stays unchanged until you explicitly activate a published version). Then use **Backup & recovery** (create, verify, download; restore requires typing `RESTORE`), **ERP integration** (preview and commit a CSV/XLSX export; read-only REST sync creates a preview only) and **Help & support** (guides/FAQ and tickets).
9. Switch language in the top bar to हिन्दी or मराठी; navigation, shared controls and the Scoring page update. Settings → **Reset demonstration data** restores the seeded database (and signs you out).

## Role access summary

| Area | Coordinator | HOD | Administrator | Faculty |
| --- | --- | --- | --- | --- |
| Dashboard, departments, notifications, evidence library, gaps, criteria, attainment, recommendations, progress, milestones, settings, design system | Yes | Yes (department-scoped) | Yes | Department-scoped read |
| Upload, processing queue | Yes | Yes (own department) | No | No |
| Classification review, conflicts, simulator, SAR assistant, mock visit | Yes | No | No | No |
| Tasks & assignments, reminders | Yes (all) | Yes (own department) | Yes (all) | Own tasks; reminders assigned/own department |
| Reports and exports, audit trail | Yes | No | Yes | No |
| User management, department management, framework, backup, ERP | Framework: admin only; audit: coord+admin | No | Yes | No |
| Help & support | Own tickets; admin can view/reply/resolve all | Own tickets | Own tickets; admin view/reply/resolve | Own tickets |

The API enforces these rules; hiding navigation links is not the only control.

## Project structure

```text
backend/
  app/
    main.py            FastAPI app, CORS, lifespan seed + scheduler
    worker.py          standalone reminder/backup scheduler
    config.py, database.py, security.py, models.py, schemas.py, serializers.py, seed.py
    routers/           core.py, evidence.py, frameworks.py, operations.py
    services/          __init__.py (audit/notifications/settings), documents.py (storage/extraction/OCR/quality/jobs), rules.py (typed rules), classifier.py + classification_corpus.py (TF-IDF + logreg model and synthetic corpus), engine.py (scoring/reminders/backup/ERP import), erp_connector.py (read-only SSRF-safe REST sync)
  alembic/             migration environment, 0001_initial.py and 0002_phase2_rules_ai_connector.py
  tests/               57 pytest tests (SQLite or PostgreSQL; 1 real-Tesseract test skipped when engine absent)
  scripts/dev_postgres.py
scripts/check-i18n.mjs  translation coverage check
  .env.example
src/
  App.tsx, main.tsx, index.css, types.ts, vite-env.d.ts
  data/seed.ts         synthetic seed source; backend/app/seed_data.json is exported from it
  lib/
    api.ts             typed fetch client, bearer token, XHR upload progress, authenticated download
    store.tsx          API-backed store with the same interface as before plus polling
    i18n.tsx           English/Hindi/Marathi dictionaries
    navigation.ts      role-aware navigation
    report.ts, pdf.ts, assistant.ts, utils.ts
  components/          brand, UI primitives, charts, shell, gap drawer
  pages/               one component per screen (including Tasks, Reminders, Help, Backup, Erp, Scoring)
vite.config.ts         /api proxy for development
vercel.json            SPA rewrites
.env.example           frontend environment
```

## Design system

- **Palette:** olive (`#556B2F`, `#414F2B`, `#788B50`), cream `#F5F1E7`, linen `#E9E3D3`, ivory `#FDFBF5`, sage `#D6DFC6`, gold `#BA9655`, terracotta `#B76B51`, forest `#356449`, charcoal `#30382C`, muted `#6D7465`, stone `#DADCCD`, burgundy `#A34B4B`.
- **Typography:** Manrope for display/headings, Inter for body text, DM Serif Display sparingly. Fonts are bundled locally through Fontsource packages.
- **Icons:** Lucide only.
- **Showcase:** the in-app **Design system** page documents palette, type scale, buttons, chips, badges, forms, callouts, data display and icons.

## Notes

- The Vite build emits a chunk-size warning because charting and PDF libraries are bundled with the app. It is a warning, not a failure.
- Seed evidence records (`isDemoSeed`) have no stored file; protected preview/download/replace/reprocess only apply to real uploaded files.
- Background processing uses short timers so the live workflow is visible in the queue; production processing runs the same jobs.
- The demo deadline is a workspace setting (default 31 December 2026); the seed reference date is 15 December 2026.
