"""Startup migration tests: fresh install, upgrade from an older database, legacy stamping and schema checks."""
from __future__ import annotations

import pytest
from alembic import command
from sqlalchemy import create_engine, inspect, text

from app.startup import (
    DatabaseStartupError,
    _alembic_config,
    get_schema_revision,
    prepare_database,
    verify_schema,
)

LEGACY_USER_SQL = text(
    "INSERT INTO users (id, name, email, password_hash, role, title, department_id, status, last_active, initials, accent, language) "
    "VALUES ('u-keep', 'Keep Me', 'keep@example.org', 'hash', 'admin', '', NULL, 'active', '', 'KM', '#556B2F', 'en')"
)
CURRENT_USER_SQL = text(
    "INSERT INTO users (id, name, email, password_hash, role, title, department_id, status, last_active, initials, accent, language, password_changed_at) "
    "VALUES ('u-keep', 'Keep Me', 'keep@example.org', 'hash', 'admin', '', NULL, 'active', '', 'KM', '#556B2F', 'en', '')"
)


@pytest.fixture()
def sqlite_engine(tmp_path):
    eng = create_engine(f"sqlite:///{(tmp_path / 'startup.db').as_posix()}", future=True)
    try:
        yield eng
    finally:
        eng.dispose()


def test_fresh_database_is_created_at_head(sqlite_engine):
    revision = prepare_database(sqlite_engine, wait_seconds=5)
    assert revision == "0006_release_v1"
    assert get_schema_revision(sqlite_engine) == "0006_release_v1"
    insp = inspect(sqlite_engine)
    tables = set(insp.get_table_names())
    assert {"users", "password_reset_tokens", "attainment_datasets", "snapshots", "alembic_version"} <= tables
    assert "password_changed_at" in {c["name"] for c in insp.get_columns("users")}
    assert "eligibility_rules" in {c["name"] for c in insp.get_columns("framework_versions")}
    assert "cycle_label" in {c["name"] for c in insp.get_columns("audit_events")}
    assert verify_schema(sqlite_engine) == []


def test_upgrade_from_revision_0005_preserves_existing_records(sqlite_engine):
    cfg = _alembic_config(sqlite_engine)
    command.upgrade(cfg, "0005_nba2019_attain")
    assert get_schema_revision(sqlite_engine) == "0005_nba2019_attain"
    with sqlite_engine.begin() as conn:
        # The initial migration uses current metadata, so remove the objects added by 0006 to
        # reproduce a database that was really created at the 0005 revision.
        conn.execute(text("DROP TABLE password_reset_tokens"))
        conn.execute(text("ALTER TABLE users DROP COLUMN password_changed_at"))
        conn.execute(text("ALTER TABLE audit_events DROP COLUMN cycle_label"))
        conn.execute(LEGACY_USER_SQL)
        conn.execute(text(
            "INSERT INTO audit_events (id, at, user_id, user_name, role, action, record_type, record_label, department_id, details) "
            "VALUES ('a-keep', '2026-12-01T10:00:00+00:00', 'u-keep', 'Keep Me', 'admin', 'Old event', 'User', 'keep@example.org', NULL, '')"
        ))

    revision = prepare_database(sqlite_engine, wait_seconds=5)
    assert revision == "0006_release_v1"

    insp = inspect(sqlite_engine)
    assert "password_changed_at" in {c["name"] for c in insp.get_columns("users")}
    assert "cycle_label" in {c["name"] for c in insp.get_columns("audit_events")}
    assert "password_reset_tokens" in set(insp.get_table_names())
    with sqlite_engine.connect() as conn:
        assert conn.execute(text("SELECT name FROM users WHERE id = 'u-keep'")).scalar_one() == "Keep Me"
        assert conn.execute(text("SELECT action FROM audit_events WHERE id = 'a-keep'")).scalar_one() == "Old event"
        # New column got its default on existing rows.
        assert conn.execute(text("SELECT password_changed_at FROM users WHERE id = 'u-keep'")).scalar_one() == ""
        assert conn.execute(text("SELECT cycle_label FROM audit_events WHERE id = 'a-keep'")).scalar_one() == ""


def test_legacy_database_without_alembic_version_is_stamped_and_upgraded(sqlite_engine):
    # Simulate an old release schema: current tables minus the objects added by migration 0006,
    # no alembic_version table, and an existing user record.
    prepare_database(sqlite_engine, wait_seconds=5)
    with sqlite_engine.begin() as conn:
        conn.execute(text("DROP TABLE password_reset_tokens"))
        conn.execute(text("DROP TABLE alembic_version"))
        conn.execute(text("ALTER TABLE users DROP COLUMN password_changed_at"))
        conn.execute(text("ALTER TABLE audit_events DROP COLUMN cycle_label"))
        conn.execute(LEGACY_USER_SQL)
    assert get_schema_revision(sqlite_engine) is None
    assert any("password_changed_at" in p for p in verify_schema(sqlite_engine))

    revision = prepare_database(sqlite_engine, wait_seconds=5)
    assert revision == "0006_release_v1"
    insp = inspect(sqlite_engine)
    assert "password_reset_tokens" in set(insp.get_table_names())
    assert "password_changed_at" in {c["name"] for c in insp.get_columns("users")}
    assert "cycle_label" in {c["name"] for c in insp.get_columns("audit_events")}
    with sqlite_engine.connect() as conn:
        assert conn.execute(text("SELECT name FROM users WHERE id = 'u-keep'")).scalar_one() == "Keep Me"
    assert verify_schema(sqlite_engine) == []


def test_prepare_database_is_idempotent(sqlite_engine):
    assert prepare_database(sqlite_engine, wait_seconds=5) == "0006_release_v1"
    with sqlite_engine.begin() as conn:
        conn.execute(CURRENT_USER_SQL)
    assert prepare_database(sqlite_engine, wait_seconds=5) == "0006_release_v1"
    with sqlite_engine.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM users")).scalar_one() == 1


def test_schema_mismatch_is_reported_and_blocks_startup(sqlite_engine):
    prepare_database(sqlite_engine, wait_seconds=5)
    with sqlite_engine.begin() as conn:
        conn.execute(text("ALTER TABLE users DROP COLUMN password_changed_at"))
    problems = verify_schema(sqlite_engine)
    assert any("users" in p and "password_changed_at" in p for p in problems)
    with pytest.raises(DatabaseStartupError, match="password_changed_at"):
        prepare_database(sqlite_engine, wait_seconds=5)


def test_health_endpoint_reports_schema_revision(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["schemaRevision"] == "0006_release_v1"
