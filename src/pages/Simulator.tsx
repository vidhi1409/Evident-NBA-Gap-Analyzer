import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  Info,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { Badge, Btn, Callout, EmptyState, PageHead, PriorityBadge, ProgressBar } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { useStore } from '../lib/store';
import { cn, downloadBlob, PRIORITY_ORDER } from '../lib/utils';

type EligibilityCondition = { id: string; label: string; type: string; operator: string; threshold: number | null; passed: boolean; actual: unknown; detail: string };
type EligibilityOutcome = { id: string; label: string; minScore: number | null; status: string; conditions: EligibilityCondition[]; satisfied: boolean };
type Eligibility = {
  status: string; outcomeCode: string; expectedOutcome: string; label: string; reason: string;
  missingInputs: string[]; requiredInputs: { key: string; label: string; unit?: string }[];
  inputs: Record<string, number | null>; outcomes: EligibilityOutcome[]; selectedOutcomeId?: string | null;
  totalMarks: number; fallbackLabel?: string; source?: string; note?: string; officialDecision: null | string;
  officialDecisionNote?: string; provisionalDisclaimer?: string; hypothetical?: boolean;
};
type WhatIfAdjustment = { gapId: string; criterionId: string; departmentId: string; requested: number; applied: number; capped: boolean; assumption: string };
type Scoring = {
  kind?: string; frameworkId: string; frameworkLabel: string; mode: string; provisional: boolean;
  readiness: number; marks: number; maxMarks: number; actualMarks?: number; criterionScores: Record<string, number>;
  actualCriterionScores?: Record<string, number>; breakdown: { criterionId: string; name: string; maxMarks: number; score: number }[];
  eligibility: Eligibility; expectedSimulatedOutcome?: { code: string; label: string; status: string; hypothetical: boolean; disclaimer?: string };
  scenarioAdjustments?: WhatIfAdjustment[]; scenarioGapIds?: string[]; note?: string; error?: string;
};

