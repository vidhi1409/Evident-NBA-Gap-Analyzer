"""ERP REST connector tested against an isolated synthetic HTTP service (never a live ERP)."""
from __future__ import annotations

import json
import threading
from contextlib import contextmanager
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

from app.database import SessionLocal
from app.models import ErpRecord, ErpSyncLog, now_iso
from app.services import erp_connector
from app.services.erp_connector import run_erp_sync, validate_erp_url

STUDENT_ROWS = [
    {"student_id": "S001", "name": "Asha Patil", "department_code": "CSE", "programme": "CSE Diploma",
     "academic_year": "2025-26", "admission_year": "2023", "status": "active", "updated_at": "2026-01-05T09:00:00"},
    {"student_id": "S002", "name": "Ravi Kumar", "department_code": "CSE", "programme": "CSE Diploma",
     "academic_year": "2025-26", "admission_year": "2023", "status": "active", "updated_at": "2026-02-11T12:30:00"},
    {"student_id": "S003", "name": "Neha Sharma", "department_code": "CSE", "programme": "CSE Diploma",
     "academic_year": "2025-26", "admission_year": "2024", "status": "active", "updated_at": "2026-03-20T08:15:00"},
]


class SyntheticErpHandler(BaseHTTPRequestHandler):
    requests: list[dict] = []
    fail_paths: set[str] = set()
    cancel_state: dict = {}

    def log_message(self, format, *args):  # noqa: A002 - silence test server output
        return

    def _send(self, status: int, payload, headers: dict | None = None):
        body = json.dumps(payload).encode("utf-8") if payload is not None else b""
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):  # noqa: N802
        parsed = urlparse(self.path)
        query = {k: v[0] for k, v in parse_qs(parsed.query).items()}
        type(self).requests.append({"path": parsed.path, "query": query, "auth": self.headers.get("Authorization")})
        if parsed.path == "/redirect":
            self._send(302, None, {"Location": "/students"})
            return
        if parsed.path in type(self).fail_paths:
            self._send(500, {"error": "synthetic failure"})
            return
        if parsed.path == "/students":
            page = int(query.get("page", "1"))
            size = int(query.get("page_size", "2"))
            start = (page - 1) * size
            rows = STUDENT_ROWS[start:start + size]
            self._send(200, {"data": rows, "page": page})
            return
        if parsed.path == "/cancelme":
            # Simulate an administrator requesting cancellation while page 1 is being fetched.
            state = type(self).cancel_state
            if state.get("sync_id"):
                db = SessionLocal()
                try:
                    log = db.get(ErpSyncLog, state["sync_id"])
                    if log:
                        log.status = "cancelled"
                        db.commit()
                finally:
                    db.close()
            self._send(200, {"data": STUDENT_ROWS[:2]})
            return
        self._send(404, {"error": "not found"})


