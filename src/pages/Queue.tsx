import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  RotateCcw,
  ScanSearch,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { Badge, Btn, Callout, DocStatusBadge, EmptyState, FileTypeIcon, PageHead, Segmented } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { useStore } from '../lib/store';
import { cn, fmtDateTime, fmtRelative } from '../lib/utils';
import type { EvidenceDoc } from '../types';

const STEPS: { key: string; label: string }[] = [
  { key: 'queued', label: 'Queued' },
  { key: 'extracting', label: 'Extracting text' },
  { key: 'ocr', label: 'OCR (images / scanned)' },
  { key: 'quality_check', label: 'Quality checks' },
  { key: 'classifying', label: 'Model-based classification' },
  { key: 'needs_review', label: 'Human review' },
];

function stepIndex(doc: EvidenceDoc): number {
  if (doc.status === 'verified' || doc.status === 'rejected' || doc.status === 'archived') return STEPS.length;
  const map: Record<string, number> = {
    uploading: 0, queued: 0, extracting: 1, ocr: 2, quality_check: 3, classifying: 4, needs_review: 5, processed: 5, failed: 1,
  };
  return map[doc.processingStatus ?? 'queued'] ?? 0;
}

export default function Queue() {
  const { state, currentUser, refresh, toast } = useStore();
  const user = currentUser!;
  const isHod = user.role === 'hod';
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<'active' | 'verified' | 'all'>('active');
  const [busyId, setBusyId] = useState('');
  const [detailId, setDetailId] = useState<string | null>(searchParams.get('doc'));

  const scopeDocs = useMemo(
    () => state.docs.filter((d) => (isHod ? d.departmentId === user.departmentId : true)),
    [state.docs, isHod, user.departmentId],
  );

  const active = scopeDocs.filter((d) => d.status === 'processing' || d.status === 'review' || d.status === 'failed');
  const verified = scopeDocs.filter((d) => d.status === 'verified');
  const visible = useMemo(() => {
    const list = tab === 'active' ? active : tab === 'verified' ? verified : scopeDocs;
    const rank = (d: EvidenceDoc) => (d.status === 'processing' ? 0 : d.status === 'failed' ? 1 : d.status === 'review' ? 2 : d.status === 'verified' ? 3 : 4);
    return [...list].sort((a, b) => rank(a) - rank(b) || b.uploadedAt.localeCompare(a.uploadedAt));
  }, [tab, active, verified, scopeDocs]);

  const selected = visible.find((d) => d.id === detailId) ?? visible.find((d) => d.id === searchParams.get('doc')) ?? visible[0] ?? null;

  // Keep polling while any document is still processing
  useEffect(() => {
    if (!active.some((d) => d.status === 'processing')) return;
    const t = window.setInterval(() => void refresh(), 2500);
    return () => window.clearInterval(t);
  }, [active, refresh]);

  function openDoc(id: string | null) {
    setDetailId(id);
    const next = new URLSearchParams(searchParams);
    if (id) next.set('doc', id);
    else next.delete('doc');
    setSearchParams(next, { replace: true });
  }

  async function retry(doc: EvidenceDoc) {
    setBusyId(doc.id);
    try {
      await api(`/api/evidence/${doc.id}/retry`, { method: 'POST' });
      toast('Document queued for reprocessing.');
      await refresh();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusyId('');
    }
  }

  async function reprocess(doc: EvidenceDoc) {
    setBusyId(doc.id);
    try {
      await api(`/api/evidence/${doc.id}/quality/reprocess`, { method: 'POST' });
      toast('Extraction and quality checks re-queued.');
      await refresh();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusyId('');
    }
  }

  const processingCount = active.filter((d) => d.status === 'processing').length;
  const reviewCount = active.filter((d) => d.status === 'review').length;
  const failedCount = active.filter((d) => d.status === 'failed').length;

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Evidence management"
        title="Processing queue"
        description="Live status of uploaded documents from the server pipeline: extraction, OCR where needed, quality checks, model-based classification and human review."
        actions={<Badge tone={processingCount ? 'olive' : 'neutral'} className="bg-ivory/80">{processingCount} processing · {reviewCount} awaiting review · {failedCount} failed</Badge>}
      />

      <Callout tone="info" title="This queue is real">
        Status values come from background jobs stored in the database. Extraction uses PyMuPDF, python-docx, openpyxl and pypdf. OCR uses Tesseract only when it is installed; if Tesseract is missing, image documents are marked with a real failure or review flag instead of a simulated result. Classification is a transparent keyword baseline and a match score — not a calibrated AI probability.
      </Callout>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Queue view"
          value={tab}
          onChange={(v) => setTab(v)}
          options={[
            { value: 'active', label: `Active (${active.length})` },
            { value: 'verified', label: `Verified (${verified.length})` },
            { value: 'all', label: `All documents (${scopeDocs.length})` },
          ]}
        />
        <div className="flex flex-wrap gap-2">
          <Link to="/upload" className="btn btn-primary btn-sm">Upload evidence</Link>
          <Link to="/classification" className="btn btn-secondary btn-sm">Classification review</Link>
        </div>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)]">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-stone/60 px-4 py-3">
            <h2 className="font-display text-[13px] font-extrabold text-charcoal">{visible.length} document{visible.length === 1 ? '' : 's'}</h2>
            <button type="button" className="link inline-flex items-center gap-1 text-[11.5px]" onClick={() => void refresh()}>
              <RotateCcw size={12} /> Refresh
            </button>
          </div>
          {visible.length === 0 ? (
            <div className="p-6">
              <EmptyState icon={FileText} title="Nothing in this view" description="Upload evidence to see it move through extraction, quality checks, classification and review." />
            </div>
          ) : (
            <ul className="max-h-[720px] divide-y divide-stone/55 overflow-y-auto">
              {visible.map((doc) => {
                const activeSel = selected?.id === doc.id;
                return (
                  <li key={doc.id}>
                    <button
                      type="button"
                      onClick={() => openDoc(doc.id)}
                      className={cn('flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-olive-50/50', activeSel && 'bg-olive-50/70')}
                    >
                      <FileTypeIcon type={doc.fileType} size="md" />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-display text-[12.5px] font-bold text-charcoal">{doc.title}</span>
                          <DocStatusBadge status={doc.status} small />
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-muted">{doc.fileName} · {doc.departmentId} · v{doc.version} · {fmtRelative(doc.uploadedAt)}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-1.5">
                          {doc.status === 'processing' && (
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-olive-700">
                              <Loader2 size={11} className="animate-spin" /> {STEPS[stepIndex(doc)]?.label ?? doc.processingStatus}
                            </span>
                          )}
                          {doc.status === 'review' && doc.qualityStatus === 'needs_attention' && (
                            <Badge tone="gold">Quality: {doc.qualityIssues?.length ?? 0} issue{(doc.qualityIssues?.length ?? 0) === 1 ? '' : 's'}</Badge>
                          )}
                          {doc.isDemoSeed && <Badge tone="neutral">Seed record (no stored file)</Badge>}
                        </span>
                      </span>
                      <ArrowRight size={14} className="mt-1 shrink-0 text-muted" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="card p-5">
          {!selected ? (
            <EmptyState icon={ScanSearch} title="Select a document" description="Choose a document to see its real processing status, quality checks and errors." />
          ) : (
            <div>
              <div className="flex items-start gap-3">
                <FileTypeIcon type={selected.fileType} size="lg" />
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-[15px] font-extrabold leading-snug text-charcoal">{selected.title}</h2>
                  <p className="mt-0.5 truncate text-[11px] text-muted">{selected.fileName}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <DocStatusBadge status={selected.status} small />
                    <Badge tone="neutral">{selected.departmentId}</Badge>
                    <Badge tone="neutral">v{selected.version}</Badge>
                    {selected.hasFile ? <Badge tone="sage">Stored file</Badge> : <Badge tone="neutral">No stored file</Badge>}
                  </div>
                </div>
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-control border border-stone/60 bg-cream/40 px-2.5 py-2"><dt className="text-muted">Uploaded</dt><dd className="mt-0.5 font-semibold text-charcoal">{fmtDateTime(selected.uploadedAt)}</dd></div>
                <div className="rounded-control border border-stone/60 bg-cream/40 px-2.5 py-2"><dt className="text-muted">Uploaded by</dt><dd className="mt-0.5 truncate font-semibold text-charcoal">{selected.uploadedBy}</dd></div>
                <div className="rounded-control border border-stone/60 bg-cream/40 px-2.5 py-2"><dt className="text-muted">Processing status</dt><dd className="mt-0.5 font-semibold text-charcoal">{selected.processingStatus ?? '—'}</dd></div>
                <div className="rounded-control border border-stone/60 bg-cream/40 px-2.5 py-2"><dt className="text-muted">Quality status</dt><dd className="mt-0.5 font-semibold text-charcoal">{selected.qualityStatus ?? 'pending'}</dd></div>
              </dl>

              {selected.status === 'failed' && (
                <div role="alert" className="mt-3 rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[11.5px] leading-relaxed text-wine">
                  <p className="flex items-start gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0" /><span>{selected.processingError || 'Processing failed. Check the server logs.'}</span></p>
                  {selected.hasFile && (
                    <div className="mt-2">
                      <Btn variant="secondary" size="sm" icon={RotateCcw} onClick={() => void retry(selected)} disabled={busyId === selected.id}>Retry processing</Btn>
                    </div>
                  )}
                </div>
              )}
              {selected.status === 'review' && selected.processingError && (
                <div className="mt-3 rounded-control border border-gold/40 bg-gold-light/40 px-3 py-2.5 text-[11.5px] leading-relaxed text-[#6d5324]">
                  {selected.processingError}
                </div>
              )}

              <div className="mt-4">
                <h3 className="font-display text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Pipeline</h3>
                <ol className="mt-2 space-y-1.5">
                  {STEPS.map((s, idx) => {
                    const current = stepIndex(selected);
                    const failed = selected.status === 'failed';
                    const done = idx < current || selected.status === 'verified';
                    const isCur = idx === current && selected.status === 'processing';
                    return (
                      <li key={s.key} className="flex items-center gap-2 text-[11.5px]">
                        {done ? <CheckCircle2 size={14} className="shrink-0 text-olive-600" aria-hidden="true" />
                          : isCur ? <Loader2 size={14} className="shrink-0 animate-spin text-olive-600" aria-hidden="true" />
                          : failed && idx === current ? <XCircle size={14} className="shrink-0 text-burgundy" aria-hidden="true" />
                          : <Clock size={14} className="shrink-0 text-muted/50" aria-hidden="true" />}
                        <span className={cn(done || isCur ? 'font-semibold text-charcoal' : 'text-muted')}>{s.label}</span>
                        {idx === 2 && selected.fileType !== 'image' && <span className="text-[10px] text-muted">(skipped for digital files)</span>}
                      </li>
                    );
                  })}
                </ol>
              </div>

              {selected.qualityIssues && selected.qualityIssues.length > 0 && (
                <div className="mt-4">
                  <h3 className="font-display text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Quality findings ({selected.qualityIssues.length})</h3>
                  <ul className="mt-2 space-y-1.5">
                    {selected.qualityIssues.map((q, i) => (
                      <li key={i} className={cn('rounded-control border px-3 py-2 text-[11px] leading-snug', q.severity === 'critical' || q.severity === 'high' ? 'border-burgundy/20 bg-burgundy/[0.04] text-wine' : 'border-gold/40 bg-gold-light/30 text-[#6d5324]')}>
                        <span className="font-bold uppercase tracking-wide">{q.severity}</span> · {q.message}
                        <span className="mt-0.5 block opacity-80">Fix: {q.recommendation}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {selected.status === 'review' && (
                <div className="mt-4 rounded-control border border-stone/70 bg-cream/40 px-3 py-2.5 text-[11.5px] leading-relaxed text-muted">
                  <p className="flex items-center gap-1.5 font-semibold text-charcoal"><ShieldCheck size={14} className="text-olive-600" /> Suggested: {selected.criterionId} {selected.subItem ? `· ${selected.subItem}` : ''}</p>
                  <p className="mt-1">Rule-based match score {selected.confidence}% — transparent keyword baseline, not a trained model probability. A coordinator must accept, correct or reject it on the Classification review page.</p>
                </div>
              )}

              <div className="mt-4 flex flex-wrap gap-2">
                {selected.status === 'review' && <Link to="/classification" className="btn btn-primary btn-sm">Open classification review</Link>}
                {selected.hasFile && !selected.isDemoSeed && (selected.status === 'review' || selected.status === 'failed' || selected.status === 'verified') && (
                  <Btn variant="secondary" size="sm" icon={RotateCcw} onClick={() => void reprocess(selected)} disabled={busyId === selected.id}>Reprocess extraction & quality</Btn>
                )}
                {selected.hasFile && (
                  <Link to={`/evidence?doc=${selected.id}`} className="btn btn-ghost btn-sm">Open in evidence library</Link>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
