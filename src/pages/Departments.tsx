import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Info,
  Layers,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  Badge,
  Btn,
  Callout,
  DocStatusBadge,
  Drawer,
  FileTypeIcon,
  PageHead,
  ProgressBar,
  Tooltip,
} from '../components/ui';
import { CRITERION_MAP } from '../data/seed';
import { useStore } from '../lib/store';
import { cn, priorityLabel, scoreTone } from '../lib/utils';
import type { CriterionId, ProgramCriterionId } from '../types';

function heatClass(v: number) {
  if (v >= 75) return 'bg-[#52682F] text-ivory hover:bg-[#414F2B]';
  if (v >= 65) return 'bg-[#9DB07C] text-[#1f2817] hover:bg-[#8A9D63]';
  if (v >= 55) return 'bg-[#EAD9B8] text-[#6d5324] hover:bg-[#e0cba2]';
  return 'bg-[#B76B51]/30 text-[#7c3a26] hover:bg-[#B76B51]/40';
}

function heatLabel(v: number) {
  if (v >= 75) return 'Strong';
  if (v >= 65) return 'Satisfactory';
  if (v >= 55) return 'Moderate gap';
  return 'Significant gap';
}

function heatTone(v: number) {
  if (v >= 75) return 'sage' as const;
  if (v >= 65) return 'olive' as const;
  if (v >= 55) return 'gold' as const;
  return 'terra' as const;
}

