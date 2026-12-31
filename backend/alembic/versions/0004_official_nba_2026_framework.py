"""Insert the source-verified official NBA Diploma Engineering SAR (January 2026) framework.

Revision ID: 0004_official_nba_2026
Revises: 0003_email_feedback
Create Date: 2026-12-21
"""
from __future__ import annotations

from alembic import op
from sqlalchemy.orm import Session

revision = "0004_official_nba_2026"
down_revision = "0003_email_feedback"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    session = Session(bind=bind)
    try:
        from app.official_framework import ensure_official_framework
        ensure_official_framework(session)
        session.commit()
    finally:
        session.close()


def downgrade() -> None:
    bind = op.get_bind()
    session = Session(bind=bind)
    try:
        from app import models
        fw = session.get(models.FrameworkVersion, "fw-nba-2026")
        if fw is not None:
            session.delete(fw)
            session.commit()
    finally:
        session.close()
