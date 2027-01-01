# Evident — AI-Based NBA Evidence Gap Analyzer

XMEGA Internship Program · Team B (Vidhi Anil Daryani, Rida Khan)

Evident is an accreditation-readiness workspace for polytechnic institutions. It stores evidence, extracts and classifies documents, runs real OCR, checks evidence gaps and quality, validates CO–PO–PSO attainment, calculates provisional framework-based scores and eligibility, tracks tasks and milestones, and produces internal readiness reports and a scoped audit pack.

Evident is an internal readiness assistant. It does not award official NBA accreditation. `officialDecision` is always `null`. Scores are provisional internal estimates. See `docs/REQUIREMENTS_TRACEABILITY.md` for the honest final requirement matrix.

## Final production release state (29 December 2026)

- Professional sign-in: the login page has empty email and password fields, placeholders, a password visibility toggle, validation messages, generic invalid-credentials handling, Forgot password and recovery-code panels. Demonstration account cards, prefilled credentials, visible passwords, hardcoded readiness percentages and XMEGA/Team B branding were removed from the production UI. Only documentation keeps the internship attribution.
- Malware scanning: every upload passes size and signature checks, then a malware scan before storage (YARA Forge Core on Render, ClamAV in local Compose). Infected files are rejected and audited; an unavailable scanner fails closed. Production startup requires `EVIDENT_MALWARE_SCAN_ENABLED=true`. Docker Compose includes a `clamav` service and connects backend/worker to it on port 3310.
- Clean production start: no fictional institution, users, documents or scores are created. Only official reference frameworks (`fw-nba-2019`, `fw-nba-2026`) are ensured. The first visitor gets a one-time institution setup page (`/api/auth/bootstrap`) that creates the first administrator, institution name, cycle, optional first department/programme, and selects the official 2019 framework by default.
- Demo data is opt-in only: `EVIDENT_DEMO_ACCOUNTS=true` for development, or run `backend/scripts/seed_demo.py` on an empty development database. Production startup refuses default JWT secrets and refuses demo accounts.
- Eight submodule groups are implemented in the backend and connected to the UI. Six UVPs are integrated into existing workspaces: score explainability, action planner, evidence reliability profile, evidence-to-score traceability, early warnings, and smart audit pack.
- Account security: users change their own password in the profile menu; the sign-in page has Forgot password and recovery-code forms; administrators issue one-time recovery codes in User management when institutional SMTP is not configured. Recovery tokens are hashed, expire in 30 minutes and work once. Earlier sessions end after any password change or reset.
- Localized audit-pack PDF: the scoped audit pack produces real downloadable English, Hindi and Marathi PDFs (embedded Noto Serif Devanagari, Devanagari digits, localized headings, criterion names, statuses and disclaimers).
- Frontend performance: route-based `React.lazy` code splitting. Main JS is **1,231.82 kB (298.98 kB gzip)**, down from 2,793.00 kB (713.51 kB gzip). Every page is a separate chunk; Reports (440.82 kB) and Charts (435.87 kB) load on demand.
- Latest checks (29 December 2026): **93 backend tests passed on SQLite** and **93 passed on PostgreSQL**; `npm run typecheck` passed; `npm run check:i18n` passed (2722/2722 static strings, 31/31 dynamic templates, 45 patterns, 226 curated HI/MR keys); `npm run build` passed; real Tesseract OCR tests passed with `eng`, `hin`, `mar`; production-mode clean-start smoke test passed; Playwright/Edge browser check on a fresh database confirmed empty login fields, no demo branding, first-admin setup, manual login to the dashboard and generic wrong-password handling. Malware scanning was tested with a fake clamd server (clean pass, EICAR rejection, outage fail-closed).
- Not verified here: Docker Compose execution and a live ClamAV daemon (Docker CLI unavailable), live SMTP/ERP credentials, certified translation proofreading, full click-through of every control in every role. These are listed in the traceability matrix.

## AI/ML v2 upgrade (30 December 2026)

