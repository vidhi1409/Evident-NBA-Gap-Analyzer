import type {
  AppState,
  AuditEvent,
  ChecklistItem,
  ConflictGroup,
  Criterion,
  CriterionId,
  Department,
  EvidenceDoc,
  EvidenceFileType,
  FrameworkVersion,
  Gap,
  Milestone,
  Notification,
  ProgramCriterionId,
  Snapshot,
  User,
} from '../types';

export const DEMO_TODAY = new Date('2026-12-15T10:30:00+05:30');
export const DEMO_TODAY_LABEL = '15 December 2026';

export const DEPARTMENTS: Department[] = [
  {
    id: 'CSE',
    name: 'Computer Engineering',
    shortName: 'Computer',
    hod: 'Prof. Rohan Mehta',
    programName: 'Diploma in Computer Engineering',
    intake: 60,
    established: 2008,
    accent: '#556B2F',
  },
  {
    id: 'MECH',
    name: 'Mechanical Engineering',
    shortName: 'Mechanical',
    hod: 'Prof. Kavita Deshmukh',
    programName: 'Diploma in Mechanical Engineering',
    intake: 60,
    established: 2007,
    accent: '#8A6A3F',
  },
  {
    id: 'CIVIL',
    name: 'Civil Engineering',
    shortName: 'Civil',
    hod: 'Prof. Arjun Nair',
    programName: 'Diploma in Civil Engineering',
    intake: 60,
    established: 2009,
    accent: '#A76A4F',
  },
  {
    id: 'ELEC',
    name: 'Electrical Engineering',
    shortName: 'Electrical',
    hod: 'Prof. Sneha Kulkarni',
    programName: 'Diploma in Electrical Engineering',
    intake: 60,
    established: 2007,
    accent: '#BA9655',
  },
  {
    id: 'ENTC',
    name: 'Electronics & Telecommunication',
    shortName: 'E&TC',
    hod: 'Prof. Imran Shaikh',
    programName: 'Diploma in Electronics & Telecommunication',
    intake: 60,
    established: 2010,
    accent: '#5C7556',
  },
];

export const PROGRAMS = [
  { id: 'all', name: 'All programs', departmentId: 'ALL', level: 'Institution' },
  { id: 'cse-dip', name: 'Diploma in Computer Engineering', departmentId: 'CSE', level: 'Diploma' },
  { id: 'mech-dip', name: 'Diploma in Mechanical Engineering', departmentId: 'MECH', level: 'Diploma' },
  { id: 'civil-dip', name: 'Diploma in Civil Engineering', departmentId: 'CIVIL', level: 'Diploma' },
  { id: 'elec-dip', name: 'Diploma in Electrical Engineering', departmentId: 'ELEC', level: 'Diploma' },
  { id: 'entc-dip', name: 'Diploma in Electronics & Telecommunication', departmentId: 'ENTC', level: 'Diploma' },
];

const checklist = (prefix: string, items: [string, string][]): ChecklistItem[] =>
  items.map(([label, hint], i) => ({ id: `${prefix}.${i + 1}`, label, hint }));

export const CRITERIA: Criterion[] = [
  {
    id: 'C1',
    name: 'Vision, Mission and Program Educational Objectives',
    shortName: 'Vision & PEOs',
    maxMarks: 50,
    kind: 'program',
    description:
      'How clearly the institute and program define their purpose, communicate it to stakeholders, and measure the attainment of program educational objectives.',
    reference: 'Reference framework v2.4 · illustrative checklist',
    checklist: checklist('C1', [
      ['Approved vision and mission statements', 'Signed copy with date of approval by the governing body.'],
      ['PEO definition and stakeholder consultation', 'Minutes showing alumni, employer and faculty input.'],
      ['Deployment and attainment review', 'Evidence that PEOs are communicated and reviewed periodically.'],
    ]),
  },
  {
    id: 'C2',
    name: 'Program Curriculum and Teaching–Learning Processes',
    shortName: 'Curriculum & T-L',
    maxMarks: 200,
    kind: 'program',
    description:
      'Curriculum design, academic flexibility, course delivery, laboratory practice and the quality of teaching–learning processes.',
    reference: 'Reference framework v2.4 · illustrative checklist',
    checklist: checklist('C2', [
      ['Curriculum with contemporary content', 'Board of Studies minutes and syllabus revision records.'],
      ['Teaching and lesson plans', 'Course-wise plans mapped to outcomes, with coverage records.'],
      ['Laboratory manuals and practice', 'Approved manuals, experiment logs and assessment rubrics.'],
    ]),
  },
  {
    id: 'C3',
    name: 'Course Outcomes and Program Outcomes',
    shortName: 'COs & POs',
    maxMarks: 100,
    kind: 'program',
    description:
      'Definition, mapping, assessment and attainment of course outcomes, program outcomes and program specific outcomes.',
    reference: 'Reference framework v2.4 · illustrative checklist',
    checklist: checklist('C3', [
      ['CO–PO–PSO mapping matrix', 'Approved mapping with rationale for correlation levels.'],
      ['CO attainment calculations', 'Course-wise sheets using the approved calculation method.'],
      ['PO and PSO attainment', 'Program-level consolidation with target comparison and action notes.'],
    ]),
  },
  {
    id: 'C4',
    name: "Students' Performance",
    shortName: 'Student Performance',
    maxMarks: 200,
    kind: 'program',
    description:
      'Student enrolment, academic performance, progression, placements, higher studies and co-curricular achievement.',
    reference: 'Reference framework v2.4 · illustrative checklist',
    checklist: checklist('C4', [
      ['Enrolment and student profile', 'Sanctioned intake, admitted students and category-wise profile.'],
      ['Academic performance and progression', 'Result analysis, attendance and year-wise progression records.'],
      ['Placement, internship and achievement records', 'Offer letters, internship logs and competition outcomes.'],
    ]),
  },
  {
    id: 'C5',
    name: 'Faculty Information and Contributions',
    shortName: 'Faculty',
    maxMarks: 150,
    kind: 'program',
    description:
      'Faculty strength, qualifications, recruitment, development activities, research, industry interaction and contribution to the program.',
    reference: 'Reference framework v2.4 · illustrative checklist',
    checklist: checklist('C5', [
      ['Faculty qualification and appointment records', 'Verified certificates, appointment letters and service records.'],
      ['Faculty development and contribution matrix', 'FDP participation, publications, consultancy and mentoring load.'],
      ['Faculty performance appraisal', 'Annual appraisal outcomes and development plans.'],
    ]),
  },
  {
    id: 'C6',
    name: 'Facilities and Technical Support',
    shortName: 'Facilities',
    maxMarks: 100,
    kind: 'program',
    description:
      'Classrooms, laboratories, equipment, maintenance, safety and technical support available for effective delivery of the program.',
    reference: 'Reference framework v2.4 · illustrative checklist',
    checklist: checklist('C6', [
      ['Laboratory inventory and utilisation', 'Current asset register with equipment condition and utilisation logs.'],
      ['Maintenance, calibration and safety', 'Calibration certificates, maintenance records and safety audits.'],
      ['Technical support and learning resources', 'Technical staff deployment and library or digital resource access.'],
    ]),
  },
  {
    id: 'C7',
    name: 'Continuous Improvement',
    shortName: 'Continuous Improvement',
    maxMarks: 75,
    kind: 'program',
    description:
      'Structured use of assessment results, feedback and review findings to plan, implement and verify improvements.',
    reference: 'Reference framework v2.4 · illustrative checklist',
    checklist: checklist('C7', [
      ['Improvement planning', 'Annual improvement plan linked to attainment and feedback findings.'],
      ['Implementation evidence', 'Records showing actions taken and resources deployed.'],
      ['Effectiveness review', 'Evidence that outcomes were reviewed and further action was planned.'],
    ]),
  },
  {
    id: 'C8',
    name: 'Student Support Systems',
    shortName: 'Student Support',
    maxMarks: 50,
    kind: 'institution',
    description:
      'Institutional support for students through mentoring, feedback, grievance redressal, counselling, inclusion and co-curricular development.',
    reference: 'Reference framework v2.4 · illustrative checklist',
    checklist: checklist('C8', [
      ['Student feedback and action taken', 'Course and institutional feedback summaries with follow-up actions.'],
      ['Mentoring and counselling records', 'Mentor allocation, meeting notes and support referrals.'],
      ['Grievance and welfare mechanisms', 'Committee constitution, complaint logs and resolution outcomes.'],
    ]),
  },
  {
    id: 'C9',
    name: 'Governance, Institutional Support and Financial Resources',
    shortName: 'Governance',
    maxMarks: 75,
    kind: 'institution',
    description:
      'Institutional leadership, governance, planning, financial management, transparency and support for accreditation and quality.',
    reference: 'Reference framework v2.4 · illustrative checklist',
    checklist: checklist('C9', [
      ['Governance and leadership records', 'Governing body minutes, strategic plan and delegation of authority.'],
      ['Budget and financial management', 'Approved budget, utilisation statements and audit observations.'],
      ['Internal quality assurance', 'IQAC composition, meeting minutes and annual quality plan.'],
    ]),
  },
];

export const CRITERION_MAP = Object.fromEntries(CRITERIA.map((c) => [c.id, c])) as Record<CriterionId, Criterion>;

