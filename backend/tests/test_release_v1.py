"""Final release regression tests: scoped audit pack, localized PDF, account security, production secrets."""
from __future__ import annotations

import io
import json
import zipfile
from types import SimpleNamespace

import fitz
import pytest

from app.database import SessionLocal
from app.main import MIN_JWT_SECRET_LENGTH, validate_production_settings
from app.models import AttainmentDataset, AuditEvent, PasswordResetToken, Snapshot, User

from .conftest import login
from .helpers import C4_TEXT, make_pdf


def _prod(**overrides):
    base = dict(environment="production", jwt_secret="A9f!q2Lm#7vX@4sD8kPz%1nR6tY&3wBc", demo_accounts=False, malware_scan_enabled=True)
    base.update(overrides)
    return SimpleNamespace(**base)


def test_production_secret_validation_requires_long_random_secret():
    validate_production_settings(_prod())
    for bad in ("", "dev-only-secret-change-me-to-at-least-32-characters", "short-secret", "a" * 40):
        with pytest.raises(RuntimeError):
            validate_production_settings(_prod(jwt_secret=bad))
    with pytest.raises(RuntimeError):
        validate_production_settings(_prod(demo_accounts=True))
    with pytest.raises(RuntimeError):
        validate_production_settings(_prod(malware_scan_enabled=False))
    # Development keeps working with the development default.
    validate_production_settings(_prod(environment="development", jwt_secret="dev-only-secret-x", demo_accounts=True))
    assert MIN_JWT_SECRET_LENGTH >= 32


def test_localized_audit_pack_pdf_and_language_validation(client, coord):
    assert client.post("/api/reports/audit-pack", headers=coord, json={"lang": "fr"}).status_code == 422
    en = client.post("/api/reports/audit-pack", headers=coord, json={"departmentId": "CSE", "lang": "en", "includeEvidence": False})
    hi = client.post("/api/reports/audit-pack", headers=coord, json={"departmentId": "CSE", "lang": "hi", "includeEvidence": False})
    mr = client.post("/api/reports/audit-pack", headers=coord, json={"departmentId": "CSE", "lang": "mr", "includeEvidence": False})
    for r in (en, hi, mr):
        assert r.status_code == 200, r.text
    packs = {code: zipfile.ZipFile(io.BytesIO(r.content)) for code, r in (("en", en), ("hi", hi), ("mr", mr))}
    deva_digits = set("०१२३४५६७८९")
    for code, zf in packs.items():
        manifest = json.loads(zf.read("manifest.json"))
        assert manifest["locale"] == code and manifest["departmentId"] == "CSE"
        pdf = zf.read("readiness_report.pdf")
        assert pdf.startswith(b"%PDF-") and len(pdf) > 1000
        doc = fitz.open("pdf", pdf)
        text = "".join(page.get_text() for page in doc)
        fonts = " ".join(f[3] for page in doc for f in page.get_fonts())
        doc.close()
        has_deva_digits = any(ch in deva_digits for ch in text)
        if code == "en":
            assert not has_deva_digits
        else:
            assert has_deva_digits, code
            assert "Devanagari" in fonts, fonts
        # Every packed file matches its manifest checksum.
        import hashlib
        for entry in manifest["files"]:
            assert hashlib.sha256(zf.read(entry["path"])).hexdigest() == entry["sha256"]


