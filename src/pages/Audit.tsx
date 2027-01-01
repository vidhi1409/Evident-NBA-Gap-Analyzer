import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  History,
  Info,
  SearchX,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  Badge,
  Btn,
  Callout,
  EmptyState,
  PageHead,
  SearchInput,
  SelectInput,
} from '../components/ui';
import { useStore } from '../lib/store';
import { cn, downloadBlob, fmtDateTime, fmtRelative, localDateIso, roleLabel } from '../lib/utils';
import type { AuditEvent } from '../types';

const PAGE_SIZE = 10;

function actionTone(action: string) {
  if (/resolved|verified|accepted|corrected|restored|activated|created/i.test(action)) return 'bg-sage/55 text-forest';
  if (/rejected|removed|deactivated|failed/i.test(action)) return 'bg-burgundy/10 text-burgundy';
  if (/flagged|escalat|conflict/i.test(action)) return 'bg-gold-light/55 text-[#6d5324]';
  if (/uploaded|assigned|linked|saved|generated|report/i.test(action)) return 'bg-olive-100 text-olive-900';
  return 'bg-linen text-charcoal/80';
}

function csvCell(value: unknown) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

export default function Audit() {
  const today = localDateIso();
  const { state, toast } = useStore();
  const [search, setSearch] = useState('');
  const [recordType, setRecordType] = useState('all');
  const [actor, setActor] = useState('all');
  const [dept, setDept] = useState('all');
  const [range, setRange] = useState('all');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);

  const events = useMemo(() => [...state.audit].sort((a, b) => b.at.localeCompare(a.at)), [state.audit]);

  const recordTypes = useMemo(() => Array.from(new Set(events.map((e) => e.recordType))).sort(), [events]);
  const actors = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of events) map.set(e.userId, e.userName);
    return Array.from(map, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [events]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const firstDay = new Date(today + 'T00:00:00');
    if (range === '7d' || range === '30d') {
      firstDay.setDate(firstDay.getDate() - (range === '7d' ? 6 : 29));
    }
    const start = localDateIso(firstDay);
    return events.filter((e) => {
      if (recordType !== 'all' && e.recordType !== recordType) return false;
      if (dept === 'inst') {
        if (e.departmentId && e.departmentId !== 'INST') return false;
      } else if (dept !== 'all' && e.departmentId !== dept) return false;
      if (actor === 'human' && e.role === 'system') return false;
      if (actor === 'system' && e.role !== 'system') return false;
      if (actor !== 'all' && actor !== 'human' && actor !== 'system' && e.userId !== actor) return false;
      if (range !== 'all') {
        const day = localDateIso(new Date(e.at));
        if (day < start || day > today) return false;
      }
      if (q) {
        const hay = `${e.id} ${e.userName} ${e.action} ${e.recordType} ${e.recordLabel} ${e.details}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, search, recordType, actor, dept, range, today]);

  useEffect(() => {
    setPage(1);
  }, [search, recordType, actor, dept, range]);

  useEffect(() => {
    if (expanded && !filtered.some((e) => e.id === expanded)) setExpanded(null);
  }, [filtered, expanded]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const hasFilters = Boolean(search.trim()) || recordType !== 'all' || actor !== 'all' || dept !== 'all' || range !== 'all';
  const humanCount = events.filter((e) => e.role !== 'system').length;
  const systemCount = events.length - humanCount;
  const todayCount = events.filter((e) => localDateIso(new Date(e.at)) === today).length;

  function clearFilters() {
    setSearch('');
    setRecordType('all');
    setActor('all');
    setDept('all');
    setRange('all');
  }

  function exportCsv() {
    if (filtered.length === 0) {
      toast('There are no audit events in the current filter to export.', 'info');
      return;
    }
    const header = ['Event ID', 'Timestamp', 'User', 'Role', 'Action', 'Record type', 'Record', 'Department', 'Details'];
    const rows = filtered.map((e) => [
      e.id,
      e.at,
      e.userName,
      e.role === 'system' ? 'system / simulated' : roleLabel(e.role),
      e.action,
      e.recordType,
      e.recordLabel,
      e.departmentId ? (e.departmentId === 'INST' ? 'Institution-wide' : e.departmentId) : 'Institution-wide / global',
      e.details,
    ]);
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
    downloadBlob(`Evident_Audit_Trail_${today}.csv`, `\ufeff${csv}`, 'text/csv;charset=utf-8');
    toast(`Exported ${filtered.length} audit event${filtered.length === 1 ? '' : 's'} to CSV.`);
  }

  function toggleRow(e: AuditEvent) {
    setExpanded((prev) => (prev === e.id ? null : e.id));
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Administration"
        title="Audit trail"
        description="A read-only, timestamped record of uploads, classifications, gap actions, reports, framework changes, user administration and settings updates."
        actions={<Btn variant="secondary" icon={Download} onClick={exportCsv} disabled={filtered.length === 0}>Export filtered CSV</Btn>}
      />

      <Callout tone="info" title="Read-only by design">
        Historical audit events are append-only in this prototype. Co<span className="font-semibold">ordinators and administrators</span> can review and export them, but there is no interface to edit or delete an event. New actions from anywhere in the workspace are added to the top of this list.
      </Callout>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Total recorded events', value: events.length, sub: 'Since baseline on 5 October', cls: 'bg-olive-50/70 border-olive-100 text-olive-900' },
          { label: 'Human actions', value: humanCount, sub: 'Signed-in user activity', cls: 'bg-ivory border-stone/70 text-charcoal' },
          { label: 'System & simulated', value: systemCount, sub: 'Scheduler, classifier, snapshots', cls: 'bg-gold-light/30 border-gold/25 text-[#6d5324]' },
          { label: 'Recorded today', value: todayCount, sub: '15 December 2026', cls: 'bg-sage/35 border-olive-100 text-forest' },
        ].map((s) => (
          <div key={s.label} className={cn('rounded-[18px] border p-4 shadow-[var(--shadow-card)]', s.cls)}>
            <div className="flex items-start justify-between gap-2"><p className="text-[11px] font-semibold opacity-70">{s.label}</p><History size={15} className="opacity-50" aria-hidden="true" /></div>
            <p className="mt-2 font-display text-[27px] font-extrabold leading-none tracking-[-0.04em] tabular">{s.value}</p>
            <p className="mt-1.5 text-[10.5px] opacity-60">{s.sub}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <section className="card p-4 sm:p-5" aria-label="Audit filters">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(220px,1.4fr)_repeat(4,minmax(130px,0.7fr))]">
          <div>
            <label htmlFor="audit-search" className="field-label text-[11px]">Search events</label>
            <SearchInput value={search} onChange={setSearch} placeholder="Event ID, action, record, person…" label="Search audit events" />
          </div>
          <div>
            <label htmlFor="audit-type" className="field-label text-[11px]">Record type</label>
            <SelectInput id="audit-type" value={recordType} onChange={(e) => setRecordType(e.target.value)} className="h-11 text-[12.5px]">
              <option value="all">All record types</option>
              {recordTypes.map((t) => <option key={t} value={t}>{t}</option>)}
            </SelectInput>
          </div>
          <div>
            <label htmlFor="audit-actor" className="field-label text-[11px]">Actor</label>
            <SelectInput id="audit-actor" value={actor} onChange={(e) => setActor(e.target.value)} className="h-11 text-[12.5px]">
              <option value="all">All actors</option>
              <option value="human">Human actions</option>
              <option value="system">System &amp; simulated</option>
              {actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </SelectInput>
          </div>
          <div>
            <label htmlFor="audit-dept" className="field-label text-[11px]">Department</label>
            <SelectInput id="audit-dept" value={dept} onChange={(e) => setDept(e.target.value)} className="h-11 text-[12.5px]">
              <option value="all">All departments</option>
              {state.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              <option value="inst">Institution-wide / global</option>
            </SelectInput>
          </div>
          <div>
            <label htmlFor="audit-range" className="field-label text-[11px]">Date range</label>
            <SelectInput id="audit-range" value={range} onChange={(e) => setRange(e.target.value)} className="h-11 text-[12.5px]">
              <option value="all">All dates</option>
              <option value="today">Today (15 Dec 2026)</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
            </SelectInput>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone/55 pt-3">
          <p className="text-[11.5px] text-muted">
            Showing <strong className="font-semibold text-charcoal tabular">{filtered.length}</strong> of {events.length} events
            {hasFilters && <> · filters active</>}
          </p>
          <div className="flex items-center gap-2">
            {hasFilters && (
              <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold text-muted transition-colors hover:bg-cream hover:text-charcoal">
                <X size={13} aria-hidden="true" /> Clear filters
              </button>
            )}
            <Badge tone="neutral">Read-only</Badge>
          </div>
        </div>
      </section>

      {/* Events table */}
      <section className="card overflow-hidden" aria-labelledby="audit-table-title">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone/60 bg-cream/45 px-5 py-4">
          <div>
            <p className="eyebrow">Event register</p>
            <h2 id="audit-table-title" className="section-title mt-0.5">Recorded activity</h2>
          </div>
          <span className="text-[11px] text-muted">Newest first · page {safePage} of {totalPages}</span>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No audit events match these filters"
            description="Try a broader search, another actor or a different date range. Every workspace action is recorded, so new events will appear at the top of the register."
            action={<Btn variant="secondary" icon={X} onClick={clearFilters}>Clear filters</Btn>}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="data-table min-w-[980px]">
                <thead>
                  <tr>
                    <th scope="col" className="w-[150px]">Event &amp; time</th>
                    <th scope="col" className="w-[170px]">Actor</th>
                    <th scope="col" className="w-[210px]">Action</th>
                    <th scope="col">Record</th>
                    <th scope="col" className="w-[110px]">Department</th>
                    <th scope="col" className="w-[104px] text-right">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((e) => {
                    const isOpen = expanded === e.id;
                    return (
                      <FragmentRow key={e.id} e={e} isOpen={isOpen} onToggle={() => toggleRow(e)} />
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone/60 bg-cream/30 px-5 py-3.5">
              <p className="text-[11.5px] text-muted">Events {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}</p>
              <div className="flex items-center gap-2">
                <Btn variant="secondary" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={safePage <= 1}>Previous</Btn>
                <span className="px-1 text-[11.5px] font-semibold text-charcoal tabular">{safePage} / {totalPages}</span>
                <Btn variant="secondary" size="sm" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={safePage >= totalPages}>Next</Btn>
              </div>
            </div>
          </>
        )}
      </section>

      <p className="flex items-start gap-2 px-1 text-[11px] leading-relaxed text-muted">
        <ShieldCheck size={14} className="mt-[2px] shrink-0 text-olive-600" aria-hidden="true" />
        <span>Audit coverage: uploads, processing outcomes, classification decisions, metadata edits, archive/restore/removal, gap assignments and resolutions, conflict decisions, report exports, SAR drafts, framework configuration, department and program creation, account changes and settings updates. In production, audit records should be stored append-only on a server with restricted access.</span>
      </p>
      <p className="flex items-start gap-2 px-1 text-[11px] leading-relaxed text-muted">
        <Info size={14} className="mt-[2px] shrink-0 text-olive-600" aria-hidden="true" />
        <span>Demonstration records are stored in this browser only. Resetting the demo from Application settings restores the seed audit trail.</span>
      </p>
    </div>
  );
}

function FragmentRow({ e, isOpen, onToggle }: { e: AuditEvent; isOpen: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className={cn(isOpen && 'bg-olive-50/45')}>
        <td className="align-top">
          <p className="font-display text-[11.5px] font-extrabold text-charcoal">{e.id}</p>
          <p className="mt-1 text-[10.5px] leading-snug text-muted">{fmtDateTime(e.at)}</p>
          <p className="mt-0.5 text-[10px] text-muted/80">{fmtRelative(e.at)}</p>
        </td>
        <td className="align-top">
          <p className="text-[12px] font-semibold leading-snug text-charcoal">{e.userName}</p>
          <p className="mt-1 inline-flex rounded-full bg-linen px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.07em] text-muted">{e.role === 'system' ? 'System' : roleLabel(e.role)}</p>
        </td>
        <td className="align-top">
          <span className={cn('inline-flex rounded-full px-2.5 py-1 text-[10.5px] font-bold leading-snug', actionTone(e.action))}>{e.action}</span>
        </td>
        <td className="align-top">
          <p className="text-[12px] font-semibold leading-snug text-charcoal">{e.recordLabel}</p>
          <p className="mt-0.5 text-[10.5px] text-muted">{e.recordType}</p>
          {!isOpen && <p className="mt-1 line-clamp-1 text-[11px] text-muted/90">{e.details}</p>}
        </td>
        <td className="align-top text-[11.5px] text-charcoal/80">{e.departmentId ? (e.departmentId === 'INST' ? 'Institution-wide' : e.departmentId) : 'Institution-wide'}</td>
        <td className="align-top text-right">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={isOpen}
            aria-label={`${isOpen ? 'Hide' : 'Show'} details for event ${e.id}`}
            className="inline-flex items-center gap-1 rounded-lg border border-stone/70 bg-ivory px-2.5 py-1.5 text-[10.5px] font-bold text-muted transition-colors hover:border-olive-200 hover:bg-olive-50 hover:text-olive-900"
          >
            {isOpen ? 'Hide' : 'View'} {isOpen ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
          </button>
        </td>
      </tr>
      {isOpen && (
        <tr className="bg-cream/45">
          <td colSpan={6} className="!py-3.5">
            <div className="flex items-start gap-3 rounded-[13px] border border-stone/65 bg-ivory px-4 py-3">
              <span className="mt-[1px] flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-olive-50 text-olive-700"><ShieldCheck size={14} aria-hidden="true" /></span>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.11em] text-muted">Event details · {e.id}</p>
                <p className="mt-1 text-[12px] leading-relaxed text-charcoal/85">{e.details}</p>
                <p className="mt-1.5 text-[10.5px] text-muted">Actor ID: {e.userId} · Timestamp: {e.at} · Record type: {e.recordType}</p>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