- Expanded synthetic corpus: 603 training samples (594 corpus + 9 framework metadata documents) and 189 held-out samples across C1–C9, plus 32/30 out-of-domain samples. English, Hindi/Marathi Devanagari, mixed-language and OCR-noise examples are included. Provenance is structured; two splits use disjoint phrase pools (0 exact overlap). See `docs/DATASET_DOCUMENTATION.md`.
- Classifier: TF-IDF + Logistic Regression preserved; shared Unicode/whitespace normalization; new binary out-of-domain relevance model used as a review routing signal; insufficient-text detection; subcriterion matching is explicitly documented as deterministic checklist cosine matching.
- Actual synthetic held-out results: accuracy 0.9947, macro F1 0.995, weighted F1 0.995, keyword baseline 0.7302, top-2/top-3 1.0000/1.0000; OOD detection 83.3% with 0% false positives; mean inference ~3.3 ms/document. Probabilities remain **uncalibrated** (ECE 0.226, Brier 0.083) and no calibration claim is made. See `docs/MODEL_EVALUATION_REPORT.md` and `docs/MODEL_CARD.md`.
- Controlled retraining now records model history/evaluation summaries and supports rollback to archived versions or the base model: `GET /api/classification/models`, `POST /api/classification/rollback` (coordinator/admin only, audited).
- OCR evaluated with real Tesseract 5.4 (eng/hin/mar): 11 cases covering clean, low-resolution, blurred, rotated, low-light, JPEG artifacts, tables/numbers, multilingual and multi-page scanned PDF; all CER/WER 0.0 on these generated fixtures. Handwriting remains unsupported. See `docs/OCR_VALIDATION_REPORT.md`.
- Frontend classification review no longer fabricates preview extracts or alternative scores; it shows stored extracted text, stored backend rationale, real ranked candidates and OCR/quality notes from the API.
- AI/ML documents: `docs/AI_ML_TECHNICAL_REPORT.md`, `MODEL_EVALUATION_REPORT.md`, `DATASET_DOCUMENTATION.md`, `OCR_VALIDATION_REPORT.md`, `AI_ML_TEST_RESULTS.md`, `MODEL_CARD.md`, plus the existing traceability and verification report.
- Packaged validated base artifact: `backend/model_artifacts/active_classifier.joblib` (version 1.0.0, 603 training samples). The backend uses it only when its framework signature matches; otherwise it safely trains in memory.
- Release archive: `release/Evident_AI_ML_Production_Release_v1.0.zip` with SHA-256 in `release/Evident_AI_ML_Production_Release_v1.0.sha256`.

## Stack

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, React Router, Recharts, jsPDF. Approved olive/cream identity and seven primary navigation groups are preserved.
- **Backend:** Python 3.11+, FastAPI, SQLAlchemy 2, Alembic, Pydantic, PyJWT, Argon2, PyMuPDF, pypdf, python-docx, openpyxl, Pillow, pytesseract/Tesseract 5, scikit-learn (TF-IDF + logistic regression), psycopg 3, httpx.
- **Database:** PostgreSQL 16 in production; SQLite development fallback (`sqlite:///./data/evident.db`).
- **Jobs:** DB-backed `jobs` table, in-process scheduler thread, and standalone worker `python -m app.worker`.
- **Deployment:** multi-stage frontend image on nginx, backend image with Tesseract `eng/hin/mar`, worker container, PostgreSQL with named volumes and health checks.

## Start the complete local stack

With Node.js and Docker Desktop or Docker Engine with Compose installed, run from the repository root:

```sh
npm start
```

Open `http://localhost:8080`. The command builds the frontend and backend, starts a local PostgreSQL database and ClamAV, applies migrations, and runs OCR and background jobs. English, Hindi, and Marathi Tesseract packs are included. The local database and file volumes are separate from Supabase. Use `Ctrl+C` to stop the stack.

See [Render and Supabase deployment](docs/RENDER_SUPABASE.md) for cloud configuration and free-plan limits.

## Native Windows development

Prerequisites: Python 3.11, Node.js 20+, Tesseract 5 with `eng`, `hin`, `mar` language data (optional for OCR), Git Bash or PowerShell.

```powershell
# From the project root in PowerShell
powershell -ExecutionPolicy Bypass -File scripts/setup-windows.ps1
powershell -ExecutionPolicy Bypass -File scripts/start-windows.ps1
```

Manual equivalent:

```bash
cd backend
py -3.11 -m venv .venv
./.venv/Scripts/python.exe -m pip install -r requirements.txt
cp .env.example .env          # edit JWT secret; SQLite default works locally
./.venv/Scripts/python.exe -m alembic upgrade head
./.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

```bash
# In a second terminal, from project root
npm ci
npm run dev -- --host 127.0.0.1 --port 5180
```

Open `http://127.0.0.1:5180`. On an empty database, create the first administrator on the setup page. API docs: `http://127.0.0.1:8000/docs`. Health: `GET /api/health`. OCR capability: `GET /api/system/ocr`.

Exact tested Python package versions are listed in `backend/requirements.lock.txt`; use `pip install -r backend/requirements.lock.txt` when exact reproduction is required.

Optional isolated demonstration dataset (development only, empty database only):

```bash
cd backend
./.venv/Scripts/python.exe scripts/seed_demo.py
# Set EVIDENT_DEMO_ACCOUNTS=true in backend/.env before starting the API.
```

