import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Info,
  ListChecks,
  MessagesSquare,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { Badge, Btn, Callout, EmptyState, PageHead, ProgressBar, SelectInput, TextArea } from '../components/ui';
import { CRITERION_MAP } from '../data/seed';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { cn, fmtDate, priorityLabel } from '../lib/utils';
import type { AppState, CriterionId, DerivedMetrics } from '../types';

type VisitQuestion = {
  id: string;
  criterionId: CriterionId;
  question: string;
  why: string;
  followUps: string[];
  trigger: 'readiness' | 'gap' | 'attainment' | 'verification' | 'eligibility' | 'criterion';
};

type AttFinding = { id: string; outcomeCode: string; category: string; severity: string; message: string; recommendation: string };
type AttDataset = { id: string; departmentId: string; courseCode: string; courseName: string; status: string; findings: AttFinding[] };
type EligibilityLite = {
  status: string; expectedOutcome: string; reason: string; missingInputs: string[];
  outcomes: { id: string; label: string; status: string; satisfied: boolean; conditions: { id: string; label: string; passed: boolean; detail: string }[] }[];
};
type ScoringLite = { marks: number; maxMarks: number; frameworkId: string; eligibility?: EligibilityLite };

// Generic, criterion-level prompts used only as a base. Every question shown is
// generated from current records by buildQuestions() below.
const CRITERION_PROMPT: Record<CriterionId, { question: string; why: string; followUps: string[] }> = {
  C1: { question: 'How are the vision, mission and PEOs communicated to students and other stakeholders, and where is the evidence of periodic review?', why: 'The panel tests whether the statements are known, used and reviewed, not only displayed.', followUps: ['Where is the evidence of periodic review?', 'How are stakeholders involved in updating the PEOs?'] },
  C2: { question: 'Show how lesson plans translate the approved curriculum into classroom delivery and how deviations are handled.', why: 'The panel samples lesson plans against the curriculum and actual teaching records.', followUps: ['How do you handle deviations from the lesson plan?', 'What evidence shows teaching-learning beyond lectures?'] },
  C3: { question: 'How are CO–PO mappings validated, and how does calculated attainment feed back into course improvement?', why: 'The panel checks that attainment is calculated from actual marks and acted upon.', followUps: ['What changed in the course after the last attainment cycle?', 'Who signs off on attainment calculations?'] },
  C4: { question: 'How do you track student performance and progression, and what action follows from the analysis?', why: 'The panel checks whether academic records lead to identifiable interventions.', followUps: ['How are slow learners and advanced learners identified?', 'Show the evidence of action taken.'] },
  C5: { question: 'What proportion of faculty meets qualification norms, and how is it evidenced against the faculty register?', why: 'Faculty qualification is a core requirement; certificates and cadre ratios must match the register.', followUps: ['How are visiting faculty qualifications recorded?', 'How is faculty development contribution documented?'] },
  C6: { question: 'How do you show laboratory utilisation, maintenance and version control of facility registers?', why: 'The panel checks current, reconciled facility records rather than equipment lists only.', followUps: ['Which register is authoritative?', 'How are maintenance and breakdown records linked?'] },
  C7: { question: 'Describe one continuous-improvement initiative with its baseline, action and measured outcome.', why: 'The panel looks for a clear problem statement, baseline, action and measured result.', followUps: ['What was measured before and after?', 'How was the initiative shared with other departments?'] },
  C8: { question: 'What verified evidence supports student support services and follow-up on feedback and grievances?', why: 'The panel expects evidence of both support provision and action taken.', followUps: ['Which support services have utilisation records?', 'How are grievances and anti-ragging actions documented?'] },
  C9: { question: 'How does the governance body review academic and financial performance, and how are decisions followed up?', why: 'The panel tests whether minutes show review and action, not only meetings.', followUps: ['How does IQAC feed departmental plans?', 'How is budget utilisation reviewed and evidenced?'] },
};

