"""Evident FastAPI application entry point."""
from __future__ import annotations

import threading
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .database import SessionLocal, engine
from .routers import advisories, attainment, core, evidence, frameworks, insights, operations, progress
from .seed import ensure_seed
from .startup import get_schema_revision, prepare_database
from .services import object_storage

MIN_JWT_SECRET_LENGTH = 32


def validate_production_settings(settings) -> None:
    """Reject unsafe production configuration before the app starts serving requests."""
    if settings.environment != "production":
        return
    secret = (settings.jwt_secret or "").strip()
    if not secret or secret.startswith("dev-only-secret") or len(secret) < MIN_JWT_SECRET_LENGTH:
        raise RuntimeError(
            f"EVIDENT_JWT_SECRET must be a strong secret of at least {MIN_JWT_SECRET_LENGTH} characters in production. "
            "Generate one with: python -c \"import secrets; print(secrets.token_urlsafe(48))\""
        )
    if len(set(secret)) < 8:
        raise RuntimeError("EVIDENT_JWT_SECRET is too repetitive. Use a randomly generated secret.")
    if settings.demo_accounts:
        raise RuntimeError("EVIDENT_DEMO_ACCOUNTS must be false in production.")
    if not getattr(settings, "malware_scan_enabled", False):
        raise RuntimeError(
            "EVIDENT_MALWARE_SCAN_ENABLED must be true in production. Configure ClamAV (EVIDENT_CLAMAV_HOST, "
            "EVIDENT_CLAMAV_PORT) so uploads are scanned before storage."
        )


_stop = threading.Event()


def _scheduler_loop() -> None:
    """Background scheduler: processes DB jobs, reminder scans and scheduled backups."""
    from .models import BackupRecord
    from .services import get_setting, set_setting
    from .services.documents import process_next_job, recover_stale_jobs
    from .services.engine import create_backup, generate_reminders

    settings = get_settings()
    while not _stop.is_set():
        db = SessionLocal()
        try:
            # 1. Recover stale jobs and process queued jobs (document pipeline etc.)
            recover_stale_jobs(db)
            handled = 0
            while process_next_job(db) and handled < 20:
                handled += 1
            # 2. Reminder scan on the configured schedule
            interval_min = float(get_setting(db, "reminderScheduleMinutes", 60) or 60)
            last = get_setting(db, "remindersLastGeneratedAt")
            due = True
            if last:
                from datetime import datetime
                try:
                    due = (datetime.now().astimezone() - datetime.fromisoformat(last)).total_seconds() >= interval_min * 60
                except Exception:
                    due = True
            if due:
                result = generate_reminders(db)
                set_setting(db, "remindersLastGeneratedAt", result["checkedAt"])
                db.commit()
            # 3. Automatic scheduled backup
            if bool(get_setting(db, "backupAutoEnabled", True)):
                hours = float(get_setting(db, "backupIntervalHours", 24) or 24)
                last_backup = db.query(BackupRecord).filter(BackupRecord.backup_type == "scheduled", BackupRecord.status == "success").order_by(BackupRecord.created_at.desc()).first()
                run_backup = False
                if not last_backup:
                    run_backup = True
                else:
                    from datetime import datetime
                    try:
                        run_backup = (datetime.now().astimezone() - datetime.fromisoformat(last_backup.created_at)).total_seconds() >= hours * 3600
                    except Exception:
                        run_backup = True
                if run_backup:
                    create_backup(db, None, "scheduled", "Automatic scheduled backup")
        except Exception:
            try:
                db.rollback()
            except Exception:
                pass
        finally:
            try:
                db.close()
            except Exception:
                pass
        _stop.wait(1.0)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    validate_production_settings(settings)
    settings.storage_path.mkdir(parents=True, exist_ok=True)
    settings.backup_path.mkdir(parents=True, exist_ok=True)
    object_storage.ensure_private_bucket()
    if settings.hosted_smoke_test:
        from .services.hosted_check import verify_hosted_files

        verify_hosted_files()
    # Connectivity check, pending Alembic migrations and schema verification run automatically.
    # This prevents schema mismatch errors after an update; existing records are preserved.
    prepare_database(engine)
    db = SessionLocal()
    try:
        ensure_seed(db)
        if settings.recover_jobs_on_start:
            from .services.documents import recover_stale_jobs

            recover_stale_jobs(db, older_than_seconds=0)
    finally:
        db.close()
    _stop.clear()
    thread = None
    if settings.scheduler_enabled:
        thread = threading.Thread(target=_scheduler_loop, name="evident-scheduler", daemon=True)
        thread.start()
    yield
    _stop.set()
    if thread is not None:
        thread.join(timeout=3)


app = FastAPI(
    title="Evident API — AI-Based NBA Evidence Gap Analyzer",
    version="2.0.0",
    description=(
        "Backend for Evident, the NBA accreditation readiness workspace. Provides authentication, evidence storage and "
        "processing, framework version management, provisional scoring, reminders, tasks, backup/recovery, ERP imports, "
        "support tickets and audit history. It is an internal readiness assistant and not an official NBA system."
    ),
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    redoc_url="/api/redoc",
    lifespan=lifespan,
)


@app.exception_handler(object_storage.StorageError)
async def storage_error(_request: Request, exc: object_storage.StorageError):
    return JSONResponse(status_code=503, content={"detail": str(exc)})

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_list,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
    expose_headers=["Content-Disposition", "X-Evident-Pack-Files", "X-Evident-Pack-Label"],
)

app.include_router(core.router)
app.include_router(evidence.router)
app.include_router(insights.router)
app.include_router(frameworks.router)
app.include_router(operations.router)
app.include_router(attainment.router)
app.include_router(advisories.router)
app.include_router(progress.router)


@app.get("/api/health", tags=["system"])
def health():
    settings = get_settings()
    from .services.documents import ocr_available_info, tesseract_available
    from .services.malware import scanner_status
    info = ocr_available_info()
    return {
        "status": "ok", "app": settings.app_name, "environment": settings.environment,
        "database": "sqlite" if settings.is_sqlite else "postgresql",
        "ocrAvailable": tesseract_available(),
        "ocr": info,
        "schemaRevision": get_schema_revision(engine),
        "malwareScan": scanner_status(),
        "demoDate": settings.demo_date,
    }


@app.get("/api/system/ocr", tags=["system"])
def system_ocr():
    """Report real OCR engine, version and installed language capabilities."""
    from .services.documents import ocr_available_info
    settings = get_settings()
    return ocr_available_info() | {"maxPages": settings.ocr_max_pages, "pageTimeoutSeconds": settings.ocr_page_timeout_seconds,
                                   "note": ocr_available_info().get("note", "")}
