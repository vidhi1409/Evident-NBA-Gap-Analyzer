"""Add framework eligibility rules, official NBA 2019 framework and attainment tables.

Revision ID: 0005_nba2019_attain
Revises: 0004_official_nba_2026
Create Date: 2026-12-27
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.orm import Session

revision = "0005_nba2019_attain"
down_revision = "0004_official_nba_2026"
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
    bind = op.get_bind()
    if not _column_exists("framework_versions", "eligibility_rules"):
        op.add_column("framework_versions", sa.Column("eligibility_rules", sa.JSON(), nullable=True))

    if _table_exists("snapshots"):
        snapshot_columns = [
            ("snapshot_type", sa.Column("snapshot_type", sa.String(length=30), nullable=False, server_default="manual")),
            ("institution_id", sa.Column("institution_id", sa.String(length=40), nullable=False, server_default="INST")),
            ("programme_id", sa.Column("programme_id", sa.String(length=60), nullable=False, server_default="all")),
            ("department_id", sa.Column("department_id", sa.String(length=40), nullable=True)),
            ("framework_id", sa.Column("framework_id", sa.String(length=60), nullable=False, server_default="")),
            ("cycle_label", sa.Column("cycle_label", sa.String(length=30), nullable=False, server_default="2025-26")),
            ("created_by", sa.Column("created_by", sa.String(length=120), nullable=False, server_default="")),
            ("created_at", sa.Column("created_at", sa.String(length=40), nullable=False, server_default="")),
            ("payload", sa.Column("payload", sa.JSON(), nullable=True)),
        ]
        for col_name, col in snapshot_columns:
            if not _column_exists("snapshots", col_name):
                op.add_column("snapshots", col)

    if not _table_exists("attainment_datasets"):
        op.create_table(
            "attainment_datasets",
            sa.Column("id", sa.String(length=50), primary_key=True),
            sa.Column("department_id", sa.String(length=40), nullable=False),
            sa.Column("programme_id", sa.String(length=60), nullable=False, server_default=""),
            sa.Column("course_code", sa.String(length=40), nullable=False, server_default=""),
            sa.Column("course_name", sa.String(length=200), nullable=False, server_default=""),
            sa.Column("semester", sa.String(length=40), nullable=False, server_default=""),
            sa.Column("academic_year", sa.String(length=20), nullable=False, server_default="2025-26"),
            sa.Column("framework_id", sa.String(length=50), nullable=False, server_default=""),
            sa.Column("method_name", sa.String(length=160), nullable=False, server_default=""),
            sa.Column("internal_weight", sa.Float(), nullable=False, server_default="0.3"),
            sa.Column("end_sem_weight", sa.Float(), nullable=False, server_default="0.7"),
            sa.Column("indirect_weight", sa.Float(), nullable=False, server_default="0"),
            sa.Column("target", sa.Float(), nullable=False, server_default="65"),
            sa.Column("rounding", sa.String(length=30), nullable=False, server_default="nearest_integer"),
            sa.Column("source_file_name", sa.String(length=255), nullable=False, server_default=""),
            sa.Column("source_file_path", sa.String(length=500), nullable=True),
            sa.Column("evidence_doc_id", sa.String(length=60), nullable=True),
            sa.Column("status", sa.String(length=30), nullable=False, server_default="needs_review"),
            sa.Column("validation_summary", sa.JSON(), nullable=True),
            sa.Column("notes", sa.Text(), nullable=False, server_default=""),
            sa.Column("uploaded_by", sa.String(length=120), nullable=False, server_default=""),
            sa.Column("updated_by", sa.String(length=120), nullable=False, server_default=""),
            sa.Column("created_at", sa.String(length=40), nullable=False),
            sa.Column("updated_at", sa.String(length=40), nullable=False),
        )
        op.create_index("ix_attainment_datasets_department_id", "attainment_datasets", ["department_id"])
        op.create_index("ix_attainment_datasets_academic_year", "attainment_datasets", ["academic_year"])
        op.create_index("ix_attainment_datasets_status", "attainment_datasets", ["status"])

    if not _table_exists("attainment_records"):
        op.create_table(
            "attainment_records",
            sa.Column("id", sa.String(length=50), primary_key=True),
            sa.Column("dataset_id", sa.String(length=50), sa.ForeignKey("attainment_datasets.id", ondelete="CASCADE"), nullable=False),
            sa.Column("code", sa.String(length=30), nullable=False),
            sa.Column("kind", sa.String(length=10), nullable=False, server_default="CO"),
            sa.Column("name", sa.String(length=300), nullable=False, server_default=""),
            sa.Column("target", sa.Float(), nullable=True),
            sa.Column("internal_score", sa.Float(), nullable=True),
            sa.Column("end_sem_score", sa.Float(), nullable=True),
            sa.Column("indirect_score", sa.Float(), nullable=True),
            sa.Column("reported_score", sa.Float(), nullable=True),
            sa.Column("calculated_score", sa.Float(), nullable=True),
            sa.Column("source_ref", sa.String(length=200), nullable=False, server_default=""),
            sa.Column("note", sa.Text(), nullable=False, server_default=""),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        )
        op.create_index("ix_attainment_records_dataset_id", "attainment_records", ["dataset_id"])

    if not _table_exists("attainment_mappings"):
        op.create_table(
            "attainment_mappings",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("dataset_id", sa.String(length=50), sa.ForeignKey("attainment_datasets.id", ondelete="CASCADE"), nullable=False),
            sa.Column("co_code", sa.String(length=30), nullable=False),
            sa.Column("outcome_code", sa.String(length=30), nullable=False),
            sa.Column("outcome_kind", sa.String(length=10), nullable=False, server_default="PO"),
            sa.Column("strength", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("source_ref", sa.String(length=120), nullable=False, server_default=""),
            sa.UniqueConstraint("dataset_id", "co_code", "outcome_code", name="uq_attainment_mapping"),
        )
        op.create_index("ix_attainment_mappings_dataset_id", "attainment_mappings", ["dataset_id"])

    if not _table_exists("attainment_findings"):
        op.create_table(
            "attainment_findings",
            sa.Column("id", sa.String(length=50), primary_key=True),
            sa.Column("dataset_id", sa.String(length=50), sa.ForeignKey("attainment_datasets.id", ondelete="CASCADE"), nullable=False),
            sa.Column("outcome_code", sa.String(length=30), nullable=False, server_default=""),
            sa.Column("category", sa.String(length=50), nullable=False, server_default=""),
            sa.Column("severity", sa.String(length=20), nullable=False, server_default="medium"),
            sa.Column("message", sa.Text(), nullable=False, server_default=""),
            sa.Column("recommendation", sa.Text(), nullable=False, server_default=""),
            sa.Column("field", sa.String(length=80), nullable=False, server_default=""),
            sa.Column("created_at", sa.String(length=40), nullable=False),
        )
        op.create_index("ix_attainment_findings_dataset_id", "attainment_findings", ["dataset_id"])

    session = Session(bind=bind)
    try:
        from app.official_framework_2019 import ensure_official_framework_2019
        ensure_official_framework_2019(session)
        session.commit()
    finally:
        session.close()


def downgrade() -> None:
    bind = op.get_bind()
    for table in ("attainment_findings", "attainment_mappings", "attainment_records", "attainment_datasets"):
        if _table_exists(table):
            op.drop_table(table)
    session = Session(bind=bind)
    try:
        from app import models
        fw = session.get(models.FrameworkVersion, "fw-nba-2019")
        if fw is not None:
            session.delete(fw)
            session.commit()
    finally:
        session.close()
    if _column_exists("framework_versions", "eligibility_rules"):
        try:
            op.drop_column("framework_versions", "eligibility_rules")
        except Exception:
            pass
