"""Optional development seed. Loads the isolated synthetic demonstration workspace.

Use only on a development or demonstration database with no real institutional records:
    cd backend
    .venv/Scripts/python.exe scripts/seed_demo.py

The script refuses to overwrite an existing non-empty database. It does not run automatically
when EVIDENT_DEMO_ACCOUNTS is false (the production default).
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.environ.setdefault("EVIDENT_DEMO_ACCOUNTS", "true")

from app.config import get_settings  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import User  # noqa: E402
from app.seed import ensure_seed  # noqa: E402
from app.startup import prepare_database  # noqa: E402


def main() -> int:
    get_settings.cache_clear()
    prepare_database()
    db = SessionLocal()
    try:
        if db.query(User).count() > 0:
            print("Database already contains users. Demo seed was not applied.")
            return 1
        ensure_seed(db)
        print("Demo workspace seeded. Accounts use password evident2026 with EVIDENT_DEMO_ACCOUNTS=true.")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
