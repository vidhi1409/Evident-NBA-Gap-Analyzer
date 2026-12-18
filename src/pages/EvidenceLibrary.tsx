import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileText,
  History,
  Info,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  RotateCcw,
  ScanSearch,
  Trash2,
  X,
} from 'lucide-react';
import {
  Badge,
  Btn,
  Callout,
  ConfirmDialog,
  DocStatusBadge,
  EmptyState,
  Field,
  FileTypeIcon,
  InfoRow,
  PageHead,
  ProgressBar,
  SearchInput,
  Segmented,
  SelectInput,
  TextArea,
  TextInput,
  Tooltip,
} from '../components/ui';
import { CRITERION_MAP } from '../data/seed';
import { useStore } from '../lib/store';
import { cn, downloadBlob, fileTypeFromName, fileTypeLabel, fmtDateTime, fmtFileSize, priorityLabel } from '../lib/utils';
import type { CriterionId, EvidenceDoc, EvidenceStatus } from '../types';

const PAGE_SIZE = 7;

const STATUS_OPTIONS: { value: 'all' | EvidenceStatus; label: string }[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'verified', label: 'Verified' },
  { value: 'review', label: 'Needs review' },
  { value: 'processing', label: 'Processing' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'archived', label: 'Archived' },
];

export default function EvidenceLibrary() {
  const { state, currentUser, toast, updateDocMetadata, archiveDoc, restoreDoc, removeDoc } = useStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = currentUser!;
  const isHod = user.role === 'hod';
  const selectedId = searchParams.get('doc');
  const program = state.programs.find((p) => p.id === state.selectedProgramId);
  const urlDept = searchParams.get('dept');

  const [query, setQuery] = useState('');
  const [dept, setDept] = useState(urlDept ?? (program && program.departmentId !== 'ALL' && !isHod ? program.departmentId : 'all'));
  const [criterion, setCriterion] = useState('all');
  const [status, setStatus] = useState('all');
  const [fileType, setFileType] = useState('all');
  const [sort, setSort] = useState('newest');
  const [view, setView] = useState<'table' | 'grid'>('table');
  const [page, setPage] = useState(1);
  const [editOpen, setEditOpen] = useState(false);
  const [draft, setDraft] = useState({ title: '', category: '', semester: '', evidenceDate: '', version: 1, description: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [archiveTarget, setArchiveTarget] = useState<EvidenceDoc | null>(null);
  const [removeTarget, setRemoveTarget] = useState<EvidenceDoc | null>(null);

  const canSeeDoc = (d: EvidenceDoc) => !isHod || d.departmentId === user.departmentId || d.departmentId === 'INST';

  const scopeDocs = useMemo(
    () => state.docs.filter((d) => state.selectedAcademicYear === d.academicYear && canSeeDoc(d)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.docs, state.selectedAcademicYear, user.departmentId, user.role],
  );

  const selected = state.docs.find((d) => d.id === selectedId) ?? null;
  const selectedAllowed = selected ? canSeeDoc(selected) : true;
  const selectedExists = !selectedId || Boolean(selected);

  useEffect(() => {
    if (selected) {
      setDraft({
        title: selected.title,
        category: selected.category,
        semester: selected.semester,
        evidenceDate: selected.evidenceDate,
        version: selected.version,
        description: selected.description,
      });
      setEditOpen(false);
      setErrors({});
    }
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = scopeDocs.filter((d) => {
      const matchQ = !q || `${d.title} ${d.fileName} ${d.category} ${d.subItem} ${d.uploadedBy}`.toLowerCase().includes(q);
      const matchDept = dept === 'all' || d.departmentId === dept;
      const matchCrit = criterion === 'all' || d.criterionId === criterion;
      const matchStatus = status === 'all' || d.status === status;
      const matchType = fileType === 'all' || d.fileType === fileType;
      return matchQ && matchDept && matchCrit && matchStatus && matchType;
    });
    list = [...list].sort((a, b) => {
      if (sort === 'oldest') return a.uploadedAt.localeCompare(b.uploadedAt);
      if (sort === 'title') return a.title.localeCompare(b.title);
      if (sort === 'confidence') return b.confidence - a.confidence;
      return b.uploadedAt.localeCompare(a.uploadedAt);
    });
    return list;
  }, [scopeDocs, query, dept, criterion, status, fileType, sort]);

  useEffect(() => {
    setPage(1);
  }, [query, dept, criterion, status, fileType, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const hasFilters = Boolean(query || dept !== 'all' || criterion !== 'all' || status !== 'all' || fileType !== 'all');

  function selectDoc(id: string | null) {
    const next = new URLSearchParams(searchParams);
    if (id) next.set('doc', id);
    else next.delete('doc');
    setSearchParams(next, { replace: true });
  }

  function resetFilters() {
    setQuery('');
    setDept('all');
    setCriterion('all');
    setStatus('all');
    setFileType('all');
    setSort('newest');
  }

  function saveMetadata() {
    if (!selected) return;
    const errs: Record<string, string> = {};
    if (!draft.title.trim()) errs.title = 'Document title is required.';
    if (!draft.category.trim()) errs.category = 'Document category is required.';
    if (!draft.evidenceDate) errs.evidenceDate = 'Evidence date is required.';
    if (!draft.version || draft.version < 1) errs.version = 'Version must be 1 or higher.';
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    updateDocMetadata(
      selected.id,
      {
        title: draft.title.trim(),
        category: draft.category.trim(),
        semester: draft.semester.trim() || 'Annual',
        evidenceDate: draft.evidenceDate,
        version: Number(draft.version),
        description: draft.description.trim(),
      },
      'Metadata corrected from the Evidence Library split-view workspace.',
    );
    setEditOpen(false);
    toast('Document metadata saved. The change is recorded in the audit trail.');
  }

  function downloadCopy(doc: EvidenceDoc) {
    const text = [
      'EVIDENT — EVIDENCE RECORD COPY (SYNTHETIC DEMONSTRATION DATA)',
      'Demo Polytechnic · Internal accreditation readiness workspace',
      '',
      `Title: ${doc.title}`,
      `File name: ${doc.fileName}`,
      `Department: ${doc.departmentId === 'INST' ? 'Institution-wide' : doc.departmentId}`,
      `Criterion: ${doc.criterionId} — ${CRITERION_MAP[doc.criterionId].name}`,
      `Sub-item: ${doc.subItem}`,
      `Category: ${doc.category}`,
      `Academic year: ${doc.academicYear}`,
      `Semester: ${doc.semester}`,
      `Evidence date: ${doc.evidenceDate}`,
      `Status: ${doc.status}`,
      `Version: ${doc.version}`,
      `Uploaded by: ${doc.uploadedBy} on ${doc.uploadedAt}`,
      '',
      'DESCRIPTION',
      doc.description,
      '',
      'SIMULATED EXTRACTED TEXT',
      doc.excerpt,
      '',
      'This copy contains synthetic demonstration data only. It is not an official institutional document.',
    ].join('\n');
    downloadBlob(`${doc.fileName.replace(/\.[^.]+$/, '')}_record.txt`, text, 'text/plain;charset=utf-8');
    toast('Evidence record copy downloaded as a text file.');
  }

  const deptOptions = state.departments.filter((d) => !isHod || d.id === user.departmentId || true);

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Evidence management"
        title="Evidence library"
        description={isHod ? 'Records for your department and shared institution-level evidence. Open a record to inspect its preview, metadata and review history.' : 'One reviewable home for every piece of accreditation evidence. Open a record for the split-view workspace.'}
        actions={
          <>
            <Badge tone="olive" className="bg-ivory/80">{filtered.length} of {scopeDocs.length} records</Badge>
            {user.role !== 'admin' && <Btn variant="primary" icon={Plus} onClick={() => navigate('/upload')}>Upload evidence</Btn>}
          </>
        }
      />

      {state.selectedAcademicYear !== '2025-26' && (
        <Callout tone="warning" title="No evidence is loaded for the archived cycle">
          The demonstration dataset covers AY 2025–26 only. Switch the academic year in the top bar to see live evidence.
        </Callout>
      )}

      <div className={cn('grid gap-5', selectedId && 'xl:grid-cols-[minmax(300px,360px)_minmax(0,1fr)]')}>
        {/* Left: list + filters */}
        <div className={cn('min-w-0 space-y-4', selectedId && 'hidden xl:block')}>
          <div className="card p-4">
            <SearchInput value={query} onChange={setQuery} placeholder="Search title, file name, uploader…" label="Search evidence library" />
            {!selectedId ? (
              <>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
                  <SelectInput aria-label="Filter by department" value={dept} onChange={(e) => setDept(e.target.value)} className="h-9 text-[12px]">
                    <option value="all">All departments</option>
                    {deptOptions.map((d) => (
                      <option key={d.id} value={d.id}>{d.shortName}</option>
                    ))}
                    {!isHod && <option value="INST">Institution-wide</option>}
                  </SelectInput>
                  <SelectInput aria-label="Filter by criterion" value={criterion} onChange={(e) => setCriterion(e.target.value)} className="h-9 text-[12px]">
                    <option value="all">All criteria</option>
                    {state.criteria.map((c) => (
                      <option key={c.id} value={c.id}>{c.id} · {c.shortName}</option>
                    ))}
                  </SelectInput>
                  <SelectInput aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 text-[12px]">
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </SelectInput>
                  <SelectInput aria-label="Filter by file type" value={fileType} onChange={(e) => setFileType(e.target.value)} className="h-9 text-[12px]">
                    <option value="all">All file types</option>
                    <option value="pdf">PDF</option>
                    <option value="xlsx">Spreadsheet</option>
                    <option value="docx">Document</option>
                    <option value="image">Image</option>
                    <option value="csv">CSV</option>
                  </SelectInput>
                  <SelectInput aria-label="Sort evidence" value={sort} onChange={(e) => setSort(e.target.value)} className="h-9 text-[12px]">
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                    <option value="title">Title A–Z</option>
                    <option value="confidence">Highest similarity</option>
                  </SelectInput>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {hasFilters && (
                      <Btn variant="ghost" size="sm" icon={RotateCcw} onClick={resetFilters}>Reset filters</Btn>
                    )}
                    <span className="text-[11px] text-muted">
                      {filtered.length} {filtered.length === 1 ? 'record' : 'records'}{hasFilters ? ' match your filters' : ' in this cycle'}
                    </span>
                  </div>
                  <Segmented
                    label="Evidence view"
                    size="sm"
                    value={view}
                    onChange={setView}
                    options={[
                      { value: 'table', label: <span className="inline-flex items-center gap-1.5"><List size={13} aria-hidden="true" /> Table</span> },
                      { value: 'grid', label: <span className="inline-flex items-center gap-1.5"><LayoutGrid size={13} aria-hidden="true" /> Cards</span> },
                    ]}
                  />
                </div>
              </>
            ) : (
              <div className="mt-3 flex items-center justify-between gap-2">
                <p className="text-[11.5px] text-muted"><span className="font-bold text-charcoal">{filtered.length}</span> records · {query ? 'search applied' : 'showing all matching filters'}</p>
                {hasFilters && <button type="button" className="text-[11.5px] font-semibold text-olive-700 hover:underline" onClick={resetFilters}>Reset</button>}
              </div>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={FileText}
                title="No evidence matches these filters"
                description={state.selectedAcademicYear !== '2025-26' ? 'Switch to AY 2025–26 in the top bar to see the demonstration evidence.' : 'Try a shorter search phrase, clear a filter, or upload a new record for this criterion.'}
                action={
                  <>
                    {hasFilters && <Btn variant="secondary" size="sm" icon={RotateCcw} onClick={resetFilters}>Reset filters</Btn>}
                    {user.role !== 'admin' && <Btn variant="primary" size="sm" icon={Plus} onClick={() => navigate('/upload')}>Upload evidence</Btn>}
                  </>
                }
              />
            </div>
          ) : selectedId ? (
            <div className="card overflow-hidden">
              <ul className="max-h-[74vh] divide-y divide-stone/50 overflow-y-auto p-2">
                {filtered.map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      onClick={() => selectDoc(d.id)}
                      aria-current={d.id === selectedId ? 'true' : undefined}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-[13px] px-2.5 py-3 text-left transition-colors',
                        d.id === selectedId ? 'bg-olive-50 ring-1 ring-inset ring-olive-200' : 'hover:bg-cream/70',
                      )}
                    >
                      <FileTypeIcon type={d.fileType} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 text-[12.5px] font-semibold leading-snug text-charcoal">{d.title}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-muted">
                          <span className="font-bold text-olive-700">{d.criterionId}</span>
                          <span>·</span>
                          <span>{d.departmentId === 'INST' ? 'Institution' : d.departmentId}</span>
                          <span>·</span>
                          <span>v{d.version}</span>
                        </span>
                        <span className="mt-1.5 block"><DocStatusBadge status={d.status} small /></span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {filtered.length > 9 && <p className="border-t border-stone/50 px-4 py-2.5 text-[10.5px] text-muted">Showing {filtered.length} matching records. Use search or filters to narrow the list.</p>}
            </div>
          ) : (
            <>
              {/* Desktop table / cards */}
              {view === 'table' ? (
                <>
                  <div className="card hidden overflow-hidden md:block">
                    <div className="overflow-x-auto">
                      <table className="data-table min-w-[880px]">
                        <thead>
                          <tr>
                            <th scope="col">Document</th>
                            <th scope="col">Department</th>
                            <th scope="col">Criterion</th>
                            <th scope="col">Similarity</th>
                            <th scope="col">Review status</th>
                            <th scope="col">Ver.</th>
                            <th scope="col">Uploaded</th>
                            <th scope="col">Reviewer</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pageRows.map((d) => (
                            <tr key={d.id} className="cursor-pointer" onClick={() => selectDoc(d.id)}>
                              <td className="max-w-[290px]">
                                <div className="flex items-start gap-3">
                                  <FileTypeIcon type={d.fileType} size="sm" />
                                  <div className="min-w-0">
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); selectDoc(d.id); }}
                                      className="block max-w-full truncate text-left font-semibold text-charcoal hover:text-olive-700 hover:underline"
                                    >
                                      {d.title}
                                    </button>
                                    <p className="mt-0.5 truncate text-[11px] text-muted">{d.fileName} · {fmtFileSize(d.sizeKb)}</p>
                                  </div>
                                </div>
                              </td>
                              <td>
                                <span className="font-medium">{d.departmentId === 'INST' ? 'Institution' : d.departmentId}</span>
                                <p className="text-[11px] text-muted">{d.category}</p>
                              </td>
                              <td>
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="flex h-6 min-w-7 items-center justify-center rounded-lg bg-linen px-1.5 font-display text-[10.5px] font-extrabold text-olive-800">{d.criterionId}</span>
                                </span>
                                <p className="mt-1 max-w-[130px] truncate text-[11px] text-muted">{CRITERION_MAP[d.criterionId].shortName}</p>
                              </td>
                              <td>
                                <Tooltip text="Demonstration similarity score — not a calibrated probability.">
                                  <span className="inline-flex cursor-help flex-col gap-1">
                                    <span className="font-display text-[12px] font-extrabold text-charcoal tabular">{d.confidence}%</span>
                                    <ProgressBar value={d.confidence} height="h-1" tone={d.confidence >= 70 ? 'olive' : 'terra'} className="w-14" label={`Demonstration similarity ${d.confidence} percent`} />
                                  </span>
                                </Tooltip>
                              </td>
                              <td>
                                <DocStatusBadge status={d.status} small />
                                {d.flagged && d.flagged !== 'low_confidence' && (
                                  <p className="mt-1 text-[10px] font-semibold capitalize text-terracotta">{d.flagged}</p>
                                )}
                              </td>
                              <td className="font-display font-bold tabular">v{d.version}</td>
                              <td>
                                <span className="text-[12px]">{fmtDateTime(d.uploadedAt).split(',')[0]}</span>
                                <p className="text-[11px] text-muted">{d.uploadedBy}</p>
                              </td>
                              <td>
                                {d.reviewer ? <span className="text-[12px] font-medium">{d.reviewer}</span> : <span className="text-[11.5px] italic text-muted">Unassigned</span>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  {/* Mobile cards for table view */}
                  <div className="space-y-3 md:hidden">
                    {pageRows.map((d) => (
                      <EvidenceCard key={d.id} d={d} onOpen={() => selectDoc(d.id)} />
                    ))}
                  </div>
                </>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {pageRows.map((d) => (
                    <EvidenceCard key={d.id} d={d} onOpen={() => selectDoc(d.id)} detailed />
                  ))}
                </div>
              )}

              {/* Pagination */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                <p className="text-[11.5px] text-muted">
                  Showing <span className="font-semibold text-charcoal tabular">{filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)}</span> of <span className="font-semibold text-charcoal tabular">{filtered.length}</span> records
                </p>
                <div className="flex items-center gap-1">
                  <button type="button" className="icon-btn h-8 w-8 border border-stone/70 bg-ivory disabled:opacity-35" aria-label="Previous page" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                    <ChevronLeft size={15} />
                  </button>
                  {Array.from({ length: totalPages }).map((_, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setPage(i + 1)}
                      aria-label={`Page ${i + 1}`}
                      aria-current={safePage === i + 1 ? 'page' : undefined}
                      className={cn(
                        'h-8 min-w-8 rounded-[10px] px-2 font-display text-[12px] font-bold tabular transition-colors',
                        safePage === i + 1 ? 'bg-olive-600 text-ivory' : 'border border-stone/70 bg-ivory text-muted hover:bg-olive-50 hover:text-olive-900',
                      )}
                    >
                      {i + 1}
                    </button>
                  ))}
                  <button type="button" className="icon-btn h-8 w-8 border border-stone/70 bg-ivory disabled:opacity-35" aria-label="Next page" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                    <ChevronRight size={15} />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Right: split-view detail */}
        {selectedId && (
          <div className="min-w-0">
            {!selectedExists || !selectedAllowed ? (
              <div className="card">
                <EmptyState
                  icon={AlertTriangle}
                  tone="danger"
                  title={!selectedAllowed ? 'You do not have access to this record' : 'Evidence record not found'}
                  description={!selectedAllowed ? 'This record belongs to another department. Department Heads can open only their own department and shared institution-level evidence.' : 'The record may have been removed. Return to the library and choose another document.'}
                  action={<Btn variant="primary" icon={ArrowLeft} onClick={() => selectDoc(null)}>Back to evidence library</Btn>}
                />
              </div>
            ) : selected ? (
              <article className="card overflow-hidden animate-fade-up">
                {/* Header */}
                <div className="border-b border-stone/60 bg-cream/55 px-4 py-4 sm:px-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <button type="button" onClick={() => selectDoc(null)} className="icon-btn -ml-1 mt-0.5 xl:hidden" aria-label="Back to evidence list">
                        <ArrowLeft size={18} />
                      </button>
                      <FileTypeIcon type={selected.fileType} size="lg" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <DocStatusBadge status={selected.status} />
                          {selected.version > 1 && <Badge tone="neutral">Version {selected.version}</Badge>}
                          {selected.flagged && selected.flagged !== 'low_confidence' && <Badge tone="terra" dot>{selected.flagged}</Badge>}
                        </div>
                        <h2 className="mt-1.5 font-display text-[18px] font-extrabold leading-snug tracking-[-0.025em] text-charcoal sm:text-[20px]">{selected.title}</h2>
                        <p className="mt-1 break-all text-[11.5px] text-muted">{selected.fileName} · {fileTypeLabel(selected.fileType)} · {fmtFileSize(selected.sizeKb)} · {selected.pages} pages</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selected.status !== 'archived' ? (
                        <Tooltip text="Archive this record. It stays traceable and is not counted in current readiness.">
                          <Btn variant="secondary" size="sm" icon={Archive} onClick={() => setArchiveTarget(selected)}>Archive</Btn>
                        </Tooltip>
                      ) : (
                        <Btn variant="secondary" size="sm" icon={RotateCcw} onClick={() => { restoreDoc(selected.id); toast('Record restored to the review queue.'); }}>Restore</Btn>
                      )}
                      <Btn variant="ghost" size="sm" icon={Download} onClick={() => downloadCopy(selected)}>Record copy</Btn>
                      {(user.role === 'coordinator' || user.role === 'admin') && (
                        <button type="button" className="icon-btn h-8 w-8 text-burgundy hover:bg-burgundy/[0.07] hover:text-wine" aria-label="Remove evidence record" title="Remove record" onClick={() => setRemoveTarget(selected)}>
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                  {user.role === 'coordinator' && selected.status !== 'archived' && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-stone/50 pt-3">
                      <Btn variant={selected.status === 'review' ? 'primary' : 'secondary'} size="sm" icon={ScanSearch} onClick={() => navigate(`/classification?doc=${selected.id}`)}>
                        {selected.status === 'review' ? 'Open in Classification Review' : 'Open classification workspace'}
                      </Btn>
                      {selected.status === 'verified' && <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-forest"><CheckCircle2 size={14} aria-hidden="true" /> Verified by {selected.reviewer}</span>}
                      {selected.supportsGapId && <Badge tone="gold">Linked replacement for {selected.supportsGapId}</Badge>}
                    </div>
                  )}
                  {selected.status === 'review' && user.role === 'hod' && (
                    <p className="mt-3 flex items-center gap-2 border-t border-stone/50 pt-3 text-[11.5px] text-muted">
                      <Clock size={14} className="text-gold-dark" aria-hidden="true" /> Awaiting coordinator classification review. It does not count as verified yet.
                    </p>
                  )}
                </div>

                <div className="grid gap-0 lg:grid-cols-[minmax(0,1.04fr)_minmax(0,0.96fr)]">
                  {/* Preview */}
                  <div className="min-w-0 border-b border-stone/60 p-4 sm:p-5 lg:border-b-0 lg:border-r">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div>
                        <p className="eyebrow">Document preview</p>
                        <p className="mt-0.5 text-[11px] text-muted">Simulated text extraction for prototype</p>
                      </div>
                      <Badge tone="neutral">Page 1 of {selected.pages}</Badge>
                    </div>
                    <div className="paper-grain relative overflow-hidden rounded-[16px] border border-stone/70 bg-ivory shadow-[0_16px_36px_-26px_rgba(48,56,44,0.45)]">
                      <div className="flex items-center justify-between border-b border-stone/60 bg-linen/50 px-4 py-2.5">
                        <span className="font-display text-[9px] font-bold uppercase tracking-[0.16em] text-muted">Demo Polytechnic · Evidence record</span>
                        <span className="flex gap-1" aria-hidden="true"><span className="h-1.5 w-1.5 rounded-full bg-gold" /><span className="h-1.5 w-1.5 rounded-full bg-olive-400" /><span className="h-1.5 w-1.5 rounded-full bg-stone" /></span>
                      </div>
                      <div className="relative max-h-[430px] overflow-y-auto px-4 py-4 sm:px-5">
                        <pre className="whitespace-pre-wrap break-words font-sans text-[11.8px] leading-[1.75] text-charcoal/90">{selected.excerpt}</pre>
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-ivory to-transparent" aria-hidden="true" />
                      </div>
                    </div>
                    <p className="mt-2.5 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
                      <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
                      Preview text is synthetic and deterministic. The prototype does not read or render the original binary file.
                    </p>

                    {/* Document facts */}
                    <dl className="mt-4 rounded-[14px] border border-stone/60 bg-cream/50 px-3.5 py-1">
                      <InfoRow label="Department">{selected.departmentId === 'INST' ? 'Institution-wide (shared)' : state.departments.find((d) => d.id === selected.departmentId)?.name}</InfoRow>
                      <InfoRow label="Academic year / semester">{selected.academicYear.replace('-', '–')} · {selected.semester}</InfoRow>
                      <InfoRow label="Evidence date">{fmtDateTime(selected.evidenceDate).split(',')[0]}</InfoRow>
                      <InfoRow label="Uploaded">{fmtDateTime(selected.uploadedAt)} by {selected.uploadedBy}</InfoRow>
                      <InfoRow label="File type / size">{fileTypeLabel(selected.fileType)} · {fmtFileSize(selected.sizeKb)}</InfoRow>
                      <InfoRow label="Source">{selected.uploadSource === 'camera' ? 'Mobile camera capture' : 'Web upload'} · v{selected.version}</InfoRow>
                    </dl>
                  </div>

                  {/* Classification & metadata */}
                  <div className="min-w-0 p-4 sm:p-5">
                    {/* Classification */}
                    <div className="rounded-[16px] border border-olive-100 bg-olive-50/60 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="eyebrow text-olive-700">Classification result</p>
                          <p className="mt-1.5 flex flex-wrap items-center gap-2">
                            <span className="flex h-8 w-9 items-center justify-center rounded-[10px] bg-olive-600 font-display text-[12px] font-extrabold text-ivory">{selected.criterionId}</span>
                            <span className="font-display text-[14px] font-extrabold tracking-[-0.015em] text-charcoal">{CRITERION_MAP[selected.criterionId].shortName}</span>
                          </p>
                          <p className="mt-1.5 text-[12px] leading-snug text-charcoal/80">{selected.subItem}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-display text-[22px] font-extrabold leading-none text-olive-800 tabular">{selected.confidence}%</p>
                          <p className="mt-1 text-[9.5px] font-bold uppercase tracking-[0.1em] text-muted">similarity</p>
                        </div>
                      </div>
                      <div className="mt-3">
                        <ProgressBar value={selected.confidence} tone={selected.confidence >= 70 ? 'olive' : 'terra'} label={`Demonstration similarity ${selected.confidence} percent`} />
                        <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted">
                          <span>{selected.confidence >= state.settings.lowConfidenceThreshold ? `Above ${state.settings.lowConfidenceThreshold}% review threshold` : `Below ${state.settings.lowConfidenceThreshold}% threshold — manual classification required`}</span>
                          <span>Demonstration score</span>
                        </div>
                      </div>
                      <p className="mt-3 border-t border-olive-100 pt-3 text-[11.5px] leading-relaxed text-charcoal/75">
                        {selected.confidence >= state.settings.lowConfidenceThreshold
                          ? `Assigned to ${selected.criterionId} because the extracted title, headings and tables matched the illustrative checklist for “${selected.subItem}”. A human reviewer must confirm or correct this suggestion.`
                          : 'The extracted content did not strongly match an approved checklist item. Keep this record in manual review and choose a criterion after inspecting the source.'}
                      </p>
                      {selected.reviewer && (
                        <p className="mt-2 text-[11px] font-semibold text-forest">Reviewed by {selected.reviewer} · {selected.status === 'rejected' ? 'Rejected' : 'Verified evidence'}</p>
                      )}
                    </div>

                    {/* Metadata */}
                    <div className="mt-4 rounded-[16px] border border-stone/65 bg-ivory">
                      <div className="flex items-center justify-between gap-2 border-b border-stone/55 px-4 py-3">
                        <div>
                          <p className="eyebrow">Record metadata</p>
                          <p className="mt-0.5 text-[11px] text-muted">Edits are logged in the audit trail.</p>
                        </div>
                        {!editOpen ? (
                          <Btn variant="secondary" size="sm" icon={Pencil} onClick={() => setEditOpen(true)} disabled={selected.status === 'processing'}>Edit</Btn>
                        ) : (
                          <Btn variant="ghost" size="sm" icon={X} onClick={() => { setEditOpen(false); setErrors({}); }}>Cancel</Btn>
                        )}
                      </div>
                      {!editOpen ? (
                        <dl className="px-4 py-1.5">
                          <InfoRow label="Document title">{selected.title}</InfoRow>
                          <InfoRow label="Category">{selected.category}</InfoRow>
                          <InfoRow label="Evidence date">{fmtDateTime(selected.evidenceDate).split(',')[0]}</InfoRow>
                          <InfoRow label="Semester">{selected.semester}</InfoRow>
                          <InfoRow label="Version">v{selected.version}</InfoRow>
                          <InfoRow label="Description"><span className="block max-w-[300px] text-left sm:text-right">{selected.description}</span></InfoRow>
                        </dl>
                      ) : (
                        <div className="space-y-3 p-4">
                          <Field label="Document title" htmlFor="ev-title" required error={errors.title}>
                            <TextInput id="ev-title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} aria-invalid={Boolean(errors.title)} className="h-10" />
                          </Field>
                          <div className="grid grid-cols-2 gap-3">
                            <Field label="Category" htmlFor="ev-category" required error={errors.category}>
                              <TextInput id="ev-category" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} aria-invalid={Boolean(errors.category)} className="h-10" />
                            </Field>
                            <Field label="Semester" htmlFor="ev-semester">
                              <TextInput id="ev-semester" value={draft.semester} onChange={(e) => setDraft({ ...draft, semester: e.target.value })} className="h-10" />
                            </Field>
                            <Field label="Evidence date" htmlFor="ev-date" required error={errors.evidenceDate}>
                              <TextInput id="ev-date" type="date" value={draft.evidenceDate} onChange={(e) => setDraft({ ...draft, evidenceDate: e.target.value })} aria-invalid={Boolean(errors.evidenceDate)} className="h-10" />
                            </Field>
                            <Field label="Version" htmlFor="ev-version" required error={errors.version}>
                              <TextInput id="ev-version" type="number" min={1} value={draft.version} onChange={(e) => setDraft({ ...draft, version: Number(e.target.value) })} aria-invalid={Boolean(errors.version)} className="h-10" />
                            </Field>
                          </div>
                          <Field label="Description" htmlFor="ev-desc">
                            <TextArea id="ev-desc" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className="min-h-[76px] text-[12.5px]" />
                          </Field>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <Btn variant="ghost" size="sm" onClick={() => { setEditOpen(false); setErrors({}); }}>Discard</Btn>
                            <Btn variant="primary" size="sm" onClick={saveMetadata}>Save changes</Btn>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Version history */}
                    <div className="mt-4 rounded-[16px] border border-stone/65 bg-cream/40 p-4">
                      <p className="eyebrow flex items-center gap-1.5"><History size={12} aria-hidden="true" /> Version history</p>
                      <ul className="mt-2.5 space-y-2">
                        {state.docs
                          .filter((d) => d.departmentId === selected.departmentId && d.criterionId === selected.criterionId && d.category === selected.category)
                          .sort((a, b) => b.version - a.version)
                          .slice(0, 4)
                          .map((v) => (
                            <li key={v.id}>
                              <button type="button" onClick={() => selectDoc(v.id)} className={cn('flex w-full items-start justify-between gap-2 rounded-[11px] border px-3 py-2 text-left transition-colors', v.id === selected.id ? 'border-olive-200 bg-olive-50/70' : 'border-transparent hover:border-stone hover:bg-ivory')}>
                                <span className="min-w-0">
                                  <span className="block truncate text-[12px] font-semibold text-charcoal">v{v.version} · {v.title}</span>
                                  <span className="block text-[10.5px] text-muted">{fmtDateTime(v.uploadedAt).split(',')[0]} · {v.uploadedBy}</span>
                                </span>
                                <DocStatusBadge status={v.status} small />
                              </button>
                            </li>
                          ))}
                        {state.docs.filter((d) => d.departmentId === selected.departmentId && d.criterionId === selected.criterionId && d.category === selected.category).length === 1 && (
                          <li className="rounded-[11px] border border-dashed border-stone px-3 py-2.5 text-[11.5px] text-muted">Only version {selected.version} is on file. Earlier versions would remain listed here if replaced.</li>
                        )}
                      </ul>
                    </div>

                    {/* Review / audit events */}
                    <div className="mt-4 rounded-[16px] border border-stone/65 bg-cream/40 p-4">
                      <p className="eyebrow flex items-center gap-1.5"><History size={12} aria-hidden="true" /> Review & audit history</p>
                      <ul className="mt-3 space-y-3">
                        {state.audit
                          .filter((a) => a.recordLabel === selected.fileName || a.details.includes(selected.fileName) || a.details.includes(selected.id))
                          .slice(0, 4)
                          .map((a) => (
                            <li key={a.id} className="flex gap-3">
                              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-olive-400 ring-4 ring-olive-100/70" aria-hidden="true" />
                              <div className="min-w-0">
                                <p className="text-[12px] font-semibold leading-snug text-charcoal">{a.action}</p>
                                <p className="text-[10.5px] text-muted">{a.userName} · {fmtDateTime(a.at)}</p>
                                <p className="mt-0.5 text-[11px] leading-snug text-muted">{a.details}</p>
                              </div>
                            </li>
                          ))}
                        {state.audit.filter((a) => a.recordLabel === selected.fileName || a.details.includes(selected.fileName) || a.details.includes(selected.id)).length === 0 && (
                          <li className="text-[11.5px] text-muted">No review events recorded for this record yet.</li>
                        )}
                      </ul>
                    </div>
                  </div>
                </div>
              </article>
            ) : null}
          </div>
        )}
      </div>

      {/* Confirmation dialogs */}
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={() => {
          if (archiveTarget) {
            archiveDoc(archiveTarget.id);
            toast('Evidence record archived. History and version links are preserved.', 'info');
          }
        }}
        title="Archive this evidence record?"
        description={archiveTarget ? `“${archiveTarget.title}” will move to the archive. It will not count toward current readiness, but the audit trail and version history stay intact.` : ''}
        confirmLabel="Archive record"
      >
        <Callout tone="info">Archiving is reversible. A coordinator can restore the record to the review queue later.</Callout>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget) {
            removeDoc(removeTarget.id);
            toast('Evidence record removed. The audit trail keeps a record of the removal.', 'info');
            if (selectedId === removeTarget.id) selectDoc(null);
          }
        }}
        title="Remove this evidence record?"
        description={removeTarget ? `This removes “${removeTarget.title}” from the active library. The audit trail keeps the removal event, but linked gaps may lose replacement evidence.` : ''}
        confirmLabel="Remove record"
        tone="danger"
      >
        <Callout tone="danger" title="This action cannot be undone in the prototype">Use Archive when you need to keep the record available for traceability. Removal is intended only for mistaken uploads.</Callout>
      </ConfirmDialog>
    </div>
  );
}