def test_audit_pack_scope_cycle_framework_and_explanation(client, coord, faculty):
    db = SessionLocal()
    try:
        # Other-cycle records that must stay out of the current-cycle pack.
        db.add(AttainmentDataset(id="ds-other-cycle", department_id="CSE", programme_id="", course_code="OLD101",
                                 academic_year="2019-20", framework_id="", uploaded_by="test"))
        db.add(AttainmentDataset(id="ds-other-fw", department_id="CSE", programme_id="", course_code="FW101",
                                 academic_year="2025-26", framework_id="fw-nba-2026", uploaded_by="test"))
        db.add(Snapshot(id="sn-other-cycle", label="Old cycle", short_label="Old", date="2020-01-01",
                        cycle_label="2019-20", framework_id="fw-nba-2019", programme_id="all"))
        db.add(Snapshot(id="sn-other-fw", label="Other framework", short_label="OtherFW", date="2025-12-01",
                        cycle_label="2025-26", framework_id="fw-nba-2026", programme_id="all"))
        db.add(AuditEvent(id="A-other-cycle", at="2020-01-01T00:00:00", user_name="Old user", user_id="u-old",
                          action="Old action", record_type="Evidence", record_label="old", department_id="CSE",
                          cycle_label="2019-20", details="must not appear"))
        db.commit()
    finally:
        db.close()

    r = client.post("/api/reports/audit-pack", headers=coord,
                    json={"programmeId": "cse-dip", "includeEvidence": False, "lang": "en"})
    assert r.status_code == 200, r.text
    zf = zipfile.ZipFile(io.BytesIO(r.content))
    attainment_ids = {d["id"] for d in json.loads(zf.read("attainment.json"))["datasets"]}
    assert "ds-other-cycle" not in attainment_ids and "ds-other-fw" not in attainment_ids
    snap_ids = {s["id"] for s in json.loads(zf.read("progress_snapshots.json"))["snapshots"]}
    assert "sn-other-cycle" not in snap_ids and "sn-other-fw" not in snap_ids
    audit = json.loads(zf.read("audit_history.json"))["events"]
    assert all(e["id"] != "A-other-cycle" for e in audit)
    assert all(e["departmentId"] in ("CSE", None) for e in audit)
    gaps = json.loads(zf.read("gaps.json"))["items"]
    assert all(g["departmentId"] == "CSE" and g["criterionId"] not in ("C8", "C9") for g in gaps)
    report = json.loads(zf.read("readiness_report.json"))
    assert report["explanation"]["departmentId"] == "CSE"
    assert report["explanation"]["maxMarks"] == 875

    # Score explanation accepts the same department scope and enforces department permissions.
    ex = client.get("/api/scoring/explain?departmentId=CSE", headers=coord)
    assert ex.status_code == 200, ex.text
    assert ex.json()["departmentId"] == "CSE" and ex.json()["maxMarks"] == 875
    other = login(client, "amit.patil@demo-polytechnic.edu.in")
    assert client.get("/api/scoring/explain?departmentId=CSE", headers=other).status_code == 403
    assert client.get("/api/scoring/explain?departmentId=NOPE", headers=coord).status_code == 404
    assert client.get("/api/scoring/explain?departmentId=CSE", headers=faculty).status_code in (200, 403)


def test_institution_criteria_audit_pack_and_selected_cycle(client, coord):
    blocked = client.post("/api/reports/audit-pack", headers=coord, json={"cycleLabel": "2020-21"})
    assert blocked.status_code == 422
    pack = client.post("/api/reports/audit-pack", headers=coord, json={
        "departmentId": "INST", "cycleLabel": "2025-26", "frameworkId": "fw-2-4", "includeEvidence": False,
    })
    assert pack.status_code == 200, pack.text
    with zipfile.ZipFile(io.BytesIO(pack.content)) as zf:
        manifest = json.loads(zf.read("manifest.json"))
        report = json.loads(zf.read("readiness_report.json"))
        assert manifest["scope"] == "institution_criteria" and manifest["departmentId"] == "INST"
        assert set(report["criterionScores"]) == {"C8", "C9"}
        assert report["maxMarks"] == 125
        assert {row["criterionId"] for row in report["explanation"]["criteria"]} == {"C8", "C9"}


def test_attainment_overview_and_institution_settings(client, coord, admin):
    ov = client.get("/api/attainment/overview", headers=coord)
    assert ov.status_code == 200, ov.text
    body = ov.json()
    assert body["departments"] and all(set(d) >= {"id", "name", "code"} for d in body["departments"])
    assert isinstance(body["courses"], list) and isinstance(body["datasets"], list) and body["methods"]
    # Institution name is editable by an administrator only.
    assert client.patch("/api/settings", headers=coord, json={"patch": {"institutionName": "Not Allowed"}}).json()["changed"] == []
    patched = client.patch("/api/settings", headers=admin, json={"patch": {"institutionName": "Government Polytechnic Demo"}})
    assert patched.status_code == 200 and "institutionName" in patched.json()["changed"]
    assert patched.json()["state"]["settings"]["institutionName"] == "Government Polytechnic Demo"