Demo accounts then use password `evident2026` (coordinator `ananya.rao@demo-polytechnic.edu.in`, HOD `rohan.mehta@demo-polytechnic.edu.in`, admin `meera.iyer@demo-polytechnic.edu.in`). Never enable demo accounts on an institutional database.

## Docker deployment

```bash
cp .env.example .env
# Set POSTGRES_PASSWORD, EVIDENT_JWT_SECRET (32+ chars), EVIDENT_CORS_ORIGINS, optional SMTP/ERP values.
docker compose up -d --build
docker compose ps
```

Compose starts four services: `db`, `clamav`, `backend` and `worker`, plus the `frontend` nginx service. The backend waits for healthy `db` and `clamav`, runs `python -m app.startup`, then starts Uvicorn.

- Frontend: `http://127.0.0.1:8080` (nginx proxies `/api/` to backend).
- Backend health: `http://127.0.0.1:8000/api/health`.
- The backend container runs `python -m app.startup` (connectivity, pending migrations, schema check) once before starting uvicorn. The separate worker does not migrate. Both receive SMTP, ERP, upload, malware-scanning and demo-account variables.
- Persistent volumes: `evident_pgdata`, `evident_storage`, `evident_backups`, `evident_models`, `evident_clamav`.
- Production requires `EVIDENT_DEMO_ACCOUNTS=false`, a strong `EVIDENT_JWT_SECRET` and `EVIDENT_MALWARE_SCAN_ENABLED=true`. The app fails fast otherwise.
- Docker was not available in the build environment. Run `docker compose config` and then `docker compose up -d --build` on the deployment host.

## Environment variables

Copy `.env.example` to `.env` (Compose/root) or `backend/.env` (local backend). Key variables:

| Variable | Purpose |
|---|---|
| `EVIDENT_DATABASE_URL` / `DATABASE_URL` | SQLite or PostgreSQL connection string |
| `EVIDENT_JWT_SECRET` | JWT signing key, at least 32 random characters |
| `EVIDENT_ENVIRONMENT` | `development` or `production` |
| `EVIDENT_DEMO_ACCOUNTS` | `false` in production; `true` only for demo databases |
| `EVIDENT_CORS_ORIGINS` | Comma-separated allowed frontend origins |
| `EVIDENT_STORAGE_DIR`, `EVIDENT_BACKUP_DIR`, `EVIDENT_MODEL_DIR` | Persistent file locations |
| `EVIDENT_TESSERACT_CMD`, `EVIDENT_OCR_LANGUAGES` | Tesseract path and `eng+hin+mar` |
| `EVIDENT_MAX_UPLOAD_MB` | Per-file upload limit (default 25) |
| `EVIDENT_MALWARE_SCAN_ENABLED`, `EVIDENT_CLAMAV_HOST`, `EVIDENT_CLAMAV_PORT` | Production requires scanning. Set `EVIDENT_MALWARE_ENGINE=yara` on Render. Compose selects ClamAV. |
| `EVIDENT_SCHEDULER_ENABLED`, `EVIDENT_SYNC_PROCESSING` | Scheduler / synchronous processing switches |
| `EVIDENT_EMAIL_ENABLED`, `EVIDENT_SMTP_*` | SMTP reminder delivery and test email |
| `EVIDENT_ERP_ALLOW_PRIVATE_HOSTS` | Allow private ERP hosts only when explicitly enabled |
| `VITE_API_URL`, `EVIDENT_API_TARGET` | Frontend API origin / dev proxy target |

Never commit real `.env` files or credentials.

## Architecture and folder map

```
backend/
  app/
    main.py                 FastAPI app, production guards, scheduler
    config.py               Settings
    models.py               SQLAlchemy models
    seed.py                 Demo seed + reference-only production start
    official_framework*.py  Verified 2019 and 2026 framework JSON loaders
    worker.py               Background worker
    routers/                core, evidence, frameworks, attainment, advisories, progress, operations, insights
    services/               engine, documents, classifier, classification_corpus_v2, attainment, advisories, insights, progress, readiness_pdf, rules
  model_artifacts/          validated base classifier artifact (version 1.0.0) + metadata
  alembic/versions/         Migrations 0001–0006
  tests/                    backend test suite (AI/ML v2 regression tests included)
  scripts/                  build framework JSON, dev postgres, demo seed, train/evaluate classifier, evaluate OCR
src/
  pages/                    Dashboard, Upload, EvidenceLibrary, Gaps, Scoring, Simulator, Attainment,
                            Recommendations, Tasks, Reminders, Milestones, Reports, MockVisit, SarDraft,
                            Frameworks, Admin*, Settings, Help, Support, AuditLog
  components/               UI primitives, charts, layout
  lib/                      api, store, i18n, format, pdf
docs/
  AI_ML_TECHNICAL_REPORT.md
  MODEL_EVALUATION_REPORT.md
  DATASET_DOCUMENTATION.md
  OCR_VALIDATION_REPORT.md
  AI_ML_TEST_RESULTS.md
  MODEL_CARD.md
  REQUIREMENTS_TRACEABILITY.md
  FINAL_VERIFICATION_REPORT.md
  PROJECT_UNDERSTANDING_GUIDE.md
  DEPLOYMENT_GUIDE.md
  nba/                      Official NBA source PDFs and hashes
sample-docs/                OCR test images (English, Hindi, Marathi, mixed)
```

