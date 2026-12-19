"""Phase 3: email delivery state on reminders and governed feedback review for retraining.

Non-destructive: adds nullable/defaulted columns only.
"""
from alembic import op
import sqlalchemy as sa

revision = "0003_email_feedback"
down_revision = "0002_phase2"
branch_labels = None
depends_on = None


def _columns(table: str) -> set[str]:
    insp = sa.inspect(op.get_bind())
    return {c["name"] for c in insp.get_columns(table)}


def _add(table: str, column: sa.Column) -> None:
    if column.name not in _columns(table):
        op.add_column(table, column)


def upgrade() -> None:
    _add("reminders", sa.Column("email_status", sa.String(20), nullable=False, server_default="not_sent"))
    _add("reminders", sa.Column("email_error", sa.Text(), nullable=True))
    _add("reminders", sa.Column("email_attempts", sa.Integer(), nullable=False, server_default="0"))
    _add("reminders", sa.Column("email_recipients", sa.Text(), nullable=True))
    _add("reminders", sa.Column("email_last_attempt_at", sa.String(40), nullable=True))
    _add("classification_feedback", sa.Column("review_status", sa.String(20), nullable=False, server_default="pending"))
    _add("classification_feedback", sa.Column("reviewed_by", sa.String(120), nullable=False, server_default=""))
    _add("classification_feedback", sa.Column("reviewed_at", sa.String(40), nullable=True))


def downgrade() -> None:
    for table, cols in (
        ("classification_feedback", ["review_status", "reviewed_by", "reviewed_at"]),
        ("reminders", ["email_status", "email_error", "email_attempts", "email_recipients", "email_last_attempt_at"]),
    ):
        existing = _columns(table)
        for c in cols:
            if c in existing:
                op.drop_column(table, c)
