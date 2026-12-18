import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  FileCheck2,
  FileText,
  Link2,
  Loader2,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { Badge, Btn, Callout, DocStatusBadge, EmptyState, FileTypeIcon, PageHead, Segmented } from '../components/ui';
import { CRITERION_MAP } from '../data/seed';
import { useStore } from '../lib/store';
import { cn, fmtDateTime, fmtRelative } from '../lib/utils';
import type { EvidenceDoc } from '../types';

type StageState = 'done' | 'current' | 'upcoming' | 'skipped';

function stageStates(doc: EvidenceDoc): { key: string; label: string; desc: string; state: StageState }[] {
  const isImage = doc.fileType === 'image';
  const verified = doc.status === 'verified';
  const review = doc.status === 'review';
  const processing = doc.status === 'processing';
  const rejectedOrArchived = doc.status === 'rejected' || doc.status === 'archived';
  const stage = doc.processingStage ?? 4;
  const doneThrough = verified || review || rejectedOrArchived ? 5 : Math.min(5, stage + 1);

  const defs = [
    { key: 'uploaded', label: 'Uploaded', desc: 'File received and stored locally for this prototype.' },
    { key: 'validation', label: 'File validation', desc: 'Format, size and empty-file checks completed.' },
    { key: 'extract', label: 'Text extraction', desc: isImage ? 'Not available for a raw image; handed to the OCR stage.' : 'Simulated text extraction from the document structure.' },
    { key: 'ocr', label: 'OCR where needed', desc: isImage ? 'Simulated OCR from the captured image. No real recognition ran.' : 'Not required — the source is a digital document.' },
    { key: 'classify', label: 'AI classification (simulated)', desc: `Demonstration similarity ${doc.confidence}% for ${doc.criterionId} — ${doc.subItem}.` },
    { key: 'human', label: 'Human review', desc: rejectedOrArchived ? 'Reviewer decision recorded. The record is not counted as evidence.' : verified ? `Reviewed and verified by ${doc.reviewer ?? 'a coordinator'}.` : review ? 'Waiting for a coordinator to accept, correct or reject the suggestion.' : 'Starts after classification completes. AI suggestions never auto-verify.' },
    { key: 'verified', label: 'Verified evidence', desc: rejectedOrArchived ? 'Not applicable — this record is not verified.' : verified ? 'Counts toward evidence records and readiness; the audit trail is updated.' : 'Counts as verified only after human approval.' },
    { key: 'gap', label: 'Gap analysis updated', desc: verified ? (doc.supportsGapId ? 'Linked gap can now be reviewed and resolved from Gap analysis.' : 'Evidence recorded. Any matching gap can now use this verified record.') : 'Runs after evidence is verified.' },
  ];

  return defs.map((d, i) => {
    let state: StageState;
    if (i === 3 && !isImage) {
      state = doneThrough >= 4 ? 'skipped' : 'upcoming';
    } else if (i < doneThrough) {
      state = 'done';
    } else if (i === doneThrough) {
      state = processing || review ? 'current' : 'current';
    } else {
      state = 'upcoming';
    }
    if (i === 0 || i === 1 || i === 2 || i === 4) {
      if (i === 2 && isImage) state = doneThrough >= 3 ? 'done' : i === doneThrough ? 'current' : 'upcoming';
      if (i === 4) state = doneThrough >= 5 ? 'done' : i === doneThrough ? 'current' : 'upcoming';
    }
    if (verified) state = 'done';
    if (rejectedOrArchived) {
      if (i <= 5) state = 'done';
      else state = 'upcoming';
    }
    return { ...d, state };
  });
}

const PIPE_STAGES = ['Uploaded', 'Validation', 'Extraction', 'OCR', 'Classification', 'Human review', 'Verified'];