export const USERS: User[] = [
  {
    id: 'u-coord',
    name: 'Ananya Rao',
    email: 'ananya.rao@demo-polytechnic.edu.in',
    password: 'evident2026',
    role: 'coordinator',
    title: 'Accreditation Coordinator',
    status: 'active',
    lastActive: '2026-12-15T09:45:00+05:30',
    initials: 'AR',
    accent: '#BA9655',
  },
  {
    id: 'u-hod',
    name: 'Rohan Mehta',
    email: 'rohan.mehta@demo-polytechnic.edu.in',
    password: 'evident2026',
    role: 'hod',
    title: 'Head, Computer Engineering',
    departmentId: 'CSE',
    status: 'active',
    lastActive: '2026-12-15T09:12:00+05:30',
    initials: 'RM',
    accent: '#556B2F',
  },
  {
    id: 'u-admin',
    name: 'Meera Iyer',
    email: 'meera.iyer@demo-polytechnic.edu.in',
    password: 'evident2026',
    role: 'admin',
    title: 'Registrar & System Administrator',
    status: 'active',
    lastActive: '2026-12-14T17:40:00+05:30',
    initials: 'MI',
    accent: '#414F2B',
  },
  {
    id: 'u-hod-mech',
    name: 'Kavita Deshmukh',
    email: 'kavita.deshmukh@demo-polytechnic.edu.in',
    password: 'evident2026',
    role: 'hod',
    title: 'Head, Mechanical Engineering',
    departmentId: 'MECH',
    status: 'active',
    lastActive: '2026-12-14T15:20:00+05:30',
    initials: 'KD',
    accent: '#8A6A3F',
  },
  {
    id: 'u-hod-civil',
    name: 'Arjun Nair',
    email: 'arjun.nair@demo-polytechnic.edu.in',
    password: 'evident2026',
    role: 'hod',
    title: 'Head, Civil Engineering',
    departmentId: 'CIVIL',
    status: 'active',
    lastActive: '2026-12-13T11:05:00+05:30',
    initials: 'AN',
    accent: '#A76A4F',
  },
  {
    id: 'u-hod-elec',
    name: 'Sneha Kulkarni',
    email: 'sneha.kulkarni@demo-polytechnic.edu.in',
    password: 'evident2026',
    role: 'hod',
    title: 'Head, Electrical Engineering',
    departmentId: 'ELEC',
    status: 'active',
    lastActive: '2026-12-12T14:30:00+05:30',
    initials: 'SK',
    accent: '#BA9655',
  },
  {
    id: 'u-hod-entc',
    name: 'Imran Shaikh',
    email: 'imran.shaikh@demo-polytechnic.edu.in',
    password: 'evident2026',
    role: 'hod',
    title: 'Head, Electronics & Telecommunication',
    departmentId: 'ENTC',
    status: 'active',
    lastActive: '2026-12-12T10:15:00+05:30',
    initials: 'IS',
    accent: '#5C7556',
  },
  {
    id: 'u-iqac',
    name: 'Nikhil Verma',
    email: 'nikhil.verma@demo-polytechnic.edu.in',
    password: 'evident2026',
    role: 'coordinator',
    title: 'IQAC Officer',
    status: 'active',
    lastActive: '2026-12-11T16:05:00+05:30',
    initials: 'NV',
    accent: '#788B50',
  },
  {
    id: 'u-admin-2',
    name: 'Deepa Menon',
    email: 'deepa.menon@demo-polytechnic.edu.in',
    password: 'evident2026',
    role: 'admin',
    title: 'Office Superintendent',
    status: 'inactive',
    lastActive: '2026-11-02T09:25:00+05:30',
    initials: 'DM',
    accent: '#6D7465',
  },
];

const EXCERPTS: Record<string, string> = {
  'd-cse-attain-4': `DEMO POLYTECHNIC · COMPUTER ENGINEERING
COURSE OUTCOME ATTAINMENT REPORT — SEMESTER 4
Data Structures & Algorithms (22317) · Academic year 2025–26

CO1  78%   Target 65%   Met
CO2  82%   Target 65%   Met (recalculated from question-wise marks: 68%)
CO3  74%   Target 65%   Met
CO4  69%   Target 65%   Met

Method note: CO2 is calculated from the best of two attempts. The approved method uses the weighted average of internal assessment and end-semester marks. Direct attainment only; indirect survey not included.
Synthetic demonstration record.`,
  'd-cse-lab-old': `DEMO POLYTECHNIC · COMPUTER ENGINEERING
LABORATORY INVENTORY — COMPUTER LABS (2024)
Computer Lab A · Computer Lab B · Network Lab

Desktop systems ................ 48
Network switches ............... 08
Projectors ..................... 04
Last physical verification ..... 12 August 2024

Note: The 2025 procurement of 14 desktops and 4 GPU workstations is not reflected in this sheet.`,
  'd-cse-lab-v2': `DEMO POLYTECHNIC · COMPUTER ENGINEERING
LABORATORY INVENTORY — COMPUTER LABS (2025, revision 2)
Computer Lab A · Computer Lab B · Network Lab · AI & Data Lab

Desktop systems ................ 62
GPU workstations ............... 04
Network switches ............... 12
Projectors ..................... 05
Last physical verification ..... 12 December 2026

Equipment condition: 58 units serviceable, 4 marked for disposal. Asset register reference CE/ASSET/2026/14. Utilisation log attached for Odd Semester 2026–27.`,
  'd-cse-newsletter': `COMPUTER ENGINEERING · DEPARTMENT NEWSLETTER (DRAFT)
Volume 3 · 2026

Highlights: student hackathon, alumni talk, new AI & Data Lab.
No measurable improvement outcome, baseline target or follow-up action is recorded in this draft.`,
  'd-entc-feedback': `ELECTRONICS & TELECOMMUNICATION
STUDENT FEEDBACK — 2025–26

Feedback was collected verbally during class committee meetings. A written summary, response count and action-taken report are not attached. A scanned attendance sheet from one section is included.`,
  'd-mech-fac-2': `MECHANICAL ENGINEERING
FACULTY QUALIFICATION CERTIFICATES — SCANNED COPY

Contains degree certificates and experience letters for six faculty members. Pages are rotated and partially clipped. This file appears to duplicate the consolidated signed PDF already in the library.`,
};

type DocInput = {
  id: string;
  title: string;
  fileName: string;
  fileType: EvidenceFileType;
  sizeKb: number;
  dept: string;
  crit: CriterionId;
  subItem: string;
  category: string;
  date: string;
  uploadedAt: string;
  uploadedBy?: string;
  status: EvidenceDoc['status'];
  confidence: number;
  version?: number;
  pages?: number;
  flagged?: EvidenceDoc['flagged'];
  supportsGapId?: string;
  excerpt?: string;
  description?: string;
  semester?: string;
  reviewFlag?: EvidenceDoc['reviewFlag'];
};

const deptName = (id: string) =>
  id === 'INST' ? 'Institution-wide' : DEPARTMENTS.find((d) => d.id === id)?.name ?? id;

const defaultExcerpt = (d: DocInput) => `DEMO POLYTECHNIC · ${deptName(d.dept).toUpperCase()}
${CRITERION_MAP[d.crit].name.toUpperCase()}

Document: ${d.title}
Evidence date: ${d.date} · Academic year 2025–26
Sub-item: ${d.subItem}

This synthetic demonstration record contains structured evidence for “${d.subItem}”. Key observations, signatures and tabulated values are reproduced here to exercise the extraction and human-review workflow. No real student, faculty or institutional record is included.`;

function makeDoc(d: DocInput): EvidenceDoc {
  return {
    id: d.id,
    title: d.title,
    fileName: d.fileName,
    fileType: d.fileType,
    sizeKb: d.sizeKb,
    departmentId: d.dept,
    criterionId: d.crit,
    subItem: d.subItem,
    academicYear: '2025-26',
    semester: d.semester ?? 'Annual',
    category: d.category,
    evidenceDate: d.date,
    uploadedAt: d.uploadedAt,
    uploadedBy: d.uploadedBy ?? 'Ananya Rao',
    status: d.status,
    confidence: d.confidence,
    version: d.version ?? 1,
    reviewer: d.status === 'verified' ? 'Ananya Rao' : d.status === 'review' ? undefined : undefined,
    description:
      d.description ??
      `Synthetic ${d.category.toLowerCase()} evidence for ${deptName(d.dept)} — ${CRITERION_MAP[d.crit].shortName}.`,
    excerpt: d.excerpt ?? EXCERPTS[d.id] ?? defaultExcerpt(d),
    pages: d.pages ?? 6,
    flagged: d.flagged,
    supportsGapId: d.supportsGapId,
    reviewFlag: d.reviewFlag,
    uploadSource: 'web',
    extractionNote: 'Text extraction simulated for prototype',
    isDemoSeed: true,
  };
}

