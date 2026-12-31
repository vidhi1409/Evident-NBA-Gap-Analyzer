"""Add password recovery tokens, password change stamp and audit cycle label.

Revision ID: 0006_release_v1
Revises: 0005_nba2019_attain
Create Date: 2026-12-28
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0006_release_v1"
down_revision = "0005_nba2019_attain"
branch_labels = None
depends_on = None


def _inspector():
    return sa.inspect(op.get_bind())


def _table_exists(name: str) -> bool:
    return name in _inspector().get_table_names()


def _column_exists(table: str, column: str) -> bool:
    if not _table_exists(table):
        return False
    return column in {c["name"] for c in _inspector().get_columns(table)}


def upgrade() -> None:
    if _table_exists("users") and not _column_exists("users", "password_changed_at"):
        op.add_column("users", sa.Column("password_changed_at", sa.String(length=40), nullable=False, server_default=""))
    if _table_exists("audit_events") and not _column_exists("audit_events", "cycle_label"):
        op.add_column("audit_events", sa.Column("cycle_label", sa.String(length=60), nullable=False, server_default=""))
    if not _table_exists("password_reset_tokens"):
        op.create_table(
            "password_reset_tokens",
            sa.Column("id", sa.String(length=50), primary_key=True),
            sa.Column("user_id", sa.String(length=40), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("token_hash", sa.String(length=64), nullable=False),
            sa.Column("purpose", sa.String(length=20), nullable=False, server_default="recovery"),
            sa.Column("created_at", sa.String(length=40), nullable=False, server_default=""),
            sa.Column("expires_at", sa.String(length=40), nullable=False, server_default=""),
            sa.Column("used_at", sa.String(length=40), nullable=True),
            sa.Column("created_by", sa.String(length=120), nullable=False, server_default=""),
        )
        op.create_index("ix_password_reset_tokens_user_id", "password_reset_tokens", ["user_id"])
        op.create_index("ix_password_reset_tokens_token_hash", "password_reset_tokens", ["token_hash"])


def downgrade() -> None:
    if _table_exists("password_reset_tokens"):
        op.drop_table("password_reset_tokens")
    if _table_exists("audit_events") and _column_exists("audit_events", "cycle_label"):
        op.drop_column("audit_events", "cycle_label")
    if _table_exists("users") and _column_exists("users", "password_changed_at"):
        op.drop_column("users", "password_changed_at")
