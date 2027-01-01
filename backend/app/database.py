"""Database engine and session handling."""
from __future__ import annotations

from collections.abc import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import BASE_DIR, get_settings


class Base(DeclarativeBase):
    pass


def make_database_engine(url: str, postgres_schema: str = "", **kwargs):
    if url.startswith("sqlite:///./"):
        db_file = BASE_DIR / url.replace("sqlite:///./", "")
        db_file.parent.mkdir(parents=True, exist_ok=True)
        url = f"sqlite:///{db_file.as_posix()}"
    connect_args = {"check_same_thread": False} if url.startswith("sqlite") else {}
    eng = create_engine(url, connect_args=connect_args, pool_pre_ping=True, **kwargs)
    if url.startswith("sqlite"):
        @event.listens_for(eng, "connect")
        def _sqlite_setup(dbapi_conn, _record):  # pragma: no cover - driver callback
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA foreign_keys=ON")
            cur.execute("PRAGMA busy_timeout=15000")
            try:
                if not str(eng.url.database or "").startswith(":memory:"):
                    cur.execute("PRAGMA journal_mode=WAL")
                    cur.execute("PRAGMA synchronous=NORMAL")
            except Exception:
                pass
            cur.close()
    elif postgres_schema:
        @event.listens_for(eng, "connect", insert=True)
        def _postgres_setup(connection, _record):
            # Apply to the live session. Supavisor's Session pooler can use it without startup options.
            from psycopg import sql

            autocommit = connection.autocommit
            connection.autocommit = True
            try:
                with connection.cursor() as cursor:
                    cursor.execute(sql.SQL("SET search_path TO {}").format(sql.Identifier(postgres_schema)))
            finally:
                connection.autocommit = autocommit
    return eng


_settings = get_settings()
engine = make_database_engine(_settings.database_url, _settings.postgres_schema, hide_parameters=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False, class_=Session)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