export const DOCS: EvidenceDoc[] = [
  // Computer Engineering
  makeDoc({
    id: 'd-cse-attain-4', title: 'CO–PO Attainment — Semester 4 (Data Structures)', fileName: 'CO_PO_Attainment_Semester_4.xlsx', fileType: 'xlsx', sizeKb: 184, dept: 'CSE', crit: 'C3', subItem: 'C3.2 · CO attainment calculations', category: 'Attainment sheet', date: '2026-11-28', uploadedAt: '2026-12-15T09:42:00+05:30', uploadedBy: 'Rohan Mehta', status: 'review', confidence: 91, version: 2, pages: 4, flagged: 'inconsistent', semester: 'Semester 4', description: 'Semester 4 CO–PO attainment workbook submitted for Criterion 3 review. CO2 is flagged as inconsistent with the approved calculation method.', reviewFlag: 'escalated',
  }),
  makeDoc({ id: 'd-cse-qbank', title: 'Question Bank & Blueprint — Semester 4', fileName: 'CO1_CO2_Question_Bank_Sem4.pdf', fileType: 'pdf', sizeKb: 642, dept: 'CSE', crit: 'C3', subItem: 'C3.2 · CO attainment calculations', category: 'Assessment record', date: '2026-11-18', uploadedAt: '2026-11-19T11:15:00+05:30', status: 'verified', confidence: 95, pages: 18, semester: 'Semester 4' }),
  makeDoc({ id: 'd-cse-attendance', title: 'Student Attendance Register — Semester 3', fileName: 'Student_Attendance_Sem3.xlsx', fileType: 'xlsx', sizeKb: 212, dept: 'CSE', crit: 'C4', subItem: 'C4.2 · Academic performance and progression', category: 'Attendance record', date: '2026-10-30', uploadedAt: '2026-11-02T10:20:00+05:30', uploadedBy: 'Rohan Mehta', status: 'verified', confidence: 93, pages: 3, semester: 'Semester 3' }),
  makeDoc({ id: 'd-cse-fac-qual', title: 'Faculty Qualification Register — Computer Engineering', fileName: 'Faculty_Qualifications_CSE.pdf', fileType: 'pdf', sizeKb: 1840, dept: 'CSE', crit: 'C5', subItem: 'C5.1 · Faculty qualification and appointment records', category: 'Faculty qualification', date: '2026-11-10', uploadedAt: '2026-11-12T15:05:00+05:30', uploadedBy: 'Rohan Mehta', status: 'verified', confidence: 96, pages: 34 }),
  makeDoc({ id: 'd-cse-fac-fdp', title: 'Faculty Development & Contribution Matrix 2025–26', fileName: 'Faculty_FDP_Contributions_2025.docx', fileType: 'docx', sizeKb: 328, dept: 'CSE', crit: 'C5', subItem: 'C5.2 · Faculty development and contribution matrix', category: 'Faculty contribution', date: '2026-11-08', uploadedAt: '2026-11-13T09:30:00+05:30', status: 'verified', confidence: 92, pages: 9 }),
  makeDoc({ id: 'd-cse-lab-old', title: 'Computer Laboratory Inventory 2024', fileName: 'Lab_Inventory_Computer_Labs_2024.xlsx', fileType: 'xlsx', sizeKb: 96, dept: 'CSE', crit: 'C6', subItem: 'C6.1 · Laboratory inventory and utilisation', category: 'Infrastructure record', date: '2024-08-12', uploadedAt: '2026-10-18T12:00:00+05:30', uploadedBy: 'Rohan Mehta', status: 'review', confidence: 84, version: 1, pages: 2, flagged: 'outdated' }),
  makeDoc({ id: 'd-cse-lab-v2', title: 'Computer Laboratory Inventory 2025 (v2)', fileName: 'Lab_Inventory_Computer_Labs_2025_v2.xlsx', fileType: 'xlsx', sizeKb: 142, dept: 'CSE', crit: 'C6', subItem: 'C6.1 · Laboratory inventory and utilisation', category: 'Infrastructure record', date: '2026-12-12', uploadedAt: '2026-12-14T16:20:00+05:30', uploadedBy: 'Rohan Mehta', status: 'review', confidence: 88, version: 2, pages: 3, flagged: 'conflict', supportsGapId: 'G-003' }),
  makeDoc({ id: 'd-cse-feedback', title: 'Student Feedback Analysis — Computer Engineering 2025', fileName: 'Student_Feedback_Analysis_2025.pdf', fileType: 'pdf', sizeKb: 786, dept: 'CSE', crit: 'C8', subItem: 'C8.1 · Student feedback and action taken', category: 'Student feedback', date: '2026-11-05', uploadedAt: '2026-11-08T13:10:00+05:30', status: 'verified', confidence: 90, pages: 14 }),
  makeDoc({ id: 'd-cse-lab-manual', title: 'Data Structures Laboratory Manual 2025–26', fileName: 'DSA_Lab_Manual_2025.pdf', fileType: 'pdf', sizeKb: 1250, dept: 'CSE', crit: 'C2', subItem: 'C2.3 · Laboratory manuals and practice', category: 'Laboratory manual', date: '2026-08-20', uploadedAt: '2026-10-12T10:40:00+05:30', status: 'verified', confidence: 94, pages: 52 }),
  makeDoc({ id: 'd-cse-placement', title: 'Placement & Internship Records — Computer Engineering 2025', fileName: 'Placement_Internship_Records_2025.xlsx', fileType: 'xlsx', sizeKb: 268, dept: 'CSE', crit: 'C4', subItem: 'C4.3 · Placement, internship and achievement records', category: 'Placement record', date: '2026-10-25', uploadedAt: '2026-11-03T16:45:00+05:30', status: 'verified', confidence: 92, pages: 5 }),
  makeDoc({ id: 'd-cse-attain-3', title: 'CO–PO Attainment — Semester 3', fileName: 'CO_PO_Attainment_Semester_3.xlsx', fileType: 'xlsx', sizeKb: 176, dept: 'CSE', crit: 'C3', subItem: 'C3.2 · CO attainment calculations', category: 'Attainment sheet', date: '2026-09-28', uploadedAt: '2026-10-09T11:00:00+05:30', status: 'verified', confidence: 89, pages: 4, semester: 'Semester 3' }),
  makeDoc({ id: 'd-cse-newsletter', title: 'Department Newsletter 2026 (Draft)', fileName: 'Department_Newsletter_Draft.docx', fileType: 'docx', sizeKb: 2140, dept: 'CSE', crit: 'C7', subItem: 'C7.2 · Implementation evidence', category: 'Continuous improvement', date: '2026-12-02', uploadedAt: '2026-12-03T17:25:00+05:30', status: 'review', confidence: 58, pages: 8, flagged: 'low_confidence' }),
  makeDoc({ id: 'd-cse-smart-class', title: 'Smart Classroom Usage Log — Odd Semester 2026–27', fileName: 'Smart_Classroom_Usage_Log.pdf', fileType: 'pdf', sizeKb: 420, dept: 'CSE', crit: 'C6', subItem: 'C6.3 · Technical support and learning resources', category: 'Infrastructure record', date: '2026-11-20', uploadedAt: '2026-11-22T14:00:00+05:30', status: 'verified', confidence: 87, pages: 6 }),

  // Mechanical Engineering
  makeDoc({ id: 'd-mech-attain-4', title: 'CO–PO Attainment — Mechanical Semester 4', fileName: 'CO_PO_Attainment_Semester_4_Mech.xlsx', fileType: 'xlsx', sizeKb: 172, dept: 'MECH', crit: 'C3', subItem: 'C3.2 · CO attainment calculations', category: 'Attainment sheet', date: '2026-11-21', uploadedAt: '2026-11-23T11:20:00+05:30', uploadedBy: 'Kavita Deshmukh', status: 'verified', confidence: 91, pages: 4, semester: 'Semester 4' }),
  makeDoc({ id: 'd-mech-thermal-manual', title: 'Thermal Engineering Laboratory Manual', fileName: 'Thermal_Engineering_Lab_Manual.docx', fileType: 'docx', sizeKb: 980, dept: 'MECH', crit: 'C2', subItem: 'C2.3 · Laboratory manuals and practice', category: 'Laboratory manual', date: '2026-08-14', uploadedAt: '2026-10-14T09:50:00+05:30', status: 'verified', confidence: 90, pages: 44 }),
  makeDoc({ id: 'd-mech-fac-1', title: 'Faculty Qualification Records — Mechanical (Signed)', fileName: 'Faculty_Qualifications_Mechanical.pdf', fileType: 'pdf', sizeKb: 1910, dept: 'MECH', crit: 'C5', subItem: 'C5.1 · Faculty qualification and appointment records', category: 'Faculty qualification', date: '2026-11-04', uploadedAt: '2026-11-06T10:10:00+05:30', uploadedBy: 'Kavita Deshmukh', status: 'verified', confidence: 94, pages: 31 }),
  makeDoc({ id: 'd-mech-fac-2', title: 'Faculty Certificates — Mechanical (Scanned Copy)', fileName: 'Faculty_Certificates_Duplicate.pdf', fileType: 'pdf', sizeKb: 1850, dept: 'MECH', crit: 'C5', subItem: 'C5.1 · Faculty qualification and appointment records', category: 'Faculty qualification', date: '2026-11-04', uploadedAt: '2026-12-08T15:35:00+05:30', uploadedBy: 'Kavita Deshmukh', status: 'review', confidence: 79, version: 2, pages: 31, flagged: 'duplicate' }),
  makeDoc({ id: 'd-mech-lab-2023', title: 'Thermal Laboratory Equipment List (2023)', fileName: 'Lab_Inventory_Thermal_Lab_2023.xlsx', fileType: 'xlsx', sizeKb: 88, dept: 'MECH', crit: 'C6', subItem: 'C6.1 · Laboratory inventory and utilisation', category: 'Infrastructure record', date: '2023-07-22', uploadedAt: '2026-10-20T16:30:00+05:30', uploadedBy: 'Kavita Deshmukh', status: 'review', confidence: 82, pages: 2, flagged: 'outdated' }),
  makeDoc({ id: 'd-mech-industry-visit', title: 'Industry Visit & Expert Lecture Reports 2025–26', fileName: 'Industry_Visit_Report_2025.pdf', fileType: 'pdf', sizeKb: 720, dept: 'MECH', crit: 'C7', subItem: 'C7.2 · Implementation evidence', category: 'Continuous improvement', date: '2026-10-10', uploadedAt: '2026-10-22T13:15:00+05:30', status: 'verified', confidence: 86, pages: 11 }),
  makeDoc({ id: 'd-mech-attendance', title: 'Student Attendance Summary — Mechanical Semester 4', fileName: 'Student_Attendance_Sem4_Mech.xlsx', fileType: 'xlsx', sizeKb: 198, dept: 'MECH', crit: 'C4', subItem: 'C4.2 · Academic performance and progression', category: 'Attendance record', date: '2026-10-28', uploadedAt: '2026-11-01T10:05:00+05:30', status: 'verified', confidence: 91, pages: 3, semester: 'Semester 4' }),
  makeDoc({ id: 'd-mech-placement', title: 'Placement Records — Mechanical Engineering 2025', fileName: 'Placement_Records_Mechanical_2025.xlsx', fileType: 'xlsx', sizeKb: 244, dept: 'MECH', crit: 'C4', subItem: 'C4.3 · Placement, internship and achievement records', category: 'Placement record', date: '2026-11-15', uploadedAt: '2026-11-18T12:30:00+05:30', uploadedBy: 'Kavita Deshmukh', status: 'verified', confidence: 90, pages: 5 }),
  makeDoc({ id: 'd-mech-feedback', title: 'Student Feedback Report — Mechanical Engineering 2025', fileName: 'Student_Feedback_Mechanical_2025.pdf', fileType: 'pdf', sizeKb: 610, dept: 'MECH', crit: 'C8', subItem: 'C8.1 · Student feedback and action taken', category: 'Student feedback', date: '2026-11-02', uploadedAt: '2026-11-07T14:50:00+05:30', status: 'verified', confidence: 87, pages: 10 }),

  // Civil Engineering
  makeDoc({ id: 'd-civil-attain-4', title: 'CO–PO Attainment — Civil Semester 4', fileName: 'CO_PO_Attainment_Semester_4_Civil.xlsx', fileType: 'xlsx', sizeKb: 168, dept: 'CIVIL', crit: 'C3', subItem: 'C3.2 · CO attainment calculations', category: 'Attainment sheet', date: '2026-11-12', uploadedAt: '2026-11-16T11:40:00+05:30', uploadedBy: 'Arjun Nair', status: 'verified', confidence: 89, pages: 4, semester: 'Semester 4' }),
  makeDoc({ id: 'd-civil-survey-manual', title: 'Surveying Laboratory Manual 2025–26', fileName: 'Surveying_Lab_Manual_2025.pdf', fileType: 'pdf', sizeKb: 1120, dept: 'CIVIL', crit: 'C2', subItem: 'C2.3 · Laboratory manuals and practice', category: 'Laboratory manual', date: '2026-08-18', uploadedAt: '2026-10-15T09:25:00+05:30', status: 'verified', confidence: 88, pages: 48 }),
  makeDoc({ id: 'd-civil-fac', title: 'Faculty Qualification Dossier — Civil Engineering', fileName: 'Faculty_Qualifications_Civil.pdf', fileType: 'pdf', sizeKb: 1620, dept: 'CIVIL', crit: 'C5', subItem: 'C5.1 · Faculty qualification and appointment records', category: 'Faculty qualification', date: '2026-11-01', uploadedAt: '2026-11-05T15:10:00+05:30', uploadedBy: 'Arjun Nair', status: 'verified', confidence: 93, pages: 28 }),
  makeDoc({ id: 'd-civil-lab', title: 'Civil Laboratory Inventory & Calibration Register', fileName: 'Lab_Inventory_Civil_2025.xlsx', fileType: 'xlsx', sizeKb: 132, dept: 'CIVIL', crit: 'C6', subItem: 'C6.1 · Laboratory inventory and utilisation', category: 'Infrastructure record', date: '2026-10-16', uploadedAt: '2026-10-19T11:00:00+05:30', status: 'verified', confidence: 85, pages: 4 }),
  makeDoc({ id: 'd-civil-site-visit', title: 'Site Visit & Field Training Reports 2025–26', fileName: 'Site_Visit_Reports_2025.pdf', fileType: 'pdf', sizeKb: 890, dept: 'CIVIL', crit: 'C7', subItem: 'C7.2 · Implementation evidence', category: 'Continuous improvement', date: '2026-10-22', uploadedAt: '2026-10-26T15:35:00+05:30', status: 'verified', confidence: 86, pages: 16 }),
  makeDoc({ id: 'd-civil-feedback', title: 'Student Feedback Summary — Civil Engineering 2025', fileName: 'Student_Feedback_Civil_2025.pdf', fileType: 'pdf', sizeKb: 540, dept: 'CIVIL', crit: 'C8', subItem: 'C8.1 · Student feedback and action taken', category: 'Student feedback', date: '2026-11-06', uploadedAt: '2026-11-10T10:45:00+05:30', status: 'verified', confidence: 83, pages: 9 }),
  makeDoc({ id: 'd-civil-attendance', title: 'Attendance & Progression Record — Civil Semester 4', fileName: 'Student_Attendance_Sem4_Civil.xlsx', fileType: 'xlsx', sizeKb: 190, dept: 'CIVIL', crit: 'C4', subItem: 'C4.2 · Academic performance and progression', category: 'Attendance record', date: '2026-10-30', uploadedAt: '2026-11-04T09:30:00+05:30', status: 'verified', confidence: 89, pages: 3, semester: 'Semester 4' }),

  // Electrical Engineering
  makeDoc({ id: 'd-elec-attain-4', title: 'CO–PO Attainment — Electrical Semester 4', fileName: 'CO_PO_Attainment_Semester_4_Elec.xlsx', fileType: 'xlsx', sizeKb: 171, dept: 'ELEC', crit: 'C3', subItem: 'C3.2 · CO attainment calculations', category: 'Attainment sheet', date: '2026-11-10', uploadedAt: '2026-11-14T10:20:00+05:30', uploadedBy: 'Sneha Kulkarni', status: 'verified', confidence: 90, pages: 4, semester: 'Semester 4' }),
  makeDoc({ id: 'd-elec-machines-manual', title: 'Electrical Machines Laboratory Manual', fileName: 'Electrical_Machines_Lab_Manual.docx', fileType: 'docx', sizeKb: 860, dept: 'ELEC', crit: 'C2', subItem: 'C2.3 · Laboratory manuals and practice', category: 'Laboratory manual', date: '2026-08-16', uploadedAt: '2026-10-16T13:25:00+05:30', status: 'verified', confidence: 88, pages: 40 }),
  makeDoc({ id: 'd-elec-fac', title: 'Faculty Qualification Records — Electrical Engineering', fileName: 'Faculty_Qualifications_Electrical.pdf', fileType: 'pdf', sizeKb: 1490, dept: 'ELEC', crit: 'C5', subItem: 'C5.1 · Faculty qualification and appointment records', category: 'Faculty qualification', date: '2026-11-03', uploadedAt: '2026-11-06T16:00:00+05:30', uploadedBy: 'Sneha Kulkarni', status: 'verified', confidence: 94, pages: 26 }),
  makeDoc({ id: 'd-elec-lab-2024', title: 'Electrical Machines Laboratory Inventory 2024', fileName: 'Lab_Inventory_Electrical_2024.xlsx', fileType: 'xlsx', sizeKb: 94, dept: 'ELEC', crit: 'C6', subItem: 'C6.1 · Laboratory inventory and utilisation', category: 'Infrastructure record', date: '2024-09-05', uploadedAt: '2026-10-21T10:15:00+05:30', uploadedBy: 'Sneha Kulkarni', status: 'verified', confidence: 84, pages: 2, flagged: 'outdated' }),
  makeDoc({ id: 'd-elec-training', title: 'Industrial Training & Placement Records — Electrical 2025', fileName: 'Industrial_Training_Records_2025.pdf', fileType: 'pdf', sizeKb: 670, dept: 'ELEC', crit: 'C4', subItem: 'C4.3 · Placement, internship and achievement records', category: 'Placement record', date: '2026-10-28', uploadedAt: '2026-11-05T11:30:00+05:30', status: 'verified', confidence: 87, pages: 12 }),
  makeDoc({ id: 'd-elec-feedback', title: 'Student Feedback & Action Taken — Electrical 2025', fileName: 'Student_Feedback_Electrical_2025.pdf', fileType: 'pdf', sizeKb: 520, dept: 'ELEC', crit: 'C8', subItem: 'C8.1 · Student feedback and action taken', category: 'Student feedback', date: '2026-11-01', uploadedAt: '2026-11-09T14:10:00+05:30', status: 'verified', confidence: 82, pages: 8 }),

  // Electronics & Telecommunication
  makeDoc({ id: 'd-entc-attain-4', title: 'CO–PO Attainment — E&TC Semester 4', fileName: 'CO_PO_Attainment_Semester_4_ENTC.xlsx', fileType: 'xlsx', sizeKb: 173, dept: 'ENTC', crit: 'C3', subItem: 'C3.2 · CO attainment calculations', category: 'Attainment sheet', date: '2026-11-14', uploadedAt: '2026-11-17T15:25:00+05:30', uploadedBy: 'Imran Shaikh', status: 'verified', confidence: 87, pages: 4, semester: 'Semester 4' }),
  makeDoc({ id: 'd-entc-comm-manual', title: 'Communication Systems Laboratory Manual', fileName: 'Communication_Systems_Lab_Manual.pdf', fileType: 'pdf', sizeKb: 1050, dept: 'ENTC', crit: 'C2', subItem: 'C2.3 · Laboratory manuals and practice', category: 'Laboratory manual', date: '2026-08-21', uploadedAt: '2026-10-17T10:35:00+05:30', status: 'verified', confidence: 86, pages: 46 }),
  makeDoc({ id: 'd-entc-fac', title: 'Faculty Qualification Register — E&TC', fileName: 'Faculty_Qualifications_ENTC.pdf', fileType: 'pdf', sizeKb: 1730, dept: 'ENTC', crit: 'C5', subItem: 'C5.1 · Faculty qualification and appointment records', category: 'Faculty qualification', date: '2026-11-02', uploadedAt: '2026-11-05T09:40:00+05:30', uploadedBy: 'Imran Shaikh', status: 'verified', confidence: 93, pages: 29 }),
  makeDoc({ id: 'd-entc-lab', title: 'Electronics Laboratory Inventory 2025', fileName: 'Lab_Inventory_ENTC_2025.xlsx', fileType: 'xlsx', sizeKb: 124, dept: 'ENTC', crit: 'C6', subItem: 'C6.1 · Laboratory inventory and utilisation', category: 'Infrastructure record', date: '2026-10-18', uploadedAt: '2026-10-23T12:20:00+05:30', status: 'verified', confidence: 86, pages: 3 }),
  makeDoc({ id: 'd-entc-place', title: 'Placement Records — E&TC 2025', fileName: 'Placement_Records_ENTC_2025.xlsx', fileType: 'xlsx', sizeKb: 232, dept: 'ENTC', crit: 'C4', subItem: 'C4.3 · Placement, internship and achievement records', category: 'Placement record', date: '2026-11-08', uploadedAt: '2026-11-12T16:15:00+05:30', uploadedBy: 'Imran Shaikh', status: 'verified', confidence: 90, pages: 5 }),
  makeDoc({ id: 'd-entc-place-old', title: 'Placement Records — E&TC (2024 Draft)', fileName: 'Placement_Records_ENTC_2024_draft.xlsx', fileType: 'xlsx', sizeKb: 188, dept: 'ENTC', crit: 'C4', subItem: 'C4.3 · Placement, internship and achievement records', category: 'Placement record', date: '2025-10-30', uploadedAt: '2026-10-25T11:55:00+05:30', uploadedBy: 'Imran Shaikh', status: 'archived', confidence: 76, version: 1, pages: 4, flagged: 'conflict', description: 'Superseded draft retained in the archive for traceability.' }),
  makeDoc({ id: 'd-entc-feedback', title: 'Student Feedback Notes — E&TC 2025–26', fileName: 'Student_Feedback_ENTC_2025.pdf', fileType: 'pdf', sizeKb: 310, dept: 'ENTC', crit: 'C8', subItem: 'C8.1 · Student feedback and action taken', category: 'Student feedback', date: '2026-12-01', uploadedAt: '2026-12-04T11:30:00+05:30', uploadedBy: 'Imran Shaikh', status: 'review', confidence: 55, pages: 3, flagged: 'low_confidence' }),
  makeDoc({ id: 'd-entc-attendance', title: 'Student Attendance Register — E&TC Semester 4', fileName: 'Student_Attendance_Sem4_ENTC.xlsx', fileType: 'xlsx', sizeKb: 186, dept: 'ENTC', crit: 'C4', subItem: 'C4.2 · Academic performance and progression', category: 'Attendance record', date: '2026-10-29', uploadedAt: '2026-11-02T15:05:00+05:30', status: 'verified', confidence: 88, pages: 3, semester: 'Semester 4' }),

  // Institution-wide
  makeDoc({ id: 'd-inst-vision', title: 'Vision, Mission & PEO Statements — Approved', fileName: 'Vision_Mission_Statement_Institute.pdf', fileType: 'pdf', sizeKb: 480, dept: 'INST', crit: 'C1', subItem: 'C1.1 · Approved vision and mission statements', category: 'Policy document', date: '2026-09-12', uploadedAt: '2026-10-06T10:10:00+05:30', uploadedBy: 'Meera Iyer', status: 'verified', confidence: 94, pages: 8 }),
  makeDoc({ id: 'd-inst-antiragging', title: 'Anti-Ragging Committee Minutes & Policy 2025–26', fileName: 'Anti_Ragging_Policy_2025.pdf', fileType: 'pdf', sizeKb: 360, dept: 'INST', crit: 'C8', subItem: 'C8.3 · Grievance and welfare mechanisms', category: 'Policy document', date: '2026-11-20', uploadedAt: '2026-11-22T11:10:00+05:30', uploadedBy: 'Meera Iyer', status: 'verified', confidence: 94, pages: 7 }),
  makeDoc({ id: 'd-inst-grievance', title: 'Grievance Redressal Annual Report 2025', fileName: 'Grievance_Redressal_Annual_Report_2025.pdf', fileType: 'pdf', sizeKb: 510, dept: 'INST', crit: 'C8', subItem: 'C8.3 · Grievance and welfare mechanisms', category: 'Institutional report', date: '2026-11-10', uploadedAt: '2026-11-11T15:20:00+05:30', uploadedBy: 'Meera Iyer', status: 'verified', confidence: 90, pages: 12 }),
  makeDoc({ id: 'd-inst-iqac', title: 'Internal Quality Assurance Policy & Annual Plan', fileName: 'Internal_Quality_Assurance_Policy.pdf', fileType: 'pdf', sizeKb: 640, dept: 'INST', crit: 'C9', subItem: 'C9.3 · Internal quality assurance', category: 'Policy document', date: '2026-09-28', uploadedAt: '2026-10-08T14:15:00+05:30', uploadedBy: 'Meera Iyer', status: 'verified', confidence: 91, pages: 15 }),
  makeDoc({ id: 'd-inst-governing', title: 'Governing Body Minutes — Q3 2026', fileName: 'Governing_Body_Minutes_2025.docx', fileType: 'docx', sizeKb: 295, dept: 'INST', crit: 'C9', subItem: 'C9.1 · Governance and leadership records', category: 'Governance record', date: '2026-11-25', uploadedAt: '2026-12-01T10:00:00+05:30', uploadedBy: 'Meera Iyer', status: 'verified', confidence: 86, pages: 10 }),
  makeDoc({ id: 'd-inst-audit', title: 'Internal Audit & Budget Utilisation Report 2025–26', fileName: 'Internal_Audit_Report_2025.pdf', fileType: 'pdf', sizeKb: 880, dept: 'INST', crit: 'C9', subItem: 'C9.2 · Budget and financial management', category: 'Institutional report', date: '2026-11-18', uploadedAt: '2026-11-20T16:30:00+05:30', uploadedBy: 'Meera Iyer', status: 'verified', confidence: 90, pages: 22 }),
  makeDoc({ id: 'd-inst-bestpractices', title: 'Institutional Best Practices & Improvement Outcomes', fileName: 'Best_Practices_Continuous_Improvement.pdf', fileType: 'pdf', sizeKb: 740, dept: 'INST', crit: 'C7', subItem: 'C7.3 · Effectiveness review', category: 'Institutional report', date: '2026-11-06', uploadedAt: '2026-11-09T10:40:00+05:30', uploadedBy: 'Meera Iyer', status: 'verified', confidence: 89, pages: 18 }),
];

