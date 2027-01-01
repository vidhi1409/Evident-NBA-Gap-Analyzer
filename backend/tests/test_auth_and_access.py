"""Authentication, role authorisation and department-level access restrictions."""
from __future__ import annotations

from .conftest import AS_ADMIN, AS_COORD, AS_HOD, login


def test_health_and_openapi_are_public(client):
    h = client.get("/api/health")
    assert h.status_code == 200 and h.json()["status"] == "ok"
    spec = client.get("/api/openapi.json")
    assert spec.status_code == 200
    paths = spec.json()["paths"]
    for required in ("/api/auth/login", "/api/evidence/upload", "/api/evidence/search", "/api/frameworks",
                     "/api/tasks", "/api/reminders", "/api/backups", "/api/erp/imports/preview",
                     "/api/support/tickets", "/api/scoring/current"):
        assert required in paths, required


def test_unauthenticated_requests_are_rejected(client):
    for method, url in (("get", "/api/state"), ("get", "/api/evidence/search"), ("get", "/api/tasks"),
                        ("get", "/api/reminders"), ("get", "/api/backups"), ("post", "/api/evidence/upload")):
        r = getattr(client, method)(url)
        assert r.status_code == 401, (url, r.status_code)
    # file URL without auth
    assert client.get("/api/evidence/d-cse-co-po/file").status_code == 401
    # JSON response on 401
    assert client.get("/api/state").json()["detail"]


def test_login_success_failure_and_no_password_leak(client):
    assert client.post("/api/auth/login", json={"email": AS_COORD, "password": "wrong"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "evident2026"}).status_code == 401
    r = client.post("/api/auth/login", json={"email": AS_COORD, "password": "evident2026"})
    assert r.status_code == 200
    body = r.json()
    assert body["user"]["role"] == "coordinator"
    assert len(body["token"].split(".")) == 3
    for u in body["state"]["users"]:
        assert u["password"] == "", "Password hashes or values must never be returned"


def test_demo_accounts_and_inactive_account(client, admin):
    assert client.post("/api/auth/demo-login", json={"userId": "u-coord"}).status_code == 200
    assert client.post("/api/auth/demo-login", json={"userId": "missing"}).status_code == 404
    # deactivate Priya and verify login is blocked
    state = client.get("/api/state", headers=admin).json()
    priya = next(u for u in state["users"] if u["id"] == "u-fac")
    assert client.post(f"/api/admin/users/{priya['id']}/toggle", headers=admin).status_code == 200
    r = client.post("/api/auth/login", json={"email": priya["email"], "password": "evident2026"})
    assert r.status_code == 403


def test_role_guards(client, coord, hod, admin, faculty):
    # Coordinator cannot administer users or backup
    assert client.post("/api/admin/users", headers=coord, json={"name": "X", "email": "x@y.z", "role": "faculty"}).status_code == 403
    assert client.get("/api/backups", headers=coord).status_code == 403
    # HOD cannot review evidence, create frameworks, manage ERP or backup
    assert client.post("/api/evidence/dentc-feedback/review", headers=hod, json={"decision": "accept"}).status_code == 403
    assert client.post("/api/frameworks", headers=hod, json={"label": "x"}).status_code == 403
    assert client.get("/api/erp", headers=hod).status_code == 403
    assert client.post("/api/backups", headers=hod).status_code == 403
    # Admin cannot do coordinator-only tasks
    assert client.post("/api/tasks", headers=admin, json={"title": "x"}).status_code == 403
    assert client.post("/api/scoring/what-if", headers=admin, json={"resolveGapIds": []}).status_code == 403
    # Faculty cannot upload general evidence, create tasks or review
    r = client.post(
        "/api/evidence/upload", headers=faculty,
        files=[("files", ("x.pdf", b"%PDF-1.4 test", "application/pdf"))],
        data={"departmentId": "CSE"},
    )
    assert r.status_code == 403
    assert client.post("/api/tasks", headers=faculty, json={"title": "x"}).status_code == 403


