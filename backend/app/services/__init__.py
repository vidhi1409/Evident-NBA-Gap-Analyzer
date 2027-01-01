"""Shared service helpers: audit trail, notifications and settings."""
from __future__ import annotations

import re
from datetime import datetime, timezone

from fastapi import Request
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..models import AuditEvent, Notification, Setting, User, now_iso


def get_setting(db: Session, key: str, default=None):
    row = db.get(Setting, key)
    return row.value if row is not None else default


def set_setting(db: Session, key: str, value) -> None:
    row = db.get(Setting, key)
    if row is None:
        db.add(Setting(key=key, value=value))
    else:
        row.value = value


def all_settings(db: Session) -> dict:
    return {s.key: s.value for s in db.query(Setting).all()}


def visible_notifications(db: Session, user: User):
    rows = db.query(Notification).filter((Notification.user_id == user.id) | Notification.user_id.is_(None))
    if user.role in ("hod", "faculty"):
        rows = rows.filter((Notification.department_id == user.department_id) | Notification.department_id.is_(None))
    return rows


def next_audit_id(db: Session) -> str:
    # Audit rows are written by API requests and background workers at the same time.
    # A plain max+1 collides under concurrency, so add a short random suffix.
    import uuid
    try:
        db.flush()  # make pending audit rows visible to the query (sessions do not autoflush)
    except Exception:
        pass
    ids = [r[0] for r in db.query(AuditEvent.id).all()]
    mx = 1042
    for i in ids:
        m = re.search(r"(\d+)", i or "")
        if m and i.startswith("A-"):
            mx = max(mx, int(m.group(1)))
    return f"A-{mx + 1}-{uuid.uuid4().hex[:4].upper()}"


def log_audit(
    db: Session,
    actor: User | None,
    action: str,
    record_type: str,
    record_label: str,
    details: str,
    department_id: str | None = None,
    commit: bool = False,
) -> AuditEvent:
    cycle_row = db.get(Setting, "selectedAcademicYear")
    cycle_label = str(cycle_row.value) if cycle_row is not None and cycle_row.value else ""
    event = AuditEvent(
        id=next_audit_id(db),
        at=now_iso(),
        user_id=actor.id if actor else "system",
        user_name=actor.name if actor else "Evident backend",
        role=actor.role if actor else "system",
        action=action,
        record_type=record_type,
        record_label=record_label[:260],
        department_id=department_id,
        cycle_label=cycle_label,
        details=details,
    )
    db.add(event)
    if commit:
        db.commit()
    return event


def notify(
    db: Session,
    title: str,
    body: str,
    type_: str = "system",
    route: str = "/",
    user_id: str | None = None,
    department_id: str | None = None,
    reminder_id: str | None = None,
) -> Notification:
    import uuid
    n = Notification(
        id=f"n-{uuid.uuid4().hex[:10]}",
        title=title[:260],
        body=body,
        type=type_,
        created_at=now_iso(),
        read_at=None,
        route=route,
        user_id=user_id,
        department_id=department_id,
        reminder_id=reminder_id,
    )
    db.add(n)
    return n


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


# Simple in-memory login throttle (per process). Good enough for a single API instance.
_login_attempts: dict[str, list[float]] = {}


def login_throttled(key: str, limit: int = 8, window_seconds: int = 300) -> bool:
    now = datetime.now(timezone.utc).timestamp()
    attempts = [t for t in _login_attempts.get(key, []) if now - t < window_seconds]
    _login_attempts[key] = attempts
    return len(attempts) >= limit


def login_failed(key: str) -> None:
    _login_attempts.setdefault(key, []).append(datetime.now(timezone.utc).timestamp())


def login_succeeded(key: str) -> None:
    _login_attempts.pop(key, None)
