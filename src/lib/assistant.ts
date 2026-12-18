import type { AppState, CriterionId, DerivedMetrics, User } from '../types';
import { CRITERION_MAP } from '../data/seed';
import { PRIORITY_ORDER, priorityLabel } from './utils';

export interface AnswerRef {
  label: string;
  route: string;
  kind: 'gap' | 'evidence' | 'criterion' | 'page';
}

export interface AssistantAnswer {
  title: string;
  text: string;
  bullets: string[];
  refs: AnswerRef[];
  action?: { label: string; route: string };
}

export const SUGGESTED_QUESTIONS = [
  'Why is Criterion 6 scoring low?',
  'Which documents are missing from Computer Engineering?',
  'What should be completed before the next milestone?',
  'Which gaps have the highest potential impact?',
  'Which attainment calculations require correction?',
];

const DEPT_WORDS: { code: string; words: RegExp }[] = [
  { code: 'ENTC', words: /entc|electronics|telecommunication|e&tc/i },
  { code: 'CSE', words: /computer|\bcse\b/i },
  { code: 'MECH', words: /mechanical|\bmech\b/i },
  { code: 'CIVIL', words: /\bcivil\b/i },
  { code: 'ELEC', words: /electrical|\belec\b/i },
];

const CRIT_WORDS: { id: CriterionId; words: RegExp }[] = [
  { id: 'C1', words: /vision|mission|peo\b/i },
  { id: 'C2', words: /curriculum|teaching|lesson plan|learning process/i },
  { id: 'C3', words: /course outcome|program outcome|co.?po|attainment|\bc3\b/i },
  { id: 'C4', words: /student performance|students?. performance|placement|attendance|\bc4\b/i },
  { id: 'C5', words: /faculty|\bc5\b/i },
  { id: 'C6', words: /facilit|laborator|\blabs?\b|infrastructure|equipment|\bc6\b/i },
  { id: 'C7', words: /continuous improvement|improvement|\bc7\b/i },
  { id: 'C8', words: /student support|feedback|grievance|\bc8\b/i },
  { id: 'C9', words: /governance|finance|financial|audit|budget|\bc9\b/i },
];

function deptName(state: AppState, id: string) {
  if (id === 'INST') return 'Institution-wide';
  return state.departments.find((d) => d.id === id)?.name ?? id;
}

function inScope(state: AppState, user: User) {
  if (user.role === 'hod') return state.gaps.filter((g) => g.departmentId === user.departmentId);
  return state.gaps;
}

function detectCriterion(q: string): CriterionId | null {
  const direct = q.match(/\bcriterion\s*([1-9])\b/i) ?? q.match(/\bc([1-9])\b/i);
  if (direct) return `C${direct[1]}` as CriterionId;
  for (const c of CRIT_WORDS) if (c.words.test(q)) return c.id;
  return null;
}

function detectDept(q: string): string | null {
  for (const d of DEPT_WORDS) if (d.words.test(q)) return d.code;
  if (/institution[- ]wide|institute level/i.test(q)) return 'INST';
  return null;
}