const GAP_DEFAULTS = {
  dueDate: '2026-12-22',
  assignedTo: undefined as string | undefined,
  linkedReplacementDocId: undefined as string | undefined,
  resolvedAt: undefined as string | undefined,
  appliedToScore: false,
  resolutionHistory: [] as Gap['resolutionHistory'],
};

export const GAPS: Gap[] = [
  {
    ...GAP_DEFAULTS,
    id: 'G-001',
    criterionId: 'C3',
    departmentId: 'CSE',
    title: 'Semester 4 CO2 attainment is overstated',
    requirement: 'Approved CO attainment calculation for Semester 4, with a verified, recalculated sheet for Data Structures & Algorithms.',
    currentCondition: 'The workbook reports CO2 at 82%. The validator recalculates 68% from question-wise marks using the configured weighted method. The sheet uses best-of-two attempts instead.',
    whyMatters: 'Criterion 3 expects consistent, reproducible attainment calculations. An overstated outcome weakens the credibility of the entire CO–PO–PSO chain and can lower the evaluated score.',
    recommendedAction: 'Recompute CO2 with the approved weighted method, add a signed calculation note, and upload the corrected workbook as linked replacement evidence. Verify it in Classification Review before resolving this gap.',
    priority: 'critical',
    category: 'inconsistent',
    marksPotential: 20,
    coverageDelta: 5,
    owner: 'Prof. Rohan Mehta',
    dueDate: '2026-12-19',
    status: 'open',
    evidenceDocIds: ['d-cse-attain-4'],
    createdAt: '2026-12-15T09:48:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-002',
    criterionId: 'C5',
    departmentId: 'ENTC',
    title: 'Qualification evidence missing for two visiting faculty',
    requirement: 'Verified qualification certificates and appointment records for every faculty member contributing to the program.',
    currentCondition: 'The faculty register lists 11 contributors. Qualification certificates are present for 9. Two visiting faculty members have appointment letters but no qualification evidence.',
    whyMatters: 'Faculty qualification is a core input to Criterion 5 and to the program’s eligibility file. Incomplete records create a visible audit question during expert review.',
    recommendedAction: 'Collect attested qualification certificates and signed appointment letters for both visiting faculty. Upload as one consolidated PDF tagged to Criterion 5 for E&TC.',
    priority: 'critical',
    category: 'missing',
    marksPotential: 15,
    coverageDelta: 5,
    owner: 'Prof. Imran Shaikh',
    dueDate: '2026-12-18',
    status: 'open',
    evidenceDocIds: ['d-entc-fac'],
    createdAt: '2026-12-12T14:10:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-003',
    criterionId: 'C6',
    departmentId: 'CSE',
    title: 'Computer laboratory inventory is outdated',
    requirement: 'Current laboratory inventory reconciled with the fixed-asset register and utilisation record for 2025–26.',
    currentCondition: 'The verified inventory sheet is from August 2024 and omits 14 desktops and 4 GPU workstations. A 2025 revision (v2) was uploaded but is still awaiting review and conflicts with the older version.',
    whyMatters: 'Criterion 6 evaluates current facilities. An outdated inventory understates available infrastructure and creates a version conflict in the evidence library.',
    recommendedAction: 'Review the v2 inventory against the asset register. Verify v2 and archive the 2024 sheet in Duplicate & Version Conflicts, then resolve this gap.',
    priority: 'high',
    category: 'outdated',
    marksPotential: 10,
    coverageDelta: 5,
    owner: 'Prof. Rohan Mehta',
    dueDate: '2026-12-20',
    status: 'open',
    evidenceDocIds: ['d-cse-lab-old', 'd-cse-lab-v2'],
    createdAt: '2026-12-14T16:32:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-004',
    criterionId: 'C6',
    departmentId: 'MECH',
    title: 'Thermal laboratory equipment list not updated after 2023',
    requirement: 'Equipment inventory reflecting purchases, commissioning and utilisation up to the current academic year.',
    currentCondition: 'The latest available list is dated July 2023. A heat-exchanger test rig and two universal testing attachments purchased in 2025 are not recorded.',
    whyMatters: 'Missing current equipment evidence reduces the facilities score and can prompt expert reviewers to question utilisation claims.',
    recommendedAction: 'Prepare a 2025–26 inventory with asset numbers, commissioning dates and utilisation logs. Upload it linked to this gap.',
    priority: 'high',
    category: 'outdated',
    marksPotential: 9,
    coverageDelta: 4,
    owner: 'Prof. Kavita Deshmukh',
    dueDate: '2026-12-21',
    status: 'open',
    evidenceDocIds: ['d-mech-lab-2023'],
    createdAt: '2026-12-12T11:20:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-005',
    criterionId: 'C8',
    departmentId: 'ENTC',
    title: 'Student feedback summary missing for 2025–26',
    requirement: 'Written student feedback summary with response count, analysis and action-taken report.',
    currentCondition: 'Only informal feedback notes are available. The file was classified with low similarity to Criterion 8 and has no structured summary.',
    whyMatters: 'Student feedback is a direct input to Criterion 8. Without a verified summary, the institution cannot demonstrate that student voice led to action.',
    recommendedAction: 'Prepare a semester-wise feedback summary with response rates, key findings and action taken. Upload and classify it under Criterion 8.',
    priority: 'high',
    category: 'incomplete',
    marksPotential: 6,
    coverageDelta: 3,
    owner: 'Prof. Imran Shaikh',
    dueDate: '2026-12-22',
    status: 'open',
    evidenceDocIds: ['d-entc-feedback'],
    createdAt: '2026-12-09T10:15:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-006',
    criterionId: 'C7',
    departmentId: 'CSE',
    title: 'Newsletter draft lacks measurable improvement outcome',
    requirement: 'Evidence linking a continuous-improvement action to a baseline, an intervention and a reviewed result.',
    currentCondition: 'The draft newsletter describes activities but does not record a target, baseline or follow-up review. Classification similarity is low because it is promotional rather than analytical.',
    whyMatters: 'Criterion 7 looks for evidence of a improvement loop, not only communication activity.',
    recommendedAction: 'Replace with an improvement case study: problem, baseline, action, result and committee review. Keep the newsletter as supporting material.',
    priority: 'medium',
    category: 'incomplete',
    marksPotential: 3,
    coverageDelta: 2,
    owner: 'Prof. Rohan Mehta',
    dueDate: '2026-12-26',
    status: 'open',
    evidenceDocIds: ['d-cse-newsletter'],
    createdAt: '2026-12-08T16:40:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-007',
    criterionId: 'C4',
    departmentId: 'CSE',
    title: 'Semester 5 attendance register not digitised',
    requirement: 'Digitised attendance and progression record for each active semester.',
    currentCondition: 'Attendance registers are available for Semesters 3 and 4 only. Semester 5 is maintained in a physical register.',
    whyMatters: 'Gaps in the student-performance time series weaken progression analysis and reduce traceability.',
    recommendedAction: 'Digitise the Semester 5 register using the standard template and upload it to Criterion 4.',
    priority: 'medium',
    category: 'missing',
    marksPotential: 1,
    coverageDelta: 2,
    owner: 'Prof. Rohan Mehta',
    dueDate: '2026-12-28',
    status: 'open',
    evidenceDocIds: ['d-cse-attendance'],
    createdAt: '2026-12-07T09:30:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-008',
    criterionId: 'C3',
    departmentId: 'MECH',
    title: 'CO targets for Manufacturing Processes carried forward from 2024',
    requirement: 'Course-wise attainment targets approved for the current academic year.',
    currentCondition: 'The Semester 4 sheet reuses 2024 target values for three of five COs. The course committee approved revised targets in August but the sheet was not updated.',
    whyMatters: 'Targets must reflect the current course plan for attainment gaps to be interpreted correctly.',
    recommendedAction: 'Update the targets to the approved 2025–26 values, retain the calculation trail, and upload the revised sheet.',
    priority: 'medium',
    category: 'outdated',
    marksPotential: 6,
    coverageDelta: 3,
    owner: 'Prof. Kavita Deshmukh',
    dueDate: '2026-12-24',
    status: 'open',
    evidenceDocIds: ['d-mech-attain-4'],
    createdAt: '2026-12-06T14:05:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-009',
    criterionId: 'C5',
    departmentId: 'MECH',
    title: 'FDP participation records incomplete for 2025–26',
    requirement: 'Faculty-wise development activity record supported by certificates or attendance proof.',
    currentCondition: 'The contribution matrix lists 14 activities. Certificates are attached for 8, and dates for three entries do not match the certificates provided.',
    whyMatters: 'Criterion 5 rewards verified faculty development, not unsubstantiated claims.',
    recommendedAction: 'Reconcile the matrix with certificates, correct dates, and upload a consolidated appendix.',
    priority: 'medium',
    category: 'unverified',
    marksPotential: 5,
    coverageDelta: 3,
    owner: 'Prof. Kavita Deshmukh',
    dueDate: '2026-12-27',
    status: 'open',
    evidenceDocIds: [],
    createdAt: '2026-12-05T11:45:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-010',
    criterionId: 'C3',
    departmentId: 'CIVIL',
    title: 'CO3 attainment absent for Surveying course',
    requirement: 'Attainment for every approved CO of every course in the semester.',
    currentCondition: 'The Semester 4 workbook reports CO1, CO2 and CO4 for Surveying but leaves CO3 blank. Internal marks exist in the question-wise sheet.',
    whyMatters: 'An incomplete outcome set weakens both Criterion 3 and the continuous-improvement loop for the course.',
    recommendedAction: 'Compute CO3 from the available internal and end-semester marks using the approved method, then upload the corrected workbook.',
    priority: 'medium',
    category: 'incomplete',
    marksPotential: 6,
    coverageDelta: 3,
    owner: 'Prof. Arjun Nair',
    dueDate: '2026-12-25',
    status: 'open',
    evidenceDocIds: ['d-civil-attain-4'],
    createdAt: '2026-12-04T15:20:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-011',
    criterionId: 'C6',
    departmentId: 'CIVIL',
    title: 'Survey laboratory calibration certificates expired',
    requirement: 'Valid calibration certificates for precision equipment used in laboratory practice.',
    currentCondition: 'Total station and digital level calibration certificates expired in September 2026. The inventory sheet does not flag the expiry.',
    whyMatters: 'Criterion 6 expects functional, calibrated equipment and a maintained maintenance record.',
    recommendedAction: 'Complete recalibration, upload the new certificates and update the calibration register.',
    priority: 'medium',
    category: 'outdated',
    marksPotential: 5,
    coverageDelta: 3,
    owner: 'Prof. Arjun Nair',
    dueDate: '2026-12-27',
    status: 'open',
    evidenceDocIds: ['d-civil-lab'],
    createdAt: '2026-12-03T10:35:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-012',
    criterionId: 'C7',
    departmentId: 'CIVIL',
    title: 'Continuous improvement plan not signed by department committee',
    requirement: 'Approved department improvement plan with committee sign-off and follow-up review.',
    currentCondition: 'The plan is complete and activities are evidenced, but the approval page is unsigned and two follow-up review dates are blank.',
    whyMatters: 'Unsigned plans are treated as draft evidence and cannot show institutional ownership of improvement actions.',
    recommendedAction: 'Obtain committee sign-off, set review dates, and upload a signed copy linked to this gap.',
    priority: 'medium',
    category: 'unverified',
    marksPotential: 3,
    coverageDelta: 2,
    owner: 'Prof. Arjun Nair',
    dueDate: '2026-12-28',
    status: 'open',
    evidenceDocIds: ['d-civil-site-visit'],
    createdAt: '2026-12-02T16:10:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-013',
    criterionId: 'C5',
    departmentId: 'ELEC',
    title: 'Faculty contribution matrix incomplete for two faculty',
    requirement: 'Contribution record for every faculty member, including teaching load, mentoring and development activity.',
    currentCondition: 'Two recently joined faculty members are missing from the contribution matrix although they appear in the qualification register.',
    whyMatters: 'Incomplete coverage understates faculty contribution and makes the departmental profile internally inconsistent.',
    recommendedAction: 'Add both faculty members with verified teaching load and contribution entries, then upload the revised matrix.',
    priority: 'medium',
    category: 'incomplete',
    marksPotential: 5,
    coverageDelta: 2,
    owner: 'Prof. Sneha Kulkarni',
    dueDate: '2026-12-27',
    status: 'open',
    evidenceDocIds: [],
    createdAt: '2026-12-01T13:50:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-014',
    criterionId: 'C6',
    departmentId: 'ELEC',
    title: 'Electrical machines lab safety audit pending',
    requirement: 'Latest safety audit and remedial action record for high-voltage laboratory equipment.',
    currentCondition: 'The last safety audit was completed in March 2025. The 2026–27 audit is scheduled but not documented.',
    whyMatters: 'Safety documentation is required evidence for laboratory-based programs under Criterion 6.',
    recommendedAction: 'Complete the internal safety audit, record corrective actions and upload the signed report.',
    priority: 'medium',
    category: 'missing',
    marksPotential: 4,
    coverageDelta: 2,
    owner: 'Prof. Sneha Kulkarni',
    dueDate: '2026-12-29',
    status: 'open',
    evidenceDocIds: ['d-elec-lab-2024'],
    createdAt: '2026-11-30T10:05:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-015',
    criterionId: 'C2',
    departmentId: 'ENTC',
    title: 'Lesson plan coverage report missing for Semester 4',
    requirement: 'Course-wise lesson plan with actual coverage and teaching-learning method notes.',
    currentCondition: 'Lesson plans exist for all Semester 4 courses, but a consolidated coverage report is not available.',
    whyMatters: 'Criterion 2 expects evidence that planned content was delivered and adjusted where needed.',
    recommendedAction: 'Consolidate lesson plans with actual coverage percentages and upload a signed report.',
    priority: 'medium',
    category: 'missing',
    marksPotential: 2,
    coverageDelta: 2,
    owner: 'Prof. Imran Shaikh',
    dueDate: '2026-12-29',
    status: 'open',
    evidenceDocIds: [],
    createdAt: '2026-11-28T14:40:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-016',
    criterionId: 'C9',
    departmentId: 'INST',
    title: 'Governing body minutes for Q2 not uploaded',
    requirement: 'Signed governing body minutes for each quarter of the academic year.',
    currentCondition: 'Q1 and Q3 minutes are available. The Q2 minutes are referenced in the action-taken register but the signed copy is missing from the library.',
    whyMatters: 'Criterion 9 evaluates governance through a complete, verifiable record of decisions.',
    recommendedAction: 'Upload the signed Q2 minutes and link them to the action-taken register.',
    priority: 'low',
    category: 'missing',
    marksPotential: 3,
    coverageDelta: 2,
    owner: 'Meera Iyer',
    dueDate: '2026-12-30',
    status: 'open',
    evidenceDocIds: ['d-inst-governing'],
    createdAt: '2026-11-26T11:15:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-017',
    criterionId: 'C1',
    departmentId: 'INST',
    title: 'Vision–mission deployment matrix lacks stakeholder feedback',
    requirement: 'Evidence that vision, mission and PEOs are communicated to stakeholders and reviewed with their input.',
    currentCondition: 'The approved statements and deployment matrix are available. Alumni and employer consultation records are not attached.',
    whyMatters: 'Criterion 1 looks for awareness and periodic review, not only the existence of statements.',
    recommendedAction: 'Attach consultation minutes or survey summaries from alumni, employers and faculty.',
    priority: 'low',
    category: 'incomplete',
    marksPotential: 2,
    coverageDelta: 2,
    owner: 'Meera Iyer',
    dueDate: '2026-12-30',
    status: 'open',
    evidenceDocIds: ['d-inst-vision'],
    createdAt: '2026-11-24T15:00:00+05:30',
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-018',
    criterionId: 'C4',
    departmentId: 'ENTC',
    title: 'Internship completion certificates pending for four students',
    requirement: 'Completion proof for every internship reported in the placement and internship register.',
    currentCondition: 'The register lists 28 internships. Completion certificates are on file for 24.',
    whyMatters: 'Unsupported internship entries reduce the reliability of student-performance evidence.',
    recommendedAction: 'Collect the four pending certificates and upload an addendum to the internship register.',
    priority: 'low',
    category: 'unverified',
    marksPotential: 1,
    coverageDelta: 1,
    owner: 'Prof. Imran Shaikh',
    dueDate: '2026-12-31',
    status: 'open',
    evidenceDocIds: [],
    createdAt: '2026-11-22T09:50:00+05:30',
  },
  // Resolved history (already reflected in baseline readiness and marks)
  {
    ...GAP_DEFAULTS,
    id: 'G-R01',
    criterionId: 'C2',
    departmentId: 'CSE',
    title: 'Lesson plans for Semester 3 were missing',
    requirement: 'Approved lesson plans for all Semester 3 courses.',
    currentCondition: 'Resolved: signed lesson plans uploaded and verified.',
    whyMatters: 'Teaching-learning planning evidence is required for Criterion 2.',
    recommendedAction: 'No action required. Retained for audit history.',
    priority: 'medium',
    category: 'missing',
    marksPotential: 8,
    coverageDelta: 0,
    owner: 'Prof. Rohan Mehta',
    dueDate: '2026-10-28',
    status: 'resolved',
    appliedToScore: true,
    evidenceDocIds: [],
    createdAt: '2026-10-12T10:00:00+05:30',
    resolvedAt: '2026-10-28T16:20:00+05:30',
    resolutionHistory: [
      { at: '2026-10-28T16:20:00+05:30', by: 'Ananya Rao', note: 'Lesson plans uploaded, reviewed and accepted. Gap closed at Baseline + 3 weeks.' },
    ],
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-R02',
    criterionId: 'C4',
    departmentId: 'MECH',
    title: 'Placement records for 2025 not uploaded',
    requirement: 'Verified placement and internship register for the 2025 graduating batch.',
    currentCondition: 'Resolved: placement register uploaded and verified.',
    whyMatters: 'Placement outcomes are a major component of Criterion 4.',
    recommendedAction: 'No action required. Retained for audit history.',
    priority: 'high',
    category: 'missing',
    marksPotential: 10,
    coverageDelta: 0,
    owner: 'Prof. Kavita Deshmukh',
    dueDate: '2026-11-18',
    status: 'resolved',
    appliedToScore: true,
    evidenceDocIds: ['d-mech-placement'],
    createdAt: '2026-10-20T10:00:00+05:30',
    resolvedAt: '2026-11-18T12:30:00+05:30',
    resolutionHistory: [
      { at: '2026-11-18T12:30:00+05:30', by: 'Ananya Rao', note: 'Replacement register verified. Gap resolved at Month 2 checkpoint.' },
    ],
  },
  {
    ...GAP_DEFAULTS,
    id: 'G-R03',
    criterionId: 'C8',
    departmentId: 'INST',
    title: 'Anti-ragging committee minutes missing',
    requirement: 'Signed committee minutes for the current academic year.',
    currentCondition: 'Resolved: minutes and policy uploaded and verified.',
    whyMatters: 'Student welfare mechanisms require documented committee activity.',
    recommendedAction: 'No action required. Retained for audit history.',
    priority: 'medium',
    category: 'missing',
    marksPotential: 4,
    coverageDelta: 0,
    owner: 'Meera Iyer',
    dueDate: '2026-11-24',
    status: 'resolved',
    appliedToScore: true,
    evidenceDocIds: ['d-inst-antiragging'],
    createdAt: '2026-11-01T10:00:00+05:30',
    resolvedAt: '2026-11-24T11:10:00+05:30',
    resolutionHistory: [
      { at: '2026-11-24T11:10:00+05:30', by: 'Ananya Rao', note: 'Minutes verified against agenda. Gap closed.' },
    ],
  },
];

