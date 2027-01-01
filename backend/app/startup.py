"""Database startup: connectivity check, controlled Alembic migrations and schema verification.

The application, the Windows start script and the Docker image all call ``prepare_database()``
before serving requests. Existing institutional records are preserved because only pending,
non-destructive Alembic migrations are applied.

Run manually from the backend folder:
    .venv/Scripts/python.exe -m app.startup
"""
from __future__ import annotations

import logging
import os
import sys
import time
from contextlib import contextmanager
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

from . import models  # noqa: F401  (register all tables in Base.metadata)
from .config import BASE_DIR, get_settings
from .database import Base, engine as default_engine

logger = logging.getLogger("evident.startup")

# Session-level PostgreSQL advisory lock key. It serialises migrations when several workers start together.
_MIGRATION_LOCK_ID = 727764001
# Oldest Alembic revision. Legacy databases created before Alembic was used are stamped at this
# revision; every later migration checks for existing tables/columns before changing the schema.
_BASELINE_REVISION = "0001_initial"


class DatabaseStartupError(RuntimeError):
    """Raised when the database cannot be reached, migrated or verified."""


def wait_for_database(eng: Engine, timeout_seconds: float = 30.0, interval: float = 0.5) -> None:
    """Wait until the database accepts a simple query. Raises DatabaseStartupError on timeout."""
    deadline = time.monotonic() + timeout_seconds
    last_error: Exception | None = None
    while True:
        try:
            with eng.connect() as conn:
                conn.execute(text("SELECT 1"))
            return
        except Exception as exc:  # database driver errors vary by engine
            last_error = exc
            if time.monotonic() >= deadline:
                raise DatabaseStartupError(
                    f"Cannot connect to the database after {timeout_seconds:.0f} seconds: {last_error}"
                ) from last_error
            time.sleep(interval)


@contextmanager
def _file_lock(path: Path, timeout: float = 120.0):
    """Cross-process lock file for SQLite migrations and for non-PostgreSQL fallback."""
    path.parent.mkdir(parents=True, exist_ok=True)
    deadline = time.monotonic() + timeout
    fd = None
    while True:
        try:
            fd = os.open(str(path), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, str(os.getpid()).encode("ascii", errors="ignore"))
            break
        except FileExistsError:
            try:
                if time.time() - path.stat().st_mtime > 300:
                    path.unlink(missing_ok=True)
                    continue
            except FileNotFoundError:
                continue
            if time.monotonic() >= deadline:
                raise DatabaseStartupError(f"Timed out waiting for the migration lock file {path}")
            time.sleep(0.25)
    try:
        yield
    finally:
        if fd is not None:
            try:
                os.close(fd)
            except OSError:
                pass
        try:
            path.unlink()
        except FileNotFoundError:
            pass


@contextmanager
def _migration_lock(eng: Engine):
    """Prevent two workers from applying migrations at the same time."""
    dialect = eng.dialect.name
    if dialect == "postgresql":
        lock_conn = eng.connect()
        try:
            lock_conn.execute(text("SELECT pg_advisory_lock(:key)"), {"key": _MIGRATION_LOCK_ID})
            lock_conn.commit()
            yield
        finally:
            try:
                lock_conn.execute(text("SELECT pg_advisory_unlock(:key)"), {"key": _MIGRATION_LOCK_ID})
                lock_conn.commit()
            except Exception:
                pass
            finally:
                lock_conn.close()
        return
    if dialect == "sqlite":
        db_path = eng.url.database
        if not db_path or db_path == ":memory:":
            yield
            return
        with _file_lock(Path(str(db_path) + ".migration.lock")):
            yield
        return
    yield


