# Evident — NBA Evidence Gap Analyzer

Evident is an accreditation-readiness workspace for polytechnic institutions, built for **Demo Polytechnic** as part of the **XMEGA Internship Program · Team B**. It started as an approved React front-end prototype and now runs on a real **FastAPI + PostgreSQL** backend with real document storage, extraction, quality checks, versioned frameworks, scoring, reminders, tasks, backup/restore, ERP import and support tickets.

> **Demonstration data and provisional scoring.** Institutions, people, seed evidence, marks and readiness values are synthetic. Evident is an internal readiness assistant and not an official NBA tool. The official NBA framework and SAR rules were **not supplied**, so the active framework is an explicitly labelled demonstration configuration and every score is **provisional**. Eligibility is **not confirmed**.

## Stack

- **Frontend:** React 19, TypeScript, Vite 7, Tailwind CSS v4, React Router, Recharts, jsPDF. Same approved olive/cream design system, layout, branding and navigation as the prototype.
- **Backend:** Python 3.11+, FastAPI, SQLAlchemy 2, Alembic, Pydantic, PyJWT, Argon2 password hashing, PyMuPDF, pypdf, python-docx, openpyxl, Pillow, pytesseract (Tesseract adapter), psycopg 3, httpx, cryptography.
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

- **OCR:** Tesseract is optional. The OCR adapter calls the `tesseract` binary (configure `EVIDENT_TESSERACT_CMD` or put it on `PATH`). Tesseract is **not installed on this machine** (the installer was cancelled). Without it image-only uploads end with a real failure or quality finding (`no_text`, `ocr_unavailable_or_failed`); nothing is faked. Digital PDF, DOCX, XLSX and CSV extraction works without Tesseract.

### 2. Frontend

```bash
npm install
npm run dev -- --port 5180 --host 127.0.0.1
```

Open `http://127.0.0.1:5180`. Vite proxies `/api` to `http://127.0.0.1:8000` in development. For a non-default backend target set `EVIDENT_API_TARGET`. Port 5173 was already used by another project on this machine, so 5180 is used here.