export default function Queue() {
  const { state, currentUser } = useStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = currentUser!;
  const isHod = user.role === 'hod';
  const [tab, setTab] = useState<'active' | 'completed' | 'all'>('active');

  const scopeDocs = useMemo(
    () => state.docs.filter((d) => (isHod ? d.departmentId === user.departmentId : true)),
    [state.docs, isHod, user.departmentId],
  );

  const activeDocs = scopeDocs.filter((d) => d.status === 'processing' || d.status === 'review');
  const completedDocs = scopeDocs.filter((d) => d.status === 'verified');
  const visible = useMemo(() => {
    const list = tab === 'active' ? activeDocs : tab === 'completed' ? completedDocs : scopeDocs;
    return [...list].sort((a, b) => {
      const rank = (d: EvidenceDoc) => (d.status === 'processing' ? 0 : d.status === 'review' ? 1 : d.status === 'verified' ? 2 : 3);
      return rank(a) - rank(b) || b.uploadedAt.localeCompare(a.uploadedAt);
    });
  }, [tab, activeDocs, completedDocs, scopeDocs]);

  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('doc'));

  useEffect(() => {
    if (selectedId && visible.some((d) => d.id === selectedId)) return;
    const fromUrl = searchParams.get('doc');
    if (fromUrl && visible.some((d) => d.id === fromUrl)) {
      setSelectedId(fromUrl);
      return;
    }
    setSelectedId(visible[0]?.id ?? null);
  }, [visible, selectedId, searchParams]);

  const selected = visible.find((d) => d.id === selectedId) ?? null;
  const processingCount = activeDocs.filter((d) => d.status === 'processing').length;
  const reviewCount = activeDocs.filter((d) => d.status === 'review').length;
  const lowCount = activeDocs.filter((d) => d.confidence < state.settings.lowConfidenceThreshold).length;

  function select(id: string) {
    setSelectedId(id);
    const next = new URLSearchParams(searchParams);
    next.set('doc', id);
    setSearchParams(next, { replace: true });
  }

  function switchTab(next: 'active' | 'completed' | 'all') {
    setTab(next);
    setSelectedId(null);
    const params = new URLSearchParams(searchParams);
    params.delete('doc');
    setSearchParams(params, { replace: true });
  }

  const stages = selected ? stageStates(selected) : [];
  const selectedLogs = selected
    ? state.audit.filter((a) => a.recordLabel === selected.fileName || a.details.includes(selected.fileName) || a.details.includes(selected.id)).slice(0, 5)
    : [];

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Evidence management"
        title="Processing queue"
        description="Watch each uploaded document move from receipt to verified evidence. Processing is a deterministic demonstration simulation, not live OCR or AI."
        actions={
          user.role !== 'admin' ? (
            <Btn variant="primary" icon={UploadCloud} onClick={() => navigate('/upload')}>Upload evidence</Btn>
          ) : undefined
        }
      />

      <Callout tone="info" title="How this queue works in the prototype">
        Each stage below is simulated with fixed timings. A document waits at <strong className="font-semibold">Human review</strong> until a coordinator acts. Low-similarity results remain in the manual queue and can never be accepted as-is.
      </Callout>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'In processing now', value: processingCount, sub: processingCount ? 'Simulation running' : 'Queue is clear', icon: Loader2, cls: 'bg-[#EEF2E6] border-olive-100 text-olive-900', spin: processingCount > 0 },
          { label: 'Awaiting human review', value: reviewCount, sub: `${lowCount} below similarity threshold`, icon: Clock, cls: 'bg-[#F6EEDD] border-gold-light text-[#6d5324]', spin: false },
          { label: 'Verified in scope', value: tab === 'all' ? scopeDocs.filter((d) => d.status === 'verified').length : completedDocs.length, sub: 'Counted as verified evidence', icon: ShieldCheck, cls: 'bg-[#E8EEDD] border-olive-100 text-forest', spin: false },
          { label: 'Rejected or archived', value: scopeDocs.filter((d) => d.status === 'rejected' || d.status === 'archived').length, sub: 'Not counted in readiness', icon: FileText, cls: 'bg-ivory border-stone/70 text-charcoal', spin: false },
        ].map((s) => (
          <div key={s.label} className={cn('rounded-[18px] border p-4 shadow-[var(--shadow-card)]', s.cls)}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold opacity-75">{s.label}</p>
              <s.icon size={17} strokeWidth={1.9} className={s.spin ? 'animate-spin-slow' : undefined} aria-hidden="true" />
            </div>
            <p className="mt-2.5 font-display text-[28px] font-extrabold leading-none tracking-[-0.04em] tabular">{s.value}</p>
            <p className="mt-1.5 text-[11px] opacity-65">{s.sub}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Queue filter"
          value={tab}
          onChange={switchTab}
          options={[
            { value: 'active', label: 'Active queue', count: activeDocs.length },
            { value: 'completed', label: 'Verified', count: completedDocs.length },
            { value: 'all', label: 'All records', count: scopeDocs.length },
          ]}
        />
        <p className="text-[11.5px] text-muted">Showing {isHod ? 'your department' : 'all departments'} · newest first</p>
      </div>

      {visible.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={tab === 'active' ? FileCheck2 : FileText}
            title={tab === 'active' ? 'Nothing is waiting in the queue' : tab === 'completed' ? 'No verified records in this view yet' : 'No evidence records in this view'}
            description={tab === 'active' ? 'New uploads and corrected files will appear here automatically. You can upload a synthetic evidence file to watch the pipeline run.' : 'Switch to another tab or upload a new document to begin processing.'}
            action={
              user.role !== 'admin' ? (
                <Btn variant="primary" icon={UploadCloud} onClick={() => navigate('/upload')}>Upload evidence</Btn>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(300px,0.76fr)_minmax(0,1.24fr)]">
          {/* List */}
          <section className="card min-w-0 overflow-hidden" aria-label="Queue documents">
            <div className="border-b border-stone/60 bg-cream/45 px-4 py-3">
              <p className="eyebrow">Documents</p>
              <p className="mt-0.5 text-[11.5px] text-muted">{visible.length} {visible.length === 1 ? 'record' : 'records'} in this view</p>
            </div>
            <ul className="max-h-[70vh] divide-y divide-stone/50 overflow-y-auto p-2">
              {visible.map((d) => {
                const active = d.id === selectedId;
                return (
                  <li key={d.id}>
                    <button
                      type="button"
                      onClick={() => select(d.id)}
                      aria-current={active ? 'true' : undefined}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-[13px] px-2.5 py-3 text-left transition-colors',
                        active ? 'bg-olive-50 ring-1 ring-inset ring-olive-200' : 'hover:bg-cream/70',
                      )}
                    >
                      <FileTypeIcon type={d.fileType} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <span className="line-clamp-2 text-[12.5px] font-semibold leading-snug text-charcoal">{d.title}</span>
                          {d.status === 'processing' ? (
                            <Loader2 size={14} className="mt-0.5 shrink-0 animate-spin-slow text-olive-600" aria-label="Processing" />
                          ) : d.status === 'review' ? (
                            <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-gold" aria-label="Awaiting review" />
                          ) : null}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-muted">
                          <span className="font-bold text-olive-700">{d.criterionId}</span>
                          <span>·</span>
                          <span>{d.departmentId === 'INST' ? 'Institution' : d.departmentId}</span>
                          <span>·</span>
                          <span>{fmtRelative(d.uploadedAt)}</span>
                        </span>
                        <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <DocStatusBadge status={d.status} small />
                          {d.confidence < state.settings.lowConfidenceThreshold && d.status === 'review' && (
                            <span className="chip chip-danger px-2 py-0.5 text-[10px]">Low similarity</span>
                          )}
                          {d.supportsGapId && d.status !== 'archived' && (
                            <span className="chip chip-gold px-2 py-0.5 text-[10px]">Linked {d.supportsGapId}</span>
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Pipeline detail */}
          {selected && (
            <section className="card min-w-0 overflow-hidden" aria-labelledby="pipeline-title">
              <div className="border-b border-stone/60 bg-cream/45 px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <FileTypeIcon type={selected.fileType} size="md" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <DocStatusBadge status={selected.status} small />
                        <Badge tone="olive">{selected.criterionId} · {CRITERION_MAP[selected.criterionId].shortName}</Badge>
                        {selected.confidence < state.settings.lowConfidenceThreshold && selected.status === 'review' && <Badge tone="danger" dot>Manual classification</Badge>}
                      </div>
                      <h2 id="pipeline-title" className="mt-1.5 font-display text-[16px] font-extrabold leading-snug tracking-[-0.02em] text-charcoal">{selected.title}</h2>
                      <p className="mt-0.5 truncate text-[11px] text-muted">{selected.fileName} · uploaded {fmtDateTime(selected.uploadedAt)} by {selected.uploadedBy}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {user.role === 'coordinator' && selected.status === 'review' && (
                      <Btn variant="primary" size="sm" icon={ScanSearch} onClick={() => navigate(`/classification?doc=${selected.id}`)}>Open review</Btn>
                    )}
                    <Btn variant="secondary" size="sm" iconRight={ArrowRight} onClick={() => navigate(`/evidence?doc=${selected.id}`)}>Evidence record</Btn>
                  </div>
                </div>

                {/* Compact stage strip */}
                <div className="mt-4 flex items-center gap-1 overflow-x-auto pb-0.5" aria-label="Processing stages overview">
                  {PIPE_STAGES.map((label, i) => {
                    const s = stages[Math.min(i, stages.length - 1)];
                    const stateFor = i === 3 && !s ? 'upcoming' : stages[i]?.state;
                    const ocrSkipped = i === 3 && selected.fileType !== 'image' && stateFor === 'skipped';
                    const done = stateFor === 'done';
                    const current = stateFor === 'current';
                    return (
                      <span key={label} className="flex shrink-0 items-center gap-1">
                        <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold', done ? 'bg-olive-600 text-ivory' : ocrSkipped ? 'bg-linen text-muted' : current ? 'bg-gold-light text-[#6d5324] ring-1 ring-gold/40' : 'bg-linen/70 text-muted/70')}>
                          {done ? <Check size={10} strokeWidth={3} /> : current ? <span className="h-1.5 w-1.5 rounded-full bg-gold animate-soft-pulse" /> : ocrSkipped ? <span className="text-[9px]">—</span> : null}
                          {label}
                        </span>
                        {i < PIPE_STAGES.length - 1 && <span className={cn('h-px w-2.5', done ? 'bg-olive-400' : 'bg-stone')} aria-hidden="true" />}
                      </span>
                    );
                  })}
                </div>
              </div>

              {selected.status === 'review' && selected.confidence < state.settings.lowConfidenceThreshold && (
                <div className="mx-5 mt-4">
                  <Callout tone="warning" title="Low similarity — manual classification required">
                    The demonstration similarity is {selected.confidence}%, below the {state.settings.lowConfidenceThreshold}% review threshold. This record stays in the manual queue. A coordinator must choose a criterion manually; “Accept suggestion” is disabled.
                  </Callout>
                </div>
              )}
              {selected.status === 'processing' && (
                <div className="mx-5 mt-4">
                  <Callout tone="info" title="Simulation in progress">
                    The deterministic pipeline is stepping through the stages now. You can stay on this page — the queue updates automatically.
                  </Callout>
                </div>
              )}

              <div className="grid gap-5 p-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(230px,0.7fr)]">
                <ol className="relative">
                  {stages.map((s, i) => {
                    const done = s.state === 'done';
                    const current = s.state === 'current';
                    const skipped = s.state === 'skipped';
                    return (
                      <li key={s.key} className="relative flex gap-3.5 pb-5 last:pb-0">
                        {i < stages.length - 1 && (
                          <span className={cn('absolute left-[13px] top-[28px] h-[calc(100%-24px)] w-px', done ? 'bg-olive-400/70' : 'bg-stone')} aria-hidden="true" />
                        )}
                        <span
                          className={cn(
                            'relative z-10 flex h-[27px] w-[27px] shrink-0 items-center justify-center rounded-[9px] text-[10px] font-extrabold',
                            done ? 'bg-olive-600 text-ivory' : skipped ? 'bg-linen text-muted' : current ? 'bg-gold text-olive-950 shadow-[0_0_0_4px_rgba(186,150,85,0.2)]' : 'border border-stone bg-ivory text-muted',
                          )}
                          aria-hidden="true"
                        >
                          {done ? <Check size={14} strokeWidth={3} /> : skipped ? '—' : current ? (selected.status === 'processing' && i === 4 ? <Loader2 size={13} className="animate-spin-slow" /> : <span className="h-2 w-2 rounded-full bg-olive-950" />) : i + 1}
                        </span>
                        <div className="min-w-0 flex-1 pt-0.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className={cn('font-display text-[13px] font-extrabold', current ? 'text-charcoal' : done ? 'text-charcoal/85' : 'text-muted')}>{s.label}</p>
                            <span className={cn('text-[9.5px] font-bold uppercase tracking-[0.1em]', done ? 'text-forest' : skipped ? 'text-muted/70' : current ? 'text-gold-dark' : 'text-muted/60')}>
                              {done ? (s.key === 'ocr' && selected.fileType !== 'image' ? 'Not required' : 'Complete') : skipped ? 'Not required' : current ? (selected.status === 'processing' ? 'Running' : selected.status === 'review' ? 'Waiting' : 'Current') : 'Upcoming'}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{s.desc}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>

                <aside className="space-y-4">
                  <div className="rounded-[15px] border border-stone/65 bg-cream/50 p-3.5">
                    <p className="eyebrow">Suggestion details</p>
                    <div className="mt-2.5 space-y-2 text-[11.5px]">
                      <div className="flex items-center justify-between gap-2"><span className="text-muted">Suggested criterion</span><span className="font-display font-extrabold text-olive-800">{selected.criterionId}</span></div>
                      <div className="flex items-center justify-between gap-2"><span className="text-muted">Similarity score</span><span className="font-display font-extrabold text-charcoal tabular">{selected.confidence}%</span></div>
                      <div className="flex items-center justify-between gap-2"><span className="text-muted">Version</span><span className="font-semibold text-charcoal">v{selected.version}</span></div>
                      <div className="flex items-center justify-between gap-2"><span className="text-muted">Source</span><span className="font-semibold text-charcoal">{selected.uploadSource === 'camera' ? 'Camera capture' : 'Web upload'}</span></div>
                      <div className="border-t border-stone/60 pt-2">
                        <p className="text-muted">Sub-item</p>
                        <p className="mt-0.5 font-medium leading-snug text-charcoal">{selected.subItem}</p>
                      </div>
                      {selected.supportsGapId && (
                        <div className="flex items-start gap-1.5 rounded-[10px] bg-gold-light/35 px-2.5 py-2 text-[11px] leading-snug text-[#6d5324]">
                          <Link2 size={13} className="mt-[2px] shrink-0" /> Linked as replacement evidence for {selected.supportsGapId}. Resolve that gap after this record is verified.
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="rounded-[15px] border border-stone/65 bg-cream/50 p-3.5">
                    <p className="eyebrow">Recent activity</p>
                    {selectedLogs.length === 0 ? (
                      <p className="mt-2 text-[11.5px] leading-relaxed text-muted">No audit events yet. Upload and classification events appear here as the pipeline runs.</p>
                    ) : (
                      <ul className="mt-2.5 space-y-2.5">
                        {selectedLogs.map((a) => (
                          <li key={a.id} className="text-[11px] leading-snug">
                            <p className="font-semibold text-charcoal">{a.action}</p>
                            <p className="text-muted">{a.userName} · {fmtDateTime(a.at)}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="rounded-[15px] border border-olive-100 bg-olive-50/60 p-3.5">
                    <p className="flex items-start gap-2 text-[11px] leading-relaxed text-olive-900">
                      <Sparkles size={13} className="mt-[2px] shrink-0" aria-hidden="true" />
                      <span>This pipeline is a labelled simulation for the prototype. No external AI provider, OCR engine or institutional document is used.</span>
                    </p>
                  </div>
                </aside>
              </div>
            </section>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11px] text-muted">
        <span className="inline-flex items-center gap-1.5"><ShieldCheck size={13} className="text-forest" aria-hidden="true" /> Human review is mandatory before evidence counts as verified.</span>
        <Link to="/classification" className="link">Open classification review</Link>
        {processingCount === 0 && reviewCount > 0 && user.role === 'coordinator' && <span>· {reviewCount} records are ready for your review.</span>}
      </div>
    </div>
  );
}
