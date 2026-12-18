import { useMemo, useState } from 'react';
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
import { useStore } from '../lib/store';
import { cn, fmtDate, priorityLabel } from '../lib/utils';
import type { AppState, CriterionId, DerivedMetrics } from '../types';

type VisitQuestion = {
  id: string;
  criterionId: CriterionId;
  question: string;
  why: string;
  followUps: string[];
};

const QUESTIONS: VisitQuestion[] = [
  { id: 'q-c1-vision', criterionId: 'C1', question: 'How are the vision, mission and PEOs communicated to students and other stakeholders?', why: 'The panel tests whether the statements are known and used, not only displayed.', followUps: ['Where is the evidence of periodic review?', 'How are stakeholders involved in updating the PEOs?'] },
  { id: 'q-c2-delivery', criterionId: 'C2', question: 'Show how lesson plans translate the approved curriculum into classroom delivery.', why: 'The panel samples lesson plans against the curriculum and actual teaching records.', followUps: ['How do you handle deviations from the lesson plan?', 'What evidence shows teaching-learning beyond lectures?'] },
  { id: 'q-c3-co2', criterionId: 'C3', question: 'The Semester 4 workbook reports CO2 at 82% while recalculation gives 68%. Explain the method and corrective action.', why: 'Attainment calculations are a frequent source of overstated claims; the panel expects the exact method to be explained.', followUps: ['Who signs off on attainment calculations?', 'What evidence shows the corrected value?'] },
  { id: 'q-c3-mapping', criterionId: 'C3', question: 'How is the CO–PO mapping validated, and how does attainment feed back into course improvement?', why: 'The panel checks that attainment is not just computed, but acted upon.', followUps: ['What changed in the course after the last attainment cycle?', 'How do you verify question-wise mark totals?'] },
  { id: 'q-c4-progression', criterionId: 'C4', question: 'How do you track student performance and progression, and what action follows from the analysis?', why: 'The panel checks whether academic records lead to identifiable interventions.', followUps: ['How are slow learners and advanced learners identified?', 'Show the evidence of action taken.'] },
  { id: 'q-c4-placement', criterionId: 'C4', question: 'How is placement, internship and training evidence linked to program outcomes?', why: 'The panel expects placement claims to reconcile with student-wise records.', followUps: ['How do you verify employer and completion records?', 'Which cohorts are covered by the evidence?'] },
  { id: 'q-c5-qualification', criterionId: 'C5', question: 'What proportion of faculty meets qualification norms, and how is it evidenced?', why: 'Faculty qualification is a core requirement; certificates and cadre ratios must match the register.', followUps: ['Are duplicate certificates in the evidence base?', 'How are visiting faculty qualifications recorded?'] },
  { id: 'q-c5-development', criterionId: 'C5', question: 'How do you show faculty development activity and its contribution to the department?', why: 'The panel looks for participation, outcomes and supporting certificates rather than a list only.', followUps: ['What proportion of faculty participated in the last cycle?', 'How is the contribution matrix kept current?'] },
  { id: 'q-c6-inventory', criterionId: 'C6', question: 'The 2024 and 2025 laboratory inventories differ. Which register is authoritative, and how was the conflict resolved?', why: 'Version control and asset reconciliation are tested when two records describe the same facility.', followUps: ['Which register matches the fixed-asset records?', 'What happened to the superseded version?'] },
  { id: 'q-c6-utilisation', criterionId: 'C6', question: 'How does the department use laboratory facilities beyond the regular timetable?', why: 'The panel checks utilisation, maintenance and access records rather than equipment lists only.', followUps: ['Show the log of additional lab usage.', 'How are maintenance and breakdown records linked?'] },
  { id: 'q-c7-improvement', criterionId: 'C7', question: 'Describe one continuous-improvement initiative and the baseline and outcome that show its effect.', why: 'The panel looks for a clear problem statement, baseline, action and measured result.', followUps: ['What was measured before and after?', 'How was the initiative shared with other departments?'] },
  { id: 'q-c8-feedback', criterionId: 'C8', question: 'The E&TC student feedback file sits at 55% similarity to Criterion 8. What verified evidence supports student feedback and action taken?', why: 'The panel tests whether low-confidence evidence is verified, and whether feedback loops close.', followUps: ['How was this file classified by a human reviewer?', 'Show the action-taken record for the last feedback cycle.'] },
  { id: 'q-c8-support', criterionId: 'C8', question: 'How are student support services evaluated and improved?', why: 'The panel expects evidence of both support provision and follow-up on its effectiveness.', followUps: ['Which support services have utilisation records?', 'How are grievances and anti-ragging actions documented?'] },
  { id: 'q-c9-governance', criterionId: 'C9', question: 'How does the governance body review academic and financial performance, and how are decisions followed up?', why: 'The panel tests whether governance minutes show review and action, not only meetings.', followUps: ['Show how IQAC findings feed departmental plans.', 'How is budget utilisation reviewed and evidenced?'] },
];