export function answerQuestion(question: string, state: AppState, metrics: DerivedMetrics, user: User): AssistantAnswer {
  const q = question.trim();
  const lower = q.toLowerCase();
  const scoped = inScope(state, user).filter((g) => g.status !== 'resolved');
  const dept = detectDept(lower);
  const crit = detectCriterion(lower);
  const hodDept = user.role === 'hod' ? user.departmentId ?? null : null;
  const focusDept = hodDept ?? dept;
  const docsInScope = state.docs.filter((d) => d.status !== 'archived' && d.status !== 'rejected' && (!focusDept || d.departmentId === focusDept || (!hodDept && d.departmentId === 'INST')));

  const isMissing = /missing|absent|not uploaded|which documents|what documents|pending documents|incomplete/.test(lower);
  const isMilestone = /milestone|before the next|next checkpoint|final review|what should be completed|deadline/.test(lower);
  const isImpact = /highest.*impact|impact|potential|most marks|biggest gain/.test(lower);
  const isAttainment = /attainment|calculation|recalculat|co2|inconsistent/.test(lower);
  const isSummary = /readiness|how ready|overview|summary|scoring|score|doing|status/.test(lower);
  const isWhy = /why|low|weak|poor|behind|reason/.test(lower);

  /* 1. Attainment correction intent (unless a different specific criterion is asked) */
  if (isAttainment && (!crit || crit === 'C3') && !isMilestone) {
    const gap = scoped.find((g) => g.id === 'G-001') ?? scoped.find((g) => g.category === 'inconsistent');
    const correctedDoc = state.docs.find((d) => d.supportsGapId === 'G-001' && d.status === 'verified');
    const resolved = gap?.status === 'resolved';
    if (!gap && !correctedDoc) {
      return {
        title: 'No inconsistent attainment calculations are open in your scope',
        text: 'No open gap in your workspace is categorised as an inconsistent attainment calculation. The validator still checks each mapped course against the configured demonstration rule.',
        bullets: [
          'Open the Attainment Validator and select Computer Engineering → Semester 4 → Data Structures & Algorithms.',
          'For other selections, an approved course mapping and calculation rule are required before results can be shown.',
        ],
        refs: [{ label: 'Open attainment validator', route: '/attainment', kind: 'page' }],
        action: { label: 'Open attainment validator', route: '/attainment' },
      };
    }
    if (resolved || correctedDoc) {
      return {
        title: 'The CO2 attainment calculation has been corrected and verified',
        text: `Gap G-001 is ${resolved ? 'resolved' : 'no longer blocked by missing evidence'}. The corrected workbook recalculates CO2 at 82% using the configured 30% internal + 70% end-semester rule, matching the reported value.`,
        bullets: [
          correctedDoc ? `Verified replacement: ${correctedDoc.fileName} (reviewed by ${correctedDoc.reviewer ?? 'a coordinator'}).` : 'Verified replacement evidence is linked to G-001.',
          resolved ? 'Readiness and illustrative marks already include the +20 marks from closing G-001.' : 'Assign an owner and resolve G-001 in Gap analysis to apply the +5 coverage points and +20 illustrative marks.',
          'No other open gap in the current dataset is categorised as an inconsistent calculation.',
        ],
        refs: [
          { label: 'Open G-001', route: '/gaps?gap=G-001', kind: 'gap' },
          { label: 'Attainment validator', route: '/attainment', kind: 'page' },
          ...(correctedDoc ? [{ label: correctedDoc.fileName, route: `/evidence?doc=${correctedDoc.id}`, kind: 'evidence' as const }] : []),
        ],
        action: { label: 'Open gap G-001', route: '/gaps?gap=G-001' },
      };
    }
    return {
      title: 'One attainment calculation needs correction: CO2 in Semester 4',
      text: 'Gap G-001 is the only open inconsistency in the current dataset. The Semester 4 Data Structures workbook reports CO2 at 82%, but the configured weighted method gives 68% from the question-wise marks.',
      bullets: [
        'Worksheet Summary!D14 uses the best of two attempts; cell CO_Attainment!D18:G22 shows internal 80% and end-semester 63%.',
        'Configured rule: 0.30 × 80 + 0.70 × 63 = 68.1%, rounded to 68%. Difference: −14 percentage points.',
        'Corrective action: recompute CO2 with the weighted method, add a signed note, upload the corrected workbook linked to G-001, then verify and resolve the gap.',
      ],
      refs: [
        { label: 'G-001 · Semester 4 CO2 is overstated', route: '/gaps?gap=G-001', kind: 'gap' },
        { label: 'CO_PO_Attainment_Semester_4.xlsx', route: '/evidence?doc=d-cse-attain-4', kind: 'evidence' },
        { label: 'Attainment validator', route: '/attainment', kind: 'page' },
      ],
      action: { label: 'Open attainment validator', route: '/attainment' },
    };
  }

  /* 2. Milestone intent */
  if (isMilestone) {
    const milestone = state.milestones.find((m) => m.state === 'current') ?? state.milestones[state.milestones.length - 1];
    const urgent = [...scoped].filter((g) => g.priority === 'critical' || g.priority === 'high').sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential).slice(0, 3);
    return {
      title: `Before ${milestone?.label ?? 'the next milestone'}, close the evidence-critical gaps first`,
      text: `The current checkpoint is “${milestone?.label}” on ${milestone?.date ?? state.settings.deadline}, with ${metrics.daysRemaining} days remaining. Focus on actions that need human review before the deadline rather than starting low-impact work.`,
      bullets: [
        ...urgent.map((g) => `${g.id} · ${g.title} (${g.departmentId === 'INST' ? 'Institution' : g.departmentId}, ${g.criterionId}) — ${g.assignedTo ? `assigned to ${g.assignedTo}` : 'not yet assigned'} · +${g.marksPotential} illustrative marks.`),
        `${metrics.pendingReviews} evidence records still need classification review${user.role === 'hod' ? ' by the coordinator' : ''}; none count as verified yet.`,
        'Run the final readiness report after verified evidence and gap resolutions are up to date. Eligibility remains “not confirmed” because the approved framework rules are not configured.',
      ],
      refs: [
        ...urgent.map((g) => ({ label: `${g.id} · ${g.title}`, route: `/gaps?gap=${g.id}`, kind: 'gap' as const })),
        { label: 'Milestone comparisons', route: '/progress/milestones', kind: 'page' as const },
        { label: 'Reports & exports', route: '/reports', kind: 'page' as const },
      ],
      action: { label: 'Open milestone comparisons', route: '/progress/milestones' },
    };
  }

  /* 3. Highest potential impact */
  if (isImpact) {
    const top = [...scoped].sort((a, b) => b.marksPotential - a.marksPotential).slice(0, 4);
    return {
      title: 'The highest-impact open gaps are in attainment, faculty evidence and laboratory records',
      text: `Across ${scoped.length} open gaps in scope, the top ${top.length} actions represent +${top.reduce((a, g) => a + g.marksPotential, 0)} illustrative marks if fully resolved and capped within each criterion. These are estimates, not an official score.`,
      bullets: top.map((g) => `${g.id} · ${g.title} — ${deptName(state, g.departmentId)}, ${g.criterionId}, ${priorityLabel(g.priority)}, +${g.marksPotential} marks potential.`),
      refs: top.map((g) => ({ label: `${g.id} · ${g.title}`, route: `/gaps?gap=${g.id}`, kind: 'gap' as const })),
      action: { label: 'Model these in the Score simulator', route: '/simulator' },
    };
  }

  /* 4. Criterion-specific or weakest criterion */
  if (crit || isWhy) {
    let target = crit;
    if (!target) {
      target = [...state.criteria].sort((a, b) => metrics.criterionCoverage[a.id] - metrics.criterionCoverage[b.id])[0].id;
    }
    const c = CRITERION_MAP[target];
    const score = metrics.criterionScores[target];
    const coverage = metrics.criterionCoverage[target];
    const gapsForCrit = scoped.filter((g) => g.criterionId === target && (!focusDept || g.departmentId === focusDept || (hodDept && g.departmentId === 'INST'))).sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential);
    const allGapsForCrit = state.gaps.filter((g) => g.status !== 'resolved' && g.criterionId === target);
    const verifiedDocs = state.docs.filter((d) => d.criterionId === target && d.status === 'verified').length;
    const ratio = Math.round((score / c.maxMarks) * 100);
    const weakest = [...state.criteria].sort((a, b) => metrics.criterionCoverage[a.id] - metrics.criterionCoverage[b.id])[0];
    const bulk = gapsForCrit.length > 0 ? gapsForCrit : allGapsForCrit;
    return {
      title: `${target} · ${c.shortName}: ${score}/${c.maxMarks} illustrative marks (${coverage}% verified coverage)`,
      text: `${target} is at ${ratio}% of its reference maximum. ${target === weakest.id ? 'It currently has the lowest verified coverage of the nine criteria.' : `Verified coverage is ${coverage}%, which is ${coverage >= 65 ? 'above the satisfactory range used in this demo' : 'below the satisfactory range used in this demo'}.`} ${c.description}`,
      bullets: [
        `Evidence on file: ${verifiedDocs} verified document${verifiedDocs === 1 ? '' : 's'} across the library for ${target}.`,
        ...(bulk.length > 0
          ? bulk.slice(0, 4).map((g) => `${g.id} · ${g.title} (${deptName(state, g.departmentId)}, ${priorityLabel(g.priority)}) — +${g.marksPotential} illustrative marks potential.`)
          : ['No open gap is recorded for this criterion. The limitation is evidence depth, not a specific missing document.']),
        bulk.length > 0 ? `Recommended next step: ${bulk[0].recommendedAction}` : 'Refresh verified evidence at the next checkpoint so coverage does not become outdated.',
      ],
      refs: [
        { label: `${target} · ${c.shortName}`, route: `/criteria?c=${target}`, kind: 'criterion' },
        ...bulk.slice(0, 3).map((g) => ({ label: `${g.id} · ${g.title}`, route: `/gaps?gap=${g.id}`, kind: 'gap' as const })),
      ],
      action: { label: `Open Criterion ${target}`, route: `/criteria?c=${target}` },
    };
  }

  /* 5. Missing documents */
  if (isMissing) {
    const targetDept = focusDept;
    const missingCats = new Set(['missing', 'incomplete', 'unverified', 'outdated', 'format', 'duplicate', 'conflict']);
    const list = scoped
      .filter((g) => missingCats.has(g.category) && (!targetDept || g.departmentId === targetDept || (hodDept && g.departmentId === 'INST')))
      .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential);
    const pendingDocs = state.docs.filter((d) => d.status === 'review' && (!targetDept || d.departmentId === targetDept));
    const label = targetDept ? (targetDept === 'INST' ? 'institution-wide criteria' : deptName(state, targetDept)) : 'the institution';
    if (list.length === 0) {
      return {
        title: `No missing-evidence gaps are open for ${label}`,
        text: `The current dataset has no open gap for ${label} categorised as missing, incomplete, outdated, unverified or conflicting.`,
        bullets: pendingDocs.length > 0 ? [`${pendingDocs.length} records from this scope still await human review: ${pendingDocs.slice(0, 3).map((d) => d.title).join('; ')}.`] : ['No records from this scope are waiting for review.'],
        refs: [{ label: 'Open gap analysis', route: '/gaps', kind: 'page' }],
        action: { label: 'Open gap analysis', route: '/gaps' },
      };
    }
    return {
      title: `${list.length} evidence gap${list.length === 1 ? '' : 's'} need attention for ${label}`,
      text: `These are the open gaps in ${label} where evidence is missing, incomplete, outdated or not yet verified, ordered by urgency and illustrative impact.`,
      bullets: [
        ...list.slice(0, 5).map((g) => `${g.id} · ${g.title} (${g.criterionId}, ${priorityLabel(g.priority)}) — ${g.requirement}`),
        pendingDocs.length > 0 ? `${pendingDocs.length} existing record${pendingDocs.length === 1 ? '' : 's'} from ${label} still await review and do not count as verified yet.` : 'No records from this scope are waiting for review.',
      ],
      refs: [
        ...list.slice(0, 4).map((g) => ({ label: `${g.id} · ${g.title}`, route: `/gaps?gap=${g.id}`, kind: 'gap' as const })),
        ...(targetDept ? [{ label: `Browse ${targetDept} evidence`, route: `/evidence?dept=${targetDept}`, kind: 'page' as const }] : []),
      ],
      action: { label: targetDept ? `Open ${targetDept} gap list` : 'Open gap analysis', route: '/gaps' },
    };
  }

  /* 6. Department summary */
  if (focusDept && focusDept !== 'INST') {
    const d = state.departments.find((x) => x.id === focusDept);
    const readiness = metrics.deptReadiness[focusDept] ?? 0;
    const deptGaps = scoped.filter((g) => g.departmentId === focusDept).sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential);
    const row = state.matrix[focusDept] ?? ({} as Record<string, number>);
    const weakest = (['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'] as const).map((id) => ({ id, v: row[id] ?? 0 })).sort((a, b) => a.v - b.v)[0];
    const pending = state.docs.filter((x) => x.departmentId === focusDept && x.status === 'review').length;
    return {
      title: `${d?.name ?? focusDept}: ${readiness}% evidence readiness`,
      text: `${d?.name ?? focusDept} has an illustrative program-level estimate of ${metrics.deptScores[focusDept] ?? 0}/875 and ${deptGaps.length} open gap${deptGaps.length === 1 ? '' : 's'} in the current dataset.`,
      bullets: [
        `Weakest program-level area: ${weakest.id} · ${CRITERION_MAP[weakest.id].shortName} at ${weakest.v}% verified coverage.`,
        ...(deptGaps.length > 0 ? deptGaps.slice(0, 3).map((g) => `${g.id} · ${g.title} (${g.criterionId}, ${priorityLabel(g.priority)}) — +${g.marksPotential} marks potential.`) : ['No open gaps are recorded for this department.']),
        `${pending} record${pending === 1 ? '' : 's'} from this department await human review.`,
      ],
      refs: [
        { label: `${d?.shortName ?? focusDept} department view`, route: `/departments?dept=${focusDept}`, kind: 'page' },
        ...deptGaps.slice(0, 2).map((g) => ({ label: `${g.id} · ${g.title}`, route: `/gaps?gap=${g.id}`, kind: 'gap' as const })),
      ],
      action: { label: `Open ${d?.shortName ?? focusDept} department view`, route: `/departments?dept=${focusDept}` },
    };
  }

  /* 7. General readiness summary */
  if (isSummary || /\b(ready|readiness|score|marks|status)\b/.test(lower)) {
    const topDept = [...state.departments].sort((a, b) => (metrics.deptReadiness[b.id] ?? 0) - (metrics.deptReadiness[a.id] ?? 0))[0];
    const weakest = [...state.criteria].sort((a, b) => metrics.criterionCoverage[a.id] - metrics.criterionCoverage[b.id])[0];
    const topGaps = [...scoped].sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential).slice(0, 2);
    return {
      title: `Demo Polytechnic is at ${metrics.readiness}% evidence readiness with ${metrics.marks}/1000 illustrative marks`,
      text: `Readiness and marks are separate measures. Readiness is the weighted verified-evidence coverage across nine criteria; illustrative marks are a separate estimate and not an official NBA score. ${metrics.daysRemaining} days remain in the preparation cycle.`,
      bullets: [
        `${metrics.openGaps} open gaps, including ${metrics.urgentGaps} critical or high priority; ${metrics.pendingReviews} evidence records await human review.`,
        `Strongest department: ${topDept?.name ?? '—'} at ${metrics.deptReadiness[topDept?.id ?? ''] ?? 0}%. Weakest criterion coverage: ${weakest.id} · ${weakest.shortName} at ${metrics.criterionCoverage[weakest.id]}%.`,
        ...topGaps.map((g) => `Priority: ${g.id} · ${g.title} (${deptName(state, g.departmentId)}, +${g.marksPotential} marks potential).`),
        'Eligibility is not confirmed because mandatory eligibility conditions and approved evaluation rules are not configured in this prototype.',
      ],
      refs: [
        { label: 'Readiness overview', route: '/', kind: 'page' },
        { label: 'Score simulator', route: '/simulator', kind: 'page' },
        ...topGaps.map((g) => ({ label: `${g.id} · ${g.title}`, route: `/gaps?gap=${g.id}`, kind: 'gap' as const })),
      ],
      action: { label: 'Open readiness overview', route: '/' },
    };
  }

  /* 8. Fallback: stay grounded */
  return {
    title: 'I can answer only from the current workspace records',
    text: docsInScope.length === 0
      ? 'No matching evidence or gap records were found for this question. Try asking about a criterion (C1–C9), a department, missing documents, gap impact, attainment calculations or the next milestone.'
      : `I could not map “${q}” to a specific criterion, department or intent. I do not generate answers outside the synthetic demonstration dataset. Try one of the suggested questions or name a criterion (for example Criterion 6) or a department.`,
    bullets: [
      'Examples: “Why is Criterion 6 scoring low?” · “Which documents are missing from Computer Engineering?”',
      'Or ask: “Which gaps have the highest potential impact?” · “What should be completed before the next milestone?”',
    ],
    refs: [
      { label: 'Gap analysis', route: '/gaps', kind: 'page' },
      { label: 'NBA criteria', route: '/criteria', kind: 'page' },
    ],
  };
}
