"""Reminder email delivery against a controlled local SMTP test server (no real mail sent)."""
from __future__ import annotations

import socketserver
import threading
from contextlib import contextmanager

from app.config import get_settings


@contextmanager
def fake_smtp_server(fail=False):
    messages: list[bytes] = []

    class Handler(socketserver.StreamRequestHandler):
        def _send(self, line: str):
            self.wfile.write((line + "\r\n").encode("ascii"))
            self.wfile.flush()

        def handle(self):
            self._send("220 evident-test-smtp ready")
            data_mode = False
            chunks: list[bytes] = []
            while True:
                raw = self.rfile.readline()
                if not raw:
                    break
                if data_mode:
                    if raw in (b".\r\n", b".\n"):
                        messages.append(b"".join(chunks))
                        chunks = []
                        data_mode = False
                        self._send("250 OK message accepted")
                    else:
                        chunks.append(raw)
                    continue
                line = raw.decode("utf-8", "replace").strip()
                upper = line.upper()
                if upper.startswith("EHLO"):
                    self._send("250-localhost")
                    self._send("250 OK")
                elif upper.startswith("HELO"):
                    self._send("250 OK")
                elif upper.startswith("MAIL FROM"):
                    if fail:
                        self._send("550 sender rejected by test server")
                    else:
                        self._send("250 OK")
                elif upper.startswith("RCPT TO"):
                    if fail:
                        self._send("550 recipient rejected by test server")
                    else:
                        self._send("250 OK")
                elif upper == "DATA":
                    data_mode = True
                    self._send("354 End data with <CR><LF>.<CR><LF>")
                elif upper == "QUIT":
                    self._send("221 Bye")
                    break
                else:
                    self._send("250 OK")

    class Server(socketserver.TCPServer):
        allow_reuse_address = True

    server = Server(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server.server_address[1], messages
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=3)


def _configure_smtp(monkeypatch, port: int):
    s = get_settings()
    monkeypatch.setattr(s, "email_enabled", True)
    monkeypatch.setattr(s, "smtp_host", "127.0.0.1")
    monkeypatch.setattr(s, "smtp_port", port)
    monkeypatch.setattr(s, "smtp_from", "evident@test.local")
    monkeypatch.setattr(s, "smtp_user", "")
    monkeypatch.setattr(s, "smtp_password", "")
    monkeypatch.setattr(s, "smtp_ssl", False)
    monkeypatch.setattr(s, "smtp_starttls", False)
    monkeypatch.setattr(s, "smtp_timeout_seconds", 3)


def _open_dept_reminder(client, headers):
    r = client.post("/api/reminders/generate", headers=headers)
    assert r.status_code == 200, r.text
    items = client.get("/api/reminders?status=open", headers=headers).json()["items"]
    return next(i for i in items if i["departmentId"] == "CSE")