export const INITIAL_MATRIX: AppState['matrix'] = {
  CSE: { C1: 82, C2: 78, C3: 66, C4: 80, C5: 74, C6: 61, C7: 70 },
  MECH: { C1: 76, C2: 72, C3: 63, C4: 73, C5: 69, C6: 58, C7: 65 },
  CIVIL: { C1: 71, C2: 68, C3: 58, C4: 65, C5: 62, C6: 51, C7: 60 },
  ELEC: { C1: 74, C2: 69, C3: 61, C4: 68, C5: 64, C6: 54, C7: 63 },
  ENTC: { C1: 69, C2: 67, C3: 60, C4: 64, C5: 61, C6: 52, C7: 62 },
};

export const INITIAL_BASE_MARKS: Record<CriterionId, number> = {
  C1: 34,
  C2: 122,
  C3: 58,
  C4: 136,
  C5: 94,
  C6: 56,
  C7: 46,
  C8: 36,
  C9: 58,
};

export const SNAPSHOTS: Snapshot[] = [
  {
    id: 'snap-0', label: 'Week 0 — Baseline assessment', shortLabel: 'Baseline', date: '2026-10-05', readiness: 54, marks: 512, evidenceCount: 26, gapsOpen: 29, gapsResolved: 0, note: 'Initial upload of available evidence. Readiness snapshot generated before corrective work began.', state: 'complete',
  },
  {
    id: 'snap-1', label: 'Month 1 — First checkpoint', shortLabel: 'Month 1', date: '2026-10-31', readiness: 60, marks: 574, evidenceCount: 34, gapsOpen: 25, gapsResolved: 1, note: 'Lesson plans recovered for Computer Engineering. Criterion 2 evidence improved across three departments.', state: 'complete',
  },
  {
    id: 'snap-2', label: 'Month 2 — Improvement checkpoint', shortLabel: 'Month 2', date: '2026-11-30', readiness: 65, marks: 612, evidenceCount: 42, gapsOpen: 20, gapsResolved: 2, note: 'Faculty development records strengthened. Placement and student-welfare evidence verified.', state: 'complete',
  },
];