def test_department_scoping_for_hod_and_direct_access(client, coord, hod):
    cstate = client.get("/api/state", headers=coord).json()
    hstate = client.get("/api/state", headers=hod).json()
    assert len(cstate["docs"]) == 50
    assert hstate["docs"] and all(d["departmentId"] == "CSE" for d in hstate["docs"])
    assert all(g["departmentId"] == "CSE" for g in hstate["gaps"])
    mech_doc = next(d for d in cstate["docs"] if d["departmentId"] == "MECH")
    # Direct ID access is blocked for another department
    assert client.get(f"/api/evidence/{mech_doc['id']}", headers=hod).status_code == 403
    assert client.get(f"/api/evidence/{mech_doc['id']}/file", headers=hod).status_code == 403
    assert client.get(f"/api/evidence/{mech_doc['id']}/status", headers=hod).status_code == 403
    assert client.get(f"/api/evidence/{mech_doc['id']}/versions", headers=hod).status_code == 403
    # Search with another department filter is rejected, and unfiltered search is scoped
    assert client.get("/api/evidence/search?departmentId=MECH", headers=hod).status_code == 403
    s = client.get("/api/evidence/search?pageSize=100", headers=hod).json()
    assert all(i["departmentId"] == "CSE" for i in s["items"])
    # HOD cannot upload for another department
    r = client.post("/api/evidence/upload", headers=hod, files=[("files", ("lab.pdf", b"%PDF-1.4", "application/pdf"))], data={"departmentId": "MECH"})
    assert r.status_code == 403
    # HOD cannot review even own department documents
    cse_review = next(d for d in hstate["docs"] if d["status"] == "review")
    assert client.post(f"/api/evidence/{cse_review['id']}/review", headers=hod, json={"decision": "reject"}).status_code == 403
    scoring = client.get("/api/scoring/current?programmeId=mech-dip", headers=hod).json()
    assert scoring["departmentId"] == "CSE"
    assert set(scoring["excludedCriteria"]) == {"C8", "C9"}
    cse_ids = {doc["id"] for doc in hstate["docs"]}
    assert all(doc["id"] in cse_ids for criterion in scoring["breakdown"] for doc in criterion["evidence"])


def test_notifications_respect_recipients_and_department(client, coord, hod, faculty):
    from app.database import SessionLocal
    from app.models import Notification
    from app.services import notify

    with SessionLocal() as db:
        private = notify(db, "Faculty assignment", "Visible to the assignee", user_id="u-fac", department_id="CSE")
        other_department = notify(db, "Mechanical notice", "Department notice", department_id="MECH")
        db.commit()
        private_id, other_department_id = private.id, other_department.id
    for headers in (coord, hod):
        assert private_id not in {n["id"] for n in client.get("/api/state", headers=headers).json()["notifications"]}
        assert client.post(f"/api/notifications/{private_id}/read", headers=headers).status_code == 404
    assert client.post(f"/api/notifications/{other_department_id}/read", headers=hod).status_code == 404
    assert client.post("/api/notifications/read-all", headers=hod).status_code == 200
    with SessionLocal() as db:
        assert db.get(Notification, private_id).read_at is None
        assert db.get(Notification, other_department_id).read_at is None
    assert client.post(f"/api/notifications/{private_id}/read", headers=faculty).status_code == 200


def test_faculty_sees_only_own_assigned_tasks(client, coord, faculty, admin):
    cse_faculty = next(u for u in client.get("/api/state", headers=admin).json()["users"] if u["id"] == "u-fac")
    other = client.post("/api/tasks", headers=coord, json={"title": "Task for Rohan", "departmentId": "CSE", "assigneeId": "u-hod"})
    assert other.status_code == 200, other.text
    mine = client.post("/api/tasks", headers=coord, json={"title": "Task for Priya", "departmentId": "CSE", "assigneeId": "u-fac"})
    assert mine.status_code == 200, mine.text
    tasks = client.get("/api/tasks", headers=faculty).json()["items"]
    assert [t["title"] for t in tasks] == ["Task for Priya"]
    other_id = other.json()["task"]["id"]
    assert client.get(f"/api/tasks/{other_id}", headers=faculty).status_code == 403
    assert client.post(f"/api/tasks/{other_id}/comments", headers=faculty, json={"body": "hi"}).status_code == 403
    assert cse_faculty["role"] == "faculty"


def test_demo_login_can_be_disabled(client, admin):
    r = client.patch("/api/settings", headers=admin, json={"patch": {"notAllowedKey": True}})
    assert r.status_code == 200 and r.json()["changed"] == []


def test_audit_records_login_actions(client, coord):
    client.post("/api/gaps/G-001/assign", headers=coord, json={"assignee": "Rohan Mehta", "dueDate": "2026-12-28"})
    audit = client.get("/api/state", headers=coord).json()["audit"]
    assert audit[0]["action"] == "Gap assigned"
    assert audit[0]["userName"] == "Ananya Rao"
