"""Relational database models for Evident."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Float, ForeignKey, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="microseconds")


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:10]}"


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(160), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20), index=True)
    title: Mapped[str] = mapped_column(String(120), default="")
    department_id: Mapped[str | None] = mapped_column(String(40), ForeignKey("departments.id", ondelete="SET NULL"), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(20), default="active")
    last_active: Mapped[str] = mapped_column(String(40), default="")
    initials: Mapped[str] = mapped_column(String(6), default="")
    accent: Mapped[str] = mapped_column(String(20), default="#556B2F")
    language: Mapped[str] = mapped_column(String(8), default="en")
    password_changed_at: Mapped[str] = mapped_column(String(40), default="")


class PasswordResetToken(Base):
    """One-time, hashed, time-limited account recovery token."""
    __tablename__ = "password_reset_tokens"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(40), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), index=True)
    purpose: Mapped[str] = mapped_column(String(20), default="recovery")  # email | recovery
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    expires_at: Mapped[str] = mapped_column(String(40))
    used_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
    created_by: Mapped[str] = mapped_column(String(120), default="")


class Department(Base):
    __tablename__ = "departments"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    short_name: Mapped[str] = mapped_column(String(80))
    hod: Mapped[str] = mapped_column(String(120), default="")
    program_name: Mapped[str] = mapped_column(String(200), default="")
    intake: Mapped[int] = mapped_column(Integer, default=60)
    established: Mapped[int] = mapped_column(Integer, default=2026)
    accent: Mapped[str] = mapped_column(String(20), default="#556B2F")


class Program(Base):
    __tablename__ = "programs"
    id: Mapped[str] = mapped_column(String(60), primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    department_id: Mapped[str] = mapped_column(String(40), index=True)
    level: Mapped[str] = mapped_column(String(40), default="Diploma")


class FrameworkVersion(Base):
    __tablename__ = "framework_versions"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    label: Mapped[str] = mapped_column(String(200))
    sar_version: Mapped[str] = mapped_column(String(200), default="")
    effective_cycle: Mapped[str] = mapped_column(String(60), default="")
    effective_date: Mapped[str | None] = mapped_column(String(20), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="draft", index=True)  # draft | published | archived
    source_reference: Mapped[str] = mapped_column(String(300), default="")
    publication_info: Mapped[str] = mapped_column(Text, default="")
    document_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    document_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    total_marks: Mapped[float] = mapped_column(Float, default=0)
    is_demo_configuration: Mapped[bool] = mapped_column(Boolean, default=True)
    validation_status: Mapped[str] = mapped_column(String(40), default="demo_provisional")
    programme_scope: Mapped[list] = mapped_column(JSON, default=list)
    eligibility_rules: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    created_by: Mapped[str] = mapped_column(String(120), default="")
    approved_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    approved_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
    criteria: Mapped[list["FrameworkCriterion"]] = relationship(
        back_populates="framework", cascade="all, delete-orphan", order_by="FrameworkCriterion.sort_order"
    )


class FrameworkCriterion(Base):
    __tablename__ = "framework_criteria"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    framework_id: Mapped[str] = mapped_column(String(50), ForeignKey("framework_versions.id", ondelete="CASCADE"), index=True)
    code: Mapped[str] = mapped_column(String(12))
    name: Mapped[str] = mapped_column(String(240))
    short_name: Mapped[str] = mapped_column(String(120), default="")
    max_marks: Mapped[float] = mapped_column(Float, default=0)
    kind: Mapped[str] = mapped_column(String(20), default="program")
    description: Mapped[str] = mapped_column(Text, default="")
    reference: Mapped[str] = mapped_column(String(200), default="")
    subcriteria: Mapped[list] = mapped_column(JSON, default=list)  # [{code,label,hint,requiredEvidence}]
    checklist: Mapped[list] = mapped_column(JSON, default=list)  # [{id,label,hint}]
    rules: Mapped[list] = mapped_column(JSON, default=list)  # typed scoring rules; never executable code
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    framework: Mapped[FrameworkVersion] = relationship(back_populates="criteria")


class AccreditationCycle(Base):
    __tablename__ = "accreditation_cycles"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    label: Mapped[str] = mapped_column(String(60))
    framework_id: Mapped[str | None] = mapped_column(String(50), ForeignKey("framework_versions.id", ondelete="SET NULL"), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="active")
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)


class Document(Base):
    __tablename__ = "documents"
    id: Mapped[str] = mapped_column(String(60), primary_key=True)
    title: Mapped[str] = mapped_column(String(240))
    file_name: Mapped[str] = mapped_column(String(255), index=True)
    storage_key: Mapped[str | None] = mapped_column(String(500), nullable=True)
    sha256: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    mime: Mapped[str | None] = mapped_column(String(120), nullable=True)
    file_type: Mapped[str] = mapped_column(String(20), default="pdf")
    size_kb: Mapped[int] = mapped_column(Integer, default=0)
    department_id: Mapped[str] = mapped_column(String(40), index=True)
    criterion_id: Mapped[str] = mapped_column(String(12), index=True, default="C1")
    sub_code: Mapped[str] = mapped_column(String(20), default="")
    sub_item: Mapped[str] = mapped_column(String(240), default="")
    academic_year: Mapped[str] = mapped_column(String(20), default="2025-26", index=True)
    semester: Mapped[str] = mapped_column(String(40), default="")
    category: Mapped[str] = mapped_column(String(80), default="Other")
    evidence_date: Mapped[str] = mapped_column(String(20), default="")
    expiry_date: Mapped[str | None] = mapped_column(String(20), nullable=True)
    uploaded_at: Mapped[str] = mapped_column(String(40), default=now_iso, index=True)
    uploaded_by: Mapped[str] = mapped_column(String(120), default="")
    uploaded_by_id: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(20), default="processing", index=True)
    processing_status: Mapped[str] = mapped_column(String(30), default="uploading")
    processing_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    confidence: Mapped[float] = mapped_column(Float, default=0)
    confidence_kind: Mapped[str] = mapped_column(String(40), default="rule_match_score")
    version: Mapped[int] = mapped_column(Integer, default=1)
    reviewer: Mapped[str | None] = mapped_column(String(120), nullable=True)
    description: Mapped[str] = mapped_column(Text, default="")
    excerpt: Mapped[str] = mapped_column(Text, default="")
    pages: Mapped[int] = mapped_column(Integer, default=1)
    flagged: Mapped[str | None] = mapped_column(String(30), nullable=True)
    supports_gap_id: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    review_flag: Mapped[str | None] = mapped_column(String(30), nullable=True)
    upload_source: Mapped[str] = mapped_column(String(20), default="web")
    extraction_note: Mapped[str] = mapped_column(Text, default="")
    quality_status: Mapped[str] = mapped_column(String(30), default="pending", index=True)  # passed | needs_attention | failed | pending
    quality_issues: Mapped[list] = mapped_column(JSON, default=list)
    extracted_text: Mapped[str] = mapped_column(Text, default="")
    extracted_meta: Mapped[dict] = mapped_column(JSON, default=dict)
    ocr_meta: Mapped[dict] = mapped_column(JSON, default=dict)
    processing_history: Mapped[list] = mapped_column(JSON, default=list)
    classification: Mapped[dict] = mapped_column(JSON, default=dict)
    replaces_doc_id: Mapped[str | None] = mapped_column(String(60), nullable=True)
    is_demo_seed: Mapped[bool] = mapped_column(Boolean, default=False)
    deleted_at: Mapped[str | None] = mapped_column(String(40), nullable=True)


class DocumentVersion(Base):
    __tablename__ = "document_versions"
    id: Mapped[str] = mapped_column(String(60), primary_key=True)
    document_id: Mapped[str] = mapped_column(String(60), ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    file_name: Mapped[str] = mapped_column(String(255))
    storage_key: Mapped[str | None] = mapped_column(String(500), nullable=True)
    sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    size_kb: Mapped[int] = mapped_column(Integer, default=0)
    note: Mapped[str] = mapped_column(Text, default="")
    replaced_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    replaced_by: Mapped[str] = mapped_column(String(120), default="")
    replaced_by_id: Mapped[str | None] = mapped_column(String(40), nullable=True)


class Gap(Base):
    __tablename__ = "gaps"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    criterion_id: Mapped[str] = mapped_column(String(12), index=True)
    department_id: Mapped[str] = mapped_column(String(40), index=True)
    title: Mapped[str] = mapped_column(String(260))
    requirement: Mapped[str] = mapped_column(Text, default="")
    current_condition: Mapped[str] = mapped_column(Text, default="")
    why_matters: Mapped[str] = mapped_column(Text, default="")
    recommended_action: Mapped[str] = mapped_column(Text, default="")
    priority: Mapped[str] = mapped_column(String(20), default="medium")
    marks_potential: Mapped[float] = mapped_column(Float, default=0)
    coverage_delta: Mapped[float] = mapped_column(Float, default=0)
    owner: Mapped[str] = mapped_column(String(120), default="")
    due_date: Mapped[str] = mapped_column(String(20), default="")
    status: Mapped[str] = mapped_column(String(20), default="open", index=True)
    category: Mapped[str] = mapped_column(String(30), default="missing")
    assigned_to: Mapped[str | None] = mapped_column(String(120), nullable=True)
    linked_replacement_doc_id: Mapped[str | None] = mapped_column(String(60), nullable=True)
    evidence_doc_ids: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    resolved_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
    applied_to_score: Mapped[bool] = mapped_column(Boolean, default=False)
    resolution_history: Mapped[list] = mapped_column(JSON, default=list)


class CoverageCell(Base):
    __tablename__ = "coverage_cells"
    __table_args__ = (UniqueConstraint("department_id", "criterion_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    department_id: Mapped[str] = mapped_column(String(40), index=True)
    criterion_id: Mapped[str] = mapped_column(String(12), index=True)
    value: Mapped[float] = mapped_column(Float, default=0)


class SharedCoverage(Base):
    __tablename__ = "shared_coverage"
    criterion_id: Mapped[str] = mapped_column(String(12), primary_key=True)
    value: Mapped[float] = mapped_column(Float, default=0)


class BaseMark(Base):
    __tablename__ = "base_marks"
    criterion_id: Mapped[str] = mapped_column(String(12), primary_key=True)
    value: Mapped[float] = mapped_column(Float, default=0)


class Snapshot(Base):
    __tablename__ = "snapshots"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    label: Mapped[str] = mapped_column(String(200))
    short_label: Mapped[str] = mapped_column(String(60))
    date: Mapped[str] = mapped_column(String(20))
    readiness: Mapped[float] = mapped_column(Float, default=0)
    marks: Mapped[float] = mapped_column(Float, default=0)
    evidence_count: Mapped[int] = mapped_column(Integer, default=0)
    gaps_open: Mapped[int] = mapped_column(Integer, default=0)
    gaps_resolved: Mapped[int] = mapped_column(Integer, default=0)
    note: Mapped[str] = mapped_column(Text, default="")
    state: Mapped[str] = mapped_column(String(20), default="complete")
    # Rolling progress association fields (added 2026-12-27).
    snake_type: Mapped[str] = mapped_column("snapshot_type", String(30), default="manual")
    institution_id: Mapped[str] = mapped_column(String(40), default="INST")
    programme_id: Mapped[str] = mapped_column(String(60), default="all")
    department_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    framework_id: Mapped[str] = mapped_column(String(60), default="")
    cycle_label: Mapped[str] = mapped_column(String(30), default="2025-26")
    created_by: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)


class Milestone(Base):
    __tablename__ = "milestones"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    label: Mapped[str] = mapped_column(String(200))
    short: Mapped[str] = mapped_column(String(60))
    date: Mapped[str] = mapped_column(String(20))
    state: Mapped[str] = mapped_column(String(20), default="upcoming")
    checkpoint: Mapped[str] = mapped_column(String(80), default="")
    description: Mapped[str] = mapped_column(Text, default="")


class Notification(Base):
    __tablename__ = "notifications"
    id: Mapped[str] = mapped_column(String(60), primary_key=True)
    title: Mapped[str] = mapped_column(String(260))
    body: Mapped[str] = mapped_column(Text, default="")
    type: Mapped[str] = mapped_column(String(20), default="system")
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    read_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
    route: Mapped[str] = mapped_column(String(160), default="/")
    user_id: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    department_id: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    reminder_id: Mapped[str | None] = mapped_column(String(60), nullable=True)


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    at: Mapped[str] = mapped_column(String(40), default=now_iso, index=True)
    user_id: Mapped[str] = mapped_column(String(40), default="system")
    user_name: Mapped[str] = mapped_column(String(120), default="Evident engine")
    role: Mapped[str] = mapped_column(String(20), default="system")
    action: Mapped[str] = mapped_column(String(120), index=True)
    record_type: Mapped[str] = mapped_column(String(60), default="")
    record_label: Mapped[str] = mapped_column(String(260), default="")
    department_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    cycle_label: Mapped[str] = mapped_column(String(60), default="")
    details: Mapped[str] = mapped_column(Text, default="")


class ConflictGroup(Base):
    __tablename__ = "conflict_groups"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    type: Mapped[str] = mapped_column(String(20), default="duplicate")
    title: Mapped[str] = mapped_column(String(240))
    summary: Mapped[str] = mapped_column(Text, default="")
    doc_ids: Mapped[list] = mapped_column(JSON, default=list)
    criterion_id: Mapped[str] = mapped_column(String(12), default="C1")
    department_id: Mapped[str] = mapped_column(String(40), default="CSE")
    recommended_action: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="open")
    resolved_note: Mapped[str | None] = mapped_column(Text, nullable=True)


class SarDraft(Base):
    __tablename__ = "sar_drafts"
    criterion_id: Mapped[str] = mapped_column(String(12), primary_key=True)
    text: Mapped[str] = mapped_column(Text, default="")
    updated_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    updated_by: Mapped[str] = mapped_column(String(120), default="")


class Setting(Base):
    __tablename__ = "app_settings"
    key: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[object] = mapped_column(JSON, nullable=True)


class Task(Base):
    __tablename__ = "tasks"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    title: Mapped[str] = mapped_column(String(240))
    description: Mapped[str] = mapped_column(Text, default="")
    instructions: Mapped[str] = mapped_column(Text, default="")
    criterion_id: Mapped[str | None] = mapped_column(String(12), nullable=True, index=True)
    gap_id: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    department_id: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    assignee_id: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    assignee_name: Mapped[str] = mapped_column(String(120), default="")
    created_by_id: Mapped[str] = mapped_column(String(40), default="")
    created_by_name: Mapped[str] = mapped_column(String(120), default="")
    priority: Mapped[str] = mapped_column(String(20), default="medium")
    start_date: Mapped[str | None] = mapped_column(String(20), nullable=True)
    due_date: Mapped[str | None] = mapped_column(String(20), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(30), default="pending", index=True)
    progress: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    updated_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    submitted_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
    completed_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)


class TaskComment(Base):
    __tablename__ = "task_comments"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    task_id: Mapped[str] = mapped_column(String(40), ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    author_id: Mapped[str] = mapped_column(String(40), default="")
    author_name: Mapped[str] = mapped_column(String(120), default="")
    body: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)


class TaskEvidence(Base):
    __tablename__ = "task_evidence"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    task_id: Mapped[str] = mapped_column(String(40), ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    document_id: Mapped[str | None] = mapped_column(String(60), nullable=True)
    file_name: Mapped[str] = mapped_column(String(255), default="")
    note: Mapped[str] = mapped_column(Text, default="")
    added_by: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)


class Reminder(Base):
    __tablename__ = "reminders"
    id: Mapped[str] = mapped_column(String(60), primary_key=True)
    dedupe_key: Mapped[str] = mapped_column(String(200), unique=True, index=True)
    type: Mapped[str] = mapped_column(String(40), index=True)
    title: Mapped[str] = mapped_column(String(260))
    body: Mapped[str] = mapped_column(Text, default="")
    priority: Mapped[str] = mapped_column(String(20), default="medium")
    department_id: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    criterion_id: Mapped[str | None] = mapped_column(String(12), nullable=True)
    sub_code: Mapped[str | None] = mapped_column(String(20), nullable=True)
    evidence_type: Mapped[str | None] = mapped_column(String(160), nullable=True)
    due_date: Mapped[str | None] = mapped_column(String(20), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="open", index=True)  # open | resolved
    source_record_id: Mapped[str | None] = mapped_column(String(60), nullable=True)
    assignee_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    resolved_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
    last_seen_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    email_sent_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
    email_status: Mapped[str] = mapped_column(String(20), default="not_sent")  # not_sent | sent | failed
    email_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    email_attempts: Mapped[int] = mapped_column(Integer, default=0)
    email_recipients: Mapped[str | None] = mapped_column(Text, nullable=True)
    email_last_attempt_at: Mapped[str | None] = mapped_column(String(40), nullable=True)


class BackupRecord(Base):
    __tablename__ = "backups"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    filename: Mapped[str] = mapped_column(String(255))
    path: Mapped[str] = mapped_column(String(500))
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    sha256: Mapped[str] = mapped_column(String(64), default="")
    status: Mapped[str] = mapped_column(String(20), default="running")  # running | success | failed
    backup_type: Mapped[str] = mapped_column(String(20), default="manual")  # manual | scheduled | pre_restore
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    created_by: Mapped[str] = mapped_column(String(120), default="system")
    includes: Mapped[dict] = mapped_column(JSON, default=dict)
    note: Mapped[str] = mapped_column(Text, default="")
    restored_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
    restored_by: Mapped[str | None] = mapped_column(String(120), nullable=True)


class ErpConnection(Base):
    __tablename__ = "erp_connections"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    kind: Mapped[str] = mapped_column(String(20), default="csv")  # csv | rest_api
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    secret_enc: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="not_configured")
    last_tested_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
    last_test_result: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    created_by: Mapped[str] = mapped_column(String(120), default="")


class ErpImport(Base):
    __tablename__ = "erp_imports"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    connection_id: Mapped[str | None] = mapped_column(String(50), nullable=True)
    file_name: Mapped[str] = mapped_column(String(255), default="")
    entity: Mapped[str] = mapped_column(String(40), default="students")
    status: Mapped[str] = mapped_column(String(20), default="previewed")  # previewed | committed | failed | cancelled
    total_rows: Mapped[int] = mapped_column(Integer, default=0)
    valid_rows: Mapped[int] = mapped_column(Integer, default=0)
    error_rows: Mapped[int] = mapped_column(Integer, default=0)
    duplicate_rows: Mapped[int] = mapped_column(Integer, default=0)
    mapping: Mapped[dict] = mapped_column(JSON, default=dict)
    preview: Mapped[list] = mapped_column(JSON, default=list)
    errors: Mapped[list] = mapped_column(JSON, default=list)
    created_by: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    committed_at: Mapped[str | None] = mapped_column(String(40), nullable=True)


class SupportTicket(Base):
    __tablename__ = "support_tickets"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    ticket_no: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    category: Mapped[str] = mapped_column(String(60), default="other")
    subject: Mapped[str] = mapped_column(String(240))
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="open", index=True)  # open | in_review | resolved
    priority: Mapped[str] = mapped_column(String(20), default="medium")
    created_by_id: Mapped[str] = mapped_column(String(40), index=True)
    created_by_name: Mapped[str] = mapped_column(String(120), default="")
    attachment_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    attachment_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    updated_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    resolved_at: Mapped[str | None] = mapped_column(String(40), nullable=True)


class SupportMessage(Base):
    __tablename__ = "support_messages"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    ticket_id: Mapped[str] = mapped_column(String(50), ForeignKey("support_tickets.id", ondelete="CASCADE"), index=True)
    author_id: Mapped[str] = mapped_column(String(40), default="")
    author_name: Mapped[str] = mapped_column(String(120), default="")
    author_role: Mapped[str] = mapped_column(String(20), default="")
    body: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)


class Job(Base):
    __tablename__ = "jobs"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    kind: Mapped[str] = mapped_column(String(40), index=True)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(20), default="queued", index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    updated_at: Mapped[str] = mapped_column(String(40), default=now_iso)


class ScoreCalculation(Base):
    __tablename__ = "score_calculations"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    framework_id: Mapped[str] = mapped_column(String(50), default="")
    cycle_label: Mapped[str] = mapped_column(String(60), default="")
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso, index=True)
    created_by: Mapped[str] = mapped_column(String(120), default="system")
    kind: Mapped[str] = mapped_column(String(20), default="readiness")  # readiness | what_if
    readiness: Mapped[float] = mapped_column(Float, default=0)
    marks: Mapped[float] = mapped_column(Float, default=0)
    max_marks: Mapped[float] = mapped_column(Float, default=0)
    provisional: Mapped[bool] = mapped_column(Boolean, default=True)
    breakdown: Mapped[list] = mapped_column(JSON, default=list)
    programme_id: Mapped[str] = mapped_column(String(60), default="all")
    basis: Mapped[str] = mapped_column(String(40), default="provisional_working")
    framework_validation_status: Mapped[str] = mapped_column(String(40), default="demo_provisional")


class ErpRecord(Base):
    __tablename__ = "erp_records"
    __table_args__ = (UniqueConstraint("entity", "natural_key"),)
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    entity: Mapped[str] = mapped_column(String(40), index=True)
    natural_key: Mapped[str] = mapped_column(String(160))
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    connection_id: Mapped[str | None] = mapped_column(String(50), nullable=True)
    import_id: Mapped[str | None] = mapped_column(String(50), nullable=True, index=True)
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)


class ScoreInput(Base):
    """Typed institutional numerical inputs used by quantitative/attainment scoring rules."""
    __tablename__ = "score_inputs"
    __table_args__ = (UniqueConstraint("framework_id", "cycle_id", "programme_id", "key"),)
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    framework_id: Mapped[str] = mapped_column(String(50), index=True)
    cycle_id: Mapped[str] = mapped_column(String(60), default="")
    programme_id: Mapped[str] = mapped_column(String(60), default="ALL")
    key: Mapped[str] = mapped_column(String(80))
    value: Mapped[float] = mapped_column(Float, default=0)
    unit: Mapped[str] = mapped_column(String(30), default="")
    source: Mapped[str] = mapped_column(String(200), default="")
    note: Mapped[str] = mapped_column(Text, default="")
    updated_by: Mapped[str] = mapped_column(String(120), default="")
    updated_at: Mapped[str] = mapped_column(String(40), default=now_iso)


class QualitativeAssessment(Base):
    """Authorized human qualitative review used by qualitative scoring rules."""
    __tablename__ = "qualitative_assessments"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    framework_id: Mapped[str] = mapped_column(String(50), index=True)
    cycle_id: Mapped[str] = mapped_column(String(60), default="")
    programme_id: Mapped[str] = mapped_column(String(60), default="ALL")
    criterion_id: Mapped[str] = mapped_column(String(12), index=True)
    sub_code: Mapped[str] = mapped_column(String(20), default="")
    reviewer_id: Mapped[str] = mapped_column(String(40), default="")
    reviewer_name: Mapped[str] = mapped_column(String(120), default="")
    reviewer_role: Mapped[str] = mapped_column(String(20), default="")
    score: Mapped[float] = mapped_column(Float, default=0)
    max_score: Mapped[float] = mapped_column(Float, default=100)
    rationale: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)


class ClassificationFeedback(Base):
    """Human corrections stored as governed feedback data for later model review."""
    __tablename__ = "classification_feedback"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    document_id: Mapped[str] = mapped_column(String(60), index=True)
    predicted_criterion: Mapped[str] = mapped_column(String(12), default="")
    predicted_sub: Mapped[str] = mapped_column(String(240), default="")
    predicted_category: Mapped[str] = mapped_column(String(80), default="")
    corrected_criterion: Mapped[str] = mapped_column(String(12), default="")
    corrected_sub: Mapped[str] = mapped_column(String(240), default="")
    corrected_category: Mapped[str] = mapped_column(String(80), default="")
    reviewer_id: Mapped[str] = mapped_column(String(40), default="")
    reviewer_name: Mapped[str] = mapped_column(String(120), default="")
    note: Mapped[str] = mapped_column(Text, default="")
    review_status: Mapped[str] = mapped_column(String(20), default="pending")  # pending | approved | rejected
    reviewed_by: Mapped[str] = mapped_column(String(120), default="")
    reviewed_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)


class AttainmentDataset(Base):
    """Parsed and persisted CO/PO/PSO attainment workbook or manual dataset."""
    __tablename__ = "attainment_datasets"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    department_id: Mapped[str] = mapped_column(String(40), index=True)
    programme_id: Mapped[str] = mapped_column(String(60), default="")
    course_code: Mapped[str] = mapped_column(String(40), default="")
    course_name: Mapped[str] = mapped_column(String(200), default="")
    semester: Mapped[str] = mapped_column(String(40), default="")
    academic_year: Mapped[str] = mapped_column(String(20), default="2025-26", index=True)
    framework_id: Mapped[str] = mapped_column(String(50), default="")
    method_name: Mapped[str] = mapped_column(String(160), default="Weighted 30% internal + 70% end-semester")
    internal_weight: Mapped[float] = mapped_column(Float, default=0.30)
    end_sem_weight: Mapped[float] = mapped_column(Float, default=0.70)
    indirect_weight: Mapped[float] = mapped_column(Float, default=0.0)
    target: Mapped[float] = mapped_column(Float, default=65.0)
    rounding: Mapped[str] = mapped_column(String(30), default="nearest_integer")
    source_file_name: Mapped[str] = mapped_column(String(255), default="")
    source_file_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    evidence_doc_id: Mapped[str | None] = mapped_column(String(60), nullable=True)
    status: Mapped[str] = mapped_column(String(30), default="needs_review", index=True)
    validation_summary: Mapped[dict] = mapped_column(JSON, default=dict)
    notes: Mapped[str] = mapped_column(Text, default="")
    uploaded_by: Mapped[str] = mapped_column(String(120), default="")
    updated_by: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    updated_at: Mapped[str] = mapped_column(String(40), default=now_iso)


class AttainmentRecord(Base):
    __tablename__ = "attainment_records"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    dataset_id: Mapped[str] = mapped_column(String(50), ForeignKey("attainment_datasets.id", ondelete="CASCADE"), index=True)
    code: Mapped[str] = mapped_column(String(30))
    kind: Mapped[str] = mapped_column(String(10), default="CO")  # CO | PO | PSO
    name: Mapped[str] = mapped_column(String(300), default="")
    target: Mapped[float | None] = mapped_column(Float, nullable=True)
    internal_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    end_sem_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    indirect_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    reported_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    calculated_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    source_ref: Mapped[str] = mapped_column(String(200), default="")
    note: Mapped[str] = mapped_column(Text, default="")
    sort_order: Mapped[int] = mapped_column(Integer, default=0)


class AttainmentMapping(Base):
    __tablename__ = "attainment_mappings"
    __table_args__ = (UniqueConstraint("dataset_id", "co_code", "outcome_code", name="uq_attainment_mapping"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    dataset_id: Mapped[str] = mapped_column(String(50), ForeignKey("attainment_datasets.id", ondelete="CASCADE"), index=True)
    co_code: Mapped[str] = mapped_column(String(30))
    outcome_code: Mapped[str] = mapped_column(String(30))
    outcome_kind: Mapped[str] = mapped_column(String(10), default="PO")
    strength: Mapped[int] = mapped_column(Integer, default=1)
    source_ref: Mapped[str] = mapped_column(String(120), default="")


class AttainmentFinding(Base):
    __tablename__ = "attainment_findings"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    dataset_id: Mapped[str] = mapped_column(String(50), ForeignKey("attainment_datasets.id", ondelete="CASCADE"), index=True)
    outcome_code: Mapped[str] = mapped_column(String(30), default="")
    category: Mapped[str] = mapped_column(String(50), default="")
    severity: Mapped[str] = mapped_column(String(20), default="medium")
    message: Mapped[str] = mapped_column(Text, default="")
    recommendation: Mapped[str] = mapped_column(Text, default="")
    field: Mapped[str] = mapped_column(String(80), default="")
    created_at: Mapped[str] = mapped_column(String(40), default=now_iso)


class ErpSyncLog(Base):
    __tablename__ = "erp_sync_logs"
    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    connection_id: Mapped[str | None] = mapped_column(String(50), nullable=True, index=True)
    entity: Mapped[str] = mapped_column(String(40), default="students")
    status: Mapped[str] = mapped_column(String(20), default="running")  # running | success | failed | cancelled
    mode: Mapped[str] = mapped_column(String(20), default="full")  # full | incremental
    pages_fetched: Mapped[int] = mapped_column(Integer, default=0)
    records_fetched: Mapped[int] = mapped_column(Integer, default=0)
    import_id: Mapped[str | None] = mapped_column(String(50), nullable=True)
    watermark: Mapped[str | None] = mapped_column(String(80), nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    params: Mapped[dict] = mapped_column(JSON, default=dict)
    created_by: Mapped[str] = mapped_column(String(120), default="")
    started_at: Mapped[str] = mapped_column(String(40), default=now_iso)
    finished_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