export default function Departments() {
  const { state, metrics, currentUser } = useStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = currentUser!;
  const isHod = user.role === 'hod';

  const visibleDepts = useMemo(
    () => state.departments.filter((d) => !isHod || d.id === user.departmentId),
    [state.departments, isHod, user.departmentId],
  );
  const flashDept = searchParams.get('dept');
  const critParam = searchParams.get('crit') as CriterionId | null;
  const drawerDept = visibleDepts.find((d) => d.id === flashDept) ?? null;
  const drawerCrit = critParam && ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9'].includes(critParam) ? CRITERION_MAP[critParam] : null;
  const drawerOpen = Boolean(drawerDept && drawerCrit);
  const isInstitutionCrit = drawerCrit?.kind === 'institution';
  const drawerCoverage = drawerDept && drawerCrit
    ? isInstitutionCrit
      ? state.sharedCoverage[drawerCrit.id as 'C8' | 'C9']
      : state.matrix[drawerDept.id]?.[drawerCrit.id as ProgramCriterionId] ?? 0
    : 0;

  const programCriteria = state.criteria.filter((c) => c.kind === 'program');
  const institutionCriteria = state.criteria.filter((c) => c.kind === 'institution');

  const ranked = useMemo(
    () => [...visibleDepts].sort((a, b) => (metrics.deptReadiness[b.id] ?? 0) - (metrics.deptReadiness[a.id] ?? 0)),
    [visibleDepts, metrics.deptReadiness],
  );

  const allCells = useMemo(() => {
    const cells: { deptId: string; critId: ProgramCriterionId; value: number }[] = [];
    for (const d of visibleDepts) {
      for (const c of programCriteria) {
        cells.push({ deptId: d.id, critId: c.id as ProgramCriterionId, value: state.matrix[d.id]?.[c.id as ProgramCriterionId] ?? 0 });
      }
    }
    return cells.sort((a, b) => a.value - b.value);
  }, [visibleDepts, programCriteria, state.matrix]);

  const weakest = allCells.slice(0, 4);
  const topDept = ranked[0];
  const lowDept = ranked[ranked.length - 1];
  const averageReady = Math.round(visibleDepts.reduce((a, d) => a + (metrics.deptReadiness[d.id] ?? 0), 0) / Math.max(1, visibleDepts.length));
  const spread = (metrics.deptReadiness[topDept?.id ?? ''] ?? 0) - (metrics.deptReadiness[lowDept?.id ?? ''] ?? 0);

  function openCell(deptId: string, critId: CriterionId) {
    const next = new URLSearchParams(searchParams);
    next.set('dept', deptId);
    next.set('crit', critId);
    setSearchParams(next);
  }
  function closeDrawer() {
    const next = new URLSearchParams(searchParams);
    next.delete('crit');
    setSearchParams(next, { replace: true });
  }

  const drawerGaps = drawerDept && drawerCrit
    ? state.gaps.filter((g) => g.criterionId === drawerCrit.id && g.status !== 'resolved' && (isInstitutionCrit ? g.departmentId === 'INST' : g.departmentId === drawerDept.id))
    : [];
  const drawerDocs = drawerDept && drawerCrit
    ? state.docs.filter((d) => d.criterionId === drawerCrit.id && d.status !== 'archived' && (isInstitutionCrit ? d.departmentId === 'INST' : d.departmentId === drawerDept.id))
    : [];
  const drawerVerified = drawerDocs.filter((d) => d.status === 'verified');
  const drawerEstimate = drawerCrit ? Math.round((drawerCoverage / 100) * drawerCrit.maxMarks) : 0;

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Workspace"
        title="Department overview"
        description={isHod ? `Readiness profile for ${state.departments.find((d) => d.id === user.departmentId)?.name ?? 'your department'}. Institution-level criteria are shared across programs.` : 'Compare verified evidence coverage across departments and program-level criteria. Institution-level criteria are shown separately so shared evidence is not counted twice.'}
        actions={<Badge tone="olive" className="bg-ivory/80"><Building2 size={12} aria-hidden="true" /> {visibleDepts.length} department{visibleDepts.length === 1 ? '' : 's'} in view</Badge>}
      />

      {/* Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Average department readiness', value: `${averageReady}%`, sub: 'Weighted across C1–C7', icon: Building2, cls: 'bg-[#E8EEDD] border-olive-100 text-forest' },
          { label: 'Leading department', value: topDept ? `${metrics.deptReadiness[topDept.id] ?? 0}%` : '—', sub: topDept?.name ?? '—', icon: TrendingUp, cls: 'bg-[#EEF2E6] border-olive-100 text-olive-900' },
          { label: 'Needs most attention', value: lowDept ? `${metrics.deptReadiness[lowDept.id] ?? 0}%` : '—', sub: lowDept?.name ?? '—', icon: Target, cls: 'bg-[#F8EAE3] border-terracotta/20 text-[#7c3a26]' },
          { label: 'Readiness spread', value: `${spread} pts`, sub: 'Top to lowest department', icon: Layers, cls: 'bg-[#F6EEDD] border-gold-light text-[#6d5324]' },
        ].map((s) => (
          <div key={s.label} className={cn('rounded-panel border p-4 shadow-[var(--shadow-card)]', s.cls)}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold opacity-75">{s.label}</p>
              <s.icon size={17} strokeWidth={1.9} aria-hidden="true" />
            </div>
            <p className="mt-2.5 font-display text-[27px] font-extrabold leading-none tracking-[-0.04em] tabular">{s.value}</p>
            <p className="mt-1.5 truncate text-[11px] opacity-65">{s.sub}</p>
          </div>
        ))}
      </div>

      {/* Heatmap */}
      <section className="card min-w-0 p-5 sm:p-6" aria-labelledby="dept-heat-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Department × criterion heatmap</p>
            <h2 id="dept-heat-title" className="section-title mt-1">Verified evidence coverage</h2>
            <p className="mt-1 text-[12px] text-muted">Values are percentages of verified evidence coverage. Click any cell to open the department–criterion detail.</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5" aria-label="Heatmap legend">
            {[
              { c: 'bg-[#52682F]', l: 'Strong · 75%+' },
              { c: 'bg-[#9DB07C]', l: 'Satisfactory · 65–74%' },
              { c: 'bg-[#EAD9B8]', l: 'Moderate gap · 55–64%' },
              { c: 'bg-[#B76B51]/35', l: 'Significant gap · below 55%' },
            ].map((x) => (
              <span key={x.l} className="inline-flex items-center gap-1.5 text-[10.5px] text-muted">
                <span className={cn('h-2.5 w-3 rounded-[3px]', x.c)} aria-hidden="true" /> {x.l}
              </span>
            ))}
          </div>
        </div>

        <div className="mt-5 overflow-x-auto pb-1">
          <table className="w-full min-w-[760px] border-separate border-spacing-2">
            <caption className="sr-only">Department readiness heatmap by program-level criterion, with overall department readiness.</caption>
            <thead>
              <tr>
                <th scope="col" className="w-[240px] px-2 pb-1 text-left font-display text-[10px] font-bold uppercase tracking-[0.11em] text-muted">Department</th>
                {programCriteria.map((c) => (
                  <th key={c.id} scope="col" className="px-1 pb-1 text-center">
                    <Tooltip text={`${c.name} · maximum ${c.maxMarks} marks`}>
                      <span className="cursor-help font-display text-[11.5px] font-extrabold text-charcoal/80">{c.id}</span>
                    </Tooltip>
                    <span className="mt-0.5 block text-[9px] font-medium text-muted">{c.maxMarks}m</span>
                  </th>
                ))}
                <th scope="col" className="w-[160px] px-2 pb-1 text-left font-display text-[10px] font-bold uppercase tracking-[0.11em] text-muted">Overall readiness</th>
              </tr>
            </thead>
            <tbody>
              {visibleDepts.map((d) => {
                const rowHighlight = d.id === flashDept && !critParam;
                return (
                  <tr key={d.id} className={cn(rowHighlight && 'bg-olive-50/60')}>
                    <th scope="row" className="rounded-control px-2 py-1.5 text-left align-middle">
                      <button type="button" onClick={() => { const next = new URLSearchParams(searchParams); next.set('dept', d.id); next.delete('crit'); setSearchParams(next); }} className="group flex w-full items-center gap-3 rounded-control px-1.5 py-1.5 text-left transition-colors hover:bg-cream/70">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-linen font-display text-[11px] font-extrabold text-olive-800">{d.id}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-[12.5px] font-bold text-charcoal group-hover:text-olive-700">{d.name}</span>
                          <span className="block truncate text-[10.5px] text-muted">{d.hod} · {d.intake} seats</span>
                        </span>
                      </button>
                    </th>
                    {programCriteria.map((c) => {
                      const v = state.matrix[d.id]?.[c.id as ProgramCriterionId] ?? 0;
                      return (
                        <td key={c.id} className="p-0">
                          <button
                            type="button"
                            onClick={() => openCell(d.id, c.id)}
                            aria-label={`${d.name}, ${c.id} ${c.shortName}: ${v} percent, ${heatLabel(v)}. Open detail.`}
                            title={`${d.name} · ${c.id} ${c.shortName}: ${v}% (${heatLabel(v)})`}
                            className={cn('flex h-[52px] w-full min-w-[66px] flex-col items-center justify-center gap-0.5 rounded-control transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-card)]', heatClass(v), d.id === flashDept && critParam === c.id && 'ring-2 ring-gold ring-offset-2 ring-offset-ivory')}
                          >
                            <span className="font-display text-[15px] font-extrabold leading-none tabular">{v}<span className="text-[10px] font-semibold opacity-70">%</span></span>
                            <span className="text-[8.5px] font-semibold leading-none opacity-75">{heatLabel(v)}</span>
                          </button>
                        </td>
                      );
                    })}
                    <td className="px-2 align-middle">
                      <div className="flex items-center gap-2.5">
                        <ProgressBar value={metrics.deptReadiness[d.id] ?? 0} tone={(metrics.deptReadiness[d.id] ?? 0) >= 65 ? 'olive' : 'gold'} className="min-w-[70px]" label={`${d.shortName} overall readiness`} />
                        <span className="w-10 shrink-0 text-right font-display text-[14px] font-extrabold text-charcoal tabular">{metrics.deptReadiness[d.id] ?? 0}%</span>
                      </div>
                      <p className="mt-1 text-[10px] text-muted">{metrics.deptScores[d.id] ?? 0} / {metrics.programMaxMarks} marks est.</p>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-col gap-3 rounded-panel bg-cream/70 px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="font-display text-[12.5px] font-extrabold text-charcoal">Shared institution-level criteria</p>
            <p className="mt-0.5 text-[11px] text-muted">Displayed once at institution level; not duplicated into each department row.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {institutionCriteria.map((c) => {
              const v = state.sharedCoverage[c.id as 'C8' | 'C9'];
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => { const next = new URLSearchParams(searchParams); next.set('dept', topDept?.id ?? visibleDepts[0]?.id ?? 'CSE'); next.set('crit', c.id); setSearchParams(next); }}
                  className="flex min-w-[190px] flex-1 items-center gap-3 rounded-control border border-stone/70 bg-ivory px-3 py-2.5 text-left transition-all hover:-translate-y-0.5 hover:border-olive-200 hover:shadow-[var(--shadow-card)] lg:flex-none"
                >
                  <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-control font-display text-[11px] font-extrabold', heatClass(v))}>{c.id}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11.5px] font-semibold text-charcoal">{c.shortName}</span>
                    <span className="block text-[10px] text-muted">Institution-wide · {c.maxMarks} marks</span>
                  </span>
                  <span className="font-display text-[14px] font-extrabold text-olive-800 tabular">{v}%</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Ranking + improvement areas + peer benchmark */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
        <section className="card p-5 sm:p-6" aria-labelledby="dept-rank-title">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Department comparison</p>
              <h2 id="dept-rank-title" className="section-title mt-1">Readiness ranking</h2>
              <p className="mt-1 text-[12px] text-muted">{isHod ? 'Your department within the institution.' : 'Program-level readiness and illustrative marks estimate.'}</p>
            </div>
            <TrendingUp size={18} className="mt-1 shrink-0 text-olive-600" aria-hidden="true" />
          </div>
          <ol className="mt-5 space-y-4">
            {ranked.map((d, i) => {
              const r = metrics.deptReadiness[d.id] ?? 0;
              return (
                <li key={d.id}>
                  <button type="button" onClick={() => { const next = new URLSearchParams(searchParams); next.set('dept', d.id); next.delete('crit'); setSearchParams(next); }} className="group w-full text-left">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] font-display text-[10.5px] font-extrabold', i === 0 ? 'bg-gold text-olive-950' : 'bg-linen text-olive-800')}>{i + 1}</span>
                        <span className="truncate text-[12.5px] font-semibold text-charcoal group-hover:text-olive-700">{d.name}</span>
                      </span>
                      <span className="shrink-0 font-display text-[13px] font-extrabold text-charcoal tabular">{r}%</span>
                    </div>
                    <div className="mt-2 flex items-center gap-3 pl-[34px]">
                      <ProgressBar value={r} tone={r >= 75 ? 'olive' : r >= 65 ? 'sage' : 'gold'} className="flex-1" label={`${d.name} readiness ${r} percent`} />
                      <span className="w-[92px] shrink-0 text-right text-[10.5px] text-muted tabular">{metrics.deptScores[d.id] ?? 0} / {metrics.programMaxMarks} est.</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>

        <div className="min-w-0 space-y-5">
          <section className="card p-5 sm:p-6" aria-labelledby="dept-priority-title">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Prioritized improvement areas</p>
                <h2 id="dept-priority-title" className="section-title mt-1">Lowest coverage cells</h2>
                <p className="mt-1 text-[12px] text-muted">Click an area to open its department–criterion detail.</p>
              </div>
              <Target size={18} className="mt-1 shrink-0 text-terracotta" aria-hidden="true" />
            </div>
            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              {weakest.map((cell) => {
                const d = state.departments.find((x) => x.id === cell.deptId);
                const c = CRITERION_MAP[cell.critId];
                const gap = state.gaps.find((g) => g.status !== 'resolved' && g.departmentId === cell.deptId && g.criterionId === cell.critId);
                if (!d || !c) return null;
                return (
                  <button key={`${cell.deptId}-${cell.critId}`} type="button" onClick={() => openCell(cell.deptId, cell.critId)} className="group rounded-panel border border-stone/65 bg-cream/35 p-3.5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-olive-200 hover:bg-ivory hover:shadow-[var(--shadow-card)]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        <span className="chip chip-olive font-display">{cell.critId}</span>
                        <span className="chip chip-neutral">{cell.deptId}</span>
                      </span>
                      <span className="font-display text-[15px] font-extrabold text-terracotta tabular">{cell.value}%</span>
                    </div>
                    <p className="mt-2 text-[12.5px] font-semibold leading-snug text-charcoal">{c.shortName} · {d.shortName}</p>
                    <p className="mt-0.5 text-[10.5px] text-muted">{heatLabel(cell.value)} coverage{c.maxMarks ? ` · up to ${c.maxMarks} marks` : ''}</p>
                    {gap && <p className="mt-2 text-[10.5px] font-semibold text-olive-700">{gap.id} · {priorityLabel(gap.priority)} priority <ArrowUpRight size={11} className="inline" aria-hidden="true" /></p>}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Conceptual peer benchmark */}
          <section className="card overflow-hidden" aria-labelledby="dept-peer-title">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone/60 bg-cream/45 px-5 py-4">
              <div>
                <p className="eyebrow">Conceptual peer benchmarking</p>
                <h2 id="dept-peer-title" className="section-title mt-1">Synthetic peer cohort</h2>
                <p className="mt-1 text-[12px] text-muted">A conceptual interface using invented aggregate values only.</p>
              </div>
              <Badge tone="gold" dot>Not real accreditation statistics</Badge>
            </div>
            <div className="space-y-4 px-5 py-5">
              {[
                { label: 'Evidence readiness', ours: metrics.readiness, peer: 61, suffix: '%' },
                { label: 'Program-level coverage (avg C1–C7)', ours: averageReady, peer: 58, suffix: '%' },
                { label: 'Verified evidence share', ours: Math.round((metrics.verifiedDocs / Math.max(1, metrics.totalDocs)) * 100), peer: 79, suffix: '%' },
              ].map((row) => (
                <div key={row.label}>
                  <div className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="font-medium text-charcoal/85">{row.label}</span>
                    <span className="font-display text-[12px] font-extrabold text-charcoal tabular">{row.ours}{row.suffix} <span className="font-medium text-muted">vs synthetic peer {row.peer}{row.suffix}</span></span>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    <div className="flex items-center gap-2"><span className="w-[82px] shrink-0 text-[10px] font-semibold text-olive-700">This workspace</span><ProgressBar value={row.ours} tone="olive" height="h-1.5" className="flex-1" label={`${row.label}, this workspace`} /><span className="w-8 text-right text-[10px] font-bold text-charcoal tabular">{row.ours}%</span></div>
                    <div className="flex items-center gap-2"><span className="w-[82px] shrink-0 text-[10px] font-semibold text-muted">Peer (synthetic)</span><ProgressBar value={row.peer} tone="gold" height="h-1.5" className="flex-1" label={`${row.label}, synthetic peer`} /><span className="w-8 text-right text-[10px] font-bold text-muted tabular">{row.peer}%</span></div>
                  </div>
                </div>
              ))}
              <div className="rounded-control bg-cream/65 px-3.5 py-3">
                <p className="eyebrow">Common gap categories in the synthetic cohort</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Badge tone="neutral">Outdated laboratory inventory</Badge>
                  <Badge tone="neutral">Attainment calculation inconsistency</Badge>
                  <Badge tone="neutral">Faculty qualification records</Badge>
                  <Badge tone="neutral">Student feedback summaries</Badge>
                </div>
              </div>
              <p className="flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
                <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
                The peer cohort is a fictional aggregate created to demonstrate the interface. It is not a ranking, a published benchmark or real accreditation data. Do not use it for external comparison.
              </p>
            </div>
          </section>
        </div>
      </div>

      {/* Department–criterion detail drawer */}
      <Drawer
        open={drawerOpen}
        onClose={closeDrawer}
        eyebrow={drawerDept && drawerCrit ? `${drawerDept.name} · ${isInstitutionCrit ? 'Institution-level criterion' : 'Program-level criterion'}` : ''}
        title={drawerDept && drawerCrit ? `${drawerCrit.id} · ${drawerCrit.name}` : ''}
        width="max-w-xl"
        footer={
          drawerDept && drawerCrit ? (
            <>
              <Btn variant="ghost" onClick={closeDrawer}>Close</Btn>
              <Btn variant="secondary" iconRight={ArrowRight} onClick={() => navigate(`/evidence?dept=${isInstitutionCrit ? 'INST' : drawerDept.id}`)}>View related evidence</Btn>
              {drawerGaps[0] && <Btn variant="primary" iconRight={ArrowRight} onClick={() => navigate(`/gaps?gap=${drawerGaps[0].id}`)}>Open {drawerGaps[0].id}</Btn>}
            </>
          ) : undefined
        }
      >
        {drawerDept && drawerCrit && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={heatTone(drawerCoverage)} dot>{heatLabel(drawerCoverage)} coverage</Badge>
              <Badge tone="neutral">{drawerCrit.maxMarks} maximum marks</Badge>
              <Badge tone="neutral">{drawerVerified.length} verified doc{drawerVerified.length === 1 ? '' : 's'}</Badge>
              {drawerGaps.length > 0 && <Badge tone="gold">{drawerGaps.length} open gap{drawerGaps.length === 1 ? '' : 's'}</Badge>}
            </div>

            <div className="rounded-panel border border-olive-100 bg-olive-50/65 p-4">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <p className="eyebrow text-olive-700">Verified evidence coverage</p>
                  <p className="mt-1 font-display text-[38px] font-extrabold leading-none tracking-[-0.045em] text-charcoal tabular">{drawerCoverage}<span className="text-[18px] text-muted">%</span></p>
                  <p className="mt-1.5 text-[11.5px] text-muted">Illustrative marks for this cell: <strong className="font-semibold text-charcoal">{drawerEstimate} / {drawerCrit.maxMarks}</strong></p>
                </div>
                <div className="w-1/2">
                  <ProgressBar value={drawerCoverage} tone={drawerCoverage >= 65 ? 'olive' : 'gold'} height="h-2.5" label={`${drawerDept.name} ${drawerCrit.id} coverage`} />
                  <div className="mt-2 flex justify-between text-[10px] text-muted"><span>0%</span><span>65% satisfactory</span><span>100%</span></div>
                </div>
              </div>
              <p className="mt-3 border-t border-olive-100 pt-3 text-[11.5px] leading-relaxed text-charcoal/75">
                {isInstitutionCrit
                  ? 'This institution-level criterion is shared across all programs. Its coverage contributes to overall readiness once, not once per department.'
                  : `${drawerDept.name} is at ${drawerCoverage}% for ${drawerCrit.shortName}. This cell contributes ${Math.round((drawerCoverage / 100) * drawerCrit.maxMarks)} of a possible ${drawerCrit.maxMarks} marks to the illustrative program estimate.`}
              </p>
            </div>

            <section>
              <p className="eyebrow">Open gaps in this cell</p>
              {drawerGaps.length === 0 ? (
                <div className="mt-2 rounded-control border border-dashed border-stone bg-cream/35 px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">
                  No open gap is recorded for this department and criterion. Keep the evidence current and refresh it at the next checkpoint.
                </div>
              ) : (
                <ul className="mt-2.5 space-y-2">
                  {drawerGaps.map((g) => (
                    <li key={g.id}>
                      <button type="button" onClick={() => { closeDrawer(); navigate(`/gaps?gap=${g.id}`); }} className="flex w-full items-start justify-between gap-3 rounded-control border border-stone/65 bg-ivory px-3.5 py-3 text-left transition-colors hover:border-olive-200 hover:bg-olive-50/40">
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="chip chip-neutral font-display">{g.id}</span>
                            <Badge tone={g.priority === 'critical' ? 'danger' : g.priority === 'high' ? 'terra' : g.priority === 'medium' ? 'gold' : 'neutral'}>{priorityLabel(g.priority)}</Badge>
                          </span>
                          <span className="mt-1.5 block text-[12.5px] font-semibold leading-snug text-charcoal">{g.title}</span>
                          <span className="mt-1 block text-[11px] leading-snug text-muted">{g.assignedTo ? `Assigned to ${g.assignedTo}` : 'Not yet assigned'} · +{g.marksPotential} marks potential (illustrative)</span>
                        </span>
                        <ArrowUpRight size={15} className="mt-1 shrink-0 text-muted" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <p className="eyebrow">Related evidence records</p>
              {drawerDocs.length === 0 ? (
                <div className="mt-2 rounded-control border border-dashed border-stone bg-cream/35 px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">No evidence record exists for this cell yet. Upload the required document for this criterion.</div>
              ) : (
                <ul className="mt-2.5 space-y-2">
                  {drawerDocs.slice(0, 6).map((d) => (
                    <li key={d.id}>
                      <button type="button" onClick={() => { closeDrawer(); navigate(`/evidence?doc=${d.id}`); }} className="flex w-full items-start gap-3 rounded-control border border-stone/65 bg-ivory px-3.5 py-2.5 text-left transition-colors hover:border-olive-200 hover:bg-olive-50/40">
                        <FileTypeIcon type={d.fileType} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px] font-semibold text-charcoal">{d.title}</span>
                          <span className="mt-0.5 block truncate text-[11px] text-muted">{d.fileName} · v{d.version}</span>
                        </span>
                        <DocStatusBadge status={d.status} small />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {drawerDocs.length > 6 && <p className="mt-2 text-[10.5px] text-muted">Showing 6 of {drawerDocs.length} related records. Open the evidence library for the full list.</p>}
            </section>

            {drawerCrit.kind === 'program' && (
              <Callout tone="info" title="Department context">
                {drawerDept.name} has {drawerDept.intake} sanctioned seats and is led by {drawerDept.hod}. It contributes to {drawerDept.programName}.
              </Callout>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
