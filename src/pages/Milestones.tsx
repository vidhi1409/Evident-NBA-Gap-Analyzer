import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarRange,
  CheckCircle2,
  Clock,
  Flag,
  Info,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import { Badge, Btn, Callout, PageHead, SelectInput, TextInput } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { useStore } from '../lib/store';
import { cn, fmtDate, PRIORITY_ORDER } from '../lib/utils';

type Checkpoint = {
  id: string;
  phase: string;
  title: string;
  date: string;
  note: string;
  readiness: number;
  marks: number;
  evidence: number;
  open: number;
  resolved: number;
  state: 'complete' | 'current';
  live?: boolean;
  nextAction: string;
};

export default function Milestones() {
  const { state, metrics, currentUser, refresh, toast } = useStore();
  const navigate = useNavigate();
  const user = currentUser!;
  const isHod = user.role === 'hod';
  const canSnapshot = user.role === 'admin' || user.role === 'coordinator';
  const [snapType, setSnapType] = useState<'baseline' | 'month1' | 'month2' | 'month3' | 'manual'>('manual');
  const [snapLabel, setSnapLabel] = useState('');
  const [snapNote, setSnapNote] = useState('');
  const [snapBusy, setSnapBusy] = useState(false);

  const checkpoints: Checkpoint[] = useMemo(() => {
    const base: Checkpoint[] = state.snapshots.map((s, i) => ({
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
      state: 'complete' as const,
      nextAction: i === 0 ? 'Review newly uploaded evidence and compare progress at Month 1.' : i === 1 ? 'Resolve important gaps and correct attainment inconsistencies at Month 2.' : 'Run the final internal readiness review, SAR draft and mock expert visit.',
    }));
    const m3 = state.milestones.find((m) => m.state === 'current');
    base.push({
      id: 'live',
      phase: 'Month 3',
      title: 'Final preparation review',
      date: m3?.date ?? state.settings.deadline,
      note: m3?.description ?? 'Final internal readiness assessment and supporting reports.',
      readiness: metrics.readiness,
      marks: metrics.marks,
      evidence: metrics.totalDocs,
      open: metrics.openGaps,
      resolved: metrics.resolvedGaps,
      state: 'current',
      live: true,
      nextAction: 'Close or assign the remaining priority gaps, verify pending evidence, then generate the final readiness report.',
    });
    return base;
  }, [state.snapshots, state.milestones, state.settings.deadline, metrics]);

  const [fromId, setFromId] = useState('snap-0');
  const [toId, setToId] = useState('live');
  const from = checkpoints.find((c) => c.id === fromId) ?? checkpoints[0];
  const to = checkpoints.find((c) => c.id === toId) ?? checkpoints[checkpoints.length - 1];

  const deltas = [
    { label: 'Evidence readiness', a: from.readiness, b: to.readiness, delta: to.readiness - from.readiness, suffix: '%', goodUp: true, note: 'Weighted verified coverage across nine criteria.' },
    { label: 'Illustrative marks', a: from.marks, b: to.marks, delta: to.marks - from.marks, suffix: '', goodUp: true, note: 'Separate from readiness; an estimate out of 1000.' },
    { label: 'Evidence records', a: from.evidence, b: to.evidence, delta: to.evidence - from.evidence, suffix: '', goodUp: true, note: 'Current, non-archived evidence records.' },
    { label: 'Open gaps', a: from.open, b: to.open, delta: to.open - from.open, suffix: '', goodUp: false, note: 'Open or in-progress gaps at the checkpoint.' },
    { label: 'Resolved gaps', a: from.resolved, b: to.resolved, delta: to.resolved - from.resolved, suffix: '', goodUp: true, note: 'Gaps closed after verified replacement evidence.' },
  ];

  const topActions = useMemo(
    () =>
      state.gaps
        .filter((g) => g.status !== 'resolved' && (!isHod || g.departmentId === user.departmentId))
        .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential)
        .slice(0, 3),
    [state.gaps, isHod, user.departmentId],
  );

  function swap() {
    setFromId(toId);
    setToId(fromId);
  }

  async function createSnapshot() {
    if (snapBusy) return;
    setSnapBusy(true);
    try {
      const res = await api<{ ok: boolean; snapshot: { id: string; label: string } }>('/api/snapshots', {
        method: 'POST',
        body: { type: snapType, label: snapLabel.trim() || undefined, note: snapNote.trim() || undefined },
      });
      await refresh();
      setSnapLabel('');
      setSnapNote('');
      setToId(res.snapshot.id);
      toast(`Snapshot saved: ${res.snapshot.label}. Earlier snapshots are unchanged.`);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally { setSnapBusy(false); }
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Progress & reporting"
        title="Milestone comparisons"
        description="Compare preserved readiness snapshots across the three-month preparation cycle and see exactly what moved between checkpoints."
        actions={<Btn variant="secondary" iconRight={ArrowRight} onClick={() => navigate('/progress')}>Preparation progress</Btn>}
      />

      <Callout tone="info" title="What is being compared">
        Saved checkpoints are immutable server-side snapshots. The live row shows the current workspace and keeps changing as evidence is verified and gaps are resolved. Earlier snapshots are never overwritten.
      </Callout>

      {canSnapshot && (
        <section className="card p-4 sm:p-5" aria-labelledby="ms-create-title">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="eyebrow">Capture progress</p>
              <h2 id="ms-create-title" className="section-title mt-0.5">Create a readiness snapshot</h2>
              <p className="mt-1 text-[11.5px] text-muted">Stores readiness, estimated marks, evidence counts, gaps, tasks, attainment findings and eligibility for the selected <strong>From</strong> scope. The snapshot is frozen and appears in the register immediately.</p>
            </div>
            <Badge tone="olive">{user.role === 'admin' ? 'Administrator' : 'Coordinator'}</Badge>
          </div>
          <div className="mt-3 grid items-end gap-3 md:grid-cols-[170px_minmax(0,1fr)_minmax(0,1fr)_auto]">
            <div>
              <label htmlFor="ms-snap-type" className="field-label">Snapshot type</label>
              <SelectInput id="ms-snap-type" value={snapType} onChange={(e) => setSnapType(e.target.value as typeof snapType)}>
                <option value="baseline">Baseline</option>
                <option value="month1">Month 1</option>
                <option value="month2">Month 2</option>
                <option value="month3">Month 3</option>
                <option value="manual">Manual snapshot</option>
              </SelectInput>
            </div>
            <div>
              <label htmlFor="ms-snap-label" className="field-label">Label (optional)</label>
              <TextInput id="ms-snap-label" value={snapLabel} onChange={(e) => setSnapLabel(e.target.value)} placeholder="e.g. Month 1 — CSE evidence review" maxLength={160} />
            </div>
            <div>
              <label htmlFor="ms-snap-note" className="field-label">Note (optional)</label>
              <TextInput id="ms-snap-note" value={snapNote} onChange={(e) => setSnapNote(e.target.value)} placeholder="What changed since the last checkpoint?" maxLength={300} />
            </div>
            <Btn variant="primary" icon={CalendarRange} onClick={() => void createSnapshot()} disabled={snapBusy}>{snapBusy ? 'Saving snapshot…' : 'Create snapshot'}</Btn>
          </div>
          <p className="mt-2 text-[10.5px] text-muted">Scope: {from?.phase} · {from?.title} selectable below. Snapshots are linked to institution, framework version, assessment cycle and timestamp.</p>
        </section>
      )}

      {/* Selectors */}
      <section className="card p-4 sm:p-5" aria-label="Choose checkpoints to compare">
        <div className="grid items-end gap-3 md:grid-cols-[1fr_auto_1fr_auto]">
          <div>
            <label htmlFor="ms-from" className="field-label">Compare from</label>
            <SelectInput id="ms-from" value={fromId} onChange={(e) => setFromId(e.target.value)}>
              {checkpoints.map((c) => <option key={c.id} value={c.id}>{c.phase} · {c.title} · {fmtDate(c.date, { day: 'numeric', month: 'short' })}</option>)}
            </SelectInput>
          </div>
          <button type="button" onClick={swap} className="icon-btn mb-0.5 border border-stone/70 bg-ivory" aria-label="Swap checkpoints" title="Swap checkpoints">
            <RotateCcw size={16} />
          </button>
          <div>
            <label htmlFor="ms-to" className="field-label">Compare to</label>
            <SelectInput id="ms-to" value={toId} onChange={(e) => setToId(e.target.value)}>
              {checkpoints.map((c) => <option key={c.id} value={c.id}>{c.phase} · {c.title} · {fmtDate(c.date, { day: 'numeric', month: 'short' })}</option>)}
            </SelectInput>
          </div>
          <Badge tone="olive" className="mb-2 hidden bg-ivory/80 md:inline-flex">AY {state.selectedAcademicYear.replace('-', '–')}</Badge>
        </div>
      </section>

      {/* Two checkpoint panels */}
      <div className="grid gap-4 lg:grid-cols-2">
        {[{ c: from, role: 'From' }, { c: to, role: 'To' }].map(({ c, role }) => (
          <section key={role} className={cn('card relative overflow-hidden p-5 sm:p-6', c.state === 'current' && 'border-gold/45 bg-gold-light/15')}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="eyebrow">{role} · {c.phase}</span>
              <span className={cn('rounded-full px-2.5 py-1 text-[10px] font-bold', c.state === 'current' ? 'bg-gold text-olive-950' : 'bg-sage/60 text-forest')}>{c.state === 'current' ? 'Live · in progress' : 'Preserved snapshot'}</span>
            </div>
            <h2 className="mt-2 font-display text-[20px] font-extrabold leading-snug tracking-[-0.025em] text-charcoal">{c.title}</h2>
            <p className="mt-1 text-[11.5px] text-muted">{fmtDate(c.date, { day: 'numeric', month: 'long', year: 'numeric' })}{c.live ? ' · reflects live workspace' : ' · snapshot frozen'}</p>
            <p className="mt-3 text-[12.5px] leading-relaxed text-charcoal/80">{c.note}</p>

            <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[
                ['Readiness', `${c.readiness}%`, 'bg-[#EEF2E6] border-olive-100 text-olive-900'],
                ['Marks', `${c.marks}`, 'bg-[#F6EEDD] border-gold-light text-[#6d5324]'],
                ['Evidence', `${c.evidence}`, 'bg-ivory border-stone/70 text-charcoal'],
                ['Gaps', `${c.open} open`, 'bg-[#F8EAE3] border-terracotta/20 text-[#8a452f]'],
              ].map(([label, value, cls]) => (
                <div key={label} className={cn('rounded-control border px-3 py-3', cls)}>
                  <p className="font-display text-[21px] font-extrabold leading-none tracking-[-0.035em] tabular">{value}</p>
                  <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] opacity-65">{label}</p>
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-start gap-2 rounded-control bg-cream/60 px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">
              <Flag size={14} className="mt-[2px] shrink-0 text-olive-600" aria-hidden="true" />
              <span><strong className="font-semibold text-charcoal">Focus at this checkpoint:</strong> {c.nextAction}</span>
            </div>
          </section>
        ))}
      </div>

      {/* Deltas */}
      <section aria-labelledby="ms-delta-title">
        <div className="mb-3 flex items-end justify-between gap-3 px-1">
          <div>
            <p className="eyebrow">Change between checkpoints</p>
            <h2 id="ms-delta-title" className="section-title mt-1">{from.phase} → {to.phase}</h2>
          </div>
          <span className="text-[11px] text-muted">Positive changes are not always good — fewer open gaps is progress.</span>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {deltas.map((d) => {
            const good = d.delta === 0 ? null : d.goodUp ? d.delta > 0 : d.delta < 0;
            return (
              <div key={d.label} className={cn('rounded-panel border p-4 shadow-[var(--shadow-card)]', d.delta === 0 ? 'border-stone/70 bg-ivory' : good ? 'border-olive-100 bg-[#E8EEDD]' : 'border-terracotta/20 bg-[#F8EAE3]')}>
                <p className="text-[11px] font-semibold text-muted">{d.label}</p>
                <p className="mt-2.5 font-display text-[26px] font-extrabold leading-none tracking-[-0.04em] tabular">
                  <span className="text-charcoal/80">{d.a}{d.suffix}</span>
                  <ArrowRight size={15} className="mx-1.5 inline text-muted" aria-hidden="true" />
                  <span className="text-charcoal">{d.b}{d.suffix}</span>
                </p>
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-display text-[11px] font-extrabold tabular', d.delta === 0 ? 'bg-linen text-muted' : good ? 'bg-forest/10 text-forest' : 'bg-burgundy/10 text-burgundy')}>
                    {d.delta > 0 ? `+${d.delta}` : d.delta}{d.suffix} {d.delta > 0 ? '▲' : d.delta < 0 ? '▼' : ''}
                  </span>
                  {good === true && <TrendingUp size={15} className="text-forest" aria-label="Improvement" />}
                </div>
                <p className="mt-2.5 text-[10.5px] leading-snug text-muted">{d.note}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Snapshot register + focus */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(300px,0.75fr)]">
        <section className="card overflow-hidden" aria-labelledby="ms-register-title">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone/60 bg-cream/45 px-5 py-4">
            <div>
              <p className="eyebrow">Snapshot register</p>
              <h2 id="ms-register-title" className="section-title mt-1">All checkpoints and preserved values</h2>
              <p className="mt-1 text-[12px] text-muted">Use a row to set the “From” or “To” checkpoint above.</p>
            </div>
            <CalendarRange size={18} className="mt-1 shrink-0 text-olive-600" aria-hidden="true" />
          </div>
          <div className="overflow-x-auto">
            <table className="data-table min-w-[760px]">
              <thead>
                <tr>
                  <th scope="col">Checkpoint</th>
                  <th scope="col">Date</th>
                  <th scope="col" className="text-right">Readiness</th>
                  <th scope="col" className="text-right">Marks</th>
                  <th scope="col" className="text-right">Evidence</th>
                  <th scope="col" className="text-right">Open</th>
                  <th scope="col" className="text-right">Resolved</th>
                  <th scope="col">Set as</th>
                </tr>
              </thead>
              <tbody>
                {checkpoints.map((c) => (
                  <tr key={c.id} className={cn((c.id === fromId || c.id === toId) && 'bg-olive-50/50')}>
                    <td>
                      <span className="flex items-center gap-2">
                        {c.state === 'current' ? <span className="h-2 w-2 rounded-full bg-gold" aria-hidden="true" /> : <CheckCircle2 size={14} className="text-forest" aria-hidden="true" />}
                        <span><span className="block font-semibold text-charcoal">{c.phase} · {c.title}</span><span className="block text-[10.5px] text-muted">{c.state === 'current' ? 'Live workspace · updates with records' : 'Preserved snapshot'}</span></span>
                      </span>
                    </td>
                    <td className="tabular">{fmtDate(c.date, { day: 'numeric', month: 'short' })}</td>
                    <td className="text-right font-display font-extrabold tabular">{c.readiness}%</td>
                    <td className="text-right font-display font-extrabold tabular">{c.marks}</td>
                    <td className="text-right tabular">{c.evidence}</td>
                    <td className="text-right font-semibold text-[#8a452f] tabular">{c.open}</td>
                    <td className="text-right font-semibold text-forest tabular">{c.resolved}</td>
                    <td>
                      <div className="flex items-center gap-1.5">
                        <button type="button" onClick={() => setFromId(c.id)} className={cn('rounded-lg border px-2 py-1 text-[10.5px] font-bold transition-colors', c.id === fromId ? 'border-olive-500 bg-olive-600 text-ivory' : 'border-stone/70 bg-ivory text-muted hover:border-olive-200 hover:bg-olive-50')}>From</button>
                        <button type="button" onClick={() => setToId(c.id)} className={cn('rounded-lg border px-2 py-1 text-[10.5px] font-bold transition-colors', c.id === toId ? 'border-gold bg-gold text-olive-950' : 'border-stone/70 bg-ivory text-muted hover:border-olive-200 hover:bg-olive-50')}>To</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-start gap-2 border-t border-stone/60 bg-cream/35 px-5 py-3 text-[11px] leading-relaxed text-muted">
            <Info size={13} className="mt-[2px] shrink-0" aria-hidden="true" />
            <span>Saved snapshots are stored in the server database and are immutable from this page. New uploads change only the live values and current indicators.</span>
          </div>
        </section>

        <section className="card p-5" aria-labelledby="ms-focus-title">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Final review focus</p>
              <h2 id="ms-focus-title" className="section-title mt-1">What still needs action</h2>
              <p className="mt-1 text-[12px] text-muted">{isHod ? 'Open gaps in your department, ordered by priority.' : 'Highest-priority open gaps across the institution.'}</p>
            </div>
            <Clock size={18} className="mt-1 shrink-0 text-gold-dark" aria-hidden="true" />
          </div>
          <ul className="mt-4 space-y-2">
            {topActions.map((g) => (
              <li key={g.id}>
                <button type="button" onClick={() => navigate(`/gaps?gap=${g.id}`)} className="flex w-full items-start justify-between gap-3 rounded-control border border-stone/65 bg-cream/35 px-3.5 py-3 text-left transition-colors hover:border-olive-200 hover:bg-olive-50/40">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="chip chip-neutral font-display">{g.id}</span>
                      <span className="chip chip-olive">{g.criterionId}</span>
                      <span className="chip chip-neutral">{g.departmentId === 'INST' ? 'Institution' : g.departmentId}</span>
                    </span>
                    <span className="mt-1.5 block text-[12.5px] font-semibold leading-snug text-charcoal">{g.title}</span>
                    <span className="mt-1 block text-[10.5px] text-muted">{g.assignedTo ? `Assigned to ${g.assignedTo}` : 'Not yet assigned'} · due {fmtDate(g.dueDate, { day: 'numeric', month: 'short' })}</span>
                  </span>
                  <span className="shrink-0 font-display text-[12px] font-extrabold text-olive-800 tabular">+{g.marksPotential}</span>
                </button>
              </li>
            ))}
            {topActions.length === 0 && <li className="rounded-control border border-dashed border-stone px-3.5 py-4 text-center text-[11.5px] text-muted">No open gaps in your scope.</li>}
          </ul>
          <div className="mt-4 grid gap-2">
            <Btn variant="primary" iconRight={ArrowRight} onClick={() => navigate(isHod ? '/progress' : '/reports')}>{isHod ? 'Open preparation progress' : 'Generate final readiness report'}</Btn>
            <Btn variant="secondary" icon={CalendarRange} onClick={() => navigate('/progress')}>Back to progress overview</Btn>
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
            <ArrowUpRight size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
            Snapshot values come from the live scoring engine and stored records at capture time.
          </p>
        </section>
      </div>
    </div>
  );
}