Other scripts: `npm run typecheck`, `npm run build`, `npm run preview`.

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
| `EVIDENT_TESSERACT_CMD`, `EVIDENT_OCR_LANGUAGES` | Optional OCR binary path and languages |
| `EVIDENT_SCHEDULER_ENABLED`, `EVIDENT_REMINDER_INTERVAL_SECONDS` | In-process background scheduler and reminder check interval |
| `EVIDENT_BACKUP_INTERVAL_HOURS`, `EVIDENT_BACKUP_RETENTION_DAYS` | Automatic backup policy defaults |
| `EVIDENT_EMAIL_ENABLED`, `EVIDENT_SMTP_*` | Optional email reminders. In-app reminders work without SMTP; the email toggle in the UI is disabled until SMTP is configured |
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
./.venv/Scripts/python.exe -m pytest -q          # SQLite: 25 tests
TEST_DATABASE_URL="$(cat data/postgres_uri.txt | sed 's#/evident#/evident_test#')" ./.venv/Scripts/python.exe -m pytest -q   # PostgreSQL: 25 tests
```

Backend tests cover authentication, role and department access, upload validation, duplicate and replace flows, extraction/quality/classification baseline, review workflow, gap rules, framework draft/approval/publish/activation/history, tasks, reminders, backup/verify/restore, ERP parse/preview/commit, support tickets and audit logging. A manual end-to-end API smoke check was also run against the PostgreSQL backend through the Vite proxy; it is not part of the automated suite.

## What is implemented

- **Framework version management:** version list, clone-to-draft, edit criteria/sub-criteria/maximum marks (draft only), supporting document upload, advisory impact preview against the active framework (affected evidence/gaps and provisional estimate), submit for approval, publish, activate per cycle, archive, version timeline and preserved score-calculation history. Existing assessments are never overwritten by a draft; activation is explicit. The default framework is clearly labelled as a demonstration configuration.
- **Document reminders:** automatic reminder engine driven by real conditions (overdue/assigned tasks, unowned or overdue gaps, pending reviews, stale backups, expiring documents, low-quality evidence). Reminders reopen/resolve as conditions change, can be reassigned/re-prioritised, and have schedule/lead-time preferences. Optional SMTP email.
- **Bulk upload:** multi-file drag-and-drop and picker, per-batch metadata, optional gap link, per-file validation and results, partial success, per-file error details, duplicate handling (reject or keep as a new version with a conflict logged), upload progress, cancel and retry, completion summary.
- **Advanced search:** server-side full-text search over titles, file names, descriptions, uploader, category and extracted document text, with filters (department, academic year, category, criterion, verification status, quality status), sorting, pagination and highlighted content snippets. Department scoping is enforced by the API.
- **Document quality checks:** real checks on the stored file and extracted text (empty/corrupt file, unreadable text, insufficient text, low extractable text ratio, OCR availability/failure, blur/low contrast for images, missing academic year or dates, duplicate content, expiry). Findings are shown in the queue, library and review screens with recommendations.
- **Task assignment:** coordinator creates tasks for a department, assignee, criterion, gap, priority and deadline; faculty/HOD work on their own department/tasks; assignees start work, upload or link evidence (min. one evidence item to submit), comment and submit; coordinator approves or returns with a note. Completing a task resolves a linked gap only when an owner and verified replacement evidence exist.
- **Backup and recovery:** real archive containing a PostgreSQL `pg_dump` (or consistent SQLite copy) plus stored files, SHA-256 checksum and manifest; integrity verification; restore with typed confirmation, automatic pre-restore safety backup, integrity gate and session invalidation; backup download; retention and automatic interval policy; real capability reporting.
- **Multi-language:** English, Hindi and Marathi selector in the top bar and settings, persisted per user on the server. Navigation, shell, common statuses/actions and all new modules are translated.
- **ERP integration foundation:** ERP import entities (students, faculty, departments, courses, results, attendance); CSV/XLSX parsing, automatic column mapping with common header aliases plus explicit JSON mapping, validated preview (valid/error/duplicate rows), commit/cancel, imported-records browser and history; encrypted REST connection secrets with a real connectivity test. No vendor is finalised, so only the file workflow is complete; the REST connector tests connectivity only.
- **Help and support:** searchable guides and FAQ, support tickets with category, priority, optional attachment, conversation thread, and admin review/resolve/reopen.
- **Real backend:** JWT auth with Argon2 hashes and login throttling, role- and department-scoped API access, audit trail for every action, notifications, seeded database, Alembic migration, protected file storage served only through authenticated endpoints, and real extraction/quality/classification pipeline with retry/reprocess.

## What is partial, simulated or pending

- **Official NBA framework/SAR rules were not supplied.** Scoring (weighted readiness, provisional marks, gaps, coverage matrix, attainment validator, simulator, recommendations, SAR drafts, mock visit) remains an explicitly provisional demonstration model on a demo framework. Eligibility is not evaluated.
- **OCR binary is not installed locally.** The Tesseract adapter is implemented, but image OCR could not be tested against a real Tesseract engine here. Image-only documents are flagged honestly until Tesseract is installed on the server.
- **Rule-based classifier, not machine learning.** Classification uses a transparent keyword baseline (`rule_based_keyword_baseline_v1`, `model_trained: false`); the match score is not a calibrated probability.
- **Deep-page translations are partial.** English is the default. Navigation, shell, shared statuses and new modules have Hindi/Marathi strings; deep explanatory copy on legacy pages and official NBA terminology remain English.
- **ERP vendor not finalised.** CSV/XLSX import is fully tested. A live REST ERP connector needs the vendor's API docs, base URL and credentials; only connectivity testing is available now.
- **Email delivery not configured.** In-app notifications and reminders work; SMTP email digests need server SMTP settings and cannot be enabled from the UI until then.
- **Some legacy prototype features remain browser-side or illustrative:** report PDF generation runs in the browser from live API data; the attainment validator and mock visit screens are still demonstration logic; seed evidence records have no stored file (upload real files to test protected download/versioning); department/user editing and deletion are limited to the implemented create/toggle/role actions; no virus scanning or multi-institution tenancy; no SSO/password reset.
- **PWA offline support is not provided.** The app needs the backend API.

## Demo walkthrough (real backend)

1. Sign in as **Ananya Rao** (Coordinator). The dashboard loads live state from PostgreSQL: 68% readiness, 640/1000 provisional marks, 50 seed records, 17 open gaps at baseline.
2. Open **Upload evidence**, add several files (for example a CSV or PDF plus one unsupported file), choose CSE and upload. The batch reports partial success: invalid files fail individually. Accepted files appear in **Processing queue** and move through queued → extracting → quality check → classifying → needs review.
3. Open **Classification review**, inspect extracted text and quality findings, then Accept or Correct the suggestion. The document becomes verified and the audit trail records it.
4. Open **Gap analysis**: assign an owner, link verified replacement evidence, then resolve the gap. Provisional marks and readiness recalculate.
5. Create a task on **Tasks & assignments** for Priya Sharma (Faculty, CSE). Sign in as Priya (`priya.sharma@demo-polytechnic.edu.in`), start the task, upload evidence, submit. Sign back in as Ananya and approve it in the task panel.
6. Review **Reminders & deadlines** (real conditions, regenerate, assign/priority) and **Evidence library** (server search, filters, detail modal, metadata correction, file download, version history, replace/reprocess/archive).
7. Sign in as **Meera Iyer** (Administrator) and open **Accreditation framework**: create a draft clone, edit marks, preview impact, submit, publish and archive (the active framework stays unchanged until you explicitly activate a published version). Then use **Backup & recovery** (create, verify, download; restore requires typing `RESTORE`), **ERP integration** (preview and commit a CSV/XLSX export) and **Help & support** (guides/FAQ and tickets).
8. Switch language in the top bar to हिन्दी or मराठी; navigation and the new modules update. Settings → **Reset demonstration data** restores the seeded database (and signs you out).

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
    services/          __init__.py (audit/notifications/settings), documents.py (storage/extraction/OCR/quality/classifier/jobs), engine.py (scoring/reminders/backup/ERP)
  alembic/             migration environment and 0001_initial.py
  tests/               25 pytest tests (run with SQLite or PostgreSQL)
  scripts/dev_postgres.py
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
  pages/               one component per screen (new: Tasks, Reminders, Help, Backup, Erp)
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
