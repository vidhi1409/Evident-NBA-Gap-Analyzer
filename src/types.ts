export type Role = 'coordinator' | 'hod' | 'admin' | 'faculty';

export type CriterionId = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7' | 'C8' | 'C9';
export type ProgramCriterionId = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7';

export type EvidenceStatus =
  | 'verified'
  | 'review'
  | 'processing'
  | 'rejected'
  | 'archived'
  | 'failed';

export type QualityStatus = 'pending' | 'passed' | 'needs_attention' | 'failed';

export type ProcessingStatus =
  | 'uploading'
  | 'queued'
  | 'extracting'
  | 'ocr'
  | 'quality_check'
  | 'classifying'
  | 'needs_review'
  | 'processed'
  | 'failed';

export interface QualityIssue {
  code: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  message: string;
  recommendation: string;
}

export type EvidenceFileType = 'pdf' | 'xlsx' | 'docx' | 'image' | 'csv';
export type Priority = 'critical' | 'high' | 'medium' | 'low';
export type GapStatus = 'open' | 'in_progress' | 'resolved';
export type GapCategory =
  | 'missing'
  | 'outdated'
  | 'inconsistent'
  | 'incomplete'
  | 'duplicate'
  | 'unverified'
  | 'format'
  | 'conflict';

export interface Department {
  id: string;
  name: string;
  shortName: string;
  hod: string;
  programName: string;
  intake: number;
  established: number;
  accent: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
  hint: string;
}

export interface Criterion {
  id: CriterionId;
  name: string;
  shortName: string;
  maxMarks: number;
  kind: 'program' | 'institution';
  description: string;
  reference: string;
  checklist: ChecklistItem[];
}

export interface User {
  id: string;
  name: string;
  email: string;
  password: string;
  role: Role;
  title: string;
  departmentId?: string;
  status: 'active' | 'inactive';
  lastActive: string;
  initials: string;
  accent: string;
}

export interface EvidenceDoc {
  id: string;
  title: string;
  fileName: string;
  fileType: EvidenceFileType;
  sizeKb: number;
  departmentId: string;
  criterionId: CriterionId;
  subItem: string;
  academicYear: string;
  semester: string;
  category: string;
  evidenceDate: string;
  uploadedAt: string;
  uploadedBy: string;
  status: EvidenceStatus;
  confidence: number;
  version: number;
  reviewer?: string;
  description: string;
  excerpt: string;
  pages: number;
  flagged?: 'outdated' | 'duplicate' | 'low_confidence' | 'conflict' | 'inconsistent';
  supportsGapId?: string;
  reviewFlag?: 'info_requested' | 'escalated';
  processingStage?: number;
  uploadSource?: 'web' | 'camera';
  extractionNote?: string;
  isDemoSeed?: boolean;
  confidenceKind?: string;
  processingStatus?: ProcessingStatus | string;
  processingError?: string | null;
  qualityStatus?: QualityStatus | string;
  qualityIssues?: QualityIssue[];
  classification?: Record<string, unknown>;
  extractedMeta?: Record<string, unknown>;
  hasFile?: boolean;
  expiryDate?: string | null;
  replacesDocId?: string | null;
  storageKey?: string | null;
  sha256?: string | null;
}

export interface GapHistoryEntry {
  at: string;
  by: string;
  note: string;
}

export interface Gap {
  id: string;
  criterionId: CriterionId;
  departmentId: string;
  title: string;
  requirement: string;
  currentCondition: string;
  whyMatters: string;
  recommendedAction: string;
  priority: Priority;
  marksPotential: number;
  coverageDelta: number;
  owner: string;
  dueDate: string;
  status: GapStatus;
  category: GapCategory;
  assignedTo?: string;
  linkedReplacementDocId?: string;
  evidenceDocIds: string[];
  createdAt: string;
  resolvedAt?: string;
  appliedToScore?: boolean;
  resolutionHistory: GapHistoryEntry[];
}

