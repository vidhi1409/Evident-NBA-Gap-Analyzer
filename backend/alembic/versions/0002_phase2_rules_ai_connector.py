"""Phase 2: typed scoring rules, inputs, qualitative reviews, AI feedback, OCR history and ERP sync logs.

Non-destructive: adds tables and nullable/defaulted columns only.
"""
from alembic import op
import sqlalchemy as sa

revision = "0002_phase2"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def _columns(table: str) -> set[str]:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    return {c["name"] for c in insp.get_columns(table)}


def _add(table: str, column: sa.Column) -> None:
    if column.name not in _columns(table):
        op.add_column(table, column)


def _table_exists(name: str) -> bool:
    bind = op.get_bind()
    return sa.inspect(bind).has_table(name)


def upgrade() -> None:
    _add("framework_versions", sa.Column("validation_status", sa.String(40), nullable=False, server_default="demo_provisional"))
    _add("framework_versions", sa.Column("programme_scope", sa.JSON(), nullable=True))
    _add("framework_criteria", sa.Column("rules", sa.JSON(), nullable=True))
    _add("documents", sa.Column("sub_code", sa.String(20), nullable=False, server_default=""))
    _add("documents", sa.Column("ocr_meta", sa.JSON(), nullable=True))
    _add("documents", sa.Column("processing_history", sa.JSON(), nullable=True))
    _add("reminders", sa.Column("sub_code", sa.String(20), nullable=True))
    _add("reminders", sa.Column("evidence_type", sa.String(160), nullable=True))
    _add("reminders", sa.Column("email_sent_at", sa.String(40), nullable=True))
    _add("score_calculations", sa.Column("programme_id", sa.String(60), nullable=False, server_default="all"))
    _add("score_calculations", sa.Column("basis", sa.String(40), nullable=False, server_default="provisional_working"))
    _add("score_calculations", sa.Column("framework_validation_status", sa.String(40), nullable=False, server_default="demo_provisional"))

    if not _table_exists("score_inputs"):
        op.create_table(
            "score_inputs",
            sa.Column("id", sa.String(50), primary_key=True),
            sa.Column("framework_id", sa.String(50), nullable=False),
            sa.Column("cycle_id", sa.String(60), nullable=False, server_default=""),
            sa.Column("programme_id", sa.String(60), nullable=False, server_default="ALL"),
            sa.Column("key", sa.String(80), nullable=False),
            sa.Column("value", sa.Float(), nullable=False, server_default="0"),
            sa.Column("unit", sa.String(30), nullable=False, server_default=""),
            sa.Column("source", sa.String(200), nullable=False, server_default=""),
            sa.Column("note", sa.Text(), nullable=False, server_default=""),
            sa.Column("updated_by", sa.String(120), nullable=False, server_default=""),
            sa.Column("updated_at", sa.String(40), nullable=False, server_default=""),
            sa.UniqueConstraint("framework_id", "cycle_id", "programme_id", "key", name="uq_score_input_key"),
        )
        op.create_index("ix_score_inputs_framework_id", "score_inputs", ["framework_id"])

    if not _table_exists("qualitative_assessments"):
        op.create_table(
            "qualitative_assessments",
            sa.Column("id", sa.String(50), primary_key=True),
            sa.Column("framework_id", sa.String(50), nullable=False),
            sa.Column("cycle_id", sa.String(60), nullable=False, server_default=""),
            sa.Column("programme_id", sa.String(60), nullable=False, server_default="ALL"),
            sa.Column("criterion_id", sa.String(12), nullable=False),
            sa.Column("sub_code", sa.String(20), nullable=False, server_default=""),
            sa.Column("reviewer_id", sa.String(40), nullable=False, server_default=""),
            sa.Column("reviewer_name", sa.String(120), nullable=False, server_default=""),
            sa.Column("reviewer_role", sa.String(20), nullable=False, server_default=""),
            sa.Column("score", sa.Float(), nullable=False, server_default="0"),
            sa.Column("max_score", sa.Float(), nullable=False, server_default="100"),
            sa.Column("rationale", sa.Text(), nullable=False, server_default=""),
            sa.Column("created_at", sa.String(40), nullable=False, server_default=""),
        )
        op.create_index("ix_qualitative_assessments_framework_id", "qualitative_assessments", ["framework_id"])

    if not _table_exists("classification_feedback"):
        op.create_table(
            "classification_feedback",
            sa.Column("id", sa.String(50), primary_key=True),
            sa.Column("document_id", sa.String(60), nullable=False),
            sa.Column("predicted_criterion", sa.String(12), nullable=False, server_default=""),
            sa.Column("predicted_sub", sa.String(240), nullable=False, server_default=""),
            sa.Column("predicted_category", sa.String(80), nullable=False, server_default=""),
            sa.Column("corrected_criterion", sa.String(12), nullable=False, server_default=""),
            sa.Column("corrected_sub", sa.String(240), nullable=False, server_default=""),
            sa.Column("corrected_category", sa.String(80), nullable=False, server_default=""),
            sa.Column("reviewer_id", sa.String(40), nullable=False, server_default=""),
            sa.Column("reviewer_name", sa.String(120), nullable=False, server_default=""),
            sa.Column("note", sa.Text(), nullable=False, server_default=""),
            sa.Column("created_at", sa.String(40), nullable=False, server_default=""),
        )
        op.create_index("ix_classification_feedback_document_id", "classification_feedback", ["document_id"])

    if not _table_exists("erp_sync_logs"):
        op.create_table(
            "erp_sync_logs",
            sa.Column("id", sa.String(50), primary_key=True),
            sa.Column("connection_id", sa.String(50), nullable=True),
            sa.Column("entity", sa.String(40), nullable=False, server_default="students"),
            sa.Column("status", sa.String(20), nullable=False, server_default="running"),
            sa.Column("mode", sa.String(20), nullable=False, server_default="full"),
            sa.Column("pages_fetched", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("records_fetched", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("import_id", sa.String(50), nullable=True),
            sa.Column("watermark", sa.String(80), nullable=True),
            sa.Column("error", sa.Text(), nullable=True),
            sa.Column("params", sa.JSON(), nullable=True),
            sa.Column("created_by", sa.String(120), nullable=False, server_default=""),
            sa.Column("started_at", sa.String(40), nullable=False, server_default=""),
            sa.Column("finished_at", sa.String(40), nullable=True),
        )
        op.create_index("ix_erp_sync_logs_connection_id", "erp_sync_logs", ["connection_id"])


def downgrade() -> None:
    for t in ("erp_sync_logs", "classification_feedback", "qualitative_assessments", "score_inputs"):
        if _table_exists(t):
            op.drop_table(t)
    for table, cols in (
        ("score_calculations", ["programme_id", "basis", "framework_validation_status"]),
        ("reminders", ["sub_code", "evidence_type", "email_sent_at"]),
        ("documents", ["sub_code", "ocr_meta", "processing_history"]),
        ("framework_criteria", ["rules"]),
        ("framework_versions", ["validation_status", "programme_scope"]),
    ):
        existing = _columns(table)
        for c in cols:
            if c in existing:
                op.drop_column(table, c)