export const MILESTONES: Milestone[] = [
  {
    id: 'm0', label: 'Week 0 — Baseline assessment', short: 'Baseline', date: '2026-10-05', state: 'complete', checkpoint: 'Baseline', description: 'Existing evidence uploaded and the first readiness snapshot generated.',
  },
  {
    id: 'm1', label: 'Month 1 — First checkpoint', short: 'Month 1', date: '2026-10-31', state: 'complete', checkpoint: 'Checkpoint 1', description: 'Newly uploaded evidence reviewed and compared with the baseline.',
  },
  {
    id: 'm2', label: 'Month 2 — Improvement checkpoint', short: 'Month 2', date: '2026-11-30', state: 'complete', checkpoint: 'Checkpoint 2', description: 'Priority gaps closed or assigned; attainment inconsistencies corrected.',
  },
  {
    id: 'm3', label: 'Month 3 — Final preparation review', short: 'Month 3', date: '2026-12-31', state: 'current', checkpoint: 'Final review', description: 'Final internal readiness assessment, SAR draft review and supporting reports.',
  },
];

export const NOTIFICATIONS: Notification[] = [
  {
    id: 'n-1', title: 'Low-similarity classification needs manual review', body: 'Student_Feedback_ENTC_2025.pdf has a 55% similarity score to Criterion 8 and stays in the review queue.', type: 'evidence', createdAt: '2026-12-15T08:55:00+05:30', readAt: null, route: '/classification?doc=d-entc-feedback',
  },
  {
    id: 'n-2', title: 'Critical gap: Semester 4 CO2 is overstated', body: 'Recalculation gives 68% against a reported 82%. A corrected workbook is needed before 19 December.', type: 'gap', createdAt: '2026-12-15T08:10:00+05:30', readAt: null, route: '/gaps?gap=G-001',
  },
  {
    id: 'n-3', title: 'Version conflict detected in Computer lab inventory', body: 'A 2025 revision (v2) conflicts with the reviewed 2024 sheet. Choose the retained version in Duplicate & Version Conflicts.', type: 'system', createdAt: '2026-12-14T16:35:00+05:30', readAt: null, route: '/conflicts',
  },
  {
    id: 'n-4', title: 'Month 3 final review is open', body: '16 days remain in the preparation cycle. Final readiness review is due on 31 December 2026.', type: 'milestone', createdAt: '2026-12-13T09:00:00+05:30', readAt: '2026-12-13T10:20:00+05:30', route: '/progress/milestones',
  },
  {
    id: 'n-5', title: 'Computer lab inventory v2 uploaded', body: 'Rohan Mehta uploaded Lab_Inventory_Computer_Labs_2025_v2.xlsx for Criterion 6 review.', type: 'evidence', createdAt: '2026-12-14T16:22:00+05:30', readAt: '2026-12-14T16:50:00+05:30', route: '/classification?doc=d-cse-lab-v2',
  },
  {
    id: 'n-6', title: 'Month 2 readiness brief generated', body: 'The Month 2 report recorded 65% evidence readiness and 612/1000 illustrative marks.', type: 'report', createdAt: '2026-12-11T15:15:00+05:30', readAt: '2026-12-11T16:00:00+05:30', route: '/reports',
  },
];