function EvidenceCard({ d, onOpen, detailed = false }: { d: EvidenceDoc; onOpen: () => void; detailed?: boolean }) {
  return (
    <button type="button" onClick={onOpen} className="card group w-full p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-olive-200 hover:shadow-[var(--shadow-float)]">
      <div className="flex items-start gap-3">
        <FileTypeIcon type={d.fileType} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="line-clamp-2 font-display text-[13.5px] font-bold leading-snug tracking-[-0.01em] text-charcoal group-hover:text-olive-800">{d.title}</p>
            <DocStatusBadge status={d.status} small />
          </div>
          <p className="mt-1 truncate text-[11px] text-muted">{d.fileName} · {fmtFileSize(d.sizeKb)}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Badge tone="olive">{d.criterionId} · {CRITERION_MAP[d.criterionId].shortName}</Badge>
        <Badge tone="neutral">{d.departmentId === 'INST' ? 'Institution' : d.departmentId}</Badge>
        <Badge tone="neutral">v{d.version}</Badge>
        {d.flagged && d.flagged !== 'low_confidence' && <Badge tone="terra" dot>{d.flagged}</Badge>}
        {d.flagged === 'low_confidence' && <Badge tone="terra" dot>low similarity</Badge>}
      </div>
      {detailed && <p className="mt-2.5 line-clamp-2 text-[11.5px] leading-relaxed text-muted">{d.description}</p>}
      <div className="mt-3 flex items-center justify-between gap-3 border-t border-stone/55 pt-2.5">
        <span className="text-[10.5px] text-muted">Uploaded {fmtDateTime(d.uploadedAt).split(',')[0]}</span>
        <span className="flex items-center gap-2">
          <span className="font-display text-[11px] font-bold text-olive-800 tabular">{d.confidence}% similarity</span>
          <span className="h-1.5 w-10 overflow-hidden rounded-full bg-linen"><span className={cn('block h-full rounded-full', d.confidence >= 70 ? 'bg-olive-500' : 'bg-terracotta')} style={{ width: `${d.confidence}%` }} /></span>
        </span>
      </div>
    </button>
  );
}