function buildQuestions(state: AppState, metrics: DerivedMetrics, att: AttDataset[], scoring: ScoringLite | null): VisitQuestion[] {
  const out: VisitQuestion[] = [];
  const seen = new Set<string>();
  const add = (q: VisitQuestion) => { if (!seen.has(q.id) && out.length < 14) { seen.add(q.id); out.push(q); } };
  const openGaps = state.gaps.filter((g) => g.status !== 'resolved');

  // 1. Weakest criteria by verified coverage, then estimated score ratio.
  const weakest = [...state.criteria]
    .map((c) => ({ c, cov: metrics.criterionCoverage[c.id] ?? 0, ratio: (metrics.criterionScores[c.id] ?? 0) / Math.max(1, c.maxMarks) }))
    .sort((a, b) => a.cov - b.cov || a.ratio - b.ratio)
    .slice(0, 3);
  for (const { c, cov } of weakest) {
    const cGaps = openGaps.filter((g) => g.criterionId === c.id).sort((a, b) => b.marksPotential - a.marksPotential);
    const cPending = state.docs.filter((d) => d.criterionId === c.id && d.status === 'review');
    const g = cGaps[0];
    add({
      id: `q-ready-${c.id}`, criterionId: c.id, trigger: 'readiness',
      question: g
        ? `${c.id} (${c.shortName}) is at ${cov}% verified coverage with gap ${g.id} still open: “${g.title}”. Which verified evidence will you table to close it, and by when?`
        : `${c.id} (${c.shortName}) is at ${cov}% verified coverage and ${metrics.criterionScores[c.id] ?? 0}/${c.maxMarks} estimated marks. Which verified records best demonstrate this criterion, and what is still weak?`,
      why: `This criterion is among the three weakest in the current workspace (${cov}% coverage, ${cGaps.length} open gap(s), ${cPending.length} record(s) awaiting review).`,
      followUps: cGaps.slice(0, 2).map((x) => `${x.id}: ${x.title} (due ${fmtDate(x.dueDate)})`).concat(cPending.length ? [`Why is ${cPending[0].fileName} still awaiting verification?`] : []).slice(0, 3),
    });
  }

  // 2. Critical and high open gaps, with recorded priority and deadline.
  openGaps
    .filter((g) => g.priority === 'critical' || g.priority === 'high')
    .sort((a, b) => b.marksPotential - a.marksPotential)
    .slice(0, 4)
    .forEach((g) => {
      add({
        id: `q-gap-${g.id}`, criterionId: g.criterionId, trigger: 'gap',
        question: `Gap ${g.id} (${g.departmentId === 'INST' ? 'institution-wide' : g.departmentId}, ${priorityLabel(g.priority)} priority) records: “${g.title}”. What is the root cause, what corrective evidence is being collected, and when will it be verified?`,
        why: `Recorded as an open ${g.priority} gap affecting ${g.criterionId} with ${g.marksPotential} marks potential and due date ${fmtDate(g.dueDate)}.`,
        followUps: [`Who owns gap ${g.id}?`, g.status === 'in_progress' ? 'What progress has been recorded so far?' : 'What document will you upload as verification?'],
      });
    });

  // 3. Attainment inconsistencies from stored datasets.
  const findings = att.flatMap((d) => d.findings.map((f) => ({ d, f })))
    .sort((a, b) => severityRank(b.f.severity) - severityRank(a.f.severity));
  findings.slice(0, 3).forEach(({ d, f }) => {
    add({
      id: `q-att-${d.id}-${f.id}`, criterionId: 'C3', trigger: 'attainment',
      question: `${d.courseName || d.courseCode || d.id}${f.outcomeCode ? ` (${f.outcomeCode})` : ''}: ${f.message} How is the calculation method reconciled and what corrective record exists?`,
      why: `Stored attainment validation finding (${f.severity} severity, ${f.category.replace(/_/g, ' ')}) on dataset ${d.id} for ${d.departmentId}. Corrective action recorded: ${f.recommendation}`,
      followUps: ['Who approved the attainment method used?', 'Where is the corrected workbook and verification record?'],
    });
  });

  // 4. Evidence awaiting human verification.
  state.docs.filter((d) => d.status === 'review').slice(0, 3).forEach((d) => {
    add({
      id: `q-verify-${d.id}`, criterionId: d.criterionId, trigger: 'verification',
      question: `${d.fileName} is still awaiting human verification for ${d.criterionId} (${d.departmentId}). What verified content supports this classification, and what decision should the reviewer record?`,
      why: `Unverified evidence is not counted toward readiness. This record is currently in review and must be resolved by a human reviewer.`,
      followUps: ['What was the classifier suggestion and confidence?', 'What distinguishes this document from a duplicate or wrong-year version?'],
    });
  });

  // 5. Eligibility concerns.
  const elig = scoring?.eligibility;
  if (elig?.status === 'evaluated') {
    elig.outcomes.filter((o) => o.status !== 'satisfied').forEach((o) => {
      const failed = o.conditions.filter((c) => !c.passed);
      if (failed.length === 0) return;
      add({
        id: `q-elig-${o.id}`, criterionId: 'C4', trigger: 'eligibility',
        question: `For the ${o.label} estimate, ${failed.map((c) => `${c.label}: ${c.detail}`).join('; ')}. What authoritative records will you produce to satisfy these conditions?`,
        why: `Simulated eligibility evaluated under framework ${scoring?.frameworkId ?? 'active'}. Total marks alone do not establish eligibility.`,
        followUps: failed.slice(0, 2).map((c) => `Where is the source record for ${c.label}?`),
      });
    });
  } else if (elig?.status === 'insufficient_information') {
    add({
      id: 'q-elig-missing', criterionId: 'C4', trigger: 'eligibility',
      question: `Eligibility cannot be estimated because these inputs are missing: ${elig.missingInputs.join(', ')}. Which office will supply the verified values?`,
      why: `Framework ${scoring?.frameworkId} requires these eligibility inputs before an expected simulated outcome can be calculated. Missing inputs are not assumed satisfied.`,
      followUps: ['What is the approved source for the three-year admissions average?', 'How is the faculty-student ratio calculated from the staff and student registers?'],
    });
  } else if (scoring) {
    add({
      id: 'q-elig-unconfirmed', criterionId: 'C4', trigger: 'eligibility',
      question: `No eligibility rules are configured for framework ${scoring.frameworkId}, so eligibility is not evaluated. Which framework version applies to this cycle, and how will eligibility be confirmed?`,
      why: 'Total marks alone do not determine accreditation eligibility.',
      followUps: ['Which framework has been selected for this assessment cycle?', 'What eligibility inputs are available?'],
    });
  }

  // 6. Fill remaining criteria with generic prompts anchored to live numbers.
  const remaining = [...state.criteria]
    .filter((c) => !out.some((q) => q.criterionId === c.id))
    .sort((a, b) => (metrics.criterionCoverage[a.id] ?? 0) - (metrics.criterionCoverage[b.id] ?? 0));
  for (const c of remaining) {
    if (out.length >= 10) break;
    const base = CRITERION_PROMPT[c.id];
    add({
      id: `q-base-${c.id}`, criterionId: c.id, trigger: 'criterion',
      question: `${base.question} Current verified coverage is ${metrics.criterionCoverage[c.id] ?? 0}% with ${metrics.criterionScores[c.id] ?? 0}/${c.maxMarks} estimated marks.`,
      why: base.why, followUps: base.followUps,
    });
  }
  return out;
}

