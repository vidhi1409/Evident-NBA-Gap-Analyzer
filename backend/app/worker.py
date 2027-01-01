"""Standalone background worker: processes queued jobs, reminder scans and scheduled backups.

Run with:  python -m app.worker
Optional:  python -m app.worker --once   (drain current jobs and exit)
"""
from __future__ import annotations

import argparse
import sys
import time
from datetime import datetime

from .database import SessionLocal
from .models import BackupRecord
from .services import get_setting, set_setting
from .services.documents import process_next_job, recover_stale_jobs
from .services.engine import create_backup, generate_reminders


def run_once() -> int:
    handled = 0
    db = SessionLocal()
    try:
        recover_stale_jobs(db)
        while handled < 100 and process_next_job(db):
            handled += 1
    finally:
        db.close()
    return handled


def _run_scheduled_backup(db):
    if not bool(get_setting(db, "backupAutoEnabled", True)):
        return
    hours = float(get_setting(db, "backupIntervalHours", 24) or 24)
    last = db.query(BackupRecord).filter(BackupRecord.backup_type == "scheduled", BackupRecord.status == "success").order_by(BackupRecord.created_at.desc()).first()
    if not last or (datetime.now().astimezone() - datetime.fromisoformat(last.created_at)).total_seconds() >= hours * 3600:
        create_backup(db, None, "scheduled", "Automatic scheduled backup")


def main() -> int:
    parser = argparse.ArgumentParser(description="Evident background worker")
    parser.add_argument("--once", action="store_true", help="Process queued jobs, run a reminder scan and scheduled backup check once, then exit")
    args = parser.parse_args()
    if args.once:
        n = run_once()
        db = SessionLocal()
        try:
            res = generate_reminders(db)
            set_setting(db, "remindersLastGeneratedAt", res["checkedAt"])
            db.commit()
            _run_scheduled_backup(db)
            print(f"Processed {n} job(s); reminders created={res['created']} resolved={res['resolved']} active={res['active']}")
        finally:
            db.close()
        return 0
    print("Evident worker started. Press Ctrl+C to stop.")
    while True:
        try:
            run_once()
            db = SessionLocal()
            try:
                interval_min = float(get_setting(db, "reminderScheduleMinutes", 60) or 60)
                last = get_setting(db, "remindersLastGeneratedAt")
                due = True
                if last:
                    try:
                        due = (datetime.now().astimezone() - datetime.fromisoformat(last)).total_seconds() >= interval_min * 60
                    except Exception:
                        due = True
                if due:
                    res = generate_reminders(db)
                    set_setting(db, "remindersLastGeneratedAt", res["checkedAt"])
                    db.commit()
                _run_scheduled_backup(db)
            finally:
                db.close()
        except KeyboardInterrupt:
            print("Worker stopped.")
            return 0
        except Exception as exc:  # keep the worker alive
            print(f"Worker loop error: {exc.__class__.__name__}: {exc}", file=sys.stderr)
        time.sleep(1.0)


if __name__ == "__main__":
    raise SystemExit(main())