type PracticeStatus = 'unreviewed' | 'ready' | 'prep';

const STATUS_META: Record<PracticeStatus, { label: string; cls: string }> = {
  unreviewed: { label: 'Not practised', cls: 'bg-linen text-muted' },
  ready: { label: 'Ready to present', cls: 'bg-sage/60 text-forest' },
  prep: { label: 'Needs preparation', cls: 'bg-gold-light/55 text-[#6d5324]' },
};

function buildSuggestedResponse(q: VisitQuestion, state: AppState, metrics: DerivedMetrics) {
  const c = CRITERION_MAP[q.criterionId];
  const verified = state.docs.filter((d) => d.criterionId === q.criterionId && d.status === 'verified');
  const pending = state.docs.filter((d) => d.criterionId === q.criterionId && d.status === 'review');
  const openGaps = state.gaps.filter((g) => g.criterionId === q.criterionId && g.status !== 'resolved');
  const points: string[] = [];

  points.push(`State the verified position plainly: ${metrics.criterionCoverage[q.criterionId]}% evidence coverage for ${q.criterionId} (${c.shortName}), with an illustrative estimate of ${metrics.criterionScores[q.criterionId]} / ${c.maxMarks} marks. Say clearly that the estimate is an internal preparation figure, not an official score.`);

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

  if (!openGaps.some((g) => g.id === 'G-001') && q.id === 'q-c3-co2') {
    const correctedDoc = state.docs.find((d) => d.supportsGapId === 'G-001' && d.status === 'verified');
    points.push(`Correction status: ${correctedDoc ? `${correctedDoc.fileName} is verified and linked to G-001. ` : ''}The corrected workbook now reconciles CO2 at 82% using the weighted 30–70 method, with a signed calculation note.${state.gaps.find((g) => g.id === 'G-001')?.status === 'resolved' ? ' Gap G-001 is resolved.' : ' Gap G-001 is ready to resolve in Gap analysis.'}`);
  } else if (q.id === 'q-c3-co2') {
    points.push('Correction status: G-001 is still open. The original workbook reports CO2 at 82% using the best of two attempts; the approved weighted method gives 68%. Explain the corrective action: recompute, add a signed calculation note, upload the corrected workbook linked to G-001, verify it, then resolve the gap.');
  }

  if (q.id === 'q-c6-inventory') {
    const conflict = state.conflictGroups.find((g) => g.id === 'CG-002');
    points.push(conflict?.status === 'resolved'
      ? 'Conflict status: CG-002 is resolved. The 2025 revision (v2) is retained and verified; the 2024 sheet is archived with its history preserved and nothing was deleted.'
      : 'Conflict status: CG-002 is open. v2 (2025 revision) lists 14 additional desktops and 4 GPU workstations and matches the fixed-asset register. Recommended action: retain and verify v2, archive the 2024 sheet with history preserved. Do not present the 2024 sheet as current.');
  }

  if (q.id === 'q-c8-feedback') {
    const feedback = state.docs.find((d) => d.id === 'd-entc-feedback');
    if (feedback && feedback.status !== 'verified') {
      points.push(`Current status of the feedback file: ${feedback.fileName} is still in review at ${feedback.confidence}% similarity and is not counted as verified evidence. Explain the human review decision and the evidence needed to support the feedback loop.`);
    } else if (feedback) {
      points.push(`Current status: ${feedback.fileName} is verified in the workspace. Show the action-taken record and follow-up cycle for the feedback themes.`);
    }
  }

  if (q.id === 'q-c7-improvement') {
    points.push(`C7 currently has ${metrics.criterionCoverage.C7}% coverage. If a specific initiative lacks a baseline or measured outcome in the evidence base, say so and present the improvement plan rather than inventing a result.`);
  }

  return points;
}