export const AUDIT: AuditEvent[] = [
  { id: 'A-1042', at: '2026-12-15T09:42:00+05:30', userId: 'system', userName: 'Evident classifier (simulated)', role: 'system', action: 'Classification suggested', recordType: 'Evidence', recordLabel: 'CO_PO_Attainment_Semester_4.xlsx', departmentId: 'CSE', details: 'Demonstration similarity 91% for Criterion 3, sub-item C3.2. Routed to human review; not counted as verified.' },
  { id: 'A-1041', at: '2026-12-14T16:36:00+05:30', userId: 'system', userName: 'Evident classifier (simulated)', role: 'system', action: 'Conflict flagged', recordType: 'Conflict', recordLabel: 'CG-002 · Computer lab inventory', departmentId: 'CSE', details: 'Two versions map to Criterion 6. Historical version retained in library pending reviewer decision.' },
  { id: 'A-1040', at: '2026-12-14T16:22:00+05:30', userId: 'u-hod', userName: 'Rohan Mehta', role: 'hod', action: 'Evidence uploaded', recordType: 'Evidence', recordLabel: 'Lab_Inventory_Computer_Labs_2025_v2.xlsx', departmentId: 'CSE', details: 'Uploaded as version 2 for Criterion 6. Validation passed; processing simulation completed.' },
  { id: 'A-1039', at: '2026-12-13T15:10:00+05:30', userId: 'u-coord', userName: 'Ananya Rao', role: 'coordinator', action: 'Document verified', recordType: 'Evidence', recordLabel: 'Student_Attendance_Sem3.xlsx', departmentId: 'CSE', details: 'Classification accepted at 93% stored classification score. Evidence marked verified for Criterion 4.' },
  { id: 'A-1038', at: '2026-12-12T14:15:00+05:30', userId: 'u-coord', userName: 'Ananya Rao', role: 'coordinator', action: 'Gap reviewed', recordType: 'Gap', recordLabel: 'G-002 · Visiting faculty qualification evidence', departmentId: 'ENTC', details: 'Gap confirmed at critical priority. Recommended action: collect two qualification certificates before 18 December.' },
  { id: 'A-1037', at: '2026-12-11T15:15:00+05:30', userId: 'u-coord', userName: 'Ananya Rao', role: 'coordinator', action: 'Report generated', recordType: 'Report', recordLabel: 'Month 2 readiness brief', departmentId: undefined, details: 'Internal readiness brief exported as PDF. Contains illustrative estimates only.' },
  { id: 'A-1036', at: '2026-12-10T11:05:00+05:30', userId: 'u-coord', userName: 'Ananya Rao', role: 'coordinator', action: 'Metadata edited', recordType: 'Evidence', recordLabel: 'Placement_Records_ENTC_2025.xlsx', departmentId: 'ENTC', details: 'Academic year corrected from 2024–25 to 2025–26. Previous draft retained in archive.' },
  { id: 'A-1035', at: '2026-12-09T10:12:00+05:30', userId: 'system', userName: 'Evident classifier (simulated)', role: 'system', action: 'Classification suggested', recordType: 'Evidence', recordLabel: 'Student_Feedback_ENTC_2025.pdf', departmentId: 'ENTC', details: 'Demonstration similarity 55% for Criterion 8. Below review threshold; manual classification required.' },
  { id: 'A-1034', at: '2026-12-08T15:40:00+05:30', userId: 'u-hod-mech', userName: 'Kavita Deshmukh', role: 'hod', action: 'Duplicate detected', recordType: 'Evidence', recordLabel: 'Faculty_Certificates_Duplicate.pdf', departmentId: 'MECH', details: 'Filename and page count match an existing signed faculty qualification file. Routed to conflicts.' },
  { id: 'A-1033', at: '2026-12-05T12:00:00+05:30', userId: 'u-coord', userName: 'Ananya Rao', role: 'coordinator', action: 'Classification corrected', recordType: 'Evidence', recordLabel: 'Smart_Classroom_Usage_Log.pdf', departmentId: 'CSE', details: 'Sub-item corrected from C6.3 to C6.3 after reviewer confirmed learning-resource usage log.' },
  { id: 'A-1032', at: '2026-12-01T09:30:00+05:30', userId: 'u-admin', userName: 'Meera Iyer', role: 'admin', action: 'Framework configuration noted', recordType: 'Framework', recordLabel: 'Reference Framework v2.4 (working)', departmentId: undefined, details: 'Provisional status retained. Official SAR version and evaluation rules still require confirmation.' },
  { id: 'A-1031', at: '2026-11-30T17:00:00+05:30', userId: 'system', userName: 'Evident scheduler', role: 'system', action: 'Snapshot created', recordType: 'Snapshot', recordLabel: 'Month 2 — Improvement checkpoint', departmentId: undefined, details: 'Readiness 65%, illustrative marks 612/1000, 42 evidence records, 20 open gaps.' },
  { id: 'A-1030', at: '2026-11-24T11:10:00+05:30', userId: 'u-coord', userName: 'Ananya Rao', role: 'coordinator', action: 'Gap resolved', recordType: 'Gap', recordLabel: 'G-R03 · Anti-ragging committee minutes', departmentId: 'INST', details: 'Verified replacement evidence linked. Readiness and illustrative marks updated.' },
  { id: 'A-1029', at: '2026-11-18T12:30:00+05:30', userId: 'u-coord', userName: 'Ananya Rao', role: 'coordinator', action: 'Gap resolved', recordType: 'Gap', recordLabel: 'G-R02 · Mechanical placement records', departmentId: 'MECH', details: 'Verified placement register linked. Gap closed at Month 2 checkpoint.' },
  { id: 'A-1028', at: '2026-11-01T09:00:00+05:30', userId: 'system', userName: 'Evident scheduler', role: 'system', action: 'Snapshot created', recordType: 'Snapshot', recordLabel: 'Month 1 — First checkpoint', departmentId: undefined, details: 'Readiness 60%, illustrative marks 574/1000, 34 evidence records, 25 open gaps.' },
  { id: 'A-1027', at: '2026-10-28T16:20:00+05:30', userId: 'u-coord', userName: 'Ananya Rao', role: 'coordinator', action: 'Gap resolved', recordType: 'Gap', recordLabel: 'G-R01 · Semester 3 lesson plans', departmentId: 'CSE', details: 'Verified replacement evidence linked after Criterion 2 review.' },
  { id: 'A-1026', at: '2026-10-05T17:30:00+05:30', userId: 'system', userName: 'Evident scheduler', role: 'system', action: 'Snapshot created', recordType: 'Snapshot', recordLabel: 'Week 0 — Baseline assessment', departmentId: undefined, details: 'Readiness 54%, illustrative marks 512/1000, 26 evidence records, 29 open gaps.' },
];

