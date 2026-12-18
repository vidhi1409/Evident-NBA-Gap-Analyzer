import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  FileText,
  Flag,
  Info,
  Layers,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  Badge,
  Btn,
  Callout,
  DocStatusBadge,
  FileTypeIcon,
  PageHead,
  ProgressBar,
  Tooltip,
} from '../components/ui';
import { CRITERION_MAP } from '../data/seed';
import { useStore } from '../lib/store';
import { cn, PRIORITY_ORDER, priorityLabel } from '../lib/utils';
import type { CriterionId } from '../types';

export default function Criteria() {
  const { state, metrics, currentUser } = useStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = currentUser!;
  const framework = state.frameworkVersions.find((f) => f.id === state.activeFrameworkId);
  const cParam = searchParams.get('c') as CriterionId | null;
  const [expanded, setExpanded] = useState<Set<CriterionId>>(() => new Set(cParam && CRITERION_MAP[cParam] ? [cParam] : []));

  useEffect(() => {
    if (cParam && CRITERION_MAP[cParam]) {
      setExpanded((prev) => new Set(prev).add(cParam));
      const t = window.setTimeout(() => {
        document.getElementById(`crit-${cParam}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
      return () => window.clearTimeout(t);
    }
  }, [cParam]);

  function toggle(id: CriterionId) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    const next = new URLSearchParams(searchParams);
    if (next.get('c') === id) next.delete('c');
    else next.set('c', id);
    setSearchParams(next, { replace: true });
  }

  const totalMax = state.criteria.reduce((a, c) => a + c.maxMarks, 0);
  const openGaps = state.gaps.filter((g) => g.status !== 'resolved');
  const strongest = [...state.criteria].sort((a, b) => metrics.criterionCoverage[b.id] - metrics.criterionCoverage[a.id])[0];
  const weakest = [...state.criteria].sort((a, b) => metrics.criterionCoverage[a.id] - metrics.criterionCoverage[b.id])[0];
  const mostGaps = [...state.criteria].sort((a, b) => openGaps.filter((g) => g.criterionId === b.id).length - openGaps.filter((g) => g.criterionId === a.id).length)[0];
  const mostPotential = [...state.criteria].sort((a, b) => openGaps.filter((g) => g.criterionId === b.id).reduce((s, g) => s + g.marksPotential, 0) - openGaps.filter((g) => g.criterionId === a.id).reduce((s, g) => s + g.marksPotential, 0))[0];
  const potentialOf = (id: CriterionId) => openGaps.filter((g) => g.criterionId === id).reduce((s, g) => s + g.marksPotential, 0);

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Accreditation intelligence"
        title="NBA criteria"
        description="The nine-criterion reference structure, with illustrative marks, verified coverage, checklist items and linked evidence."
        actions={
          <>
            <Badge tone="gold" dot className="bg-ivory/80">{framework?.status === 'provisional' ? 'Provisional framework' : 'Working framework'}</Badge>
            {user.role === 'admin' && <Btn variant="secondary" icon={ShieldCheck} onClick={() => navigate('/admin/framework')}>Framework settings</Btn>}
          </>
        }
      />

      {/* Framework panel + health snapshot */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.78fr)]">
        <section className="olive-mesh paper-grain relative overflow-hidden rounded-[24px] p-5 text-ivory shadow-[0_28px_60px_-34px_rgba(35,43,23,0.85)] sm:p-7" aria-labelledby="fw-title">
          <svg className="pointer-events-none absolute -right-20 -top-28 h-[380px] w-[380px] text-ivory/[0.07]" viewBox="0 0 380 380" fill="none" aria-hidden="true">
            <circle cx="190" cy="190" r="180" stroke="currentColor" />
            <circle cx="190" cy="190" r="140" stroke="currentColor" />
            <circle cx="190" cy="190" r="100" stroke="currentColor" strokeDasharray="3 7" />
          </svg>
          <div className="relative z-10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-display text-[10.5px] font-bold uppercase tracking-[0.16em] text-gold-light/85"><BookOpen size={13} aria-hidden="true" /> Reference framework</span>
              <span className="rounded-full border border-gold/35 bg-gold/15 px-2.5 py-1 text-[10.5px] font-bold text-gold-light">Provisional · not confirmed official</span>
            </div>
            <h2 id="fw-title" className="mt-3 font-display text-[25px] font-extrabold leading-tight tracking-[-0.03em] text-ivory sm:text-[29px]">{framework?.label}</h2>
            <p className="mt-2 max-w-2xl text-[12.5px] leading-relaxed text-ivory/65">
              {framework?.notes ?? 'Working reference configuration for demonstration.'} Do not treat this structure as the currently applicable official NBA framework.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Badge tone="neutral" className="border border-ivory/15 bg-white/[0.07] text-ivory/80">{framework?.sarVersion}</Badge>
              <Badge tone="neutral" className="border border-ivory/15 bg-white/[0.07] text-ivory/80">Effective cycle {framework?.effectiveCycle}</Badge>
              <Badge tone="neutral" className="border border-ivory/15 bg-white/[0.07] text-ivory/80">Status: {framework?.status}</Badge>
              <Badge tone="neutral" className="border border-ivory/15 bg-white/[0.07] text-ivory/80">Created {framework?.createdAt}</Badge>
            </div>
            <div className="mt-6 grid grid-cols-2 gap-5 border-t border-ivory/12 pt-5 sm:grid-cols-4">
              {[
                ['Criteria', '9'],
                ['Reference marks', totalMax.toLocaleString('en-IN')],
                ['Illustrative estimate', `${metrics.marks}`],
                ['Verified coverage', `${metrics.readiness}%`],
              ].map(([l, v]) => (
                <div key={l}>
                  <p className="font-display text-[25px] font-extrabold leading-none tracking-[-0.035em] text-ivory tabular">{v}</p>
                  <p className="mt-1.5 text-[11px] text-ivory/50">{l}</p>
                </div>
              ))}
            </div>
            <div className="mt-5 flex items-start gap-2 rounded-[13px] border border-ivory/12 bg-white/[0.055] px-3.5 py-3">
              <Info size={14} className="mt-[2px] shrink-0 text-gold-light" aria-hidden="true" />
              <p className="text-[11.5px] leading-relaxed text-ivory/65">
                C1–C7 are program-level criteria and C8–C9 are institution-level criteria in this reference structure. Checklist wording is an explicitly labelled demonstration checklist; replace it with approved official items after confirming the applicable SAR version.
              </p>
            </div>
          </div>
        </section>

        <section className="card p-5 sm:p-6" aria-labelledby="crit-health-title">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Snapshot</p>
              <h2 id="crit-health-title" className="section-title mt-1">Criterion health</h2>
              <p className="mt-1 text-[12px] text-muted">Where the evidence base is strongest and where it needs work.</p>
            </div>
            <Layers size={18} className="mt-1 shrink-0 text-olive-600" aria-hidden="true" />
          </div>
          <ul className="mt-4 divide-y divide-stone/55">
            {[
              { label: 'Strongest coverage', crit: strongest, value: `${metrics.criterionCoverage[strongest.id]}%`, tone: 'text-forest' },
              { label: 'Weakest coverage', crit: weakest, value: `${metrics.criterionCoverage[weakest.id]}%`, tone: 'text-[#8a452f]' },
              { label: 'Most open gaps', crit: mostGaps, value: `${openGaps.filter((g) => g.criterionId === mostGaps.id).length} gaps`, tone: 'text-gold-dark' },
              { label: 'Highest marks in reach', crit: mostPotential, value: `+${potentialOf(mostPotential.id)}`, tone: 'text-olive-800' },
            ].map((row) => (
              <li key={row.label} className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-0">
                <span className="min-w-0">
                  <span className="block text-[11px] text-muted">{row.label}</span>
                  <button type="button" onClick={() => { toggle(row.crit.id); }} className="mt-0.5 text-left text-[12.5px] font-semibold text-charcoal hover:text-olive-700 hover:underline">{row.crit.id} · {row.crit.shortName}</button>
                </span>
                <span className={cn('shrink-0 font-display text-[15px] font-extrabold tabular', row.tone)}>{row.value}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 rounded-[13px] bg-cream/65 px-3.5 py-3">
            <p className="flex items-start gap-2 text-[11.5px] leading-relaxed text-muted">
              <Flag size={14} className="mt-[2px] shrink-0 text-terracotta" aria-hidden="true" />
              <span>{openGaps.length} open gaps remain across the framework, with <strong className="font-semibold text-charcoal">+{openGaps.reduce((a, g) => a + g.marksPotential, 0)} illustrative marks</strong> potentially recoverable in the simulator.</span>
            </p>
          </div>
        </section>
      </div>

      {/* Criteria list */}
      <div className="space-y-3">
        {state.criteria.map((c) => {
          const score = metrics.criterionScores[c.id];
          const coverage = metrics.criterionCoverage[c.id];
          const max = c.maxMarks;
          const isOpen = expanded.has(c.id);
          const docs = state.docs.filter((d) => d.criterionId === c.id && d.status !== 'archived' && d.status !== 'rejected');
          const verified = docs.filter((d) => d.status === 'verified');
          const pending = docs.filter((d) => d.status === 'review');
          const gaps = openGaps.filter((g) => g.criterionId === c.id).sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential);
          const potential = gaps.reduce((a, g) => a + g.marksPotential, 0);
          const coveredItems = coverage >= 75 ? 3 : coverage >= 65 ? 2 : coverage >= 55 ? 1 : 0;
          return (
            <article key={c.id} id={`crit-${c.id}`} className={cn('card scroll-mt-24 overflow-hidden transition-shadow', isOpen && 'shadow-[var(--shadow-float)]')}>
              <button type="button" onClick={() => toggle(c.id)} aria-expanded={isOpen} aria-controls={`crit-body-${c.id}`} className="flex w-full items-start gap-3 p-4 text-left transition-colors hover:bg-cream/40 sm:gap-4 sm:p-5">
                <span className={cn('flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-[14px] font-display text-[13px] font-extrabold', isOpen ? 'bg-olive-600 text-ivory' : 'bg-linen text-olive-800')}>{c.id}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-display text-[15px] font-extrabold leading-snug tracking-[-0.02em] text-charcoal sm:text-[16px]">{c.name}</span>
                    <Badge tone={c.kind === 'program' ? 'olive' : 'gold'}>{c.kind === 'program' ? 'Program-level' : 'Institution-level'}</Badge>
                    {pending.length > 0 && <Badge tone="gold" dot>{pending.length} pending review</Badge>}
                    {gaps.length > 0 && <Badge tone="terra" dot>{gaps.length} open gap{gaps.length === 1 ? '' : 's'}</Badge>}
                  </span>
                  <span className="mt-1.5 hidden max-w-3xl text-[12px] leading-relaxed text-muted sm:block">{c.description}</span>
                  <span className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:max-w-[560px]">
                    <span className="min-w-[120px]">
                      <ProgressBar value={coverage} tone={coverage >= 65 ? 'olive' : coverage >= 55 ? 'gold' : 'terra'} height="h-2" label={`${c.id} evidence coverage ${coverage} percent`} />
                      <span className="mt-1.5 block text-[10.5px] text-muted"><span className="font-semibold text-charcoal">{coverage}%</span> verified coverage · {max} max marks</span>
                    </span>
                    <span className="text-right">
                      <span className="font-display text-[19px] font-extrabold leading-none text-charcoal tabular">{score}<span className="text-[12px] font-medium text-muted"> / {max}</span></span>
                      <span className="mt-1 block text-[10.5px] text-muted">illustrative estimate</span>
                    </span>
                  </span>
                </span>
                <span className={cn('mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-stone/70 bg-ivory text-muted transition-transform duration-200', isOpen && 'rotate-180 border-olive-200 text-olive-700')}>
                  <ChevronDown size={16} aria-hidden="true" />
                </span>
              </button>

              {isOpen && (
                <div id={`crit-body-${c.id}`} className="animate-fade-in border-t border-stone/60 bg-cream/25 px-4 py-5 sm:px-5">
                  <p className="mb-4 text-[12px] leading-relaxed text-muted sm:hidden">{c.description}</p>
                  <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
                    {/* Checklist */}
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="eyebrow">Illustrative checklist</p>
                        <span className="text-[10.5px] text-muted">Demonstration items · not official wording</span>
                      </div>
                      <ul className="mt-3 space-y-2.5">
                        {c.checklist.map((item, i) => {
                          const covered = i < coveredItems;
                          return (
                            <li key={item.id} className={cn('flex items-start gap-3 rounded-[14px] border px-3.5 py-3', covered ? 'border-olive-100 bg-olive-50/55' : 'border-stone/65 bg-ivory')}>
                              <span className={cn('mt-[1px] flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px]', covered ? 'bg-forest text-ivory' : 'border border-stone bg-linen text-muted')}>
                                {covered ? <CheckCircle2 size={14} aria-hidden="true" /> : <span className="font-display text-[10px] font-extrabold">{i + 1}</span>}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-center gap-2">
                                  <span className="font-display text-[11px] font-extrabold text-olive-800">{item.id}</span>
                                  <span className="text-[12.5px] font-semibold leading-snug text-charcoal">{item.label}</span>
                                </span>
                                <span className="mt-1 block text-[11.5px] leading-relaxed text-muted">{item.hint}</span>
                              </span>
                              <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-bold', covered ? 'bg-sage/70 text-forest' : 'bg-linen text-muted')}>{covered ? 'Covered' : 'To strengthen'}</span>
                            </li>
                          );
                        })}
                      </ul>
                      <p className="mt-2.5 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
                        <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
                        Checklist coverage is an illustrative mapping from overall criterion coverage, not a formal item-by-item evaluation.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Btn variant="secondary" size="sm" icon={Sparkles} onClick={(e) => { e.stopPropagation(); navigate('/gaps'); }}>Open gap analysis</Btn>
                        <Btn variant="ghost" size="sm" icon={BookOpen} onClick={(e) => { e.stopPropagation(); navigate('/evidence?dept=' + (c.kind === 'institution' ? 'INST' : 'CSE')); }}>Browse evidence</Btn>
                      </div>
                    </div>

                    {/* Linked docs and gaps */}
                    <div className="space-y-4">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="eyebrow">Linked documents</p>
                          <span className="text-[10.5px] text-muted">{docs.length} total · {verified.length} verified</span>
                        </div>
                        {verified.length === 0 ? (
                          <div className="mt-2 rounded-[13px] border border-dashed border-stone bg-ivory/60 px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">No verified document is linked to this criterion yet. Evidence coverage is therefore limited.</div>
                        ) : (
                          <ul className="mt-2.5 space-y-1.5">
                            {verified.slice(0, 3).map((d) => (
                              <li key={d.id}>
                                <button type="button" onClick={() => navigate(`/evidence?doc=${d.id}`)} className="flex w-full items-start gap-2.5 rounded-[12px] border border-stone/65 bg-ivory px-3 py-2.5 text-left transition-colors hover:border-olive-200 hover:bg-olive-50/40">
                                  <FileTypeIcon type={d.fileType} size="sm" />
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[12px] font-semibold text-charcoal">{d.title}</span>
                                    <span className="mt-0.5 block truncate text-[10.5px] text-muted">{d.departmentId === 'INST' ? 'Institution-wide' : d.departmentId} · {d.fileName}</span>
                                  </span>
                                  <ArrowUpRight size={13} className="mt-1 shrink-0 text-muted" aria-hidden="true" />
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {docs.length > verified.length && (
                          <p className="mt-2 text-[10.5px] text-muted">{pending.length} record{pending.length === 1 ? '' : 's'} for this criterion still await human review and do not count as verified.</p>
                        )}
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="eyebrow">Missing or weak evidence</p>
                          {potential > 0 && <span className="text-[10.5px] font-semibold text-olive-700">+{potential} marks in reach (illustrative)</span>}
                        </div>
                        {gaps.length === 0 ? (
                          <div className="mt-2 rounded-[13px] border border-sage bg-sage/25 px-3.5 py-3 text-[11.5px] leading-relaxed text-forest">No open gap is recorded for this criterion. Keep the evidence current for the next checkpoint.</div>
                        ) : (
                          <ul className="mt-2.5 space-y-1.5">
                            {gaps.slice(0, 3).map((g) => (
                              <li key={g.id}>
                                <button type="button" onClick={() => navigate(`/gaps?gap=${g.id}`)} className="flex w-full items-start justify-between gap-2 rounded-[12px] border border-stone/65 bg-ivory px-3 py-2.5 text-left transition-colors hover:border-olive-200 hover:bg-olive-50/40">
                                  <span className="min-w-0">
                                    <span className="flex flex-wrap items-center gap-1.5">
                                      <span className="chip chip-neutral font-display">{g.id}</span>
                                      <Badge tone={g.priority === 'critical' ? 'danger' : g.priority === 'high' ? 'terra' : g.priority === 'medium' ? 'gold' : 'neutral'}>{priorityLabel(g.priority)}</Badge>
                                      <span className="text-[10.5px] text-muted">{g.departmentId === 'INST' ? 'Institution' : g.departmentId}</span>
                                    </span>
                                    <span className="mt-1 block text-[12px] font-semibold leading-snug text-charcoal">{g.title}</span>
                                  </span>
                                  <span className="shrink-0 font-display text-[11.5px] font-extrabold text-olive-800 tabular">+{g.marksPotential}</span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {gaps.length > 3 && <p className="mt-2 text-[10.5px] text-muted">+ {gaps.length - 3} more open gap{gaps.length - 3 === 1 ? '' : 's'} for this criterion in Gap analysis.</p>}
                      </div>

                      <div className="rounded-[13px] border border-stone/60 bg-ivory px-3.5 py-3">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-muted">Reference marks</span>
                          <span className="font-display font-extrabold text-charcoal tabular">{max}</span>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-muted">Illustrative estimate</span>
                          <span className="font-display font-extrabold text-charcoal tabular">{score}</span>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-muted">Unverified potential</span>
                          <span className="font-display font-extrabold text-olive-800 tabular">+{potential}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>

      <Callout tone="warning" title="Reference framework only">
        This page shows the historical nine-criterion diploma engineering reference structure used for this project. It is not a confirmed current official framework. Framework revisions, approval status and source references are managed in Accreditation framework settings. <button type="button" className="link" onClick={() => navigate('/simulator')}>Open score simulator <ArrowRight size={11} className="inline" aria-hidden="true" /></button>
      </Callout>
    </div>
  );
}
