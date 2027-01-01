import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  Info,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import GapDrawer from '../components/GapDrawer';
import {
  Badge,
  Btn,
  Callout,
  EmptyState,
  PageHead,
  PriorityBadge,
  SearchInput,
  SelectInput,
} from '../components/ui';
import { CRITERION_MAP } from '../data/seed';
import { useStore } from '../lib/store';
import { categoryLabel, cn, fmtDate, PRIORITY_ORDER } from '../lib/utils';

const PAGE_SIZE = 8;

function deptLabel(id: string) {
  return id === 'INST' ? 'Institution-wide' : id;
}

export default function Gaps() {
  const { state, currentUser } = useStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = currentUser!;
  const isHod = user.role === 'hod';
  const selectedGapId = searchParams.get('gap');

  const [query, setQuery] = useState('');
  const [dept, setDept] = useState('all');
  const [criterion, setCriterion] = useState('all');
  const [priority, setPriority] = useState('all');
  const [status, setStatus] = useState('open_all');
  const [category, setCategory] = useState('all');
  const [sort, setSort] = useState('priority');
  const [page, setPage] = useState(1);

  const scopedGaps = useMemo(
    () => state.gaps.filter((g) => !isHod || g.departmentId === user.departmentId),
    [state.gaps, isHod, user.departmentId],
  );
  const selectedGap = scopedGaps.find((g) => g.id === selectedGapId) ?? null;

  const openScoped = scopedGaps.filter((g) => g.status !== 'resolved');
  const resolvedScoped = scopedGaps.filter((g) => g.status === 'resolved');
  const potential = openScoped.reduce((a, g) => a + g.marksPotential, 0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = scopedGaps.filter((g) => {
      const matchQ = !q || `${g.id} ${g.title} ${g.owner} ${g.requirement} ${g.assignedTo ?? ''}`.toLowerCase().includes(q);
      const matchDept = dept === 'all' || g.departmentId === dept;
      const matchCrit = criterion === 'all' || g.criterionId === criterion;
      const matchPrio = priority === 'all' || g.priority === priority;
      const matchStatus = status === 'all' || (status === 'open_all' ? g.status !== 'resolved' : g.status === status);
      const matchCat = category === 'all' || g.category === category;
      return matchQ && matchDept && matchCrit && matchPrio && matchStatus && matchCat;
    });
    return [...list].sort((a, b) => {
      if (sort === 'due') return a.dueDate.localeCompare(b.dueDate);
      if (sort === 'impact') return b.marksPotential - a.marksPotential;
      if (sort === 'criterion') return a.criterionId.localeCompare(b.criterionId) || PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
      return Number(a.status === 'resolved') - Number(b.status === 'resolved') || PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential;
    });
  }, [scopedGaps, query, dept, criterion, priority, status, category, sort]);

  useEffect(() => setPage(1), [query, dept, criterion, priority, status, category, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const hasFilters = Boolean(query || dept !== 'all' || criterion !== 'all' || priority !== 'all' || status !== 'open_all' || category !== 'all');
  const categories = Array.from(new Set(scopedGaps.map((g) => g.category)));
  const missingDeepLink = Boolean(selectedGapId && !selectedGap);

  function openGap(id: string) {
    const next = new URLSearchParams(searchParams);
    next.set('gap', id);
    setSearchParams(next, { replace: true });
  }
  function closeGap() {
    const next = new URLSearchParams(searchParams);
    next.delete('gap');
    setSearchParams(next, { replace: true });
  }
  function resetFilters() {
    setQuery(''); setDept('all'); setCriterion('all'); setPriority('all'); setStatus('open_all'); setCategory('all'); setSort('priority');
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Accreditation intelligence"
        title="Gap analysis"
        description={isHod ? `Evidence gaps for ${state.departments.find((d) => d.id === user.departmentId)?.name}. Submit replacement evidence when an action is assigned to you.` : 'Missing, outdated, inconsistent and unverified evidence — prioritized by urgency and illustrative marks impact.'}
        actions={<Btn variant="secondary" icon={Sparkles} onClick={() => navigate('/recommendations')}>Open recommendation engine</Btn>}
      />

      {missingDeepLink && (
        <Callout tone="warning" title="That gap is not available in your workspace">
          The requested gap ID is outside your authorized department or does not exist. Showing your available gaps below. <button type="button" className="link" onClick={closeGap}>Dismiss</button>
        </Callout>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Open gaps', value: openScoped.length, sub: isHod ? 'In your department' : 'Open or in progress', icon: AlertTriangle, cls: 'bg-[#F8EAE3] border-terracotta/20 text-[#8a452f]' },
          { label: 'Critical & high', value: openScoped.filter((g) => g.priority === 'critical' || g.priority === 'high').length, sub: `${openScoped.filter((g) => g.priority === 'critical').length} critical`, icon: Flag, cls: 'bg-[#F6EEDD] border-gold-light text-[#6d5324]' },
          { label: 'Resolved this cycle', value: resolvedScoped.length, sub: 'Kept in history', icon: CheckCircle2, cls: 'bg-[#E8EEDD] border-olive-100 text-forest' },
          { label: 'Illustrative marks in reach', value: `+${potential}`, sub: 'Across open gaps · estimate only', icon: Sparkles, cls: 'olive-mesh-soft border-olive-700 text-ivory' },
        ].map((s) => (
          <div key={s.label} className={cn('rounded-panel border p-4 shadow-[var(--shadow-card)]', s.cls)}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold opacity-75">{s.label}</p>
              <s.icon size={17} strokeWidth={1.9} aria-hidden="true" />
            </div>
            <p className="mt-2.5 font-display text-[27px] font-extrabold leading-none tracking-[-0.04em] tabular">{s.value}</p>
            <p className="mt-1.5 text-[11px] opacity-65">{s.sub}</p>
          </div>
        ))}
      </div>

      <section className="card p-4" aria-label="Gap filters">
        <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-[minmax(200px,1.3fr)_repeat(5,minmax(110px,0.7fr))_auto]">
          <SearchInput value={query} onChange={setQuery} placeholder="Search gap ID, title, owner…" label="Search gaps" />
          <SelectInput aria-label="Filter by department" value={dept} onChange={(e) => setDept(e.target.value)} className="h-10 text-[12px]">
            <option value="all">All departments</option>
            {state.departments.filter((d) => !isHod || d.id === user.departmentId).map((d) => <option key={d.id} value={d.id}>{d.id} · {d.shortName}</option>)}
            {!isHod && <option value="INST">Institution-wide</option>}
          </SelectInput>
          <SelectInput aria-label="Filter by criterion" value={criterion} onChange={(e) => setCriterion(e.target.value)} className="h-10 text-[12px]">
            <option value="all">All criteria</option>
            {state.criteria.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.shortName}</option>)}
          </SelectInput>
          <SelectInput aria-label="Filter by priority" value={priority} onChange={(e) => setPriority(e.target.value)} className="h-10 text-[12px]">
            <option value="all">All priorities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </SelectInput>
          <SelectInput aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-10 text-[12px]">
            <option value="open_all">Open &amp; in progress</option>
            <option value="open">Open</option>
            <option value="in_progress">In progress</option>
            <option value="resolved">Resolved</option>
            <option value="all">All statuses</option>
          </SelectInput>
          <SelectInput aria-label="Filter by gap category" value={category} onChange={(e) => setCategory(e.target.value)} className="h-10 text-[12px]">
            <option value="all">All categories</option>
            {categories.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
          </SelectInput>
          <SelectInput aria-label="Sort gaps" value={sort} onChange={(e) => setSort(e.target.value)} className="h-10 text-[12px]">
            <option value="priority">Priority &amp; impact</option>
            <option value="due">Due date</option>
            <option value="impact">Marks impact</option>
            <option value="criterion">Criterion</option>
          </SelectInput>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11.5px] text-muted">
            <span className="font-semibold text-charcoal">{filtered.length}</span> {filtered.length === 1 ? 'gap' : 'gaps'} shown{hasFilters ? ' with filters applied' : ''} · click any row to open its workspace
          </p>
          {hasFilters && <Btn variant="ghost" size="sm" icon={RotateCcw} onClick={resetFilters}>Reset filters</Btn>}
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={Flag}
            title="No gaps match these filters"
            description="Try a broader status such as “All statuses”, clear a priority filter, or search by gap ID. Resolved gaps stay available for audit history."
            action={<Btn variant="secondary" size="sm" icon={RotateCcw} onClick={resetFilters}>Reset filters</Btn>}
          />
        </div>
      ) : (
        <>
          <div className="card hidden overflow-hidden md:block">
            <div className="overflow-x-auto">
              <table className="data-table min-w-[980px]">
                <thead>
                  <tr>
                    <th scope="col">Gap</th>
                    <th scope="col">Criterion</th>
                    <th scope="col">Dept.</th>
                    <th scope="col">Priority</th>
                    <th scope="col">Potential impact</th>
                    <th scope="col">Owner / assigned</th>
                    <th scope="col">Due</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((g) => (
                    <tr key={g.id} className="cursor-pointer" onClick={() => openGap(g.id)}>
                      <td className="max-w-[340px]">
                        <button type="button" onClick={(e) => { e.stopPropagation(); openGap(g.id); }} className="flex items-start gap-2.5 text-left">
                          <span className="mt-0.5 flex h-7 w-[52px] shrink-0 items-center justify-center rounded-control bg-linen font-display text-[10.5px] font-extrabold text-olive-800">{g.id}</span>
                          <span className="min-w-0">
                            <span className="block text-[13px] font-semibold leading-snug text-charcoal hover:text-olive-700 hover:underline">{g.title}</span>
                            <span className="mt-0.5 block text-[11px] text-muted">{categoryLabel(g.category)}</span>
                          </span>
                        </button>
                      </td>
                      <td>
                        <span className="inline-flex h-6 items-center rounded-lg bg-olive-50 px-2 font-display text-[10.5px] font-extrabold text-olive-800">{g.criterionId}</span>
                        <p className="mt-1 max-w-[100px] truncate text-[11px] text-muted">{CRITERION_MAP[g.criterionId].shortName}</p>
                      </td>
                      <td className="font-semibold">{deptLabel(g.departmentId)}</td>
                      <td><PriorityBadge priority={g.priority} /></td>
                      <td>
                        {g.status === 'resolved' ? (
                          <span className="text-[11.5px] text-muted">Closed</span>
                        ) : (
                          <span className="font-display text-[12.5px] font-extrabold text-olive-800 tabular">+{g.marksPotential} <span className="text-[10.5px] font-medium text-muted">marks est.</span></span>
                        )}
                      </td>
                      <td>
                        <span className="block text-[12px] font-medium text-charcoal">{g.assignedTo ?? g.owner}</span>
                        <span className="block text-[10.5px] text-muted">{g.assignedTo ? 'Assigned' : 'Not yet assigned'}</span>
                      </td>
                      <td>
                        <span className={cn('text-[12px] font-semibold tabular', g.status !== 'resolved' && g.dueDate < '2026-12-16' && 'text-burgundy')}>{fmtDate(g.dueDate, { day: 'numeric', month: 'short' })}</span>
                      </td>
                      <td>
                        <Badge tone={g.status === 'resolved' ? 'sage' : g.status === 'in_progress' ? 'olive' : 'gold'} dot>
                          {g.status === 'resolved' ? 'Resolved' : g.status === 'in_progress' ? 'In progress' : 'Open'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-3 md:hidden">
            {pageRows.map((g) => (
              <button key={g.id} type="button" onClick={() => openGap(g.id)} className="card block w-full p-4 text-left transition-all hover:border-olive-200">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="chip chip-neutral font-display">{g.id}</span>
                    <span className="chip chip-olive">{g.criterionId}</span>
                    <span className="chip chip-neutral">{deptLabel(g.departmentId)}</span>
                  </span>
                  <PriorityBadge priority={g.priority} />
                </div>
                <p className="mt-2.5 font-display text-[14px] font-bold leading-snug text-charcoal">{g.title}</p>
                <p className="mt-1 text-[11.5px] text-muted">{categoryLabel(g.category)} · due {fmtDate(g.dueDate, { day: 'numeric', month: 'short' })}</p>
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-stone/55 pt-2.5">
                  <span className="text-[11.5px] text-muted">{g.assignedTo ? `Assigned to ${g.assignedTo}` : 'Not yet assigned'}</span>
                  <span className="font-display text-[12px] font-extrabold text-olive-800 tabular">{g.status === 'resolved' ? 'Resolved' : `+${g.marksPotential} marks est.`}</span>
                </div>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <p className="text-[11.5px] text-muted">Showing <span className="font-semibold text-charcoal tabular">{(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)}</span> of <span className="font-semibold text-charcoal tabular">{filtered.length}</span></p>
            <div className="flex items-center gap-1">
              <button type="button" className="icon-btn h-8 w-8 border border-stone/70 bg-ivory disabled:opacity-35" aria-label="Previous page" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}><ChevronLeft size={15} /></button>
              {Array.from({ length: totalPages }).map((_, i) => (
                <button key={i} type="button" onClick={() => setPage(i + 1)} aria-current={safePage === i + 1 ? 'page' : undefined} className={cn('flex h-8 min-w-8 items-center justify-center rounded-control px-2 font-display text-[12px] font-bold tabular', safePage === i + 1 ? 'bg-olive-600 text-ivory' : 'border border-stone/70 bg-ivory text-muted hover:bg-olive-50')}>{i + 1}</button>
              ))}
              <button type="button" className="icon-btn h-8 w-8 border border-stone/70 bg-ivory disabled:opacity-35" aria-label="Next page" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}><ChevronRight size={15} /></button>
            </div>
          </div>
        </>
      )}

      <p className="flex items-start gap-1.5 px-1 text-[10.5px] leading-snug text-muted">
        <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
        Potential marks impact is an illustrative estimate, not an official NBA score. A gap closes only after an owner is assigned and a verified replacement evidence record is linked.
      </p>

      <GapDrawer gap={selectedGap} onClose={closeGap} />
    </div>
  );
}
