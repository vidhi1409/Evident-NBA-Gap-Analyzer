# Evident — Deployment Guide

## Option A: Windows local / pilot deployment

1. Install Python 3.11, Node.js 20+, and Tesseract 5 with `eng`, `hin`, `mar`.
2. Copy the extracted submission folder to the target machine.
3. In PowerShell from the project root:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup-windows.ps1
```

4. Edit `backend/.env` (created from `.env.example`):
   - Set a strong `EVIDENT_JWT_SECRET`.
   - Keep `EVIDENT_DEMO_ACCOUNTS=false`.
   - For a pilot SQLite database, leave the default `sqlite:///./data/evident.db`.
   - For PostgreSQL, set `EVIDENT_DATABASE_URL=postgresql+psycopg://user:password@host:5432/evident`.
   - Set `EVIDENT_TESSERACT_CMD` if Tesseract is not on `PATH`.
5. Start: `powershell -ExecutionPolicy Bypass -File scripts/start-windows.ps1` (development Vite) or build and serve `dist/` behind a reverse proxy for production. For exact tested Python versions use `pip install -r backend/requirements.lock.txt` instead of `requirements.txt`. No manual migration command is needed: the script checks database connectivity, applies pending Alembic migrations and verifies the schema before it starts Uvicorn, then waits for `/api/health` to pass. The same startup check also runs inside the backend application, so updates do not cause schema mismatch errors and existing records are preserved.
7. Open the app and complete first-time setup. The first administrator is created only once.
8. Check `GET /api/health` and `GET /api/system/ocr`.

## Option B: Docker Compose (recommended production-style deployment)

Prerequisites: Docker Engine/Desktop with Compose plugin, a host with persistent disk, HTTPS reverse proxy in front of port 8080.

```bash
cp .env.example .env
# Edit .env:
#   POSTGRES_PASSWORD=<strong random password>
#   EVIDENT_JWT_SECRET=<at least 32 random characters>
#   EVIDENT_CORS_ORIGINS=https://your.domain
#   EVIDENT_DEMO_ACCOUNTS=false
#   Optional SMTP: EVIDENT_EMAIL_ENABLED, EVIDENT_SMTP_HOST, EVIDENT_SMTP_PORT,
#                  EVIDENT_SMTP_FROM, EVIDENT_SMTP_USER, EVIDENT_SMTP_PASSWORD,
#                  EVIDENT_SMTP_STARTTLS, EVIDENT_SMTP_SSL
#   Optional ERP: EVIDENT_ERP_ALLOW_PRIVATE_HOSTS=false
docker compose config
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 backend worker frontend db
```

Services:
- `db`: PostgreSQL 16, volume `evident_pgdata`, health check `pg_isready`.
- `clamav`: ClamAV daemon (`clamav/clamav:stable`) on port 3310, virus database volume `evident_clamav`, health check `clamdcheck.sh`; first start downloads the virus definitions and can take several minutes.
- `backend`: runs `python -m app.startup` (database wait, pending migrations, schema verification) then uvicorn on 8000, depends on healthy db and clamav, health check `/api/health`; volumes for storage, backups and models; `EVIDENT_MALWARE_SCAN_ENABLED=true`, `EVIDENT_CLAMAV_HOST=clamav`.
- `worker`: same image, runs `python -m app.worker`; depends on healthy backend; same persistent volumes and full SMTP/ERP/malware-scanning configuration.
- `frontend`: nginx serving the Vite build and proxying `/api/` to backend; port `127.0.0.1:8080`.

Migrations run only in the backend container before uvicorn starts, so the worker does not race migrations.

### Existing database upgrade

1. Take a backup first (`docker compose exec backend python -c ...` or platform volume snapshot; in-app administrator backup is also available).
2. Replace application files/image.
3. `docker compose up -d --build`. The backend applies pending Alembic migrations and preserves existing records.
4. Check `/api/health`, sign in, verify evidence and scoring.

Never delete or reset the production database to fix a schema error.

### Persistence and backup

- Store PostgreSQL data, uploaded documents, backups and model artifacts on persistent volumes.
- Configure host-level volume snapshots and copy backups off-host.
- Test restore in an isolated environment, not on live data.

## Production configuration rules

- `EVIDENT_ENVIRONMENT=production`.
- Strong unique `EVIDENT_JWT_SECRET` of at least 32 characters. Startup fails if the secret is missing, short, repetitive or uses the development default. Generate one with: `python -c "import secrets; print(secrets.token_urlsafe(48))"`.
- `EVIDENT_DEMO_ACCOUNTS=false`; startup fails if demo accounts are enabled in production.
- `EVIDENT_MALWARE_SCAN_ENABLED=true`; startup fails in production if malware scanning is off. Provide a reachable ClamAV `clamd` at `EVIDENT_CLAMAV_HOST` (default `127.0.0.1`) and `EVIDENT_CLAMAV_PORT` (default `3310`). Uploads are scanned before storage; if the scanner is unavailable, uploads are refused with a clear error. For non-Docker hosts, install ClamAV, run `clamd`, and set the host/port.
- Account recovery: with institutional SMTP configured, users request a one-time code from the sign-in page (valid 30 minutes, single use). Without SMTP, an administrator issues a one-time recovery code in User management. Any password change or reset ends earlier sessions.
- Do not commit `.env` or credentials.
- Terminate HTTPS at nginx or an upstream proxy; forward `/api/` to the backend.
- Keep Tesseract language packs `eng`, `hin`, `mar` installed in the backend/worker image (already in `backend/Dockerfile`).
- Back up database and storage together so files and records stay consistent.
- Restrict port 8000 and 8080 to localhost or trusted proxy; expose only HTTPS.

## External services

### SMTP reminders

Set `EVIDENT_EMAIL_ENABLED=true` and the `EVIDENT_SMTP_*` variables in `.env`. Both backend and worker receive them. Use the administrator test-email action after configuration. If unconfigured, the UI shows a configuration state and no email is sent.

### ERP connector

Use the ERP admin page to configure a read-only endpoint, authentication and field mapping. Prefer a test endpoint first, run preview/validation, then import. Public HTTPS endpoints are required unless `EVIDENT_ERP_ALLOW_PRIVATE_HOSTS=true` is explicitly set for a trusted internal network. CSV/XLSX import is available without ERP.

## Post-deployment checklist

- [ ] `docker compose config` valid
- [ ] `/api/health` returns ok
- [ ] OCR shows eng, hin, mar available
- [ ] First-time setup completed with real institution details
- [ ] Demo accounts disabled; login page empty with no demo accounts or prefilled credentials
- [ ] `/api/health` shows `malwareScan.enabled: true`; test uploading the EICAR anti-malware test file (it must be rejected)
- [ ] Admin creates departments, programmes, users and cycle
- [ ] 2019 framework active (or approved framework selected)
- [ ] SMTP test or configuration-required state confirmed
- [ ] ERP test or configuration-required state confirmed
- [ ] Backup created, integrity verified
- [ ] Restore tested in isolated environment
- [ ] HTTPS and CORS origin verified
- [ ] English/Hindi/Marathi checked on target browsers
- [ ] Audit pack downloaded in English, Hindi and Marathi; PDF text readable
- [ ] Administrator changes own password; user recovery code works once
- [ ] `/api/health` reports `schemaRevision` `0006_release_v1` (password recovery table, session stamp, audit cycle label)