@contextmanager
def synthetic_erp():
    SyntheticErpHandler.requests = []
    SyntheticErpHandler.fail_paths = set()
    SyntheticErpHandler.cancel_state = {}
    server = ThreadingHTTPServer(("127.0.0.1", 0), SyntheticErpHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


def _conn(client, admin, base_url: str, path: str = "students", **extra) -> str:
    config = {
        "baseUrl": base_url,
        "healthPath": path,
        "entityPaths": {"students": path},
        "pagination": {"type": "page", "pageParam": "page", "sizeParam": "page_size", "size": 2,
                       "maxPages": 5, "startPage": 1, "itemsPath": "data"},
        "incremental": {"param": "updated_since", "field": "updated_at"},
        **extra,
    }
    r = client.post("/api/erp/connections", headers=admin, json={
        "name": f"Synthetic ERP {path}", "kind": "rest_api", "config": config, "apiKey": "test-secret",
    })
    assert r.status_code == 200, r.text
    assert "test-secret" not in json.dumps(r.json())
    return r.json()["connection"]["id"]


def test_ssrf_url_validation_unit():
    assert validate_erp_url("ftp://example.com/x", allow_private=False)[0] is False
    ok, reason = validate_erp_url("https://user:pass@example.com/x", allow_private=False)
    assert ok is False and "Credentials" in reason
    ok, reason = validate_erp_url("http://127.0.0.1:8000/api", allow_private=False)
    assert ok is False and "private/internal" in reason
    ok, reason = validate_erp_url("http://localhost:9000/api", allow_private=False)
    assert ok is False and "private/internal" in reason
    ok, reason = validate_erp_url("http://10.0.0.5/api", allow_private=False)
    assert ok is False and "private/internal" in reason
    ok, reason = validate_erp_url("http://[::1]:9000/api", allow_private=False)
    assert ok is False
    # Private hosts are allowed only when explicitly opted in for isolated test services.
    ok, reason = validate_erp_url("http://127.0.0.1:9000/api", allow_private=True)
    assert ok is True and reason == ""
    ok, reason = validate_erp_url("not a url", allow_private=True)
    assert ok is False


def test_sync_pagination_preview_incremental_commit_and_auth(client, admin, coord, monkeypatch):
    monkeypatch.setattr(erp_connector, "get_settings", lambda: SimpleNamespace(erp_allow_private_hosts=True))
    with synthetic_erp() as base:
        # Authorization: only administrators may configure or run a sync.
        assert client.post("/api/erp/connections", headers=coord, json={
            "name": "No access", "kind": "rest_api", "config": {"baseUrl": base},
        }).status_code == 403
        conn_id = _conn(client, admin, base)
        assert client.post(f"/api/erp/connections/{conn_id}/sync", headers=coord,
                           json={"entity": "students", "mode": "full"}).status_code == 403

        r = client.post(f"/api/erp/connections/{conn_id}/sync", headers=admin,
                        json={"entity": "students", "mode": "full"})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["ok"] is True
        sync = body["sync"]
        assert sync["status"] == "success" and sync["pagesFetched"] == 2 and sync["recordsFetched"] == 3
        assert sync["importId"] and sync["watermark"] == "2026-03-20T08:15:00"
        assert sync["error"] is None
        # Read-only GET requests with bearer auth; no writes to the ERP.
        assert all(req["path"] == "/students" for req in SyntheticErpHandler.requests)
        assert all(req["auth"] == "Bearer test-secret" for req in SyntheticErpHandler.requests)
        # Page 1 fetched then page 2; page 2 not requested once fewer records are returned.
        assert len(SyntheticErpHandler.requests) == 2
        assert SyntheticErpHandler.requests[0]["query"]["page"] == "1"
        assert SyntheticErpHandler.requests[1]["query"]["page"] == "2"

        imp = client.get(f"/api/erp/imports/{sync['importId']}", headers=admin).json()
        assert imp["status"] == "previewed"
        assert imp["validRows"] == 3 and imp["totalRows"] == 3
        # Preview only: nothing is written to Evident ERP records until an administrator commits.
        assert client.get("/api/erp/records?entity=students", headers=admin).json()["items"] == []

        # Incremental sync sends the previous watermark.
        r2 = client.post(f"/api/erp/connections/{conn_id}/sync", headers=admin,
                         json={"entity": "students", "mode": "incremental"})
        assert r2.status_code == 200 and r2.json()["ok"] is True
        inc_req = SyntheticErpHandler.requests[-1]["query"]
        assert inc_req.get("updated_since") == "2026-03-20T08:15:00"
        # Same rows are already previewed but not committed: a second preview still reports duplicates
        # only against committed records; previews do not overwrite anything.
        imp2 = client.get(f"/api/erp/imports/{r2.json()['sync']['importId']}", headers=admin).json()
        assert imp2["validRows"] == 3

        commit = client.post(f"/api/erp/imports/{sync['importId']}/commit", headers=admin)
        assert commit.status_code == 200, commit.text
        assert commit.json()["inserted"] == 3
        records = client.get("/api/erp/records?entity=students", headers=admin).json()["items"]
        assert {r["key"] for r in records} == {"S001", "S002", "S003"}
        # Committing again is refused.
        assert client.post(f"/api/erp/imports/{sync['importId']}/commit", headers=admin).status_code == 409
        # After commit, a new preview marks existing rows as duplicates (no silent overwrite).
        r3 = client.post(f"/api/erp/connections/{conn_id}/sync", headers=admin,
                         json={"entity": "students", "mode": "full"})
        imp3 = client.get(f"/api/erp/imports/{r3.json()['sync']['importId']}", headers=admin).json()
        assert imp3["validRows"] == 0 and imp3["duplicateRows"] == 3

        logs = client.get(f"/api/erp/syncs?connectionId={conn_id}", headers=admin).json()["items"]
        assert len(logs) == 3 and all(l["status"] == "success" for l in logs)
        # Cancel endpoint refuses finished syncs.
        assert client.post(f"/api/erp/syncs/{sync['id']}/cancel", headers=admin).status_code == 409
        # Connection test returns reachable for the synthetic endpoint.
        t = client.post(f"/api/erp/connections/{conn_id}/test", headers=admin).json()
        assert t["ok"] is True and t["connection"]["status"] == "connected"


def test_sync_failure_retry_redirect_and_ssrf_block(client, admin, monkeypatch):
    monkeypatch.setattr(erp_connector, "get_settings", lambda: SimpleNamespace(erp_allow_private_hosts=True))
    with synthetic_erp() as base:
        # HTTP 500 failure is recorded honestly.
        fail_conn = _conn(client, admin, base, path="students")
        SyntheticErpHandler.fail_paths.add("/students")
        r = client.post(f"/api/erp/connections/{fail_conn}/sync", headers=admin, json={"entity": "students"})
        assert r.status_code == 200 and r.json()["ok"] is False
        failed = r.json()["sync"]
        assert failed["status"] == "failed" and "HTTP 500" in failed["error"] and failed["importId"] is None

        # Retry creates a new sync; when the endpoint recovers it succeeds.
        SyntheticErpHandler.fail_paths.discard("/students")
        retry = client.post(f"/api/erp/syncs/{failed['id']}/retry", headers=admin)
        assert retry.status_code == 200, retry.text
        assert retry.json()["ok"] is True and retry.json()["retriedFrom"] == failed["id"]
        assert retry.json()["sync"]["status"] == "success" and retry.json()["sync"]["id"] != failed["id"]

        # Redirects are never followed.
        redir_conn = _conn(client, admin, base, path="redirect")
        rr = client.post(f"/api/erp/connections/{redir_conn}/sync", headers=admin, json={"entity": "students"})
        assert rr.json()["ok"] is False and "redirect" in rr.json()["sync"]["error"].lower()

        # SSRF block: private target is refused by default.
        monkeypatch.setattr(erp_connector, "get_settings", lambda: SimpleNamespace(erp_allow_private_hosts=False))
        blocked = client.post(f"/api/erp/connections/{fail_conn}/sync", headers=admin, json={"entity": "students"})
        bs = blocked.json()["sync"]
        assert blocked.json()["ok"] is False and bs["status"] == "failed"
        assert "Blocked endpoint" in bs["error"] and "private/internal" in bs["error"]
        test_blocked = client.post(f"/api/erp/connections/{fail_conn}/test", headers=admin).json()
        assert test_blocked["ok"] is False and "blocked" in test_blocked["connection"]["lastTestResult"].lower()
        # No synthetic HTTP request was made while blocked.
        before = len(SyntheticErpHandler.requests)
        client.post(f"/api/erp/connections/{fail_conn}/sync", headers=admin, json={"entity": "students"})
        assert len(SyntheticErpHandler.requests) == before

        # Invalid mapping is rejected by the API before any sync starts.
        r = client.post(f"/api/erp/connections/{fail_conn}/sync", headers=admin,
                        json={"entity": "students", "mapping": {"not_a_field": "x"}})
        assert r.status_code == 422 and "not a valid" in r.json()["detail"]
        r = client.post(f"/api/erp/connections/{fail_conn}/sync", headers=admin,
                        json={"entity": "not_an_entity"})
        assert r.status_code == 422


def test_cancellation_during_sync_leaves_no_preview(client, admin, monkeypatch):
    monkeypatch.setattr(erp_connector, "get_settings", lambda: SimpleNamespace(erp_allow_private_hosts=True))
    with synthetic_erp() as base:
        conn_id = _conn(client, admin, base, path="cancelme")
        db = SessionLocal()
        try:
            log = ErpSyncLog(
                id="SYNC-CANCEL-TEST", connection_id=conn_id, entity="students", status="running", mode="full",
                params={}, created_by="Meera Iyer", started_at=now_iso(),
            )
            db.add(log)
            db.commit()
            SyntheticErpHandler.cancel_state = {"sync_id": log.id}
            actor = None
            result = run_erp_sync(db, log.id, actor)
            assert result["status"] == "cancelled"
            assert result["pagesFetched"] == 1 and result["importId"] is None
            assert "Cancelled" in (result["error"] or "")
            assert len(SyntheticErpHandler.requests) == 1, "no further pages are requested after cancellation"
            refreshed = db.get(ErpSyncLog, log.id)
            db.refresh(refreshed)
            assert refreshed.status == "cancelled" and refreshed.import_id is None
            db.expire_all()
            assert db.query(ErpRecord).filter(ErpRecord.connection_id == conn_id).count() == 0
        finally:
            db.close()

        # Cancel API works on a running log and refuses non-running logs.
        db = SessionLocal()
        try:
            running = ErpSyncLog(
                id="SYNC-RUNNING-TEST", connection_id=conn_id, entity="students", status="running", mode="full",
                params={}, created_by="Meera Iyer", started_at=now_iso(),
            )
            db.add(running)
            db.commit()
        finally:
            db.close()
        r = client.post("/api/erp/syncs/SYNC-RUNNING-TEST/cancel", headers=admin)
        assert r.status_code == 200 and r.json()["sync"]["status"] == "cancelled"
        assert client.post("/api/erp/syncs/SYNC-RUNNING-TEST/cancel", headers=admin).status_code == 409
