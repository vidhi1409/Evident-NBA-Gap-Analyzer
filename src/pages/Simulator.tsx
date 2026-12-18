import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  Gauge,
  Info,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { Badge, Btn, Callout, EmptyState, PageHead, PriorityBadge, ProgressBar } from '../components/ui';
import { CRITERION_MAP } from '../data/seed';
import { useStore } from '../lib/store';
import { cn, downloadBlob, PRIORITY_ORDER, priorityLabel } from '../lib/utils';
import type { AppState, CriterionId, DerivedMetrics, Gap } from '../types';

function useAnimatedNumber(target: number, duration = 520) {
  const [value, setValue] = useState(target);
  const previous = useRef(target);
  useEffect(() => {
    const from = previous.current;
    if (from === target) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      previous.current = target;
      setValue(target);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setValue(Math.round(from + (target - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
      else previous.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}

function projectScenario(state: AppState, metrics: DerivedMetrics, selectedIds: string[]) {
  const critScores: Record<CriterionId, number> = { ...metrics.criterionScores };
  const applied: { gap: Gap; requested: number; applied: number }[] = [];
  const selected = state.gaps
    .filter((g) => g.status !== 'resolved' && selectedIds.includes(g.id))
    .sort((a, b) => a.criterionId.localeCompare(b.criterionId) || a.id.localeCompare(b.id));
  for (const g of selected) {
    const max = CRITERION_MAP[g.criterionId].maxMarks;
    const before = critScores[g.criterionId];
    const after = Math.min(max, before + g.marksPotential);
    critScores[g.criterionId] = after;
    applied.push({ gap: g, requested: g.marksPotential, applied: after - before });
  }
  const projected = state.criteria.reduce((a, c) => a + critScores[c.id], 0);
  return { critScores, projected, applied };
}

function topOpenGaps(state: AppState, count = 3) {
  return state.gaps
    .filter((g) => g.status !== 'resolved' && g.marksPotential > 0)
    .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential)
    .slice(0, count)
    .map((g) => g.id);
}

export default function Simulator() {
  const { state, metrics, currentUser, toast } = useStore();
  const navigate = useNavigate();
  const user = currentUser!;
  const framework = state.frameworkVersions.find((f) => f.id === state.activeFrameworkId);

  const openActions = useMemo(
    () =>
      state.gaps
        .filter((g) => g.status !== 'resolved' && g.marksPotential > 0)
        .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential),
    [state.gaps],
  );

  const [selectedIds, setSelectedIds] = useState<string[]>(() => topOpenGaps(state));
  const [query, setQuery] = useState('');

  // Drop actions that no longer exist (e.g. a gap was resolved in another tab) to prevent double counting.
  useEffect(() => {
    const valid = new Set(openActions.map((g) => g.id));
    setSelectedIds((prev) => (prev.every((id) => valid.has(id)) ? prev : prev.filter((id) => valid.has(id))));
  }, [openActions]);

  const projection = useMemo(() => projectScenario(state, metrics, selectedIds), [state, metrics, selectedIds]);
  const gain = projection.projected - metrics.marks;
  const displayProjected = useAnimatedNumber(projection.projected);
  const displayGain = useAnimatedNumber(gain);
  const maxPossible = state.criteria.reduce((a, c) => a + c.maxMarks, 0);
  const eligibleActions = openActions.filter((g) => !query.trim() || `${g.id} ${g.title} ${g.criterionId} ${g.departmentId} ${g.priority}`.toLowerCase().includes(query.trim().toLowerCase()));
  const scoreAtCap = state.criteria.filter((c) => metrics.criterionScores[c.id] >= c.maxMarks).length;

  function toggle(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function resetScenario() {
    setSelectedIds(topOpenGaps(state));
    setQuery('');
    toast('Scenario reset to the three highest-priority improvement actions.', 'info');
  }

  function exportScenario() {
    const rows: string[][] = [
      ['Evident - What-if scenario export (illustrative estimate, not an official NBA score)'],
      ['Institution', 'Demo Polytechnic'],
      ['Framework', framework?.label ?? ''],
      ['Evidence readiness (separate from marks)', `${metrics.readiness}%`],
      ['Eligibility', 'Not confirmed - mandatory conditions and approved rules are not configured'],
      [],
      ['Criterion', 'Name', 'Current marks', 'Projected marks', 'Gain', 'Maximum marks'],
    ];
    for (const c of state.criteria) {
      const cur = metrics.criterionScores[c.id];
      const proj = projection.critScores[c.id];
      rows.push([c.id, c.name, String(cur), String(proj), String(proj - cur), String(c.maxMarks)]);
    }
    rows.push(['Total', '', String(metrics.marks), String(projection.projected), String(gain), String(maxPossible)]);
    rows.push([]);
    rows.push(['Selected actions', 'Gap ID', 'Criterion', 'Department', 'Requested marks', 'Applied marks (capped)', 'Status']);
    for (const a of projection.applied) {
      rows.push([a.gap.title, a.gap.id, a.gap.criterionId, a.gap.departmentId, String(a.requested), String(a.applied), a.gap.status]);
    }
    rows.push([]);
    rows.push(['Note', 'Hypothetical only. No readiness records were changed. Eligibility is not confirmed by total marks alone.']);
    const csv = '\uFEFF' + rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadBlob('evident_what_if_scenario.csv', csv, 'text/csv;charset=utf-8');
    toast('Scenario exported as CSV. No readiness records were changed.');
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Accreditation intelligence"
        title="Score simulator"
        description="Model how resolving prioritized gaps could move the illustrative score — without touching real readiness records."
        actions={<Badge tone="gold" dot className="bg-ivory/80">Illustrative estimate · not an official NBA score</Badge>}
      />

      {/* Hero score stage + eligibility */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.78fr)]">
        <section className="olive-mesh paper-grain relative overflow-hidden rounded-[26px] p-5 text-ivory shadow-[0_28px_60px_-34px_rgba(35,43,23,0.85)] sm:p-7" aria-labelledby="sim-score-title">
          <svg className="pointer-events-none absolute -right-24 -top-32 h-[460px] w-[460px] text-ivory/[0.07]" viewBox="0 0 460 460" fill="none" aria-hidden="true">
            <circle cx="230" cy="230" r="220" stroke="currentColor" />
            <circle cx="230" cy="230" r="176" stroke="currentColor" />
            <circle cx="230" cy="230" r="132" stroke="currentColor" strokeDasharray="3 7" />
          </svg>
          <div className="pointer-events-none absolute -bottom-28 left-1/3 h-72 w-72 rounded-full bg-gold/10 blur-3xl" aria-hidden="true" />

          <div className="relative z-10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-display text-[10.5px] font-bold uppercase tracking-[0.16em] text-gold-light/85">
                <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" /> Scenario modeller · AY {state.selectedAcademicYear.replace('-', '–')}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-ivory/15 bg-white/[0.06] px-2.5 py-1 text-[10.5px] font-semibold text-ivory/70">
                <ShieldCheck size={11} aria-hidden="true" /> {framework?.status === 'provisional' ? 'Provisional framework' : 'Working framework'} {framework?.label.match(/v[\d.]+/)?.[0] ?? ''}
              </span>
            </div>

            <div className="mt-5 grid items-end gap-5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.08fr)] md:gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ivory/45">Current illustrative score</p>
                <p className="mt-1.5 font-display text-[56px] font-extrabold leading-[0.95] tracking-[-0.055em] text-ivory tabular sm:text-[66px]">
                  {metrics.marks}
                  <span className="ml-1.5 font-display text-[19px] font-semibold tracking-normal text-ivory/40">/ {maxPossible}</span>
                </p>
                <p className="mt-2.5 text-[11.5px] leading-snug text-ivory/50">Sum of nine illustrative criterion estimates. Not an accreditation decision.</p>
              </div>

              <div className="hidden flex-col items-center justify-center gap-2 pb-5 md:flex" aria-hidden="true">
                <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold tabular', gain > 0 ? 'bg-gold/25 text-gold-light' : 'bg-white/[0.07] text-ivory/50')}>
                  {gain > 0 ? `+${displayGain}` : '+0'}
                </span>
                <span className="flex items-center gap-1 text-ivory/30">
                  <span className="h-px w-7 bg-ivory/20" />
                  <ArrowRight size={15} />
                </span>
                <span className="font-display text-[9px] font-bold uppercase tracking-[0.14em] text-ivory/35">modelled gain</span>
              </div>

              <div className="min-w-0 rounded-[20px] border border-ivory/15 bg-ivory/[0.07] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-sm sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-light/80">Projected scenario</p>
                  <TrendingUp size={16} className="text-gold-light" aria-hidden="true" />
                </div>
                <p className="mt-1.5 font-display text-[54px] font-extrabold leading-[0.95] tracking-[-0.055em] text-ivory tabular sm:text-[62px]" aria-live="polite">
                  {displayProjected}
                  <span className="ml-1.5 font-display text-[18px] font-semibold tracking-normal text-ivory/40">/ {maxPossible}</span>
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold tabular', gain > 0 ? 'bg-gold text-olive-950' : 'bg-white/10 text-ivory/60')}>
                    {gain > 0 ? <TrendingUp size={11} aria-hidden="true" /> : null} {gain > 0 ? `+${gain} marks` : 'No actions selected'}
                  </span>
                  <span className="text-[10.5px] text-ivory/45">if {selectedIds.length} selected {selectedIds.length === 1 ? 'gap is' : 'gaps are'} resolved</span>
                </div>
              </div>
            </div>

            {/* Score scale */}
            <div className="mt-7">
              <div className="relative h-3 rounded-full bg-ivory/10">
                <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#8A9D63] to-sage transition-[width] duration-700" style={{ width: `${(metrics.marks / maxPossible) * 100}%` }} />
                <div className="absolute inset-y-0 rounded-r-full bg-gradient-to-r from-gold to-gold-light transition-all duration-700" style={{ left: `${(metrics.marks / maxPossible) * 100}%`, width: `${(gain / maxPossible) * 100}%` }} />
                <span className="absolute -top-1 h-5 w-px bg-ivory/40" style={{ left: `${(metrics.marks / maxPossible) * 100}%` }} aria-hidden="true" />
              </div>
              <div className="mt-2 flex justify-between font-display text-[10px] font-semibold text-ivory/35 tabular">
                {[0, 250, 500, 750, 1000].map((t) => <span key={t}>{t}</span>)}
              </div>
            </div>

            <div className="mt-6 grid gap-4 border-t border-ivory/12 pt-5 sm:grid-cols-3 sm:gap-0">
              <div className="sm:pr-5">
                <p className="font-display text-[24px] font-extrabold leading-none tracking-[-0.035em] text-ivory tabular">{metrics.readiness}<span className="text-[13px] text-ivory/45">%</span></p>
                <p className="mt-1.5 text-[11px] leading-snug text-ivory/50"><span className="font-semibold text-ivory/75">Evidence readiness</span> · verified coverage, separate from marks</p>
              </div>
              <div className="sm:border-l sm:border-ivory/12 sm:px-5">
                <p className="font-display text-[24px] font-extrabold leading-none tracking-[-0.035em] text-ivory tabular">{state.criteria.filter((c) => metrics.criterionScores[c.id] > 0).length}<span className="text-[13px] text-ivory/45"> / 9</span></p>
                <p className="mt-1.5 text-[11px] leading-snug text-ivory/50"><span className="font-semibold text-ivory/75">Criteria with an estimate</span> · completeness of the scoring model</p>
              </div>
              <div className="sm:border-l sm:border-ivory/12 sm:pl-5">
                <p className="font-display text-[24px] font-extrabold leading-none tracking-[-0.035em] text-gold-light tabular">{selectedIds.length}<span className="text-[13px] text-ivory/45"> actions</span></p>
                <p className="mt-1.5 text-[11px] leading-snug text-ivory/50"><span className="font-semibold text-ivory/75">Scenario only</span> · no records are modified</p>
              </div>
            </div>
          </div>
        </section>

        {/* Eligibility & limitations */}
        <section className="card flex flex-col p-5 sm:p-6" aria-labelledby="sim-elig-title">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Decision guardrails</p>
              <h2 id="sim-elig-title" className="section-title mt-1">Eligibility &amp; limitations</h2>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold-light/50 text-gold-dark"><AlertCircle size={18} aria-hidden="true" /></span>
          </div>

          <div className="mt-4 rounded-[16px] border border-gold/40 bg-gold-light/30 p-4">
            <p className="font-display text-[14px] font-extrabold text-[#5f471d]">Eligibility not confirmed</p>
            <p className="mt-1.5 text-[12px] leading-relaxed text-[#6d5324]">
              Total marks alone do not determine accreditation eligibility. Mandatory eligibility conditions and the approved evaluation rules for the applicable NBA framework are not configured in this prototype, so eligibility is not evaluated.
            </p>
          </div>

          <ul className="mt-4 space-y-2.5">
            {[
              { label: 'Selected framework version', value: framework?.label ?? 'Not configured', tone: 'warn' },
              { label: 'Mandatory eligibility conditions', value: 'Not configured — not evaluated', tone: 'warn' },
              { label: 'Approved evaluation rules', value: 'Unavailable — eligibility not confirmed', tone: 'warn' },
              { label: 'Criterion maximum caps', value: 'Applied in every scenario', tone: 'ok' },
              { label: 'Marks-only eligibility rule', value: 'Not used', tone: 'ok' },
            ].map((row) => (
              <li key={row.label} className="flex items-start justify-between gap-3 border-b border-stone/50 pb-2.5 last:border-b-0 last:pb-0">
                <span className="text-[11.5px] text-muted">{row.label}</span>
                <span className={cn('max-w-[210px] text-right text-[11.5px] font-semibold leading-snug', row.tone === 'warn' ? 'text-[#8a5a25]' : 'text-forest')}>{row.value}</span>
              </li>
            ))}
          </ul>

          <div className="mt-4 rounded-[14px] border border-stone/65 bg-cream/45 p-3.5">
            <p className="eyebrow">Outstanding scoring limitations</p>
            <ul className="mt-2 space-y-1.5 text-[11.5px] leading-relaxed text-muted">
              <li className="flex items-start gap-2"><span className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" /><span>{metrics.openGaps} open gaps, including {metrics.urgentGaps} critical or high priority, still limit the estimate.</span></li>
              <li className="flex items-start gap-2"><span className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" /><span>{metrics.pendingReviews} evidence records await human review and are not verified.</span></li>
              <li className="flex items-start gap-2"><span className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" /><span>Criterion estimates use demonstration evidence, not an official NBA scoring rubric.</span></li>
            </ul>
          </div>

          <button type="button" onClick={() => navigate('/criteria')} className="mt-auto flex items-center justify-between rounded-[12px] bg-olive-50/80 px-3.5 py-2.5 pt-2.5 font-display text-[12px] font-bold text-olive-800 transition-colors hover:bg-olive-100/70">
            Review criteria &amp; evidence coverage <ArrowRight size={14} aria-hidden="true" />
          </button>
        </section>
      </div>

      {/* What-if workspace */}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
        {/* Actions */}
        <section className="card min-w-0 overflow-hidden" aria-labelledby="sim-actions-title">
          <div className="border-b border-stone/60 bg-cream/45 px-5 py-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="eyebrow">What-if actions</p>
                <h2 id="sim-actions-title" className="section-title mt-1">Choose improvements to model</h2>
                <p className="mt-1 text-[12px] text-muted">Each action maps to one open gap. Resolved gaps move into the current estimate automatically, so nothing is counted twice.</p>
              </div>
              <span className="rounded-full bg-olive-600 px-2.5 py-1 font-display text-[11px] font-extrabold text-ivory tabular">{selectedIds.length} selected</span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div className="relative min-w-[160px] flex-1">
                <label htmlFor="sim-search" className="sr-only">Filter improvement actions</label>
                <input id="sim-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter by gap, criterion or department…" className="input h-9 pl-3 text-[12px]" />
              </div>
              <Btn variant="secondary" size="sm" icon={Sparkles} onClick={() => { setSelectedIds(topOpenGaps(state)); toast('Top three priority actions selected.', 'info'); }}>Top 3</Btn>
              <Btn variant="ghost" size="sm" onClick={() => setSelectedIds([])} disabled={selectedIds.length === 0}>Clear</Btn>
            </div>
          </div>

          {eligibleActions.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title={openActions.length === 0 ? 'No costed improvement actions remain' : 'No actions match this filter'}
              description={openActions.length === 0 ? 'Every gap with a marks estimate is resolved. The current estimate already includes those gains.' : 'Clear the filter or search for another gap ID, criterion or department.'}
              action={query ? <Btn variant="secondary" size="sm" onClick={() => setQuery('')}>Clear filter</Btn> : undefined}
            />
          ) : (
            <ul className="max-h-[560px] space-y-1.5 overflow-y-auto p-3">
              {eligibleActions.map((g) => {
                const selected = selectedIds.includes(g.id);
                const max = CRITERION_MAP[g.criterionId].maxMarks;
                const current = metrics.criterionScores[g.criterionId];
                const remaining = max - current;
                return (
                  <li key={g.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={selected}
                      onClick={() => toggle(g.id)}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-[14px] border px-3 py-3 text-left transition-all duration-200',
                        selected ? 'border-olive-300 bg-olive-50/75 shadow-[0_8px_18px_-16px_rgba(65,79,43,0.8)]' : 'border-transparent hover:border-stone/70 hover:bg-cream/55',
                      )}
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-[6px] border transition-colors',
                          selected ? 'border-olive-600 bg-olive-600 text-ivory' : 'border-stone bg-ivory text-transparent',
                        )}
                        aria-hidden="true"
                      >
                        <Check size={12} strokeWidth={3.2} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-bold uppercase tracking-[0.09em] text-muted">
                          <span className="font-display text-olive-800">{g.criterionId}</span>
                          <span className="text-muted/40">·</span>
                          <span>{g.departmentId === 'INST' ? 'Institution' : g.departmentId}</span>
                          <span className="text-muted/40">·</span>
                          <span className={cn(g.priority === 'critical' ? 'text-burgundy' : g.priority === 'high' ? 'text-[#8a452f]' : g.priority === 'medium' ? 'text-gold-dark' : 'text-muted')}>{priorityLabel(g.priority)}</span>
                        </span>
                        <span className="mt-1 block text-[12.5px] font-semibold leading-snug text-charcoal">{g.title}</span>
                        <span className="mt-1 block text-[10.5px] text-muted">{g.id} · Criterion now at {current}/{max} · {g.marksPotential > remaining ? `capped gain +${remaining}` : `gain +${g.marksPotential}`}</span>
                      </span>
                      <span className={cn('shrink-0 rounded-full px-2 py-1 font-display text-[11.5px] font-extrabold tabular', selected ? 'bg-olive-600 text-ivory' : 'bg-linen text-olive-800')}>+{g.marksPotential}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="border-t border-stone/60 bg-cream/35 px-5 py-3">
            <p className="flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
              <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
              Actions are illustrative estimates tied to open gaps. Selecting them does not assign, submit or resolve anything. Criterion scores never exceed their configured maximum.
            </p>
          </div>
        </section>

        {/* Projection + summary */}
        <div className="min-w-0 space-y-5">
          <section className="card min-w-0 p-5 sm:p-6" aria-labelledby="sim-projection-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Criterion-wise projection</p>
                <h2 id="sim-projection-title" className="section-title mt-1">Current vs projected marks</h2>
                <p className="mt-1 text-[12px] text-muted">Current estimate plus selected improvements, capped at each criterion’s maximum.</p>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-muted">
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-olive-600" aria-hidden="true" /> Current</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-gold" aria-hidden="true" /> Scenario gain</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-linen ring-1 ring-inset ring-stone" aria-hidden="true" /> Remaining to max</span>
              </div>
            </div>

            <ul className="mt-5 space-y-3">
              {state.criteria.map((c) => {
                const cur = metrics.criterionScores[c.id];
                const proj = projection.critScores[c.id];
                const gainC = proj - cur;
                const curPct = (cur / c.maxMarks) * 100;
                const gainPct = (gainC / c.maxMarks) * 100;
                return (
                  <li key={c.id} className={cn('rounded-[13px] px-2 py-2 transition-colors', gainC > 0 && 'bg-gold-light/15')}>
                    <div className="grid grid-cols-[36px_108px_minmax(0,1fr)_auto] items-center gap-2.5 sm:grid-cols-[36px_128px_minmax(0,1fr)_132px]">
                      <span className={cn('flex h-7 w-9 items-center justify-center rounded-[9px] font-display text-[10.5px] font-extrabold', gainC > 0 ? 'bg-olive-600 text-ivory' : 'bg-linen text-olive-800')}>{c.id}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-[11.5px] font-semibold text-charcoal">{c.shortName}</span>
                        <span className="block text-[9.5px] text-muted sm:hidden">max {c.maxMarks}</span>
                      </span>
                      <span className="relative h-[10px] overflow-hidden rounded-full bg-linen" title={`${c.id}: current ${cur}, projected ${proj}, maximum ${c.maxMarks}`}>
                        <span className="absolute inset-y-0 left-0 bg-olive-600 transition-[width] duration-500" style={{ width: `${curPct}%` }} />
                        <span className="absolute inset-y-0 bg-gold transition-all duration-500" style={{ left: `${curPct}%`, width: `${gainPct}%` }} />
                      </span>
                      <span className="text-right">
                        <span className="font-display text-[12px] font-extrabold text-charcoal tabular">{cur}{gainC > 0 && <span className="text-olive-800"> → {proj}</span>}<span className="text-[10.5px] font-medium text-muted"> / {c.maxMarks}</span></span>
                        {gainC > 0 && <span className="ml-1.5 inline-flex items-center rounded-full bg-gold-light/70 px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#6d5324] tabular">+{gainC}</span>}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-cream/70 px-4 py-3">
              <span className="font-display text-[12px] font-bold text-charcoal">Total illustrative estimate</span>
              <span className="flex items-center gap-2 font-display text-[14px] font-extrabold text-charcoal tabular">
                {metrics.marks}
                <ArrowRight size={13} className="text-muted" aria-hidden="true" />
                <span className="text-olive-800">{projection.projected}</span>
                <span className="text-[11px] font-medium text-muted">/ {maxPossible}</span>
                <span className={cn('rounded-full px-2 py-0.5 text-[10.5px] font-extrabold', gain > 0 ? 'bg-olive-600 text-ivory' : 'bg-linen text-muted')}>{gain > 0 ? `+${gain}` : '+0'}</span>
              </span>
            </div>
          </section>

          {/* Scenario summary */}
          <section className="card p-5 sm:p-6" aria-labelledby="sim-summary-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Scenario summary</p>
                <h2 id="sim-summary-title" className="section-title mt-1">{selectedIds.length === 0 ? 'No actions selected' : `${selectedIds.length} action${selectedIds.length === 1 ? '' : 's'} modelled`}</h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Btn variant="secondary" size="sm" icon={Download} onClick={exportScenario} disabled={selectedIds.length === 0}>Export scenario</Btn>
                <Btn variant="ghost" size="sm" icon={RotateCcw} onClick={resetScenario}>Reset scenario</Btn>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2.5">
              <div className="rounded-[14px] border border-stone/65 bg-cream/45 px-3 py-3 text-center">
                <p className="font-display text-[24px] font-extrabold leading-none text-charcoal tabular">{metrics.marks}</p>
                <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Current</p>
              </div>
              <div className="rounded-[14px] border border-gold-light bg-gold-light/30 px-3 py-3 text-center">
                <p className="font-display text-[24px] font-extrabold leading-none text-olive-900 tabular">{displayProjected}</p>
                <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#6d5324]">Projected</p>
              </div>
              <div className="rounded-[14px] border border-olive-100 bg-olive-50/70 px-3 py-3 text-center">
                <p className="font-display text-[24px] font-extrabold leading-none text-olive-800 tabular">{gain > 0 ? `+${gain}` : '+0'}</p>
                <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Gain</p>
              </div>
            </div>

            {projection.applied.length > 0 ? (
              <ul className="mt-4 space-y-1.5">
                {projection.applied.map((a) => (
                  <li key={a.gap.id} className="flex items-center justify-between gap-3 rounded-[11px] bg-cream/45 px-3 py-2 text-[11.5px]">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="font-display font-extrabold text-olive-800">{a.gap.id}</span>
                      <span className="truncate text-charcoal/85">{a.gap.title}</span>
                    </span>
                    <span className="shrink-0 font-display font-extrabold text-olive-800 tabular">+{a.applied}{a.applied < a.requested ? ' (capped)' : ''}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 rounded-[12px] border border-dashed border-stone bg-cream/35 px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">
                Select one or more improvement actions on the left to model a scenario. Choose “Top 3” for the highest-priority starting point.
              </p>
            )}

            <div className="mt-4 flex items-start gap-2 rounded-[13px] border border-olive-100 bg-olive-50/60 px-3.5 py-3">
              <ShieldCheck size={14} className="mt-[2px] shrink-0 text-olive-700" aria-hidden="true" />
              <p className="text-[11.5px] leading-relaxed text-olive-900">
                <strong className="font-bold">Hypothetical only.</strong> Evidence readiness stays at {metrics.readiness}% and the audit trail is unchanged while you model. Scores become real only when evidence is verified and gaps are resolved in Gap analysis.
              </p>
            </div>
            {scoreAtCap > 0 && (
              <p className="mt-2 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted"><AlertTriangle size={12} className="mt-[1px] shrink-0" aria-hidden="true" /> {scoreAtCap} criterion estimate{scoreAtCap === 1 ? ' is' : 's are'} already at the maximum; further gains for those criteria are capped at zero.</p>
            )}
          </section>
        </div>
      </div>

      <p className="flex items-start gap-1.5 px-1 text-[10.5px] leading-snug text-muted">
        <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
        All prototype scores are illustrative estimates from synthetic demonstration data. They are not official NBA decisions, and eligibility is not confirmed.
      </p>
    </div>
  );
}
