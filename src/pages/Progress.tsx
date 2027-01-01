import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Clock,
  Flag,
  Info,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartTooltip, LegendDots } from '../components/Charts';
import { Badge, Btn, Callout, PageHead, PriorityBadge, ProgressBar, SelectInput } from '../components/ui';
import { institutionSnapshots, useStore } from '../lib/store';
import { cn, fmtDate, localDateIso, PRIORITY_ORDER } from '../lib/utils';

type SnapRow = {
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
  live?: boolean;
};

export default function Progress() {
  const { state, metrics, currentUser } = useStore();
  const navigate = useNavigate();
  const user = currentUser!;
  const isHod = user.role === 'hod';
  const visibleDepts = state.departments.filter((d) => !isHod || d.id === user.departmentId);
  const snapshots = useMemo(() => institutionSnapshots(state), [state]);
  const baseline = snapshots[0]?.readiness;
  const today = localDateIso();
  const hasDeadline = metrics.daysRemaining !== null;

  const allSnaps: SnapRow[] = useMemo(
    () => [
      ...snapshots,
      {
        id: 'live',
        label: 'Today — live workspace',
        shortLabel: 'Today',
        date: today,
        readiness: metrics.readiness,
        marks: metrics.marks,
        evidenceCount: metrics.totalDocs,
        gapsOpen: metrics.openGaps,
        gapsResolved: metrics.resolvedGaps,
        note: 'Live values from the current workspace.',
        live: true,
      },
    ],
    [snapshots, metrics, today],
  );

  const [fromId, setFromId] = useState('snap-0');
  const [toId, setToId] = useState('live');
  const from = allSnaps.find((s) => s.id === fromId) ?? allSnaps[0];
  const to = allSnaps.find((s) => s.id === toId) ?? allSnaps[allSnaps.length - 1];

  const trendData = allSnaps.map((s) => ({ name: s.shortLabel, readiness: s.readiness, marks: s.marks }));
  const flowData = allSnaps.map((s) => ({ name: s.shortLabel, evidence: s.evidenceCount, open: s.gapsOpen, resolved: s.gapsResolved, live: Boolean(s.live) }));

  const comparisonRows = [
    { label: 'Evidence readiness', a: from.readiness, b: to.readiness, delta: to.readiness - from.readiness, suffix: '%', goodWhenUp: true },
    { label: 'Illustrative marks', a: from.marks, b: to.marks, delta: to.marks - from.marks, suffix: '', goodWhenUp: true },
    { label: 'Current evidence records', a: from.evidenceCount, b: to.evidenceCount, delta: to.evidenceCount - from.evidenceCount, suffix: '', goodWhenUp: true },
    { label: 'Open gaps', a: from.gapsOpen, b: to.gapsOpen, delta: to.gapsOpen - from.gapsOpen, suffix: '', goodWhenUp: false },
    { label: 'Resolved gaps', a: from.gapsResolved, b: to.gapsResolved, delta: to.gapsResolved - from.gapsResolved, suffix: '', goodWhenUp: true },
  ];

  const checkpointCards = useMemo(() => {
    const cards: {
      id: string; phase: string; title: string; date: string; note: string;
      readiness: number; marks: number; evidence: number; open: number; resolved: number;
      state: 'complete' | 'current';
    }[] = snapshots.map((s) => ({
      id: s.id,
      phase: s.label.split(' — ')[0],
      title: s.label.split(' — ')[1] ?? s.label,
      date: s.date,
      note: s.note,
      readiness: s.readiness,
      marks: s.marks,
      evidence: s.evidenceCount,
      open: s.gapsOpen,
      resolved: s.gapsResolved,
      state: 'complete',
    }));
    const currentMilestone = state.milestones.find((m) => m.state === 'current');
    cards.push({
      id: 'current-final',
      phase: currentMilestone?.short || 'Today',
      title: currentMilestone?.label || 'Live workspace',
      date: today,
      note: currentMilestone?.description ?? 'Final internal readiness assessment and supporting reports.',
      readiness: metrics.readiness,
      marks: metrics.marks,
      evidence: metrics.totalDocs,
      open: metrics.openGaps,
      resolved: metrics.resolvedGaps,
      state: 'current',
    });
    return cards;
  }, [snapshots, state.milestones, metrics, today]);

  const upcomingGaps = useMemo(
    () =>
      state.gaps
        .filter((g) => g.status !== 'resolved' && (!isHod || g.departmentId === user.departmentId))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority])
        .slice(0, 5),
    [state.gaps, isHod, user.departmentId],
  );

  const deptAvg = Math.round(visibleDepts.reduce((a, d) => a + (metrics.deptReadiness[d.id] ?? 0), 0) / Math.max(1, visibleDepts.length));

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Progress & reporting"
        title="Preparation progress"
        description={isHod ? 'Institution-wide preparation snapshots, with a focus on your department’s current position. Snapshots are preserved at each checkpoint.' : 'A continuous view of the three-month accreditation preparation cycle. Historical snapshots are preserved, never overwritten.'}
        actions={
          <Btn variant="secondary" iconRight={ArrowRight} onClick={() => navigate('/progress/milestones')}>
            Milestone comparisons
          </Btn>
        }
      />

      {/* Milestone timeline */}
      <section className="card p-5 sm:p-6" aria-labelledby="prog-timeline-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Three-month preparation cycle</p>
            <h2 id="prog-timeline-title" className="section-title mt-1">Milestone timeline</h2>
            <p className="mt-1 text-[12px] text-muted">{hasDeadline ? `${fmtDate(state.settings.deadline)} · ${metrics.daysRemaining} days remaining` : 'No deadline set'}</p>
          </div>
          {state.milestones.some((milestone) => milestone.state === 'current') && <Badge tone="gold" dot className="bg-gold-light/45">In progress</Badge>}
        </div>

        <div className="mt-6 grid gap-5 md:grid-cols-4 md:gap-3">
          {state.milestones.map((m, i) => {
            const complete = m.state === 'complete';
            const current = m.state === 'current';
            return (
              <div key={m.id} className="relative">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-4 ring-ivory',
                      complete ? 'bg-olive-600 text-ivory' : current ? 'bg-gold text-olive-950' : 'border border-stone bg-linen text-muted',
                    )}
                  >
                    {complete ? <CheckCircle2 size={16} strokeWidth={2.4} aria-hidden="true" /> : current ? <span className="h-2.5 w-2.5 rounded-full bg-olive-950" aria-hidden="true" /> : <span className="font-display text-[11px] font-extrabold">{i + 1}</span>}
                    {current && <span className="absolute inset-0 -z-10 animate-ping rounded-full bg-gold/40" aria-hidden="true" />}
                  </span>
                  {i < state.milestones.length - 1 && (
                    <span className={cn('h-[2px] flex-1 rounded-full md:-mr-5', complete ? 'bg-olive-500/70' : 'bg-stone')} aria-hidden="true" />
                  )}
                </div>
                <div className={cn('mt-3 h-[calc(100%-44px)] rounded-panel border p-3.5', current ? 'border-gold/45 bg-gold-light/25' : complete ? 'border-stone/60 bg-cream/35' : 'border-dashed border-stone bg-cream/20')}>
                  <p className={cn('font-display text-[9.5px] font-bold uppercase tracking-[0.14em]', current ? 'text-gold-dark' : complete ? 'text-olive-700' : 'text-muted/70')}>
                    {m.short} · {fmtDate(m.date, { day: 'numeric', month: 'short', year: 'numeric' })}
                  </p>
                  <p className={cn('mt-1.5 font-display text-[13px] font-extrabold leading-snug', current ? 'text-charcoal' : complete ? 'text-charcoal/85' : 'text-muted')}>{m.label.replace(' — ', ' · ')}</p>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{m.description}</p>
                  {current && hasDeadline && (
                    <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-gold/25 px-2 py-1 text-[10px] font-bold text-[#6d5324]">
                      <Clock size={11} aria-hidden="true" /> {metrics.daysRemaining} days left · in progress
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Trend + snapshot comparison */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)]">
        <section className="card min-w-0 p-5 sm:p-6" aria-labelledby="prog-trend-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Historical snapshots + live values</p>
              <h2 id="prog-trend-title" className="section-title mt-1">Readiness &amp; illustrative marks trend</h2>
              <p className="mt-1 text-[12px] text-muted">Preserved snapshots show the journey from baseline to the live workspace.</p>
            </div>
            <LegendDots items={[{ label: 'Evidence readiness', color: '#556B2F' }, { label: 'Illustrative marks', color: '#BA9655' }]} />
          </div>
          <div className="mt-5 h-[270px] w-full" role="img" aria-label={`Readiness and marks trend across checkpoints: ${trendData.map((d) => `${d.name} ${d.readiness} percent, ${d.marks} marks`).join('; ')}.`}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={trendData} margin={{ top: 8, right: 0, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="progressFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#788B50" stopOpacity={0.32} />
                    <stop offset="100%" stopColor="#788B50" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#E6E1D3" strokeDasharray="3 5" vertical={false} />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tickMargin={10} />
                <YAxis yAxisId="left" domain={[0, 100]} tickFormatter={(v) => `${v}%`} axisLine={false} tickLine={false} width={42} />
                <YAxis yAxisId="right" orientation="right" domain={[0, metrics.maxMarks]} axisLine={false} tickLine={false} width={38} />
                <ReTooltip content={<ChartTooltip formatter={(value, name) => (name === 'Readiness' ? `${value}%` : `${value} / ${metrics.maxMarks}`)} />} />
                <Area yAxisId="left" type="monotone" dataKey="readiness" name="Readiness" stroke="#556B2F" strokeWidth={2.5} fill="url(#progressFill)" dot={{ r: 4, fill: '#556B2F', stroke: '#FDFBF5', strokeWidth: 2 }} activeDot={{ r: 6, stroke: '#FDFBF5', strokeWidth: 2 }} />
                <Line yAxisId="right" type="monotone" dataKey="marks" name="Illustrative marks" stroke="#BA9655" strokeWidth={2} dot={{ r: 3.5, fill: '#BA9655', stroke: '#FDFBF5', strokeWidth: 1.5 }} activeDot={{ r: 5 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
            <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
            Snapshots are stored separately and never overwritten by new uploads. The “Today” point is live and reflects current records.
          </p>
        </section>

        {/* Snapshot comparison */}
        <section className="card p-5 sm:p-6" aria-labelledby="prog-compare-title">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Snapshot comparison</p>
              <h2 id="prog-compare-title" className="section-title mt-1">Compare two checkpoints</h2>
              <p className="mt-1 text-[12px] text-muted">Choose any preserved snapshot or the live workspace.</p>
            </div>
            <TrendingUp size={18} className="mt-1 shrink-0 text-olive-600" aria-hidden="true" />
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="snap-from" className="field-label text-[11px]">From</label>
              <SelectInput id="snap-from" value={fromId} onChange={(e) => setFromId(e.target.value)} className="h-10 text-[12px]">
                {allSnaps.map((s) => <option key={s.id} value={s.id}>{s.shortLabel} · {fmtDate(s.date, { day: 'numeric', month: 'short' })}</option>)}
              </SelectInput>
            </div>
            <div>
              <label htmlFor="snap-to" className="field-label text-[11px]">To</label>
              <SelectInput id="snap-to" value={toId} onChange={(e) => setToId(e.target.value)} className="h-10 text-[12px]">
                {allSnaps.map((s) => <option key={s.id} value={s.id}>{s.shortLabel} · {fmtDate(s.date, { day: 'numeric', month: 'short' })}</option>)}
              </SelectInput>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 rounded-panel bg-cream/55 px-3.5 py-2.5 text-[11px]">
            <div><p className="font-display font-extrabold text-charcoal">{from.shortLabel}</p><p className="text-muted">{fmtDate(from.date, { day: 'numeric', month: 'short', year: 'numeric' })}{from.live ? ' · live' : ''}</p></div>
            <div className="text-right"><p className="font-display font-extrabold text-charcoal">{to.shortLabel}</p><p className="text-muted">{fmtDate(to.date, { day: 'numeric', month: 'short', year: 'numeric' })}{to.live ? ' · live' : ''}</p></div>
          </div>

          <ul className="mt-3 divide-y divide-stone/55">
            {comparisonRows.map((row) => {
              const good = row.delta === 0 ? null : row.goodWhenUp ? row.delta > 0 : row.delta < 0;
              return (
                <li key={row.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[12px] font-medium text-charcoal/85">{row.label}</p>
                    <p className="mt-0.5 text-[11px] text-muted tabular">{row.a}{row.suffix} → <span className="font-semibold text-charcoal">{row.b}{row.suffix}</span></p>
                  </div>
                  <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 font-display text-[11px] font-extrabold tabular', row.delta === 0 ? 'bg-linen text-muted' : good ? 'bg-sage/60 text-forest' : 'bg-burgundy/10 text-burgundy')}>
                    {row.delta > 0 ? `+${row.delta}` : row.delta}{row.suffix}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-[10.5px] leading-relaxed text-muted">
            {to.gapsResolved - from.gapsResolved > 0 ? `${to.gapsResolved - from.gapsResolved} gap${to.gapsResolved - from.gapsResolved === 1 ? '' : 's'} closed between these checkpoints. ` : ''}
            Marks are illustrative estimates; readiness is verified coverage.
          </p>
        </section>
      </div>

      {/* Evidence flow + department comparison */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <section className="card min-w-0 p-5 sm:p-6" aria-labelledby="prog-flow-title">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Evidence over time</p>
              <h2 id="prog-flow-title" className="section-title mt-1">Evidence &amp; gap flow</h2>
              <p className="mt-1 text-[12px] text-muted">Current evidence records and gap balance at each checkpoint.</p>
            </div>
            <BarChart3 size={18} className="mt-1 shrink-0 text-olive-600" aria-hidden="true" />
          </div>
          <div className="mt-4 h-[178px] w-full" role="img" aria-label={`Evidence records by checkpoint: ${flowData.map((d) => `${d.name} ${d.evidence}`).join(', ')}.`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={flowData} margin={{ top: 8, right: 0, left: -22, bottom: 0 }} barCategoryGap="28%">
                <CartesianGrid stroke="#E6E1D3" strokeDasharray="3 5" vertical={false} />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tickMargin={8} />
                <YAxis axisLine={false} tickLine={false} width={34} allowDecimals={false} />
                <ReTooltip content={<ChartTooltip formatter={(v) => `${v} records`} />} cursor={{ fill: 'rgba(85,107,47,0.05)' }} />
                <Bar dataKey="evidence" name="Evidence records" radius={[7, 7, 3, 3]} animationDuration={650}>
                  {flowData.map((d, i) => (
                    <Cell key={i} fill={d.live ? '#BA9655' : '#6B8041'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 overflow-hidden rounded-control border border-stone/65">
            <table className="w-full text-left text-[11.5px]">
              <caption className="sr-only">Open and resolved gaps at each checkpoint.</caption>
              <thead>
                <tr className="border-b border-stone/60 bg-cream/55 text-[9.5px] font-bold uppercase tracking-[0.1em] text-muted">
                  <th scope="col" className="px-3 py-2">Checkpoint</th>
                  <th scope="col" className="px-2 py-2 text-right">Evidence</th>
                  <th scope="col" className="px-2 py-2 text-right">Open gaps</th>
                  <th scope="col" className="px-3 py-2 text-right">Resolved</th>
                </tr>
              </thead>
              <tbody>
                {flowData.map((d) => (
                  <tr key={d.name} className="border-b border-stone/45 last:border-b-0">
                    <td className="px-3 py-2 font-semibold text-charcoal">{d.name}{d.live ? ' · live' : ''}</td>
                    <td className="px-2 py-2 text-right tabular text-charcoal/85">{d.evidence}</td>
                    <td className="px-2 py-2 text-right font-semibold tabular text-[#8a452f]">{d.open}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular text-forest">{d.resolved}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[10.5px] leading-relaxed text-muted">Gaps identified to date = open + resolved at each checkpoint. “Resolved” counts gaps closed after verified replacement evidence was linked.</p>
        </section>

        <section className="card min-w-0 p-5 sm:p-6" aria-labelledby="prog-dept-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Department improvement comparison</p>
              <h2 id="prog-dept-title" className="section-title mt-1">Readiness by department</h2>
              <p className="mt-1 text-[12px] text-muted">Current department readiness and institution-wide reference values.</p>
            </div>
            <LegendDots items={[
              ...(baseline === undefined ? [] : [{ label: `Baseline ${baseline}%`, color: '#C6D2AE' }]),
              { label: 'Institution now', color: '#BA9655' },
            ]} />
          </div>

          <ul className="mt-5 space-y-5">
            {visibleDepts.map((d) => {
              const r = metrics.deptReadiness[d.id] ?? 0;
              return (
                <li key={d.id}>
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-8 w-10 shrink-0 items-center justify-center rounded-control bg-linen font-display text-[10.5px] font-extrabold text-olive-800">{d.id}</span>
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-semibold text-charcoal">{d.name}</p>
                        <p className="text-[10.5px] text-muted">{metrics.deptScores[d.id] ?? 0} / {metrics.programMaxMarks} illustrative program marks</p>
                      </div>
                    </div>
                    <span className="font-display text-[18px] font-extrabold leading-none text-charcoal tabular">{r}%</span>
                  </div>
                  <div className="relative mt-2.5 h-[11px] rounded-full bg-linen/90" role="img" aria-label={`${d.name} readiness ${r} percent; institution readiness ${metrics.readiness} percent`}>
                    <span className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-700', r >= metrics.readiness ? 'bg-olive-600' : 'bg-gold')} style={{ width: `${r}%` }} />
                    {baseline !== undefined && <span className="absolute -bottom-1 -top-1 w-[2px] rounded-full bg-olive-300" style={{ left: `${baseline}%` }} title={`Baseline ${baseline}%`} aria-hidden="true" />}
                    <span className="absolute -bottom-1 -top-1 w-[2px] rounded-full bg-gold" style={{ left: `${metrics.readiness}%` }} title={`Institution now ${metrics.readiness}%`} aria-hidden="true" />
                  </div>
                  <div className="mt-1.5 flex justify-between text-[10px] text-muted">
                    <span>0%</span>
                    <span>{isHod ? `Institution average ${metrics.readiness}%` : `Institution ${metrics.readiness}% · average of shown departments ${deptAvg}%`}</span>
                    <span>100%</span>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mt-4 flex items-start gap-1.5 border-t border-stone/55 pt-3 text-[10.5px] leading-snug text-muted">
            <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
            Use milestone comparisons to review department-specific history.
          </p>
        </section>
      </div>

      {/* Checkpoint summaries + upcoming deadlines */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,0.75fr)]">
        <section className="min-w-0" aria-labelledby="prog-checkpoints-title">
          <div className="mb-3 flex items-end justify-between gap-3 px-1">
            <div>
              <p className="eyebrow">Preserved snapshots</p>
              <h2 id="prog-checkpoints-title" className="section-title mt-1">Checkpoint summaries</h2>
            </div>
            <span className="text-[11px] text-muted">Earlier snapshots are never overwritten</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
            {checkpointCards.map((c) => {
              const current = c.state === 'current';
              return (
                <article key={c.id} className={cn('flex flex-col rounded-panel border p-4 shadow-[var(--shadow-card)]', current ? 'border-gold/45 bg-gold-light/20' : 'border-stone/70 bg-ivory')}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={cn('font-display text-[9.5px] font-bold uppercase tracking-[0.14em]', current ? 'text-gold-dark' : 'text-olive-700')}>{c.phase}</span>
                    <span className={cn('rounded-full px-2 py-0.5 text-[9.5px] font-bold', current ? 'bg-gold text-olive-950' : 'bg-sage/60 text-forest')}>{current ? 'In progress' : 'Complete'}</span>
                  </div>
                  <p className="mt-1.5 font-display text-[13px] font-extrabold leading-snug text-charcoal">{c.title}</p>
                  <p className="mt-0.5 text-[10.5px] text-muted">{fmtDate(c.date, { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                  <p className="mt-2 line-clamp-3 text-[11px] leading-relaxed text-muted">{c.note}</p>
                  <div className="mt-3 grid grid-cols-2 gap-1.5 border-t border-stone/55 pt-3">
                    <div><p className="font-display text-[16px] font-extrabold leading-none text-charcoal tabular">{c.readiness}%</p><p className="mt-1 text-[9.5px] text-muted">Readiness</p></div>
                    <div><p className="font-display text-[16px] font-extrabold leading-none text-charcoal tabular">{c.marks}</p><p className="mt-1 text-[9.5px] text-muted">Marks / {metrics.maxMarks}</p></div>
                    <div><p className="font-display text-[13px] font-extrabold leading-none text-charcoal tabular">{c.evidence}</p><p className="mt-1 text-[9.5px] text-muted">Evidence records</p></div>
                    <div><p className="font-display text-[13px] font-extrabold leading-none text-charcoal tabular">{c.open} open · {c.resolved} closed</p><p className="mt-1 text-[9.5px] text-muted">Gaps</p></div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section className="card min-w-0 p-5" aria-labelledby="prog-deadlines-title">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Upcoming deadlines</p>
              <h2 id="prog-deadlines-title" className="section-title mt-1">Next due items</h2>
            </div>
            <CalendarDays size={18} className="mt-1 shrink-0 text-terracotta" aria-hidden="true" />
          </div>
          <div className="mt-4 rounded-control border border-gold-light bg-gold-light/25 px-3 py-2.5">
            <p className="flex items-center justify-between gap-2 text-[11.5px] font-semibold text-[#6d5324]"><span>Final review deadline</span><span className="tabular">{hasDeadline ? fmtDate(state.settings.deadline) : 'No deadline set'}</span></p>
            {hasDeadline && <p className="mt-0.5 text-[10.5px] text-[#6d5324]/80">{metrics.daysRemaining} days remaining · reports, SAR draft review and mock expert visit.</p>}
          </div>
          <ul className="mt-3 space-y-1">
            {upcomingGaps.map((g) => (
              <li key={g.id}>
                <button type="button" onClick={() => navigate(`/gaps?gap=${g.id}`)} className="flex w-full items-start gap-3 rounded-control px-2 py-2.5 text-left transition-colors hover:bg-cream/70">
                  <span className="flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-control bg-linen font-display leading-none text-olive-800">
                    <span className="text-[12px] font-extrabold">{fmtDate(g.dueDate, { day: 'numeric' })}</span>
                    <span className="mt-0.5 text-[8px] font-bold uppercase tracking-[0.08em]">{fmtDate(g.dueDate, { month: 'short' })}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12px] font-semibold leading-snug text-charcoal">{g.title}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-muted"><span>{g.id}</span><span>·</span><span>{g.departmentId === 'INST' ? 'Institution' : g.departmentId}</span><span>·</span><PriorityBadge priority={g.priority} /></span>
                  </span>
                  <ArrowUpRight size={14} className="mt-1 shrink-0 text-muted/60" aria-hidden="true" />
                </button>
              </li>
            ))}
            {upcomingGaps.length === 0 && <li className="rounded-control border border-dashed border-stone px-3 py-4 text-center text-[11.5px] text-muted">No open gap deadlines in your scope.</li>}
          </ul>
          <button type="button" onClick={() => navigate('/gaps')} className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-control bg-olive-50/80 px-3 py-2.5 font-display text-[12px] font-bold text-olive-800 transition-colors hover:bg-olive-100/70">
            Open all gaps <ArrowRight size={13} aria-hidden="true" />
          </button>
        </section>
      </div>

      <Callout tone="info">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><Flag size={13} className="text-terracotta" aria-hidden="true" /> Snapshots are preserved as separate records. New uploads update the live workspace; they do not rewrite Baseline, Month 1 or Month 2 history.</span>
      </Callout>
    </div>
  );
}