export const CONFLICT_GROUPS: ConflictGroup[] = [
  {
    id: 'CG-001', type: 'duplicate', title: 'Duplicate faculty qualification records', summary: 'Two PDFs for Mechanical Engineering contain the same six certificates. One is a signed consolidated file; the other is a rotated scan uploaded later.', docIds: ['d-mech-fac-1', 'd-mech-fac-2'], criterionId: 'C5', departmentId: 'MECH', recommendedAction: 'Keep the signed consolidated PDF as the evidence record and archive the duplicate scan. No evidence is deleted.', status: 'open',
  },
  {
    id: 'CG-002', type: 'version', title: 'Version conflict in Computer laboratory inventory', summary: 'A 2024 inventory is in review while a 2025 revision (v2) lists 14 additional desktops and 4 GPU workstations. Only v2 matches the fixed-asset register.', docIds: ['d-cse-lab-old', 'd-cse-lab-v2'], criterionId: 'C6', departmentId: 'CSE', recommendedAction: 'Verify v2, keep it as the current record, and archive the 2024 sheet. The archive link remains visible in version history.', status: 'open',
  },
  {
    id: 'CG-003', type: 'metadata', title: 'Conflicting academic year on E&TC placement records', summary: 'The current placement register and an earlier draft share the same cohort but have different academic-year labels. The current register reflects the corrected metadata.', docIds: ['d-entc-place', 'd-entc-place-old'], criterionId: 'C4', departmentId: 'ENTC', recommendedAction: 'Confirm the 2025–26 register as current and retain the earlier draft in the archive with a note explaining the metadata correction.', status: 'resolved', resolvedNote: 'Current register retained. Earlier draft archived on 10 December 2026 with a metadata note.',
  },
];

export const FRAMEWORK_VERSIONS: FrameworkVersion[] = [
  {
    id: 'fw-2-4', label: 'Reference Framework v2.4 (working)', sarVersion: 'SAR 2023 — reference extract', effectiveCycle: '2025–26', status: 'provisional', createdAt: '2026-09-20', notes: 'Nine-criterion diploma engineering reference structure used for this demonstration. It is not confirmed as the currently applicable official SAR or evaluation framework.', totalMarks: 1000,
  },
  {
    id: 'fw-2-3', label: 'Reference Framework v2.3', sarVersion: 'SAR 2023 — reference extract', effectiveCycle: '2024–25', status: 'draft', createdAt: '2026-08-12', notes: 'Earlier working draft. Criterion descriptions were shorter and the C7 checklist was incomplete.', totalMarks: 1000,
  },
];

export function createInitialState(): AppState {
  const state: AppState = {
    version: 1,
    currentUserId: null,
    selectedAcademicYear: '2025-26',
    selectedProgramId: 'all',
    departments: DEPARTMENTS,
    programs: PROGRAMS,
    users: USERS,
    criteria: CRITERIA,
    docs: DOCS,
    gaps: GAPS,
    matrix: INITIAL_MATRIX,
    sharedCoverage: { C8: 72, C9: 75 },
    baseMarks: INITIAL_BASE_MARKS,
    snapshots: SNAPSHOTS,
    milestones: MILESTONES,
    notifications: NOTIFICATIONS,
    audit: AUDIT,
    conflictGroups: CONFLICT_GROUPS,
    frameworkVersions: FRAMEWORK_VERSIONS,
    activeFrameworkId: 'fw-2-4',
    sarDrafts: [],
    settings: {
      compactTables: false,
      deadline: '2026-12-31',
      lowConfidenceThreshold: 70,
      ocrEnabled: true,
      notifyOnGap: true,
      preserveSnapshots: true,
    },
    sidebarCollapsed: false,
  };
  return structuredClone(state);
}