export default function MockVisit() {
  const { state, metrics, toast } = useStore();
  const navigate = useNavigate();
  const [focus, setFocus] = useState<'all' | CriterionId>('all');
  const [statuses, setStatuses] = useState<Record<string, PracticeStatus>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [activeId, setActiveId] = useState<string>(QUESTIONS[0].id);

  const visible = useMemo(() => (focus === 'all' ? QUESTIONS : QUESTIONS.filter((q) => q.criterionId === focus)), [focus]);
  const active = visible.find((q) => q.id === activeId) ?? visible[0] ?? QUESTIONS[0];
  const activeIndexVisible = visible.findIndex((q) => q.id === active.id);
  const activeIndexAll = QUESTIONS.findIndex((q) => q.id === active.id);
  const statusOf = (id: string): PracticeStatus => statuses[id] ?? 'unreviewed';
  const activeStatus = statusOf(active.id);
  const suggested = useMemo(() => buildSuggestedResponse(active, state, metrics), [active, state, metrics]);

  const counts = useMemo(() => {
    const c = { ready: 0, prep: 0, unreviewed: 0 };
    for (const q of QUESTIONS) c[statusOf(q.id)] += 1;
    return c;
  }, [statuses]);
  const visibleCounts = useMemo(() => {
    const c = { ready: 0, prep: 0, unreviewed: 0 };
    for (const q of visible) c[statusOf(q.id)] += 1;
    return c;
  }, [statuses, visible]);
  const progressPct = Math.round(((QUESTIONS.length - counts.unreviewed) / QUESTIONS.length) * 100);

  const flagged = QUESTIONS.filter((q) => statusOf(q.id) === 'prep');

  function changeFocus(value: string) {
    const next = value as 'all' | CriterionId;
    setFocus(next);
    const list = next === 'all' ? QUESTIONS : QUESTIONS.filter((q) => q.criterionId === next);
    setActiveId(list[0]?.id ?? QUESTIONS[0].id);
  }

  function setStatus(id: string, status: PracticeStatus) {
    setStatuses((prev) => ({ ...prev, [id]: prev[id] === status ? 'unreviewed' : status }));
  }

  function goNext() {
    const next = visible[(activeIndexVisible + 1) % visible.length];
    if (next) setActiveId(next.id);
  }

  function goPrev() {
    const prev = visible[(activeIndexVisible - 1 + visible.length) % visible.length];
    if (prev) setActiveId(prev.id);
  }

  function restart() {
    setStatuses({});
    setNotes({});
    const list = focus === 'all' ? QUESTIONS : QUESTIONS.filter((q) => q.criterionId === focus);
    setActiveId(list[0]?.id ?? QUESTIONS[0].id);
    toast('Practice session restarted. Notes and practice ratings were cleared.', 'info');
  }

  const activeCriterion = CRITERION_MAP[active.criterionId];

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Progress & reporting"
        title="Mock expert visit"
        description="Practise answering criterion-wise questions an NBA expert panel may ask, using suggested responses grounded in the current workspace and your own preparation notes."
        actions={
          <>
            <div className="min-w-[190px]">
              <label htmlFor="mock-focus" className="sr-only">Focus criterion</label>
              <SelectInput id="mock-focus" value={focus} onChange={(e) => changeFocus(e.target.value)} className="h-10 bg-ivory text-[12px]">
                <option value="all">All criteria · {QUESTIONS.length} questions</option>
                {state.criteria.map((c) => (
                  <option key={c.id} value={c.id}>{c.id} · {c.shortName} ({QUESTIONS.filter((q) => q.criterionId === c.id).length})</option>
                ))}
              </SelectInput>
            </div>
            <Btn variant="secondary" icon={RotateCcw} onClick={restart}>Restart session</Btn>
          </>
        }
      />

      <Callout tone="info" title="Simulated practice only">
        This is a preparation exercise, not an official NBA expert visit. Questions are illustrative, suggested responses are deterministic reading aids built from synthetic demonstration records, and self-ratings do not predict accreditation outcomes. Eligibility remains not confirmed.
      </Callout>

      <div className="grid items-start gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
        {/* Sidebar: question list + session summary */}
        <aside className="space-y-4">
          <section className="card overflow-hidden" aria-labelledby="mock-list-title">
            <div className="border-b border-stone/60 bg-cream/45 px-4 py-3.5">
              <p className="eyebrow">Question set</p>
              <h2 id="mock-list-title" className="section-title mt-0.5">{focus === 'all' ? 'All criteria' : `${focus} · ${activeCriterion.shortName}`}</h2>
              <p className="mt-1 text-[11.5px] text-muted">Showing {visible.length} of {QUESTIONS.length} questions · {visibleCounts.ready} ready, {visibleCounts.prep} need prep</p>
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
                        'flex w-full items-start gap-2.5 rounded-[12px] border px-2.5 py-2.5 text-left transition-all duration-200',
                        isActive ? 'border-olive-400 bg-olive-50 shadow-[0_8px_20px_-18px_rgba(65,79,43,0.9)] ring-1 ring-olive-500/15' : 'border-transparent hover:border-stone/70 hover:bg-cream/60',
                      )}
                    >
                      <span className={cn('mt-[1px] flex h-6 w-7 shrink-0 items-center justify-center rounded-[8px] font-display text-[10.5px] font-extrabold', isActive ? 'bg-olive-600 text-ivory' : 'bg-linen text-olive-800')}>{QUESTIONS.indexOf(q) + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="chip chip-olive bg-ivory px-2 py-0.5 text-[9.5px]">{q.criterionId}</span>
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
              <div>
                <p className="eyebrow">Session summary</p>
                <h2 id="mock-summary-title" className="section-title mt-0.5">Practice progress</h2>
              </div>
              <MessagesSquare size={18} className="text-olive-600" aria-hidden="true" />
            </div>
            <div className="mt-3 flex items-end justify-between gap-2">
              <p className="font-display text-[28px] font-extrabold leading-none tracking-[-0.04em] text-charcoal tabular">{progressPct}%</p>
              <p className="text-[11px] text-muted">{QUESTIONS.length - counts.unreviewed} of {QUESTIONS.length} practised</p>
            </div>
            <ProgressBar value={progressPct} className="mt-2.5" label={`${progressPct} percent of questions practised`} />
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[
                { label: 'Ready', value: counts.ready, cls: 'bg-sage/45 text-forest' },
                { label: 'Needs prep', value: counts.prep, cls: 'bg-gold-light/45 text-[#6d5324]' },
                { label: 'Not practised', value: counts.unreviewed, cls: 'bg-linen text-muted' },
              ].map((s) => (
                <div key={s.label} className={cn('rounded-[11px] px-2.5 py-2 text-center', s.cls)}>
                  <p className="font-display text-[18px] font-extrabold leading-none tabular">{s.value}</p>
                  <p className="mt-1 text-[9.5px] font-semibold uppercase tracking-[0.06em] opacity-75">{s.label}</p>
                </div>
              ))}
            </div>
            {flagged.length > 0 && (
              <div className="mt-4 rounded-[12px] border border-gold-light bg-gold-light/20 px-3 py-2.5">
                <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#6d5324]">Flagged for preparation</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {flagged.map((q) => (
                    <button key={q.id} type="button" onClick={() => { setActiveId(q.id); if (focus !== 'all' && focus !== q.criterionId) setFocus('all'); }} className="rounded-full border border-gold-light bg-ivory px-2.5 py-1 text-[10px] font-bold text-[#6d5324] transition-colors hover:bg-gold-light/35">
                      Q{QUESTIONS.indexOf(q) + 1} · {q.criterionId}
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

        {/* Active question */}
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
                      <span className="rounded-full border border-gold/35 bg-olive-950/20 px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.13em] text-gold-light">Panel question {activeIndexAll + 1} of {QUESTIONS.length}</span>
                      <span className="rounded-full bg-ivory/10 px-2.5 py-1 text-[10px] font-semibold text-ivory/80">{active.criterionId} · {activeCriterion.shortName}</span>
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
                  {/* Suggested response */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="flex items-center gap-2 font-display text-[13px] font-extrabold text-charcoal"><Sparkles size={15} className="text-gold-dark" aria-hidden="true" /> Suggested response from your workspace</h3>
                      <span className="rounded-full bg-cream px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-muted">Deterministic practice aid</span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-muted">Grounded in current records; adapt it in your own words. Do not present illustrative estimates as official scores or claim criteria are fully met while gaps remain open.</p>
                    <ul className="mt-3 space-y-2">
                      {suggested.map((point, i) => (
                        <li key={i} className="flex items-start gap-2.5 rounded-[12px] border border-olive-100 bg-olive-50/55 px-3.5 py-2.5 text-[12px] leading-relaxed text-charcoal/85">
                          <span className="mt-[2px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-olive-600 font-display text-[9.5px] font-extrabold text-ivory">{i + 1}</span>
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Follow-ups */}
                  <div>
                    <h3 className="flex items-center gap-2 font-display text-[13px] font-extrabold text-charcoal"><ListChecks size={15} className="text-olive-600" aria-hidden="true" /> Likely follow-up questions</h3>
                    <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
                      {active.followUps.map((f) => (
                        <li key={f} className="flex items-start gap-2 rounded-[12px] border border-stone/65 bg-cream/40 px-3.5 py-2.5 text-[12px] leading-snug text-charcoal/85">
                          <ArrowRight size={13} className="mt-[2px] shrink-0 text-gold-dark" aria-hidden="true" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Notes */}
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

                  {/* Actions */}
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

              {/* Workspace links */}
              <div className="grid gap-4 sm:grid-cols-2">
                <section className="card p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="eyebrow">Criterion workspace</p>
                      <h3 className="section-title mt-0.5">{active.criterionId} · {activeCriterion.shortName}</h3>
                      <p className="mt-1 text-[11.5px] text-muted">{metrics.criterionCoverage[active.criterionId]}% coverage · {metrics.criterionScores[active.criterionId]} / {activeCriterion.maxMarks} illustrative estimate · {state.gaps.filter((g) => g.criterionId === active.criterionId && g.status !== 'resolved').length} open gap(s)</p>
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