def _alembic_config(eng: Engine) -> Config:
    cfg = Config(str(BASE_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BASE_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", eng.url.render_as_string(hide_password=False).replace("%", "%%"))
    # env.py reads this value first, so the migration always targets the same engine as the application.
    cfg.attributes["evident_url"] = eng.url.render_as_string(hide_password=False)
    cfg.attributes["evident_schema"] = _app_schema(eng)
    return cfg


def _app_schema(eng: Engine) -> str | None:
    return (get_settings().postgres_schema or None) if eng.dialect.name == "postgresql" else None


def get_schema_revision(eng: Engine | None = None) -> str | None:
    """Return the Alembic revision recorded in the database, or None when not stamped."""
    target = eng or default_engine
    try:
        schema = _app_schema(target)
        if "alembic_version" not in inspect(target).get_table_names(schema=schema):
            return None
        with target.connect() as conn:
            table = f'"{schema}".alembic_version' if schema else "alembic_version"
            row = conn.execute(text(f"SELECT version_num FROM {table}")).first()
        return str(row[0]) if row else None
    except Exception:
        return None


def _has_application_tables(eng: Engine) -> bool:
    tables = set(inspect(eng).get_table_names(schema=_app_schema(eng)))
    return any(name in tables for name in Base.metadata.tables)


def verify_schema(eng: Engine | None = None) -> list[str]:
    """Check that every table and column expected by the models exists in the database.

    Returns a list of problems (empty means the schema is compatible). Does not raise for
    missing items so callers can show the full list.
    """
    target = eng or default_engine
    inspector = inspect(target)
    schema = _app_schema(target)
    # Batch catalog reads so a cold start doesn't pay a network round trip
    # per table when the app and the database run in different regions.
    columns = inspector.get_multi_columns(schema=schema, filter_names=list(Base.metadata.tables))
    problems: list[str] = []
    for table_name, table in Base.metadata.tables.items():
        if (schema, table_name) not in columns:
            problems.append(f"missing table '{table_name}'")
            continue
        existing = {col["name"] for col in columns[schema, table_name]}
        missing = [col.name for col in table.columns if col.name not in existing]
        if missing:
            problems.append(f"table '{table_name}' is missing column(s): {', '.join(missing)}")
    return problems


def prepare_database(eng: Engine | None = None, wait_seconds: float = 30.0) -> str:
    """Check connectivity, apply pending Alembic migrations, verify the schema and return the revision.

    - Fresh database: creates all tables through Alembic migrations.
    - Existing database at an older revision: applies only the pending migrations; records stay intact.
    - Legacy database created before Alembic (tables exist, no alembic_version): stamps the baseline
      revision and then applies every later idempotent migration.
    """
    target = eng or default_engine
    settings = get_settings()
    wait_for_database(target, timeout_seconds=wait_seconds)
    cfg = _alembic_config(target)
    head = ScriptDirectory.from_config(cfg).get_current_head()

    # Fast path: already at the head revision with a matching schema. This keeps restarts fast
    # and avoids running Alembic inspection work on every application start.
    current = get_schema_revision(target)
    if current == head:
        problems = verify_schema(target)
        if problems:
            raise DatabaseStartupError(
                "Database schema does not match this Evident version: " + "; ".join(problems)
            )
        logger.info("Database ready (schema revision %s).", current)
        return str(current)

    with _migration_lock(target):
        current = get_schema_revision(target)
        if current is None and _has_application_tables(target):
            logger.warning("Existing database has no Alembic revision; stamping baseline %s.", _BASELINE_REVISION)
            command.stamp(cfg, _BASELINE_REVISION)
        command.upgrade(cfg, "head")
    revision = get_schema_revision(target)
    if revision != head:
        raise DatabaseStartupError(f"Database revision is {revision!r} after migration; expected {head!r}.")
    problems = verify_schema(target)
    if problems:
        raise DatabaseStartupError(
            "Database schema does not match this Evident version after migration: " + "; ".join(problems)
        )
    # Keep the in-memory secret out of logs.
    logger.info("Database ready (schema revision %s).", revision)
    if not settings.is_sqlite:
        logger.info("Database backend: PostgreSQL")
    return str(revision)


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    try:
        revision = prepare_database()
    except Exception as exc:
        print(f"Database startup failed: {exc}", file=sys.stderr)
        return 1
    print(f"Database ready (schema revision {revision})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
