"""Production onboarding: no demo records, one-time administrator bootstrap, no default passwords."""
from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app import models, seed
from app.routers import core
from app.schemas import UserCreateIn
from app.security import verify_password


def _fresh_session():
    engine = create_engine("sqlite://")
    from app.database import Base
    Base.metadata.create_all(bind=engine)
    return sessionmaker(bind=engine)()


def test_clean_production_start_creates_reference_frameworks_only(monkeypatch):
    db = _fresh_session()
    monkeypatch.setattr("app.config.get_settings", lambda: SimpleNamespace(demo_accounts=False))
    seed.ensure_seed(db)
    assert db.query(models.User).count() == 0
    assert db.query(models.Department).count() == 0
    assert db.query(models.Document).count() == 0
    assert db.get(models.FrameworkVersion, "fw-nba-2019") is not None
    assert db.get(models.FrameworkVersion, "fw-nba-2026") is not None
    assert core.bootstrap_status(db=db)["needsBootstrap"] is True
    db.close()


def test_bootstrap_creates_first_admin_cycle_and_blocks_second_run(monkeypatch):
    db = _fresh_session()
    seen = SimpleNamespace(demo_accounts=False)
    # Reference frameworks are needed before selection.
    from app.official_framework import ensure_official_framework
    from app.official_framework_2019 import ensure_official_framework_2019
    ensure_official_framework(db)
    ensure_official_framework_2019(db)
    db.commit()

    body = core.BootstrapIn(
        name="Asha Kulkarni", email="asha@college.example.org", password="StrongPass123!",
        institutionName="Government Polytechnic Example", cycleLabel="2026-27", frameworkId="fw-nba-2019",
        departmentName="Computer Engineering", departmentShortName="CSE", programName="Diploma in Computer Engineering",
    )
    monkeypatch.setenv("EVIDENT_BOOTSTRAP_KEY", "test-setup-key-kept-out-of-the-browser-bundle")
    core.get_settings.cache_clear()
    try:
        assert core.bootstrap_status(db=db)["setupKeyRequired"] is True
        with pytest.raises(HTTPException) as missing_key:
            core.bootstrap(body, db=db)
        assert missing_key.value.status_code == 403
        res = core.bootstrap(body.model_copy(update={"setupKey": "test-setup-key-kept-out-of-the-browser-bundle"}), db=db)
    finally:
        core.get_settings.cache_clear()
    assert res["user"]["role"] == "admin"
    assert res["state"]["selectedAcademicYear"] == "2026-27"
    admin = db.query(models.User).one()
    assert verify_password("StrongPass123!", admin.password_hash)
    assert db.get(models.Department, "CSE").name == "Computer Engineering"
    assert db.get(models.Program, "cse-dip") is not None
    assert db.get(models.AccreditationCycle, "2026-27").framework_id == "fw-nba-2019"
    assert core.bootstrap_status(db=db)["needsBootstrap"] is False
    with pytest.raises(HTTPException) as exc:
        core.bootstrap(body, db=db)
    assert exc.value.status_code == 409

    # With demo accounts disabled a new account needs an explicit strong password.
    monkeypatch_settings = SimpleNamespace(demo_accounts=False)
    import app.routers.core as core_module
    old_get_settings = core_module.get_settings
    core_module.get_settings = lambda: monkeypatch_settings
    try:
        admin.role = "admin"
        with pytest.raises(HTTPException) as exc2:
            core.add_user(UserCreateIn(name="Ravi Deshmukh", email="ravi@college.example.org", role="faculty", departmentId="CSE"), user=admin, db=db)
        assert exc2.value.status_code == 422
        core.add_user(UserCreateIn(name="Ravi Deshmukh", email="ravi@college.example.org", role="faculty", departmentId="CSE", password="AnotherPass123!"), user=admin, db=db)
        new_user = db.query(models.User).filter(models.User.email == "ravi@college.example.org").one()
        assert verify_password("AnotherPass123!", new_user.password_hash)
        with pytest.raises(ValidationError):
            core.BootstrapIn(name="A B", email="not-an-email", password="short", institutionName="X")
    finally:
        core_module.get_settings = old_get_settings
    db.close()