function severityRank(s: string) { return s === 'critical' ? 4 : s === 'high' ? 3 : s === 'medium' ? 2 : 1; }

type PracticeStatus = 'unreviewed' | 'ready' | 'prep';

const STATUS_META: Record<PracticeStatus, { label: string; cls: string }> = {
  unreviewed: { label: 'Not practised', cls: 'bg-linen text-muted' },
  ready: { label: 'Ready to present', cls: 'bg-sage/60 text-forest' },
  prep: { label: 'Needs preparation', cls: 'bg-gold-light/55 text-[#6d5324]' },
};

function buildSuggestedResponse(q: VisitQuestion, state: AppState, metrics: DerivedMetrics, att: AttDataset[], scoring: ScoringLite | null) {
  const c = CRITERION_MAP[q.criterionId];
  const verified = state.docs.filter((d) => d.criterionId === q.criterionId && d.status === 'verified');
  const pending = state.docs.filter((d) => d.criterionId === q.criterionId && d.status === 'review');
  const openGaps = state.gaps.filter((g) => g.criterionId === q.criterionId && g.status !== 'resolved');
  const points: string[] = [];

  points.push(`State the verified position plainly: ${metrics.criterionCoverage[q.criterionId]}% evidence coverage for ${q.criterionId} (${c.shortName}), with an estimated ${metrics.criterionScores[q.criterionId] ?? 0} / ${c.maxMarks} marks. Say clearly that the estimate is an internal preparation figure, not an official score.`);

  if (verified.length > 0) {
    points.push(`Evidence to table: ${verified.slice(0, 3).map((d) => `${d.title} (${d.fileName})`).join('; ')}${verified.length > 3 ? `; plus ${verified.length - 3} further verified record${verified.length - 3 === 1 ? '' : 's'}` : ''}.`);
  } else {
    points.push(`No verified evidence is recorded for ${q.criterionId} in the workspace. Acknowledge that openly and explain the plan instead of claiming compliance.`);
  }

  if (openGaps.length > 0) {
    points.push(`Be direct about open gaps: ${openGaps.slice(0, 2).map((g) => `${g.id} — ${g.title} (${priorityLabel(g.priority)} priority, due ${fmtDate(g.dueDate)})`).join('; ')}. Do not claim full compliance for this criterion until these are resolved.`);
  } else {
    points.push(`No open gaps are recorded for ${q.criterionId}; keep a current evidence index ready for sampling.`);
  }

  if (pending.length > 0) {
    points.push(`Records still in review are not verified and should not be counted: ${pending.slice(0, 2).map((d) => d.fileName).join('; ')}.`);
  }

  if (q.trigger === 'attainment' || q.criterionId === 'C3') {
    const findings = att.flatMap((d) => d.findings.map((f) => ({ d, f })));
    if (findings.length > 0) {
      points.push(`Attainment status: ${findings.length} validation finding(s) stored. ${findings.slice(0, 2).map(({ d, f }) => `${d.courseCode || d.courseName || d.id}${f.outcomeCode ? ` ${f.outcomeCode}` : ''}: ${f.message}`).join(' ')} Explain the approved method, the corrected calculation, and the verification record.`);
    } else if (att.length === 0) {
      points.push('No attainment dataset is stored for this scope. Do not claim CO attainment figures that are not backed by a parsed workbook or recorded inputs.');
    } else {
      points.push(`${att.length} attainment dataset(s) are stored with no open consistency findings. Be ready to walk through the configured method and one CO calculation from the uploaded workbook.`);
    }
  }

  if (q.trigger === 'eligibility') {
    const elig = scoring?.eligibility;
    if (elig?.status === 'evaluated') {
      const failed = elig.outcomes.flatMap((o) => o.conditions.filter((cond) => !cond.passed && (o.id === 'six_year' || o.id === 'three_year')));
      points.push(failed.length > 0
        ? `Eligibility position: expected simulated outcome ${elig.expectedOutcome}. Unmet conditions recorded: ${failed.map((x) => `${x.label} (${x.detail})`).join('; ')}. Explain the source records for these values and the remediation plan.`
        : `Eligibility position: expected simulated outcome ${elig.expectedOutcome}. Present the source records for the three-year admissions average and faculty-student ratio, and state that this is an internal simulation, not an official decision.`);
    } else if (elig?.status === 'insufficient_information') {
      points.push(`Eligibility is not estimated because inputs are missing: ${elig.missingInputs.join(', ')}. State who will supply each value and do not assume the conditions are satisfied.`);
    } else {
      points.push('Eligibility rules are not configured for the active framework. State that eligibility is not evaluated and total marks alone do not establish it.');
    }
  }

  return points;
}