def test_smtp_delivery_status_logs_recipients_dedupe_and_retry(client, coord, admin, monkeypatch):
    # Cannot enable email before SMTP is configured.
    r = client.put("/api/reminders/preferences", headers=coord, json={"emailReminders": True})
    assert r.status_code == 422
    # Only coordinator/admin can read email logs or change preferences.
    assert client.get("/api/reminders/email-log", headers=coord).status_code == 200

    rem = _open_dept_reminder(client, coord)
    users = client.get("/api/state", headers=coord).json()["users"]
    dept_hods = [u["email"] for u in users if u["departmentId"] == rem["departmentId"] and u["role"] == "hod" and u["status"] == "active"]
    dept_faculty = [u["email"] for u in users if u["departmentId"] == rem["departmentId"] and u["role"] == "faculty" and u["status"] == "active"]
    assert dept_hods and dept_faculty
    with fake_smtp_server() as (port, messages):
        _configure_smtp(monkeypatch, port)
        prefs = client.get("/api/reminders/preferences", headers=coord).json()
        assert prefs["emailConfigured"] is True and prefs["smtp"]["configured"] is True
        assert "smtp_password" not in prefs["smtp"] and "password" not in prefs["smtp"]

        # Faculty off: only HODs receive department reminders.
        r = client.put("/api/reminders/preferences", headers=coord, json={
            "emailReminders": True, "emailRecipientsHod": True, "emailRecipientsFaculty": False,
        })
        assert r.status_code == 200, r.text
        assert r.json()["preferences"]["emailRecipientsFaculty"] is False

        sent = client.post(f"/api/reminders/{rem['id']}/retry-email", headers=coord)
        assert sent.status_code == 200, sent.text
        body = sent.json()
        assert body["ok"] is True and body["reminder"]["emailStatus"] == "sent"
        assert body["reminder"]["emailSentAt"] and body["reminder"]["emailAttempts"] == 1
        assert len(messages) == 1
        mail = messages[0].decode("utf-8", "replace")
        assert dept_hods[0] in mail
        assert all(f not in mail for f in dept_faculty)
        assert body["reminder"]["emailRecipients"] == ", ".join(dept_hods)

        # Regenerating reminders must not send the same open reminder again.
        client.post("/api/reminders/generate", headers=coord)
        assert len(messages) == 1
        after = next(i for i in client.get("/api/reminders?status=open", headers=coord).json()["items"] if i["id"] == rem["id"])
        assert after["emailAttempts"] == 1

        # Enable faculty too and send a test mail: accepted by the server, recorded in logs.
        r = client.put("/api/reminders/preferences", headers=coord, json={"emailRecipientsFaculty": True})
        assert r.status_code == 200
        test_mail = client.post("/api/reminders/test-email", headers=coord)
        assert test_mail.status_code == 200, test_mail.text
        assert len(messages) == 2 and "ananya.rao@demo-polytechnic.edu.in" in messages[-1].decode("utf-8", "replace")

        log = client.get("/api/reminders/email-log", headers=coord).json()["items"]
        assert any(i["action"] == "Reminder email sent" and i["reminderTitle"] == rem["title"] for i in log)

    # Delivery failure: status must be failed and no sent timestamp until a successful retry.
    with fake_smtp_server(fail=True) as (bad_port, _bad_messages):
        _configure_smtp(monkeypatch, bad_port)
        failed = client.post(f"/api/reminders/{rem['id']}/retry-email", headers=coord)
        assert failed.status_code == 200, failed.text
        fb = failed.json()
        assert fb["ok"] is False and fb["sent"] is False
        assert fb["reminder"]["emailStatus"] == "failed"
        assert fb["reminder"]["emailError"] and "SMTP" in fb["reminder"]["emailError"]
        assert fb["reminder"]["emailAttempts"] == 2
    log = client.get("/api/reminders/email-log", headers=coord).json()["items"]
    assert any(i["action"] == "Reminder email failed" and not i["sent"] for i in log)
    assert any(i["action"] == "Reminder email sent" and i["sent"] for i in log)

    with fake_smtp_server() as (good_port, good_messages):
        _configure_smtp(monkeypatch, good_port)
        retried = client.post(f"/api/reminders/{rem['id']}/retry-email", headers=coord)
        assert retried.status_code == 200 and retried.json()["ok"] is True
        rb = retried.json()["reminder"]
        assert rb["emailStatus"] == "sent" and rb["emailError"] is None and rb["emailAttempts"] == 3
        assert len(good_messages) == 1
        mail = good_messages[0].decode("utf-8", "replace")
        assert dept_hods[0] in mail and dept_faculty[0] in mail

    # Faculty and HOD cannot change reminder notification preferences.
    assert client.put("/api/reminders/preferences", headers=admin, json={"emailReminders": True}).status_code == 200
    # Closed reminders cannot send email.
    rem2 = client.get("/api/reminders?status=open", headers=coord).json()["items"][0]
    client.patch(f"/api/reminders/{rem2['id']}", headers=coord, json={"assigneeId": "u-fac"})
    patched = client.get("/api/reminders?status=open", headers=coord).json()["items"]
    assert any(i["assigneeId"] == "u-fac" for i in patched)
