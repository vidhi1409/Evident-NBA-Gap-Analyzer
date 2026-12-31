"""Pydantic request models."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class LoginIn(BaseModel):
    email: str
    password: str


class DemoLoginIn(BaseModel):
    userId: str


class LanguageIn(BaseModel):
    language: str


class SettingsPatchIn(BaseModel):
    patch: dict[str, Any]


class DocReviewIn(BaseModel):
    decision: Literal["accept", "correct", "request_info", "escalate", "reject"]
    criterionId: str | None = None
    subItem: str | None = None
    note: str | None = None


class DocMetadataPatch(BaseModel):
    patch: dict[str, Any]
    note: str | None = None


class AssignGapIn(BaseModel):
    assignee: str
    dueDate: str | None = None


class ConflictResolveIn(BaseModel):
    keepDocId: str
    note: str | None = None


class ReportLogIn(BaseModel):
    label: str
    details: str


class SarDraftIn(BaseModel):
    text: str


class UserCreateIn(BaseModel):
    name: str
    email: str
    role: str = "faculty"
    title: str = ""
    departmentId: str | None = None
    password: str | None = None


class UserRoleIn(BaseModel):
    role: str


class DepartmentIn(BaseModel):
    name: str
    shortName: str
    hod: str = ""
    intake: int = 60


class ProgramIn(BaseModel):
    name: str
    departmentId: str
    level: str = "Diploma"


class StatusIn(BaseModel):
    status: str


class UserStatusIn(BaseModel):
    status: str


class NotificationReadIn(BaseModel):
    ids: list[str] = Field(default_factory=list)


# ---- Framework management -------------------------------------------------

class SubcriterionIn(BaseModel):
    code: str
    label: str
    hint: str = ""
    requiredEvidence: bool = True
    evidenceType: str | None = None


class CriterionIn(BaseModel):
    code: str
    name: str
    shortName: str = ""
    maxMarks: float = Field(ge=0)
    kind: Literal["program", "institution"] = "program"
    description: str = ""
    reference: str = ""
    subcriteria: list[SubcriterionIn] = Field(default_factory=list)
    rules: list[dict[str, Any]] | None = None


class FrameworkCreateIn(BaseModel):
    label: str
    sarVersion: str = ""
    effectiveCycle: str = ""
    effectiveDate: str | None = None
    sourceReference: str = ""
    publicationInfo: str = ""
    notes: str = ""
    isDemoConfiguration: bool = True
    cloneFromId: str | None = None
    eligibilityRules: dict[str, Any] | None = None
    criteria: list[CriterionIn] | None = None


class FrameworkUpdateIn(BaseModel):
    label: str | None = None
    sarVersion: str | None = None
    effectiveCycle: str | None = None
    effectiveDate: str | None = None
    sourceReference: str | None = None
    publicationInfo: str | None = None
    notes: str | None = None
    isDemoConfiguration: bool | None = None
    eligibilityRules: dict[str, Any] | None = None
    criteria: list[CriterionIn] | None = None


class ActivateFrameworkIn(BaseModel):
    cycleId: str | None = None


# ---- Tasks ----------------------------------------------------------------

class TaskCreateIn(BaseModel):
    title: str
    description: str = ""
    instructions: str = ""
    criterionId: str | None = None
    gapId: str | None = None
    departmentId: str | None = None
    assigneeId: str | None = None
    priority: Literal["low", "medium", "high", "critical"] = "medium"
    startDate: str | None = None
    dueDate: str | None = None


class TaskUpdateIn(BaseModel):
    title: str | None = None
    description: str | None = None
    instructions: str | None = None
    criterionId: str | None = None
    gapId: str | None = None
    departmentId: str | None = None
    assigneeId: str | None = None
    priority: Literal["low", "medium", "high", "critical"] | None = None
    startDate: str | None = None
    dueDate: str | None = None
    progress: int | None = None
    note: str | None = None


class TaskStatusIn(BaseModel):
    status: Literal["pending", "assigned", "in_progress", "submitted", "changes_required", "completed"]
    note: str | None = None


class TaskReviewIn(BaseModel):
    decision: Literal["approve", "changes_required"]
    note: str | None = None


class TaskCommentIn(BaseModel):
    body: str


class TaskEvidenceLinkIn(BaseModel):
    documentId: str
    note: str | None = None


# ---- Reminders ------------------------------------------------------------

class ReminderPatchIn(BaseModel):
    assigneeId: str | None = None
    priority: Literal["low", "medium", "high", "critical"] | None = None


class ReminderPrefsIn(BaseModel):
    reminderScheduleMinutes: int | None = None
    reminderLeadDays: int | None = None
    reminderExpiryLeadDays: int | None = None
    emailReminders: bool | None = None
    emailRecipientsHod: bool | None = None
    emailRecipientsFaculty: bool | None = None


class FeedbackReviewIn(BaseModel):
    decision: Literal["approved", "rejected"]
    note: str | None = None


class RetrainIn(BaseModel):
    confirm: bool = False
    minSamples: int | None = None


class ModelRollbackIn(BaseModel):
    version: str = "1.0.0"
    confirm: bool = False


# ---- Backup ---------------------------------------------------------------

class BackupSettingsIn(BaseModel):
    backupRetentionDays: int | None = None
    backupIntervalHours: int | None = None
    backupAutoEnabled: bool | None = None


class RestoreIn(BaseModel):
    confirm: str
    note: str | None = None


# ---- ERP ------------------------------------------------------------------

class ErpConnectionIn(BaseModel):
    name: str
    kind: Literal["csv", "rest_api"] = "csv"
    config: dict[str, Any] = Field(default_factory=dict)
    apiKey: str | None = None


class ErpCommitIn(BaseModel):
    mapping: dict[str, str] | None = None


# ---- Support --------------------------------------------------------------

class SupportTicketPatchIn(BaseModel):
    status: Literal["open", "in_review", "resolved"] | None = None
    priority: Literal["low", "medium", "high"] | None = None


class SupportMessageIn(BaseModel):
    body: str


# ---- Scoring rules: inputs and qualitative reviews -------------------------

class ScoreInputIn(BaseModel):
    frameworkId: str | None = None
    cycleId: str | None = None
    programmeId: str = "ALL"
    key: str
    value: float
    unit: str = ""
    source: str = ""
    note: str = ""


class QualitativeAssessmentIn(BaseModel):
    frameworkId: str | None = None
    cycleId: str | None = None
    programmeId: str = "ALL"
    criterionId: str
    subCode: str = ""
    score: float
    maxScore: float = 100
    rationale: str = ""


# ---- ERP REST sync --------------------------------------------------------

class ErpSyncIn(BaseModel):
    entity: str = "students"
    mode: Literal["full", "incremental"] = "full"
    mapping: dict[str, str] | None = None


# ---- Attainment validator -------------------------------------------------

class AttainmentRecordUpdateIn(BaseModel):
    name: str | None = None
    internalScore: float | str | None = None
    endSemScore: float | str | None = None
    indirectScore: float | str | None = None
    reportedScore: float | str | None = None
    target: float | str | None = None
    note: str | None = None


class AttainmentMappingIn(BaseModel):
    coCode: str
    outcomeCode: str
    strength: int = 0