export default function MockVisit() {
  const { state, metrics, toast } = useStore();
  const navigate = useNavigate();
  const [focus, setFocus] = useState<'all' | CriterionId>('all');
  const [statuses, setStatuses] = useState<Record<string, PracticeStatus>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [att, setAtt] = useState<AttDataset[]>([]);
  const [scoring, setScoring] = useState<ScoringLite | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const a = await api<{ datasets: AttDataset[] }>('/api/attainment/overview');
        if (alive) setAtt(a.datasets);
      } catch { if (alive) setAtt([]); }
      try {
        const s = await api<ScoringLite>('/api/scoring/current');
        if (alive) setScoring(s);
      } catch { if (alive) setScoring(null); }
    };
    void load();
    return () => { alive = false; };
  }, [state.gaps, state.docs, state.activeFrameworkId]);

  const questions = useMemo(() => buildQuestions(state, metrics, att, scoring), [state, metrics, att, scoring]);
  const fallback = questions[0] ?? { id: 'q-none', criterionId: 'C1' as CriterionId, question: '', why: '', followUps: [], trigger: 'criterion' as const };
  const [activeId, setActiveId] = useState<string>(fallback.id);
  useEffect(() => {
    if (questions.length > 0 && !questions.some((q) => q.id === activeId)) setActiveId(questions[0].id);
  }, [questions, activeId]);

  const visible = useMemo(() => (focus === 'all' ? questions : questions.filter((q) => q.criterionId === focus)), [focus, questions]);
  const active = visible.find((q) => q.id === activeId) ?? visible[0] ?? fallback;
  const activeIndexVisible = visible.findIndex((q) => q.id === active.id);
  const activeIndexAll = Math.max(0, questions.findIndex((q) => q.id === active.id));
  const statusOf = (id: string): PracticeStatus => statuses[id] ?? 'unreviewed';
  const activeStatus = statusOf(active.id);
  const suggested = useMemo(() => buildSuggestedResponse(active, state, metrics, att, scoring), [active, state, metrics, att, scoring]);

  const counts = useMemo(() => {
    const c = { ready: 0, prep: 0, unreviewed: 0 };
    for (const q of questions) c[statusOf(q.id)] += 1;
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statuses, questions]);
  const visibleCounts = useMemo(() => {
    const c = { ready: 0, prep: 0, unreviewed: 0 };
    for (const q of visible) c[statusOf(q.id)] += 1;
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statuses, visible]);
  const progressPct = questions.length > 0 ? Math.round(((questions.length - counts.unreviewed) / questions.length) * 100) : 0;
  const flagged = questions.filter((q) => statusOf(q.id) === 'prep');

  function changeFocus(value: string) {
    const next = value as 'all' | CriterionId;
    setFocus(next);
    const list = next === 'all' ? questions : questions.filter((q) => q.criterionId === next);
    setActiveId(list[0]?.id ?? fallback.id);
  }
  function setStatus(id: string, status: PracticeStatus) {
    setStatuses((prev) => ({ ...prev, [id]: prev[id] === status ? 'unreviewed' : status }));
  }
  function goNext() {
    const next = visible[(activeIndexVisible + 1) % Math.max(1, visible.length)];
    if (next) setActiveId(next.id);
  }
  function goPrev() {
    const prev = visible[(activeIndexVisible - 1 + visible.length) % Math.max(1, visible.length)];
    if (prev) setActiveId(prev.id);
  }
  function restart() {
    setStatuses({});
    setNotes({});
    const list = focus === 'all' ? questions : questions.filter((q) => q.criterionId === focus);
    setActiveId(list[0]?.id ?? fallback.id);
    toast('Practice session restarted. Notes and practice ratings were cleared.', 'info');
  }

  const activeCriterion = CRITERION_MAP[active.criterionId];

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Progress & reporting"
        title="Mock expert visit"
        description="Practise answering questions generated from your current weakest criteria, open gaps, attainment findings, pending verification and eligibility position."
        actions={
          <>
            <div className="min-w-[190px]">
              <label htmlFor="mock-focus" className="sr-only">Focus criterion</label>
              <SelectInput id="mock-focus" value={focus} onChange={(e) => changeFocus(e.target.value)} className="h-10 bg-ivory text-[12px]">
                <option value="all">All criteria · {questions.length} questions</option>
                {state.criteria.map((c) => (
                  <option key={c.id} value={c.id}>{c.id} · {c.shortName} ({questions.filter((q) => q.criterionId === c.id).length})</option>
                ))}
              </SelectInput>
            </div>
            <Btn variant="secondary" icon={RotateCcw} onClick={restart}>Restart session</Btn>
          </>
        }
      />

      <Callout tone="info" title="Generated from current records">
        Questions change automatically with open gaps, verified coverage, attainment findings, pending reviews and the eligibility simulation. This is a preparation exercise, not an official NBA expert visit; self-ratings do not predict accreditation outcomes.
      </Callout>

      <div className="grid items-start gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <section className="card overflow-hidden" aria-labelledby="mock-list-title">
            <div className="border-b border-stone/60 bg-cream/45 px-4 py-3.5">
              <p className="eyebrow">Question set</p>
              <h2 id="mock-list-title" className="section-title mt-0.5">{focus === 'all' ? 'All criteria' : `${focus} · ${activeCriterion.shortName}`}</h2>
              <p className="mt-1 text-[11.5px] text-muted">Showing {visible.length} of {questions.length} questions · {visibleCounts.ready} ready, {visibleCounts.prep} need prep</p>
            </div>
            <ul className="max-h-[520px] space-y-1 overflow-y-auto p-2.5">
              {visible.map((q) => {
                const st = statusOf(q.id);
                const isActive = q.id === active.id;
                return (
                  <li key={q.id}>
                    <button
                      type="button"
                      onClick={() => setActiveId(q.id)}
                      aria-current={isActive ? 'true' : undefined}
                      className={cn(
                        'flex w-full items-start gap-2.5 rounded-control border px-2.5 py-2.5 text-left transition-all duration-200',
                        isActive ? 'border-olive-400 bg-olive-50 shadow-[0_8px_20px_-18px_rgba(65,79,43,0.9)] ring-1 ring-olive-500/15' : 'border-transparent hover:border-stone/70 hover:bg-cream/60',
                      )}
                    >
                      <span className={cn('mt-[1px] flex h-6 w-7 shrink-0 items-center justify-center rounded-[8px] font-display text-[10.5px] font-extrabold', isActive ? 'bg-olive-600 text-ivory' : 'bg-linen text-olive-800')}>{questions.indexOf(q) + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="chip chip-olive bg-ivory px-2 py-0.5 text-[9.5px]">{q.criterionId}</span>
                          <span className="chip chip-neutral px-2 py-0.5 text-[9px]">{q.trigger}</span>
                          {st === 'ready' && <CheckCircle2 size={13} className="text-forest" aria-label="Ready to present" />}
                          {st === 'prep' && <AlertCircle size={13} className="text-gold-dark" aria-label="Needs preparation" />}
                        </span>
                        <span className={cn('mt-1 block text-[11.5px] font-semibold leading-snug', isActive ? 'text-charcoal' : 'text-charcoal/80')}>{q.question}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="card p-4 sm:p-5" aria-labelledby="mock-summary-title">
            <div className="flex items-center justify-between gap-2">
              <div><p className="eyebrow">Session summary</p><h2 id="mock-summary-title" className="section-title mt-0.5">Practice progress</h2></div>
              <MessagesSquare size={18} className="text-olive-600" aria-hidden="true" />
            </div>
            <div className="mt-3 flex items-end justify-between gap-2">
              <p className="font-display text-[28px] font-extrabold leading-none tracking-[-0.04em] text-charcoal tabular">{progressPct}%</p>
              <p className="text-[11px] text-muted">{questions.length - counts.unreviewed} of {questions.length} practised</p>
            </div>
            <ProgressBar value={progressPct} className="mt-2.5" label={`${progressPct} percent of questions practised`} />
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[
                { label: 'Ready', value: counts.ready, cls: 'bg-sage/45 text-forest' },
                { label: 'Needs prep', value: counts.prep, cls: 'bg-gold-light/45 text-[#6d5324]' },
                { label: 'Not practised', value: counts.unreviewed, cls: 'bg-linen text-muted' },
              ].map((s) => (
                <div key={s.label} className={cn('rounded-control px-2.5 py-2 text-center', s.cls)}>
                  <p className="font-display text-[18px] font-extrabold leading-none tabular">{s.value}</p>
                  <p className="mt-1 text-[9.5px] font-semibold uppercase tracking-[0.06em] opacity-75">{s.label}</p>
                </div>
              ))}
            </div>
            {flagged.length > 0 && (
              <div className="mt-4 rounded-control border border-gold-light bg-gold-light/20 px-3 py-2.5">
                <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#6d5324]">Flagged for preparation</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {flagged.map((q) => (
                    <button key={q.id} type="button" onClick={() => { setActiveId(q.id); if (focus !== 'all' && focus !== q.criterionId) setFocus('all'); }} className="rounded-full border border-gold-light bg-ivory px-2.5 py-1 text-[10px] font-bold text-[#6d5324] transition-colors hover:bg-gold-light/35">
                      Q{questions.indexOf(q) + 1} · {q.criterionId}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <p className="mt-3 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
              <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
              This is a practice session only. Notes and ratings are kept in memory for the current session and are not written to the audit trail or persisted after reload.
            </p>
          </section>
        </aside>

        <div className="min-w-0 space-y-4">
          {visible.length === 0 ? (
            <div className="card"><EmptyState icon={MessagesSquare} title="No questions for this focus" description="Choose another criterion or return to all criteria." /></div>
          ) : (
            <>
              <section className="card overflow-hidden" aria-labelledby="mock-question-title">
                <div className="relative overflow-hidden border-b border-olive-700/40 bg-[linear-gradient(120deg,#354325_0%,#414F2B_55%,#5A7033_100%)] px-5 py-5 text-ivory sm:px-6 sm:py-6">
                  <span className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full border border-ivory/10" aria-hidden="true" />
                  <span className="pointer-events-none absolute -bottom-16 right-20 h-36 w-36 rounded-full border border-gold/20" aria-hidden="true" />
                  <div className="relative flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-gold/35 bg-olive-950/20 px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.13em] text-gold-light">Panel question {activeIndexAll + 1} of {questions.length}</span>
                      <span className="rounded-full bg-ivory/10 px-2.5 py-1 text-[10px] font-semibold text-ivory/80">{active.criterionId} · {activeCriterion.shortName}</span>
                      <span className="rounded-full bg-ivory/10 px-2.5 py-1 text-[10px] font-semibold text-ivory/80">Trigger: {active.trigger}</span>
                    </div>
                    <span className={cn('rounded-full px-2.5 py-1 text-[10px] font-bold', activeStatus === 'ready' ? 'bg-sage text-forest' : activeStatus === 'prep' ? 'bg-gold-light text-[#5c4520]' : 'bg-ivory/12 text-ivory/75')}>{STATUS_META[activeStatus].label}</span>
                  </div>
                  <h2 id="mock-question-title" className="relative mt-4 max-w-3xl font-display text-[21px] font-extrabold leading-[1.25] tracking-[-0.03em] text-ivory sm:text-[25px]">{active.question}</h2>
                  <p className="relative mt-3 flex items-start gap-2 text-[12px] leading-relaxed text-ivory/70">
                    <Info size={14} className="mt-[2px] shrink-0 text-gold-light" aria-hidden="true" />
                    <span><strong className="font-semibold text-ivory/90">Why the panel asks this:</strong> {active.why}</span>
                  </p>
                </div>

                <div className="space-y-5 p-5 sm:p-6">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="flex items-center gap-2 font-display text-[13px] font-extrabold text-charcoal"><Sparkles size={15} className="text-gold-dark" aria-hidden="true" /> Suggested response from your workspace</h3>
                      <span className="rounded-full bg-cream px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-muted">Grounded practice aid</span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-muted">Grounded in current server and workspace records; adapt it in your own words. Do not present estimates as official scores or claim criteria are fully met while gaps remain open.</p>
                    <ul className="mt-3 space-y-2">
                      {suggested.map((point, i) => (
                        <li key={i} className="flex items-start gap-2.5 rounded-control border border-olive-100 bg-olive-50/55 px-3.5 py-2.5 text-[12px] leading-relaxed text-charcoal/85">
                          <span className="mt-[2px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-olive-600 font-display text-[9.5px] font-extrabold text-ivory">{i + 1}</span>
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h3 className="flex items-center gap-2 font-display text-[13px] font-extrabold text-charcoal"><ListChecks size={15} className="text-olive-600" aria-hidden="true" /> Likely follow-up questions</h3>
                    <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
                      {active.followUps.map((f) => (
                        <li key={f} className="flex items-start gap-2 rounded-control border border-stone/65 bg-cream/40 px-3.5 py-2.5 text-[12px] leading-snug text-charcoal/85">
                          <ArrowRight size={13} className="mt-[2px] shrink-0 text-gold-dark" aria-hidden="true" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="mock-notes" className="field-label mb-0">Your preparation notes</label>
                      <span className="text-[10.5px] text-muted">Not saved to workspace</span>
                    </div>
                    <TextArea
                      id="mock-notes"
                      value={notes[active.id] ?? ''}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [active.id]: e.target.value }))}
                      placeholder="Write the evidence you will table, the names and dates you must confirm, and the wording you will use for open gaps…"
                      className="mt-1.5 min-h-[110px] text-[12.5px]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone/60 pt-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Btn variant={activeStatus === 'ready' ? 'primary' : 'secondary'} icon={CheckCircle2} onClick={() => setStatus(active.id, 'ready')}>Mark ready</Btn>
                      <Btn variant={activeStatus === 'prep' ? 'gold' : 'secondary'} icon={AlertCircle} onClick={() => setStatus(active.id, 'prep')}>Needs preparation</Btn>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={goPrev} className="icon-btn border border-stone/70 bg-ivory" aria-label="Previous question" title="Previous question" disabled={visible.length <= 1}><ChevronLeft size={17} /></button>
                      <span className="px-1 text-[11px] font-semibold text-muted tabular">{activeIndexVisible + 1} / {visible.length}</span>
                      <button type="button" onClick={goNext} className="icon-btn border border-stone/70 bg-ivory" aria-label="Next question" title="Next question" disabled={visible.length <= 1}><ChevronRight size={17} /></button>
                      <Btn variant="secondary" size="sm" iconRight={ArrowRight} onClick={goNext} className="ml-1.5">Next</Btn>
                    </div>
                  </div>
                </div>
              </section>

              <div className="grid gap-4 sm:grid-cols-2">
                <section className="card p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="eyebrow">Criterion workspace</p>
                      <h3 className="section-title mt-0.5">{active.criterionId} · {activeCriterion.shortName}</h3>
                      <p className="mt-1 text-[11.5px] text-muted">{metrics.criterionCoverage[active.criterionId]}% coverage · {metrics.criterionScores[active.criterionId]} / {activeCriterion.maxMarks} estimated marks · {state.gaps.filter((g) => g.criterionId === active.criterionId && g.status !== 'resolved').length} open gap(s)</p>
                    </div>
                    <Flag size={17} className="mt-1 shrink-0 text-terracotta" aria-hidden="true" />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Btn variant="secondary" size="sm" iconRight={ArrowUpRight} onClick={() => navigate(`/criteria?c=${active.criterionId}`)}>Open criterion</Btn>
                    <Btn variant="secondary" size="sm" iconRight={ArrowUpRight} onClick={() => navigate('/evidence')}>Evidence library</Btn>
                    <Btn variant="secondary" size="sm" iconRight={ArrowUpRight} onClick={() => navigate(`/gaps?criterion=${active.criterionId}`)}>Related gaps</Btn>
                  </div>
                </section>
                <section className="card p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="eyebrow">Suggested next step</p>
                      <h3 className="section-title mt-0.5">Turn practice into readiness</h3>
                      <p className="mt-1 text-[11.5px] leading-relaxed text-muted">After the session, address flagged questions in the workspace and confirm each answer against verified evidence.</p>
                    </div>
                    <Clock size={17} className="mt-1 shrink-0 text-olive-600" aria-hidden="true" />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Btn variant="primary" size="sm" iconRight={ArrowRight} onClick={() => navigate('/gaps')}>Open gap analysis</Btn>
                    <Btn variant="secondary" size="sm" iconRight={ArrowUpRight} onClick={() => navigate('/progress/milestones')}>Review milestones</Btn>
                    <Badge tone="neutral">{att.length} attainment dataset(s)</Badge>
                  </div>
                </section>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