## Core workflows

- **Document pipeline:** upload validation → safe storage → extraction (PDF/DOCX/XLSX/CSV) or Tesseract OCR (image/scanned PDF) → quality checks → TF-IDF + logistic regression classification with keyword fallback → human review/correction → verified evidence. The original file is preserved and versioned. Client-side photo optimisation is off by default and only happens with explicit user opt-in.
- **Scoring:** one framework-aware engine serves dashboard, gaps, scoring, what-if, explainability, planner, snapshots, reports and audit pack. Evidence completeness, internal readiness, provisional marks, validated marks, hypothetical marks, simulated outcome and official decision stay separate. Verified evidence only earns validated marks; duplicates are excluded.
- **2019 framework:** C1 50, C2 200, C3 100, C4 200, C5 150, C6 100, C7 75, C8 50, C9 75 = 1000. C1–C7 programme-level, C8–C9 institution-level. 6-year estimate: ≥750, C4–C6 ≥60% each, admissions ≥50%, FSR ≤1:30. 3-year estimate: ≥600, admissions ≥50%, FSR ≤1:30. Missing eligibility inputs give “cannot determine”, never assumed satisfied. Department snapshots use programme criteria only (max 875) and mark eligibility not applicable.
- **Attainment:** CO/PO/PSO definitions, mappings, direct/indirect/internal/end-sem inputs, weighted calculation, findings, correction and recalculation, and application to applicable scoring rule inputs.
- **Automatic re-analysis:** upload, processing, verification, replacement, rejection, classification and metadata changes trigger targeted recomputation of gaps, readiness, scoring, recommendations, reminders and warnings, with audit records and without duplicate score history rows.
- **UVP1–6:** all exposed through existing workspaces; see traceability matrix.
- **Localization:** English, Hindi and Marathi; `en-IN-u-nu-latn`, `hi-IN-u-nu-deva`, `mr-IN-u-nu-deva`; Devanagari digits normalized on input; canonical identifiers untouched. `npm run check:i18n` enforces static and dynamic coverage.

## Tests and checks

```bash
# Backend (SQLite, default test DB)
cd backend && ./.venv/Scripts/python.exe -m pytest -q --disable-warnings

# Backend (PostgreSQL)
cd backend && TEST_DATABASE_URL="postgresql+psycopg://postgres:@127.0.0.1:56115/evident_test" ./.venv/Scripts/python.exe -m pytest -q --disable-warnings

# Frontend
npm run typecheck
npm run i18n:extract
backend/.venv/Scripts/python.exe scripts/translate-ui-strings.py
npm run check:i18n
npm run build
```

## Account security endpoints

- `POST /api/auth/change-password` — signed-in user changes own password (current password required; returns a fresh token; earlier sessions become invalid).
- `POST /api/auth/forgot-password` — generic response for any address; sends a one-time code only when institutional SMTP is configured; records the request.
- `POST /api/auth/reset-password` — completes a reset with a valid one-time code (single use, 30-minute expiry).
- `POST /api/admin/users/{userId}/recovery-code` — administrator-only one-time recovery code for assisted recovery when SMTP is absent; shown once.
- `GET /api/scoring/explain?departmentId=...` — department-scoped score explanation with permission checks.
- `POST /api/reports/audit-pack` with `lang: en | hi | mr` — localized readiness PDF inside the scoped pack.

Optional browser smoke test (needs `npm install --no-save playwright` and Microsoft Edge):

```bash
EVIDENT_WEB_URL=http://127.0.0.1:5199 EVIDENT_E2E_OUT=backend/data/_browser node scripts/browser-smoke.mjs
```

## Remaining external dependencies

See the last section of `docs/REQUIREMENTS_TRACEABILITY.md`. The main ones are institutional SMTP/ERP credentials, a labelled real-document corpus for independent AI evaluation, native-language proofreading, NBA confirmation of the 2026 C4.1 assumption and 2019 eligibility interpretation, Docker host verification with a live ClamAV daemon, and an exhaustive browser/accessibility audit.
