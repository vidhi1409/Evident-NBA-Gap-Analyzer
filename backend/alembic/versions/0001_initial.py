"""Initial Evident schema.

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-18
"""
from __future__ import annotations

from alembic import op

from app.database import Base
from app import models  # noqa: F401

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create all tables for the initial Evident schema (non-destructive: existing tables are kept)."""
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind, checkfirst=True)


def downgrade() -> None:
    # Intentionally does not drop institutional data automatically. Use a verified backup to roll back.
    pass