def test_password_change_recovery_and_session_invalidation(client, admin):
    created = client.post("/api/admin/users", headers=admin,
                          json={"name": "Neha Patil", "email": "neha.patil@college.example.org", "role": "faculty",
                                "departmentId": "CSE", "password": "InitialPass123!"})
    assert created.status_code == 200, created.text
    user_id = next(u["id"] for u in created.json()["state"]["users"] if u["email"] == "neha.patil@college.example.org")
    first = login(client, "neha.patil@college.example.org", "InitialPass123!")
    assert client.get("/api/auth/me", headers=first).status_code == 200

    # Change password: wrong current, short new, then success.
    assert client.post("/api/auth/change-password", headers=first,
                       json={"currentPassword": "wrong-password", "newPassword": "ChangedPass456!"}).status_code == 400
    assert client.post("/api/auth/change-password", headers=first,
                       json={"currentPassword": "InitialPass123!", "newPassword": "short"}).status_code == 422
    changed = client.post("/api/auth/change-password", headers=first,
                          json={"currentPassword": "InitialPass123!", "newPassword": "ChangedPass456!"})
    assert changed.status_code == 200, changed.text
    # The old token is invalid after a password change; the returned token works.
    assert client.get("/api/auth/me", headers=first).status_code == 401
    second = {"Authorization": "Bearer " + changed.json()["token"]}
    assert client.get("/api/auth/me", headers=second).status_code == 200
    assert client.post("/api/auth/login", json={"email": "neha.patil@college.example.org", "password": "InitialPass123!"}).status_code == 401
    assert login(client, "neha.patil@college.example.org", "ChangedPass456!")

    # Self-service request gives the same generic reply for unknown and known addresses (no SMTP here).
    unknown = client.post("/api/auth/forgot-password", json={"email": "nobody@college.example.org"})
    known = client.post("/api/auth/forgot-password", json={"email": "neha.patil@college.example.org"})
    assert unknown.status_code == known.status_code == 200
    assert unknown.json() == known.json()

    # Only an administrator can issue an assisted recovery code.
    assert client.post(f"/api/admin/users/{user_id}/recovery-code", headers=second).status_code == 403
    issued = client.post(f"/api/admin/users/{user_id}/recovery-code", headers=admin)
    assert issued.status_code == 200, issued.text
    code = issued.json()["code"]
    assert len(code) >= 20
    db = SessionLocal()
    try:
        row = db.query(PasswordResetToken).filter(PasswordResetToken.user_id == user_id).order_by(PasswordResetToken.created_at.desc()).first()
        assert row is not None and row.token_hash != code and len(row.token_hash) == 64  # never stored in plain text
    finally:
        db.close()

    bad = client.post("/api/auth/reset-password", json={"email": "neha.patil@college.example.org", "token": "wrong-code-value", "newPassword": "RecoveredPass789!"})
    assert bad.status_code == 400
    done = client.post("/api/auth/reset-password", json={"email": "neha.patil@college.example.org", "token": code, "newPassword": "RecoveredPass789!"})
    assert done.status_code == 200, done.text
    # Single use: the same code cannot be replayed.
    again = client.post("/api/auth/reset-password", json={"email": "neha.patil@college.example.org", "token": code, "newPassword": "AnotherPass000!"})
    assert again.status_code == 400
    # Sessions issued before the reset are invalid.
    assert client.get("/api/auth/me", headers=second).status_code == 401
    assert login(client, "neha.patil@college.example.org", "RecoveredPass789!")
    # Audit trail records the security events.
    actions = [a["action"] for a in client.get("/api/state", headers=admin).json()["audit"]]
    for expected in ("Password changed", "Recovery code issued", "Password reset completed"):
        assert expected in actions
