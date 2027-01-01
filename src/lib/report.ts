import { localDateIso } from './utils';

export type ReportTypeId =
  | 'overall'
  | 'criteria'
  | 'department'
  | 'gaps'
  | 'attainment'
  | 'progress'
  | 'marks'
  | 'audit';

export type ReportSectionKey =
  | 'summary'
  | 'indicators'
  | 'criteria'
  | 'departments'
  | 'gaps'
  | 'recommendations'
  | 'evidence'
  | 'attainment'
  | 'progress'
  | 'audit'
  | 'limitations';

export const REPORT_SECTIONS: { key: ReportSectionKey; label: string; desc: string }[] = [
  { key: 'summary', label: 'Executive summary', desc: 'Readiness position, scope, key movements and headline concerns.' },
  { key: 'indicators', label: 'Readiness indicators', desc: 'Headline metrics kept separate: verified coverage, marks estimate, evidence and gaps.' },
  { key: 'criteria', label: 'Criterion-wise marks', desc: 'Illustrative estimate, maximum marks, coverage, open gaps and marks in reach.' },
  { key: 'departments', label: 'Department readiness', desc: 'Program-level coverage by department for criteria C1–C7.' },
  { key: 'gaps', label: 'Outstanding gaps', desc: 'Priority-ordered open gaps with owner, due date and illustrative impact.' },
  { key: 'recommendations', label: 'Priority recommendations', desc: 'Corrective actions, causes and accountable owners for the top open gaps.' },
  { key: 'evidence', label: 'Evidence references', desc: 'Verified evidence records and review status for audit traceability.' },
  { key: 'attainment', label: 'Attainment validation', desc: 'CO attainment comparison under the configured demonstration rule set.' },
  { key: 'progress', label: 'Progress snapshots', desc: 'Preserved checkpoint values and the live Month 3 workspace.' },
  { key: 'audit', label: 'Audit activity extract', desc: 'Recent traceable workspace events for the selected scope.' },
  { key: 'limitations', label: 'Scoring limitations & disclaimer', desc: 'Provisional framework, simulated processing and eligibility guardrails.' },
];

export const REPORT_SECTION_LABELS = Object.fromEntries(REPORT_SECTIONS.map((s) => [s.key, s.label])) as Record<ReportSectionKey, string>;

export const REPORT_TYPES: {
  id: ReportTypeId;
  label: string;
  short: string;
  description: string;
  defaultSections: ReportSectionKey[];
}[] = [
  {
    id: 'overall',
    label: 'Overall accreditation readiness report',
    short: 'Overall readiness',
    description: 'Executive view across all nine criteria, departments, gaps and priority actions.',
    defaultSections: ['summary', 'indicators', 'criteria', 'departments', 'gaps', 'recommendations', 'evidence', 'limitations'],
  },
  {
    id: 'criteria',
    label: 'Criterion-wise report',
    short: 'Criterion-wise',
    description: 'Marks, coverage, evidence and open gaps organised by NBA criterion.',
    defaultSections: ['summary', 'indicators', 'criteria', 'evidence', 'limitations'],
  },
  {
    id: 'department',
    label: 'Department-wise report',
    short: 'Department-wise',
    description: 'Readiness comparison across departments with scope for a single department.',
    defaultSections: ['summary', 'indicators', 'departments', 'gaps', 'evidence', 'limitations'],
  },
  {
    id: 'gaps',
    label: 'Evidence gap report',
    short: 'Evidence gaps',
    description: 'Prioritised gap register, causes, owners, deadlines and corrective actions.',
    defaultSections: ['summary', 'indicators', 'gaps', 'recommendations', 'limitations'],
  },
  {
    id: 'attainment',
    label: 'Attainment validation report',
    short: 'Attainment validation',
    description: 'CO attainment reconciliation for the demonstration course and linked corrective action.',
    defaultSections: ['summary', 'indicators', 'attainment', 'gaps', 'evidence', 'limitations'],
  },
  {
    id: 'progress',
    label: 'Progress comparison report',
    short: 'Progress comparison',
    description: 'Preserved readiness snapshots, live position and movement across checkpoints.',
    defaultSections: ['summary', 'indicators', 'progress', 'departments', 'limitations'],
  },
  {
    id: 'marks',
    label: 'Simulated marks report',
    short: 'Simulated marks',
    description: 'Illustrative criterion estimates, caps, marks in reach and what-if context.',
    defaultSections: ['summary', 'indicators', 'criteria', 'recommendations', 'limitations'],
  },
  {
    id: 'audit',
    label: 'Audit activity report',
    short: 'Audit activity',
    description: 'Traceable events for uploads, reviews, gap actions, reports and configuration.',
    defaultSections: ['summary', 'indicators', 'audit', 'limitations'],
  },
];

export interface ReportConfig {
  type: ReportTypeId;
  departmentId: string;
  programId: string;
  academicYear: string;
  frameworkId: string;
  reportingDate: string;
  sections: ReportSectionKey[];
  preparedBy: string;
}

export function defaultReportConfig(preparedBy: string): ReportConfig {
  return {
    type: 'overall',
    departmentId: 'all',
    programId: 'all',
    academicYear: '2025-26',
    frameworkId: 'fw-2-4',
    reportingDate: localDateIso(),
    sections: REPORT_TYPES[0].defaultSections,
    preparedBy,
  };
}

export function sectionsForType(type: ReportTypeId): ReportSectionKey[] {
  return REPORT_TYPES.find((t) => t.id === type)?.defaultSections ?? REPORT_TYPES[0].defaultSections;
}

export function reportTitle(type: ReportTypeId) {
  return REPORT_TYPES.find((t) => t.id === type)?.label ?? 'Accreditation Readiness Report';
}