export interface Snapshot {
  id: string;
  label: string;
  shortLabel: string;
  date: string;
  readiness: number;
  marks: number;
  evidenceCount: number;
  gapsOpen: number;
  gapsResolved: number;
  note: string;
  state: 'complete' | 'current' | 'upcoming';
  type?: string;
  institutionId?: string;
  programmeId?: string;
  departmentId?: string | null;
  frameworkId?: string;
  cycleLabel?: string;
  createdBy?: string;
  createdAt?: string;
}

export interface Milestone {
  id: string;
  label: string;
  short: string;
  date: string;
  state: 'complete' | 'current' | 'upcoming';
  description: string;
  checkpoint: string;
}

export interface Notification {
  id: string;
  title: string;
  body: string;
  type: 'gap' | 'evidence' | 'milestone' | 'report' | 'system';
  createdAt: string;
  readAt?: string | null;
  route: string;
}

export interface AuditEvent {
  id: string;
  at: string;
  userId: string;
  userName: string;
  role: Role | 'system';
  action: string;
  recordType: string;
  recordLabel: string;
  departmentId?: string;
  details: string;
}

export interface ConflictGroup {
  id: string;
  type: 'duplicate' | 'version' | 'metadata';
  title: string;
  summary: string;
  docIds: string[];
  criterionId: CriterionId;
  departmentId: string;
  recommendedAction: string;
  status: 'open' | 'resolved';
  resolvedNote?: string;
}

export interface FrameworkVersion {
  id: string;
  label: string;
  sarVersion: string;
  effectiveCycle: string;
  status: 'provisional' | 'approved' | 'draft' | 'archived' | 'pending_approval';
  rawStatus?: string;
  createdAt: string;
  createdBy?: string;
  approvedBy?: string | null;
  approvedAt?: string | null;
  effectiveDate?: string | null;
  sourceReference?: string;
  publicationInfo?: string;
  documentName?: string | null;
  isDemoConfiguration?: boolean;
  notes: string;
  totalMarks: number;
}

export interface SarDraft {
  criterionId: CriterionId;
  text: string;
  updatedAt: string;
  updatedBy: string;
}

export interface AppSettings {
  compactTables: boolean;
  deadline: string;
  lowConfidenceThreshold: number;
  ocrEnabled: boolean;
  notifyOnGap: boolean;
  preserveSnapshots: boolean;
  reminderScheduleMinutes?: number;
  reminderLeadDays?: number;
  emailReminders?: boolean;
  backupRetentionDays?: number;
  backupIntervalHours?: number;
  backupAutoEnabled?: boolean;
  activeFrameworkId?: string;
  institutionName?: string;
  language?: string;
}

export interface AppState {
  version: number;
  currentUserId: string | null;
  selectedAcademicYear: string;
  selectedProgramId: string;
  departments: Department[];
  programs: { id: string; name: string; departmentId: string; level: string }[];
  users: User[];
  criteria: Criterion[];
  docs: EvidenceDoc[];
  gaps: Gap[];
  matrix: Record<string, Record<ProgramCriterionId, number>>;
  sharedCoverage: Record<'C8' | 'C9', number>;
  baseMarks: Record<CriterionId, number>;
  snapshots: Snapshot[];
  milestones: Milestone[];
  notifications: Notification[];
  audit: AuditEvent[];
  conflictGroups: ConflictGroup[];
  frameworkVersions: FrameworkVersion[];
  activeFrameworkId: string;
  sarDrafts: SarDraft[];
  settings: AppSettings;
  sidebarCollapsed: boolean;
}

export interface DerivedMetrics {
  readiness: number;
  marks: number;
  maxMarks: number;
  programMaxMarks: number;
  totalDocs: number;
  verifiedDocs: number;
  pendingReviews: number;
  openGaps: number;
  urgentGaps: number;
  criticalGaps: number;
  resolvedGaps: number;
  daysRemaining: number | null;
  criterionScores: Record<CriterionId, number>;
  criterionCoverage: Record<CriterionId, number>;
  deptReadiness: Record<string, number>;
  deptScores: Record<string, number>;
  projectedMax: number;
}
