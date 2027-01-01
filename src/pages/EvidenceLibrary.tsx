import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Download,
  FileText,
  Filter,
  History,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Badge, Btn, Callout, ConfirmDialog, DocStatusBadge, EmptyState, FileTypeIcon, Modal, PageHead } from '../components/ui';
import { api, downloadFile, errorMessage, uploadForm } from '../lib/api';
import { useStore } from '../lib/store';
import { cn, fmtDateTime, fmtRelative } from '../lib/utils';
import type { CriterionId, EvidenceDoc, EvidenceStatus, QualityIssue } from '../types';

interface SearchResponse {
  items: (EvidenceDoc & { contentSnippet?: string })[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  activeFilters: { key: string; label: string; value: string }[];
  suggestions?: { categories: string[]; criteria: string[] };
}

interface ReliabilityProfile {
  documentId: string; composite: null; compositeNote: string; recommendations: string[]; disclaimer: string;
  components: {
    readability: { status: string; qualityIssues: { severity: string; message: string }[]; wordCount: number; characterCount: number; pages: number; extractionNote: string; note: string };
    extractionQuality: { status: string; method: string; hasStoredFile: boolean; fileType: string; ocrConfidence: number | null; ocrConfidenceNote: string };
    requiredInformationCompleteness: { percent: number; missingFields: string[] };
    criterionRelevance: { suggestedCriterion: string; confidence: number; confidenceKind: string; classificationMethod: string | null; note: string };
    academicYearValidity: { academicYear: string; selectedCycle: string; valid: boolean | null; note: string | null };
    expiry: { status: string; date?: string; daysRemaining?: number | null; note?: string };
    duplicateOrVersionConflict: { sha256: string | null; sameHashRecords: number; version: number; flagged: string | null; note: string };
    humanVerification: { status: string; reviewer: string | null; verifiedAt: string | null; note: string };
  };
}

interface VersionRow {
  id: string;
  version: number;
  fileName: string;
  sizeKb: number;
  sha256: string;
  note: string;
  replacedAt: string;
  replacedBy: string;
  hasFile: boolean;
}

const STATUSES: { value: string; label: string }[] = [
  { value: '', label: 'All verification statuses' },
  { value: 'verified', label: 'Verified' },
  { value: 'review', label: 'Needs review' },
  { value: 'processing', label: 'Processing' },
  { value: 'failed', label: 'Failed' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'archived', label: 'Archived' },
];

const QUALITY: { value: string; label: string }[] = [
  { value: '', label: 'All quality statuses' },
  { value: 'passed', label: 'Passed' },
  { value: 'needs_attention', label: 'Needs attention' },
  { value: 'failed', label: 'Failed' },
  { value: 'pending', label: 'Pending' },
];

function qualityTone(q?: string) {
  if (q === 'passed') return 'sage' as const;
  if (q === 'needs_attention') return 'gold' as const;
  if (q === 'failed') return 'danger' as const;
  return 'neutral' as const;
}

export default function EvidenceLibrary() {
  const { state, currentUser, refresh, toast, updateDocMetadata, archiveDoc, restoreDoc, removeDoc } = useStore();
  const user = currentUser!;
  const canManageDocs = user.role === 'coordinator' || user.role === 'hod';
  const [searchParams, setSearchParams] = useSearchParams();

  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [departmentId, setDepartmentId] = useState(user.role === 'hod' || user.role === 'faculty' ? (user.departmentId ?? '') : '');
  const [academicYear, setAcademicYear] = useState('');
  const [category, setCategory] = useState('');
  const [criterionId, setCriterionId] = useState('');
  const [verificationStatus, setVerificationStatus] = useState('');
  const [qualityStatus, setQualityStatus] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [showFilters, setShowFilters] = useState(false);

  const [data, setData] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [openId, setOpenId] = useState<string | null>(searchParams.get('doc'));
  const [detail, setDetail] = useState<(EvidenceDoc & { extractedText?: string; extractedTextLength?: number }) | null>(null);
  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [reliability, setReliability] = useState<ReliabilityProfile | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editCriterion, setEditCriterion] = useState('C1');
  const [editSubItem, setEditSubItem] = useState('');
  const [editSemester, setEditSemester] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editYear, setEditYear] = useState('');
  const [editNote, setEditNote] = useState('');
  const [replaceFile, setReplaceFile] = useState<File | null>(null);
  const [replaceNote, setReplaceNote] = useState('');
  const [actionBusy, setActionBusy] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const replaceInput = useRef<HTMLInputElement | null>(null);

  const departmentOptions = useMemo(
    () => (user.role === 'hod' || user.role === 'faculty' ? state.departments.filter((d) => d.id === user.departmentId) : state.departments),
    [state.departments, user.role, user.departmentId],
  );

  useEffect(() => {
    const t = window.setTimeout(() => { setDebouncedQ(q.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(t);
  }, [q]);

  const queryString = useMemo(() => {
    const p = new URLSearchParams();
    if (debouncedQ) p.set('q', debouncedQ);
    if (departmentId) p.set('departmentId', departmentId);
    if (academicYear) p.set('academicYear', academicYear);
    if (category) p.set('category', category);
    if (criterionId) p.set('criterionId', criterionId);
    if (verificationStatus) p.set('verificationStatus', verificationStatus);
    if (qualityStatus) p.set('qualityStatus', qualityStatus);
    if (sort) p.set('sort', sort);
    p.set('page', String(page));
    p.set('pageSize', String(pageSize));
    return p.toString();
  }, [debouncedQ, departmentId, academicYear, category, criterionId, verificationStatus, qualityStatus, sort, page, pageSize]);

  const loadList = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await api<SearchResponse>(`/api/evidence/search?${queryString}`);
      setData(res);
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  // Refresh list when background processing updates state docs
  const processingCount = state.docs.filter((d) => d.status === 'processing').length;
  useEffect(() => {
    if (!processingCount) return;
    const t = window.setInterval(() => void loadList(), 4000);
    return () => window.clearInterval(t);
  }, [processingCount, loadList]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailBusy(true);
    setDetailError('');
    try {
      const d = await api<EvidenceDoc & { extractedText?: string; extractedTextLength?: number }>(`/api/evidence/${id}`);
      setDetail(d);
      setEditTitle(d.title);
      setEditDesc(d.description ?? '');
      setEditCategory(d.category ?? '');
      setEditCriterion(d.criterionId ?? 'C1');
      setEditSubItem(d.subItem ?? '');
      setEditSemester(d.semester ?? '');
      setEditDate(d.evidenceDate ?? '');
      setEditYear(d.academicYear ?? '2025-26');
      setEditNote('');
      const v = await api<{ items: VersionRow[] }>(`/api/evidence/${id}/versions`);
      setVersions(v.items ?? []);
      const rel = await api<ReliabilityProfile>(`/api/evidence/${id}/reliability`).catch(() => null);
      setReliability(rel);
    } catch (err) {
      setDetailError(errorMessage(err));
      setDetail(null);
    } finally {
      setDetailBusy(false);
    }
  }, []);

  useEffect(() => {
    if (openId) void loadDetail(openId);
    else {
      setDetail(null);
      setVersions([]);
      setReliability(null);
    }
  }, [openId, loadDetail]);

  function openDoc(id: string | null) {
    setOpenId(id);
    const next = new URLSearchParams(searchParams);
    if (id) next.set('doc', id);
    else next.delete('doc');
    setSearchParams(next, { replace: true });
  }

  function clearFilters() {
    setQ('');
    setDebouncedQ('');
    if (user.role !== 'hod' && user.role !== 'faculty') setDepartmentId('');
    setAcademicYear('');
    setCategory('');
    setCriterionId('');
    setVerificationStatus('');
    setQualityStatus('');
    setSort('newest');
    setPage(1);
  }

  const activeFilterCount = [departmentId, academicYear, category, criterionId, verificationStatus, qualityStatus].filter(Boolean).length + (debouncedQ ? 1 : 0);

  function download(id: string, name: string) {
    downloadFile(`/api/evidence/${id}/file`, name)
      .then((n) => toast(`Downloaded ${n}.`))
      .catch((err) => toast(errorMessage(err), 'error'));
  }

  async function saveMeta() {
    if (!detail) return;
    setActionBusy('meta');
    updateDocMetadata(
      detail.id,
      {
        title: editTitle,
        description: editDesc,
        category: editCategory,
        criterionId: editCriterion as CriterionId,
        subItem: editSubItem,
        semester: editSemester,
        evidenceDate: editDate,
        academicYear: editYear,
      },
      editNote || 'Metadata corrected from evidence library',
    );
    setActionBusy('');
    setEditNote('');
    await refresh();
    await loadDetail(detail.id);
    await loadList();
  }

  async function doReplace() {
    if (!detail || !replaceFile) return;
    setActionBusy('replace');
    const form = new FormData();
    form.append('file', replaceFile, replaceFile.name);
    form.append('note', replaceNote || 'Replacement uploaded from evidence library');
    try {
      await uploadForm(`/api/evidence/${detail.id}/replace`, form);
      toast('Replacement uploaded as a new version. Processing queued.');
      setReplaceFile(null);
      setReplaceNote('');
      if (replaceInput.current) replaceInput.current.value = '';
      await refresh();
      await loadDetail(detail.id);
      await loadList();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setActionBusy('');
    }
  }

  async function doReprocess() {
    if (!detail) return;
    setActionBusy('reprocess');
    try {
      await api(`/api/evidence/${detail.id}/quality/reprocess`, { method: 'POST' });
      toast('Extraction and quality checks re-queued.');
      await refresh();
      await loadDetail(detail.id);
      await loadList();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setActionBusy('');
    }
  }

  async function doArchive() {
    if (!detail) return;
    setActionBusy('archive');
    archiveDoc(detail.id);
    setActionBusy('');
    await refresh();
    await loadDetail(detail.id);
    await loadList();
  }

  async function doRestore() {
    if (!detail) return;
    setActionBusy('restore');
    restoreDoc(detail.id);
    setActionBusy('');
    await refresh();
    await loadDetail(detail.id);
    await loadList();
  }

  function doRemove() {
    if (!detail) return;
    const id = detail.id;
    setConfirmDelete(false);
    removeDoc(id);
    openDoc(null);
    void refresh().then(() => loadList());
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Evidence management"
        title="Evidence library"
        description="Search stored evidence by title, file name, description or extracted document content, with server-side filters, quality checks, version history and protected file access."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="olive" className="bg-ivory/80">Server search · paginated</Badge>
            {canManageDocs && <a href="/upload" className="btn btn-primary btn-sm">Upload evidence</a>}
          </div>
        }
      />

      <section className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search titles, file names, descriptions, extracted text, uploader…"
              aria-label="Search evidence"
              className="input h-10 pl-9"
            />
          </div>
          <Btn variant={showFilters || activeFilterCount ? 'secondary' : 'ghost'} size="sm" icon={Filter} onClick={() => setShowFilters((v) => !v)}>
            Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}
          </Btn>
          <select aria-label="Sort evidence" className="input h-10 w-auto text-[12px]" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Title A–Z</option>
            <option value="name_desc">Title Z–A</option>
            <option value="quality">Quality status</option>
            <option value="status">Verification status</option>
          </select>
          <select aria-label="Results per page" className="input h-10 w-auto text-[12px]" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}>
            {[12, 24, 48].map((n) => <option key={n} value={n}>{n} per page</option>)}
          </select>
          {activeFilterCount > 0 && <Btn variant="ghost" size="sm" icon={X} onClick={clearFilters}>Clear</Btn>}
        </div>

        {showFilters && (
          <div className="mt-3 grid gap-2.5 border-t border-stone/60 pt-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <label className="block">
              <span className="field-label">Department</span>
              <select className="input h-9 text-[12px]" value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setPage(1); }} disabled={user.role === 'hod' || user.role === 'faculty'}>
                {user.role !== 'hod' && user.role !== 'faculty' && <option value="">All departments</option>}
                {departmentOptions.map((d) => <option key={d.id} value={d.id}>{d.shortName}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="field-label">Academic year</span>
              <select className="input h-9 text-[12px]" value={academicYear} onChange={(e) => { setAcademicYear(e.target.value); setPage(1); }}>
                <option value="">All years</option>
                {['2025-26', '2024-25', '2023-24'].map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="field-label">Criterion</span>
              <select className="input h-9 text-[12px]" value={criterionId} onChange={(e) => { setCriterionId(e.target.value); setPage(1); }}>
                <option value="">All criteria</option>
                {(data?.suggestions?.criteria?.length ? data.suggestions.criteria : state.criteria.map((c) => c.id)).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="field-label">Category</span>
              <select className="input h-9 text-[12px]" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
                <option value="">All categories</option>
                {(data?.suggestions?.categories?.length ? data.suggestions.categories : ['Course file', 'Exam record', 'Question bank', 'Lab manual', 'Faculty record', 'Placement', 'Other']).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="field-label">Verification</span>
              <select className="input h-9 text-[12px]" value={verificationStatus} onChange={(e) => { setVerificationStatus(e.target.value); setPage(1); }}>
                {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="field-label">Quality</span>
              <select className="input h-9 text-[12px]" value={qualityStatus} onChange={(e) => { setQualityStatus(e.target.value); setPage(1); }}>
                {QUALITY.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
          </div>
        )}
      </section>

      <Callout tone="info" title="Search covers extracted content">
        The query runs on the server against titles, file names, descriptions, uploader, category and extracted document text. Seed records have no stored file; real uploads can be downloaded here through an authenticated request.
      </Callout>

      {loadError && (
        <div role="alert" className="flex items-start gap-2 rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" /><span>{loadError}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted">
        <span>{data ? `${data.total} record${data.total === 1 ? '' : 's'} found · page ${data.page} of ${data.pages}` : loading ? 'Searching…' : ''}</span>
        <button type="button" className="link inline-flex items-center gap-1" onClick={() => void loadList()}><RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh results</button>
      </div>

      {loading && !data ? (
        <div className="card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-28 animate-pulse rounded-panel bg-stone/40" />)}
        </div>
      ) : data && data.items.length === 0 ? (
        <div className="card p-6">
          <EmptyState icon={Search} title="No evidence matches these filters" description="Try a different keyword, clear some filters, or upload new evidence." />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data?.items.map((doc) => (
            <button
              key={doc.id}
              type="button"
              onClick={() => openDoc(doc.id)}
              className="card flex flex-col p-4 text-left transition-shadow hover:shadow-[var(--shadow-float)]"
            >
              <div className="flex items-start gap-2.5">
                <FileTypeIcon type={doc.fileType} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 font-display text-[12.5px] font-extrabold leading-snug text-charcoal">{doc.title}</p>
                  <p className="mt-0.5 truncate text-[10.5px] text-muted">{doc.fileName} · v{doc.version} · {doc.sizeKb} KB</p>
                </div>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className="chip chip-olive">{doc.criterionId}{doc.subItem ? ` · ${doc.subItem}` : ''}</span>
                <DocStatusBadge status={doc.status as EvidenceStatus} small />
                {doc.qualityStatus && doc.qualityStatus !== 'pending' && (
                  <Badge tone={qualityTone(doc.qualityStatus)}>{doc.qualityStatus === 'needs_attention' ? 'Quality: attention' : `Quality: ${doc.qualityStatus}`}</Badge>
                )}
              </div>
              {doc.contentSnippet && <p className="mt-2 line-clamp-2 text-[11px] leading-snug text-muted">…{doc.contentSnippet}…</p>}
              <p className="mt-auto pt-2.5 text-[10.5px] text-muted">{doc.departmentId} · {doc.uploadedBy} · {fmtRelative(doc.uploadedAt)}</p>
            </button>
          ))}
        </div>
      )}

      {data && data.pages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Btn variant="secondary" size="sm" disabled={data.page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</Btn>
          <span className="text-[12px] text-muted">Page {data.page} of {data.pages}</span>
          <Btn variant="secondary" size="sm" disabled={data.page >= data.pages} onClick={() => setPage((p) => Math.min(data.pages, p + 1))}>Next</Btn>
        </div>
      )}

      <Modal open={Boolean(openId)} onClose={() => openDoc(null)} title={detail?.title ?? 'Evidence details'} size="lg">
        {detailBusy && !detail ? (
          <div className="space-y-2 p-2">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-9 animate-pulse rounded-control bg-stone/40" />)}</div>
        ) : detailError ? (
          <div role="alert" className="rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">{detailError}</div>
        ) : detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start gap-3">
              <FileTypeIcon type={detail.fileType} size="lg" />
              <div className="min-w-0 flex-1">
                <p className="text-[11.5px] text-muted">{detail.fileName} · v{detail.version} · {detail.sizeKb} KB · uploaded {fmtDateTime(detail.uploadedAt)} by {detail.uploadedBy}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <DocStatusBadge status={detail.status} small />
                  {detail.qualityStatus && <Badge tone={qualityTone(detail.qualityStatus)}>Quality: {detail.qualityStatus}</Badge>}
                  <Badge tone="neutral">{detail.departmentId}</Badge>
                  <Badge tone="neutral">{detail.academicYear}</Badge>
                  {detail.hasFile ? <Badge tone="sage">Stored file</Badge> : <Badge tone="neutral">Seed record · no stored file</Badge>}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {detail.hasFile && <Btn variant="secondary" size="sm" icon={Download} onClick={() => download(detail.id, detail.fileName)}>Download file</Btn>}
              {canManageDocs && detail.hasFile && !detail.isDemoSeed && (
                <Btn variant="secondary" size="sm" icon={RotateCcw} onClick={() => void doReprocess()} disabled={actionBusy === 'reprocess'}>Reprocess quality</Btn>
              )}
              {canManageDocs && (detail.status === 'archived' ? (
                <Btn variant="secondary" size="sm" icon={ArchiveRestore} onClick={() => void doRestore()} disabled={actionBusy === 'restore'}>Restore to review queue</Btn>
              ) : (
                <Btn variant="secondary" size="sm" icon={Archive} onClick={() => void doArchive()} disabled={actionBusy === 'archive' || detail.status === 'processing'}>Archive</Btn>
              ))}
              {user.role === 'coordinator' && <Btn variant="danger" size="sm" icon={Trash2} onClick={() => setConfirmDelete(true)}>Remove</Btn>}
            </div>

            {detail.processingError && (
              <div className="rounded-control border border-gold/40 bg-gold-light/40 px-3 py-2 text-[11.5px] leading-relaxed text-[#6d5324]">{detail.processingError}</div>
            )}

            {detail.qualityIssues && detail.qualityIssues.length > 0 && (
              <div>
                <h3 className="font-display text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Quality findings ({detail.qualityIssues.length})</h3>
                <ul className="mt-1.5 space-y-1.5">
                  {detail.qualityIssues.map((iss: QualityIssue, i: number) => (
                    <li key={i} className={cn('rounded-control border px-3 py-2 text-[11px] leading-snug', iss.severity === 'critical' || iss.severity === 'high' ? 'border-burgundy/20 bg-burgundy/[0.04] text-wine' : 'border-gold/40 bg-gold-light/30 text-[#6d5324]')}>
                      <span className="font-bold uppercase">{iss.severity}</span> · {iss.message}
                      <span className="mt-0.5 block opacity-80">Recommendation: {iss.recommendation}</span>
                      {(iss as { category?: string }).category && <span className="mt-0.5 block text-[10px] opacity-70">Category: {(iss as { category?: string }).category}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {detail.status === 'review' && (
              <div className="rounded-control border border-stone/70 bg-cream/40 px-3 py-2.5 text-[11.5px] leading-relaxed text-muted">
                <strong className="text-charcoal">Suggested classification:</strong> {detail.criterionId}{detail.subItem ? ` · ${detail.subItem}` : ''} with {detail.confidenceKind === 'model_probability_uncalibrated' ? 'an uncalibrated model probability' : 'a keyword match score'} of {detail.confidence}% ({String((detail.classification as Record<string, unknown> | undefined)?.method ?? detail.confidenceKind ?? 'keyword baseline')}). Human review is required. Review it in <a href="/classification" className="link">Classification review</a>.
              </div>
            )}

            {reliability && (
              <details className="rounded-control border border-olive-100 bg-olive-50/35 px-3 py-2.5" open>
                <summary className="cursor-pointer font-display text-[12px] font-bold text-charcoal">Evidence reliability profile</summary>
                <p className="mt-1.5 text-[10.5px] leading-snug text-muted">{reliability.compositeNote}</p>
                <dl className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
                  <div className="rounded-control bg-ivory/80 px-2.5 py-2 text-[11px]"><dt className="font-semibold text-charcoal">Readability</dt><dd className="text-muted">{reliability.components.readability.status} · {reliability.components.readability.wordCount} words · {reliability.components.readability.characterCount} chars · {reliability.components.readability.pages} page(s)</dd></div>
                  <div className="rounded-control bg-ivory/80 px-2.5 py-2 text-[11px]"><dt className="font-semibold text-charcoal">Extraction quality</dt><dd className="text-muted">{reliability.components.extractionQuality.status} · {reliability.components.extractionQuality.method} · OCR confidence: {reliability.components.extractionQuality.ocrConfidence === null ? 'not reported' : `${reliability.components.extractionQuality.ocrConfidence}%`}</dd></div>
                  <div className="rounded-control bg-ivory/80 px-2.5 py-2 text-[11px]"><dt className="font-semibold text-charcoal">Required metadata</dt><dd className="text-muted">{reliability.components.requiredInformationCompleteness.percent}% complete{reliability.components.requiredInformationCompleteness.missingFields.length ? ` · missing: ${reliability.components.requiredInformationCompleteness.missingFields.join(', ')}` : ''}</dd></div>
                  <div className="rounded-control bg-ivory/80 px-2.5 py-2 text-[11px]"><dt className="font-semibold text-charcoal">Criterion relevance</dt><dd className="text-muted">{reliability.components.criterionRelevance.suggestedCriterion} · {reliability.components.criterionRelevance.confidence}% ({reliability.components.criterionRelevance.confidenceKind.replace(/_/g, ' ')})</dd></div>
                  <div className="rounded-control bg-ivory/80 px-2.5 py-2 text-[11px]"><dt className="font-semibold text-charcoal">Academic year</dt><dd className="text-muted">{reliability.components.academicYearValidity.academicYear} vs cycle {reliability.components.academicYearValidity.selectedCycle} · {reliability.components.academicYearValidity.valid === null ? 'unknown' : reliability.components.academicYearValidity.valid ? 'matches' : 'differs'}</dd></div>
                  <div className="rounded-control bg-ivory/80 px-2.5 py-2 text-[11px]"><dt className="font-semibold text-charcoal">Expiry</dt><dd className="text-muted">{reliability.components.expiry.status.replace(/_/g, ' ')}{reliability.components.expiry.date ? ` · ${reliability.components.expiry.date}` : ''}</dd></div>
                  <div className="rounded-control bg-ivory/80 px-2.5 py-2 text-[11px]"><dt className="font-semibold text-charcoal">Duplicate / version</dt><dd className="text-muted">v{reliability.components.duplicateOrVersionConflict.version} · {reliability.components.duplicateOrVersionConflict.sameHashRecords} other record(s) with same hash</dd></div>
                  <div className="rounded-control bg-ivory/80 px-2.5 py-2 text-[11px]"><dt className="font-semibold text-charcoal">Human verification</dt><dd className="text-muted">{reliability.components.humanVerification.status} · {reliability.components.humanVerification.reviewer || 'no reviewer recorded'}</dd></div>
                </dl>
                {reliability.components.readability.qualityIssues.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {reliability.components.readability.qualityIssues.slice(0, 3).map((q, i) => <li key={i} className="text-[10.5px] leading-snug text-[#8a452f]"><span className="font-bold uppercase">{q.severity}</span> · {q.message}</li>)}
                  </ul>
                )}
                {reliability.recommendations.length > 0 && (
                  <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[10.5px] leading-snug text-charcoal/80">
                    {reliability.recommendations.map((r) => <li key={r}>{r}</li>)}
                  </ul>
                )}
                <p className="mt-2 text-[9.5px] leading-snug text-muted">{reliability.disclaimer}</p>
              </details>
            )}

            <div>
              <h3 className="font-display text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Description & excerpt</h3>
              <p className="mt-1 text-[12px] leading-relaxed text-charcoal">{detail.description || 'No description provided.'}</p>
              {detail.excerpt && <p className="mt-1.5 rounded-control border border-stone/60 bg-cream/40 px-3 py-2 text-[11.5px] leading-relaxed text-muted">{detail.excerpt}</p>}
              {detail.extractedText && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[11.5px] font-semibold text-olive-800">Extracted text ({detail.extractedTextLength ?? detail.extractedText.length} characters)</summary>
                  <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap rounded-control border border-stone/60 bg-cream/40 p-3 text-[11px] leading-relaxed text-charcoal">{detail.extractedText.slice(0, 6000)}</pre>
                </details>
              )}
            </div>

            {canManageDocs && (
              <details className="rounded-control border border-stone/70 bg-cream/30 px-3 py-2.5" open>
                <summary className="cursor-pointer font-display text-[12px] font-bold text-charcoal">Correct metadata</summary>
                <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  <label className="block sm:col-span-2"><span className="field-label">Title</span><input className="input h-9 text-[12px]" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} /></label>
                  <label className="block"><span className="field-label">Category</span><input className="input h-9 text-[12px]" value={editCategory} onChange={(e) => setEditCategory(e.target.value)} /></label>
                  <label className="block"><span className="field-label">Criterion</span>
                    <select className="input h-9 text-[12px]" value={editCriterion} onChange={(e) => setEditCriterion(e.target.value)}>
                      {(state.criteria.length ? state.criteria : []).map((c) => <option key={c.id} value={c.id}>{c.id} — {c.shortName}</option>)}
                      {!state.criteria.some((c) => c.id === editCriterion) && <option value={editCriterion}>{editCriterion}</option>}
                    </select>
                  </label>
                  <label className="block"><span className="field-label">Sub-criterion</span><input className="input h-9 text-[12px]" value={editSubItem} onChange={(e) => setEditSubItem(e.target.value)} placeholder="e.g. 3.2.1" /></label>
                  <label className="block"><span className="field-label">Semester</span><input className="input h-9 text-[12px]" value={editSemester} onChange={(e) => setEditSemester(e.target.value)} /></label>
                  <label className="block"><span className="field-label">Evidence date</span><input type="date" className="input h-9 text-[12px]" value={editDate} onChange={(e) => setEditDate(e.target.value)} /></label>
                  <label className="block"><span className="field-label">Academic year</span><input className="input h-9 text-[12px]" value={editYear} onChange={(e) => setEditYear(e.target.value)} /></label>
                  <label className="block sm:col-span-2"><span className="field-label">Description</span><textarea className="input min-h-[60px] text-[12px]" value={editDesc} onChange={(e) => setEditDesc(e.target.value)} /></label>
                  <label className="block sm:col-span-2"><span className="field-label">Correction note (recorded in audit trail)</span><input className="input h-9 text-[12px]" value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder="Why are you changing this metadata?" /></label>
                </div>
                <div className="mt-2.5">
                  <Btn variant="primary" size="sm" icon={Save} onClick={() => void saveMeta()} disabled={actionBusy === 'meta' || !editTitle.trim()}>Save metadata</Btn>
                </div>
              </details>
            )}

            {canManageDocs && detail.hasFile && (
              <details className="rounded-control border border-stone/70 bg-cream/30 px-3 py-2.5">
                <summary className="cursor-pointer font-display text-[12px] font-bold text-charcoal">Replace file with a new version</summary>
                <p className="mt-1.5 text-[11px] text-muted">The current file stays in version history. The new file is validated, stored and reprocessed.</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input ref={replaceInput} type="file" accept=".pdf,.docx,.xlsx,.csv,.png,.jpg,.jpeg" aria-label="Replacement file" onChange={(e) => setReplaceFile(e.target.files?.[0] ?? null)} className="text-[11.5px]" />
                  <input className="input h-9 max-w-[260px] text-[12px]" value={replaceNote} onChange={(e) => setReplaceNote(e.target.value)} placeholder="Reason / version note" />
                  <Btn variant="secondary" size="sm" icon={Upload} onClick={() => void doReplace()} disabled={!replaceFile || actionBusy === 'replace'}>Upload replacement</Btn>
                </div>
              </details>
            )}

            <div>
              <h3 className="flex items-center gap-1.5 font-display text-[11px] font-bold uppercase tracking-[0.12em] text-muted"><History size={12} /> Version history ({versions.length})</h3>
              {versions.length === 0 ? <p className="mt-1 text-[11.5px] text-muted">No stored version rows. Seed records were imported without file versions.</p> : (
                <ul className="mt-1.5 space-y-1.5">
                  {versions.map((v) => (
                    <li key={v.id} className="rounded-control border border-stone/60 bg-cream/30 px-3 py-2 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-charcoal">v{v.version} · {v.fileName} {v.version === detail.version && <Badge tone="sage" className="ml-1">Current</Badge>}</span>
                        <span className="text-muted">{fmtDateTime(v.replacedAt)} · {v.replacedBy}</span>
                      </div>
                      <p className="mt-0.5 text-muted">{v.sizeKb} KB · SHA-256 {v.sha256.slice(0, 16)}… · {v.note || 'No note'}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={doRemove}
        title="Remove this evidence record?"
        description="The record is removed from the library and counts. Audit history and stored versions remain on the server."
        confirmLabel="Remove document"
        tone="danger"
      />
    </div>
  );
}
