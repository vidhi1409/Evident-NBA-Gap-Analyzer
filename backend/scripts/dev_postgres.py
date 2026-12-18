"""Start a local PostgreSQL server with bundled binaries (development convenience).

Production uses a normal PostgreSQL service; set DATABASE_URL to it.
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

import pgserver
import psycopg
from sqlalchemy.engine import make_url

BASE = Path(__file__).resolve().parent.parent


def main() -> int:
    pgdata = BASE / "data" / "pgdata"
    pgdata.mkdir(parents=True, exist_ok=True)
    server = pgserver.get_server(pgdata, cleanup_mode="stop")
    base_uri = server.get_uri()
    # Create the 'evident' database on first run
    with psycopg.connect(base_uri, autocommit=True) as conn:
        exists = conn.execute("SELECT 1 FROM pg_database WHERE datname = 'evident'").fetchone()
        if not exists:
            conn.execute("CREATE DATABASE evident")
    url = make_url(base_uri).set(database="evident", drivername="postgresql+psycopg")
    dsn = url.render_as_string(hide_password=False)
    out = BASE / "data" / "postgres_uri.txt"
    out.write_text(dsn, encoding="utf-8")
    print("PostgreSQL ready.")
    print(f"DATABASE_URL={dsn}")
    print(f"URI saved to {out}")
    sys.stdout.flush()
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