function useAnimatedNumber(target: number, duration = 420) {
  const [value, setValue] = useState(target);
  const previous = useRef(target);
  useEffect(() => {
    const from = previous.current;
    if (from === target) return;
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

function topOpenGaps(gaps: { id: string; status: string; marksPotential: number; priority: 'critical' | 'high' | 'medium' | 'low' }[], count = 3) {
  return gaps.filter((g) => g.status !== 'resolved' && g.marksPotential > 0)
    .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential)
    .slice(0, count).map((g) => g.id);
}

export default function Simulator() {
  const { state, toast } = useStore();
  const navigate = useNavigate();
  const framework = state.frameworkVersions.find((f) => f.id === state.activeFrameworkId);

  const openActions = useMemo(
    () => state.gaps.filter((g) => g.status !== 'resolved' && g.marksPotential > 0)
      .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential),
    [state.gaps],
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(() => topOpenGaps(state.gaps));
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState<Scoring | null>(null);
  const [floatResult, setFloatResult] = useState<Scoring | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const valid = new Set(openActions.map((g) => g.id));
    setSelectedIds((prev) => (prev.every((id) => valid.has(id)) ? prev : prev.filter((id) => valid.has(id))));
  }, [openActions]);

  const loadCurrent = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api<Scoring>('/api/scoring/current');
      setCurrent(res);
    } catch (err) { setError(errorMessage(err)); } finally { setLoading(false); }
  }, []);

  const runScenario = useCallback(async (ids: string[]) => {
    setBusy(true);
    try {
      const res = await api<Scoring>('/api/scoring/what-if', { method: 'POST', body: { resolveGapIds: ids } });
      setFloatResult(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally { setBusy(false); }
  }, []);

  useEffect(() => { void loadCurrent(); }, [loadCurrent]);
  useEffect(() => {
    const t = window.setTimeout(() => { void runScenario(selectedIds); }, 120);
    return () => window.clearTimeout(t);
  }, [selectedIds, runScenario, state.activeFrameworkId, state.gaps]);

  const projection = floatResult && floatResult.kind === 'what_if' ? floatResult : current;
  const actualMarks = current?.marks ?? 0;
  const projected = projection?.marks ?? actualMarks;
  const gain = Math.max(0, projected - actualMarks);
  const maxPossible = current?.maxMarks ?? 1000;
  const displayProjected = useAnimatedNumber(projected);
  const displayGain = useAnimatedNumber(gain);
  const eligibility = (projection?.eligibility ?? current?.eligibility) as Eligibility | undefined;
  const eligibleActions = openActions.filter((g) => !query.trim() || `${g.id} ${g.title} ${g.criterionId} ${g.departmentId} ${g.priority}`.toLowerCase().includes(query.trim().toLowerCase()));
  const selectedSet = new Set(selectedIds);
  const adjustments = projection?.scenarioAdjustments ?? [];

  function toggle(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function resetScenario() {
    setSelectedIds(topOpenGaps(state.gaps));
    setQuery('');
    toast('Scenario reset to the three highest-priority improvement actions.', 'info');
  }

  function exportScenario() {
    if (!projection) return;
    const rows: string[][] = [
      ['Evident - What-if scenario export (hypothetical estimate, not an official NBA score)'],
      ['Institution', state.settings.institutionName?.trim() || 'Institution'], ['Framework', projection.frameworkLabel], ['Framework id', projection.frameworkId],
      ['Evidence readiness (separate from marks)', `${projection.readiness}%`],
      ['Current estimated marks', `${actualMarks}/${maxPossible}`],
      ['Projected scenario marks', `${projected}/${maxPossible}`],
      ['Expected simulated outcome (scenario)', eligibility?.expectedOutcome ?? ''],
      ['Official decision', 'Not issued - Evident never issues an official NBA decision'],
      [], ['Criterion', 'Name', 'Actual marks', 'Scenario marks', 'Gain', 'Maximum marks'],
    ];
    for (const c of projection.breakdown) {
      const actual = current?.criterionScores[c.criterionId] ?? 0;
      rows.push([c.criterionId, c.name, String(actual), String(c.score), String(round(c.score - actual)), String(c.maxMarks)]);
    }
    rows.push(['Total', '', String(actualMarks), String(projected), String(gain), String(maxPossible)]);
    rows.push([], ['Selected actions', 'Gap ID', 'Criterion', 'Department', 'Requested marks', 'Applied marks (capped)', 'Assumption']);
    for (const a of adjustments) rows.push([state.gaps.find((g) => g.id === a.gapId)?.title ?? a.gapId, a.gapId, a.criterionId, a.departmentId, String(a.requested), String(a.applied), a.assumption]);
    rows.push([], ['Eligibility note', eligibility?.reason ?? ''], ['Disclaimer', projection.note ?? '']);
    const csv = '\uFEFF' + rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadBlob('evident_what_if_scenario.csv', csv, 'text/csv;charset=utf-8');
    toast('Scenario exported as CSV. No readiness records were changed.');
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Accreditation intelligence"
        title="Score simulator"
        description="Model how resolving selected gaps could move the provisional score using the same version-aware engine as the live assessment — without changing any stored record."
        actions={<div className="flex flex-wrap gap-2"><Badge tone="gold" dot className="bg-ivory/80">Hypothetical · not an official NBA score</Badge><Btn variant="secondary" size="sm" icon={RefreshCw} onClick={() => { void loadCurrent(); toast('Live scoring and scenario projection refreshed.', 'info'); }} disabled={loading || busy}>Refresh</Btn></div>}
      />

      {error && <div role="alert" className="rounded-[12px] border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">{error}</div>}

      {loading && !current ? <div className="card h-52 animate-pulse" /> : !current ? null : (
        <>
          <Callout tone="info" title="How this projection is calculated">
            {current.mode === 'provisional_baseline'
              ? 'The active demonstration framework has no typed rules. The baseline engine adds the recorded marks potential of selected open gaps, capped at each criterion maximum.'
              : 'The active rule-based framework keeps actual verified marks unchanged and applies selected gap records as a clearly labelled planning overlay, capped at each criterion maximum. Verified evidence is still required to make scenario marks real.'}
            {' '}Eligibility below is evaluated by the active framework rules on the scenario marks using recorded eligibility inputs. Actual records are never modified by this page.
          </Callout>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.78fr)]">
            <section className="olive-mesh paper-grain relative overflow-hidden rounded-[26px] p-5 text-ivory shadow-[0_28px_60px_-34px_rgba(35,43,23,0.85)] sm:p-7" aria-labelledby="sim-score-title">
              <div className="relative z-10">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-display text-[10.5px] font-bold uppercase tracking-[0.16em] text-gold-light/85"><span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" /> Scenario modeller · AY {state.selectedAcademicYear.replace('-', '–')}</span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-ivory/15 bg-white/[0.06] px-2.5 py-1 text-[10.5px] font-semibold text-ivory/70"><ShieldCheck size={11} aria-hidden="true" /> {framework?.label ?? current.frameworkLabel}</span>
                </div>

                <div className="mt-5 grid items-end gap-5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.08fr)] md:gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ivory/45">Current provisional score</p>
                    <p className="mt-1.5 font-display text-[56px] font-extrabold leading-[0.95] tracking-[-0.055em] text-ivory tabular sm:text-[66px]">{actualMarks}<span className="ml-1.5 font-display text-[19px] font-semibold tracking-normal text-ivory/40">/ {maxPossible}</span></p>
                    <p className="mt-2.5 text-[11.5px] leading-snug text-ivory/50">{current.mode === 'provisional_baseline' ? 'Provisional baseline marks from the demonstration configuration.' : 'Estimated marks from configured typed rules and recorded inputs.'} Not an accreditation decision.</p>
                  </div>
                  <div className="hidden flex-col items-center justify-center gap-2 pb-5 md:flex" aria-hidden="true">
                    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold tabular', gain > 0 ? 'bg-gold/25 text-gold-light' : 'bg-white/[0.07] text-ivory/50')}>{gain > 0 ? `+${displayGain}` : '+0'}</span>
                    <span className="flex items-center gap-1 text-ivory/30"><span className="h-px w-7 bg-ivory/20" /><ArrowRight size={15} /></span>
                    <span className="font-display text-[9px] font-bold uppercase tracking-[0.14em] text-ivory/35">modelled gain</span>
                  </div>
                  <div className="min-w-0 rounded-[20px] border border-ivory/15 bg-ivory/[0.07] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-sm sm:p-5">
                    <div className="flex items-center justify-between gap-2"><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-light/80">Projected scenario</p><TrendingUp size={16} className="text-gold-light" aria-hidden="true" /></div>
                    <p className="mt-1.5 font-display text-[54px] font-extrabold leading-[0.95] tracking-[-0.055em] text-ivory tabular sm:text-[62px]" aria-live="polite">{displayProjected}<span className="ml-1.5 font-display text-[18px] font-semibold tracking-normal text-ivory/40">/ {maxPossible}</span></p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold tabular', gain > 0 ? 'bg-gold text-olive-950' : 'bg-white/10 text-ivory/60')}>{gain > 0 ? <TrendingUp size={11} aria-hidden="true" /> : null} {gain > 0 ? `+${gain} marks` : 'No actions selected'}</span>
                      <span className="text-[10.5px] text-ivory/45">if {selectedIds.length} selected {selectedIds.length === 1 ? 'gap is' : 'gaps are'} resolved</span>
                    </div>
                  </div>
                </div>

                <div className="mt-7">
                  <div className="relative h-3 rounded-full bg-ivory/10">
                    <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#8A9D63] to-sage transition-[width] duration-700" style={{ width: `${(actualMarks / maxPossible) * 100}%` }} />
                    <div className="absolute inset-y-0 rounded-r-full bg-gradient-to-r from-gold to-gold-light transition-all duration-700" style={{ left: `${(actualMarks / maxPossible) * 100}%`, width: `${(gain / maxPossible) * 100}%` }} />
                  </div>
                  <div className="mt-2 flex justify-between font-display text-[10px] font-semibold text-ivory/35 tabular">{[0, 250, 500, 750, 1000].map((t) => <span key={t}>{t}</span>)}</div>
                </div>

                <div className="mt-6 grid gap-4 border-t border-ivory/12 pt-5 sm:grid-cols-3 sm:gap-0">
                  <div className="sm:pr-5"><p className="font-display text-[24px] font-extrabold leading-none tracking-[-0.035em] text-ivory tabular">{current.readiness}<span className="text-[13px] text-ivory/45">%</span></p><p className="mt-1.5 text-[11px] leading-snug text-ivory/50"><span className="font-semibold text-ivory/75">Evidence readiness</span> · separate from marks</p></div>
                  <div className="sm:border-l sm:border-ivory/12 sm:px-5"><p className="font-display text-[24px] font-extrabold leading-none tracking-[-0.035em] text-ivory tabular">{current.provisional ? 'Provisional' : 'Rule-based'}</p><p className="mt-1.5 text-[11px] leading-snug text-ivory/50"><span className="font-semibold text-ivory/75">Calculation mode</span> · {current.frameworkId}</p></div>
                  <div className="sm:border-l sm:border-ivory/12 sm:pl-5"><p className="font-display text-[24px] font-extrabold leading-none tracking-[-0.035em] text-gold-light tabular">{adjustments.length || selectedIds.length}<span className="text-[13px] text-ivory/45"> actions</span></p><p className="mt-1.5 text-[11px] leading-snug text-ivory/50"><span className="font-semibold text-ivory/75">Scenario only</span> · no records are modified</p></div>
                </div>
              </div>
            </section>

            <section className="card flex flex-col p-5 sm:p-6" aria-labelledby="sim-elig-title">
              <div className="flex items-start justify-between gap-3">
                <div><p className="eyebrow">Decision guardrails</p><h2 id="sim-elig-title" className="section-title mt-1">Eligibility &amp; simulated outcome</h2></div>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold-light/50 text-gold-dark"><AlertCircle size={18} aria-hidden="true" /></span>
              </div>

              {!eligibility || eligibility.status === 'not_configured' ? (
                <div className="mt-4 rounded-[16px] border border-gold/40 bg-gold-light/30 p-4">
                  <p className="font-display text-[14px] font-extrabold text-[#5f471d]">Eligibility not confirmed</p>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-[#6d5324]">This framework version has no eligibility rules configured. Total marks alone never determine accreditation eligibility, so eligibility is not evaluated.</p>
                </div>
              ) : eligibility.status === 'insufficient_information' ? (
                <div className="mt-4 rounded-[16px] border border-gold/40 bg-gold-light/30 p-4">
                  <p className="font-display text-[14px] font-extrabold text-[#5f471d]">Insufficient information to estimate eligibility</p>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-[#6d5324]">{eligibility.reason}</p>
                  <p className="mt-1.5 text-[11px] font-semibold text-[#6d5324]">Missing inputs: {eligibility.missingInputs.join(', ')}</p>
                  <Btn variant="secondary" size="sm" iconRight={ArrowRight} className="mt-2.5" onClick={() => navigate('/scoring')}>Enter eligibility inputs</Btn>
                </div>
              ) : (
                <div className={cn('mt-4 rounded-[16px] border p-4', eligibility.outcomeCode === 'not_accredited' ? 'border-gold/40 bg-gold-light/30' : 'border-sage bg-sage/25')}>
                  <p className="font-display text-[14px] font-extrabold text-charcoal">{eligibility.expectedOutcome}</p>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-charcoal/75">{eligibility.reason}</p>
                  {eligibility.hypothetical && <Badge tone="gold" className="mt-2">Hypothetical scenario outcome</Badge>}
                </div>
              )}

              {eligibility && eligibility.status !== 'not_configured' && (
                <>
                  <dl className="mt-4 space-y-1.5 text-[11.5px]">
                    <div className="flex justify-between gap-2"><dt className="text-muted">Framework</dt><dd className="text-right font-semibold text-charcoal">{current.frameworkId}</dd></div>
                    {eligibility.requiredInputs.map((inp) => (
                      <div key={inp.key} className="flex justify-between gap-2"><dt className="text-muted">{inp.label}</dt><dd className="text-right font-semibold text-charcoal tabular">{eligibility.inputs?.[inp.key] === null || eligibility.inputs?.[inp.key] === undefined ? 'Missing' : `${eligibility.inputs[inp.key]}${inp.unit ? ` ${inp.unit}` : ''}`}</dd></div>
                    ))}
                  </dl>
                  <div className="mt-4 space-y-2">
                    {eligibility.outcomes.map((o) => (
                      <div key={o.id} className="rounded-[12px] border border-stone/65 bg-cream/35 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-display text-[12px] font-extrabold text-charcoal">{o.label}</span>
                          <Badge tone={o.satisfied ? 'sage' : o.status === 'insufficient_information' ? 'gold' : 'neutral'}>{o.status.replace(/_/g, ' ')}</Badge>
                        </div>
                        <ul className="mt-1.5 space-y-1">
                          {o.conditions.map((c) => (
                            <li key={c.id} className="flex items-start gap-1.5 text-[10.5px] leading-snug text-charcoal/75">
                              {c.passed ? <CheckCircle2 size={11} className="mt-[2px] shrink-0 text-forest" aria-hidden="true" /> : <AlertCircle size={11} className="mt-[2px] shrink-0 text-[#8a452f]" aria-hidden="true" />}
                              <span>{c.label}<span className="block text-muted">{c.detail}</span></span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                  {eligibility.source && <p className="mt-3 text-[10px] leading-snug text-muted">Rule source: {eligibility.source}</p>}
                </>
              )}
              <p className="mt-4 flex items-start gap-1.5 border-t border-stone/55 pt-3 text-[10.5px] leading-snug text-muted"><Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" /> Official decision: not issued. {eligibility?.provisionalDisclaimer ?? 'Simulated internal estimate only. A high score alone does not establish eligibility.'}</p>
            </section>
          </div>

          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
            <section className="card p-4 sm:p-5" aria-labelledby="sim-actions-title">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="eyebrow">Scenario actions</p><h2 id="sim-actions-title" className="section-title mt-1">Select gaps to model</h2><p className="mt-1 text-[12px] text-muted">Every option comes from an open gap record in your visible workspace. Unverified evidence is never counted.</p></div>
                <div className="flex flex-wrap gap-2"><Btn variant="secondary" size="sm" icon={Sparkles} onClick={() => { setSelectedIds(topOpenGaps(state.gaps)); toast('Top three priority actions selected.', 'info'); }}>Top 3</Btn><Btn variant="ghost" size="sm" onClick={resetScenario}>Reset</Btn><Btn variant="ghost" size="sm" icon={Download} onClick={exportScenario} disabled={!projection}>Export CSV</Btn></div>
              </div>
              <input type="search" aria-label="Filter gaps for the scenario" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter gaps by id, title, criterion or department…" className="input mt-3 h-10 w-full text-[12px]" />
              {openActions.length === 0 ? (
                <EmptyState compact icon={CheckCircle2} title="No open gaps to model" description="Every gap in your scope is resolved. New open gaps appear here automatically." />
              ) : (
                <ul className="mt-3 max-h-[430px] space-y-2 overflow-y-auto pr-1">
                  {eligibleActions.map((g) => {
                    const checked = selectedSet.has(g.id);
                    return (
                      <li key={g.id}>
                        <label className={cn('flex cursor-pointer items-start gap-3 rounded-[13px] border p-3 transition-colors', checked ? 'border-olive-300 bg-olive-50/60' : 'border-stone/65 bg-ivory hover:border-olive-200 hover:bg-cream/40')}>
                          <input type="checkbox" checked={checked} onChange={() => toggle(g.id)} className="mt-0.5 h-4 w-4 accent-[#556B2F]" />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5"><PriorityBadge priority={g.priority} /><span className="chip chip-neutral font-display">{g.id}</span><span className="chip chip-olive">{g.criterionId}</span><span className="chip chip-neutral">{g.departmentId}</span></span>
                            <span className="mt-1.5 block text-[12px] font-semibold leading-snug text-charcoal">{g.title}</span>
                            <span className="mt-0.5 block text-[10.5px] text-muted">{g.category.replace(/_/g, ' ')} · recorded marks potential {g.marksPotential} · due {g.dueDate || 'not set'}</span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="card p-4 sm:p-5" aria-labelledby="sim-breakdown-title">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="eyebrow">Criterion breakdown</p><h2 id="sim-breakdown-title" className="section-title mt-1">Actual versus scenario marks</h2><p className="mt-1 text-[12px] text-muted">Marks are capped at each criterion maximum, so the total can never exceed {maxPossible}.</p></div>
                <Badge tone="neutral">{projection?.frameworkId}</Badge>
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[460px] text-left text-[11.5px]">
                  <thead>
                    <tr className="border-b border-stone/65 bg-linen/70 text-[10px] font-bold uppercase tracking-[0.08em] text-olive-800">
                      <th scope="col" className="px-2 py-2.5">Criterion</th><th scope="col" className="px-2 py-2.5 text-right">Actual</th><th scope="col" className="px-2 py-2.5 text-right">Scenario</th><th scope="col" className="px-2 py-2.5 text-right">Gain</th><th scope="col" className="px-2 py-2.5 text-right">Max</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(projection?.breakdown ?? []).map((c) => {
                      const actual = current.criterionScores[c.criterionId] ?? 0;
                      const gainC = round(c.score - actual);
                      return (
                        <tr key={c.criterionId} className="border-b border-stone/45 last:border-b-0">
                          <td className="px-2 py-2.5"><span className="font-display text-[11.5px] font-extrabold text-charcoal">{c.criterionId}</span><span className="ml-1.5 text-[11px] text-muted">{c.name}</span></td>
                          <td className="px-2 py-2.5 text-right tabular text-charcoal/80">{actual}</td>
                          <td className="px-2 py-2.5 text-right font-semibold tabular text-olive-800">{c.score}</td>
                          <td className={cn('px-2 py-2.5 text-right font-semibold tabular', gainC > 0 ? 'text-forest' : 'text-muted')}>{gainC > 0 ? `+${gainC}` : '—'}</td>
                          <td className="px-2 py-2.5 text-right tabular text-muted">{c.maxMarks}</td>
                        </tr>
                      );
                    })}
                    <tr className="bg-olive-50/50 font-display font-extrabold text-charcoal">
                      <td className="px-2 py-2.5">Total</td><td className="px-2 py-2.5 text-right tabular">{actualMarks}</td><td className="px-2 py-2.5 text-right tabular">{projected}</td><td className="px-2 py-2.5 text-right tabular text-forest">{gain > 0 ? `+${gain}` : '—'}</td><td className="px-2 py-2.5 text-right tabular">{maxPossible}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <ProgressBar value={projected} className="mt-3" label={`Projected score ${projected} of ${maxPossible}`} />
              {adjustments.length > 0 && (
                <div className="mt-3 border-t border-stone/55 pt-3">
                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted">Applied scenario adjustments</p>
                  <ul className="mt-1.5 space-y-1.5">
                    {adjustments.map((a) => (
                      <li key={a.gapId} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-stone/60 bg-cream/40 px-2.5 py-2 text-[11px]">
                        <span className="font-semibold text-charcoal">{a.gapId} · {a.criterionId} · {a.departmentId}</span>
                        <span className={cn('tabular font-semibold', a.capped ? 'text-[#8a452f]' : 'text-forest')}>requested {a.requested}, applied +{a.applied}{a.capped ? ' (capped)' : ''}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="mt-3 flex items-start gap-1.5 border-t border-stone/55 pt-3 text-[10.5px] leading-snug text-muted"><Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" /> {projection?.note ?? 'Hypothetical projection only. Actual readiness, marks and stored assessments are not changed.'}</p>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function round(v: number) {
  return Math.round(v * 100) / 100;
}
