import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Flag,
  HelpCircle,
  Info,
  Link2,
  MessageSquare,
  Pencil,
  RefreshCw,
  ScanSearch,
  Send,
  ShieldCheck,
  Sparkles,
  XCircle,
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
  Modal,
  PageHead,
  ProgressBar,
  SelectInput,
  TextArea,
  TextInput,
  Tooltip,
} from '../components/ui';
import { CRITERION_MAP } from '../data/seed';
import { api, errorMessage } from '../lib/api';
import { useStore } from '../lib/store';
import { cn, fmtDateTime } from '../lib/utils';
import type { CriterionId, EvidenceDoc } from '../types';

function subItemsFor(criterionId: CriterionId) {
  return CRITERION_MAP[criterionId].checklist.map((item) => ({ value: `${item.id} · ${item.label}`, label: `${item.id} · ${item.label}` }));
}

interface EvidenceDetail extends EvidenceDoc {
  extractedText?: string;
  extractedTextLength?: number;
}

function previewPanes(doc: EvidenceDoc, extractedText: string | null, meta: Record<string, unknown>) {
  const cls = (doc.classification ?? {}) as Record<string, unknown>;
  const stored = (extractedText ?? '').trim();
  const firstText = stored || (doc.excerpt ?? '').trim()
    || (doc.isDemoSeed
      ? 'This demonstration seed record has no stored extracted text. Upload a real document to inspect its extracted content.'
      : 'No extracted text is stored for this record yet. Check the processing status or reprocess the document.');
  const ocr = (meta.ocr ?? {}) as Record<string, unknown>;
  const terms = Array.isArray(cls.supporting_terms) ? (cls.supporting_terms as string[]) : [];
  const qualityIssues = doc.qualityIssues ?? [];
  const explanation = [
    `Method: ${String(cls.method ?? doc.confidenceKind ?? 'not recorded')}`,
    `Suggested criterion: ${String(cls.criterion_id ?? doc.criterionId)} · ${String(cls.criterion_name ?? CRITERION_MAP[doc.criterionId].name)}`,
    `Suggested sub-item: ${String(cls.sub_item ?? doc.subItem)}`,
    `Score: ${doc.confidence}% (${String(cls.probability_kind ?? doc.confidenceKind ?? 'keyword match score')})`,
    `Human review required: ${cls.human_review_required === false ? 'No' : 'Yes'}`,
    `Model trained: ${cls.model_trained ? 'Yes (local TF-IDF + logistic regression)' : 'No (keyword baseline fallback)'}`,
    `Supporting terms: ${terms.length ? terms.join(', ') : 'none recorded'}`,
    '',
    'Rationale stored by the backend:',
    String(cls.rationale ?? 'No classification rationale is stored for this record.'),
  ].join('\n');
  const storageNote = [
    `File: ${doc.fileName}`,
    `Pages: ${doc.pages} · Type: ${doc.fileType}`,
    `Stored file available: ${doc.hasFile ? 'yes' : 'no (seed record or no uploaded file)'}`,
    `Extraction note: ${doc.extractionNote || 'No extraction note recorded.'}`,
    `OCR used: ${String(meta.ocr_used ?? (ocr.pages_ocr ?? 'not recorded'))}`,
    `OCR confidence: ${ocr.ocr_confidence != null ? `${String(ocr.ocr_confidence)}%` : 'not available'}`,
    `Extracted text length: ${stored ? stored.length : 0} characters`,
    `Quality status: ${doc.qualityStatus ?? 'not recorded'}`,
    ...(qualityIssues.length
      ? qualityIssues.map((i) => `Quality finding [${i.severity}] ${i.code ?? ''}: ${i.message}`)
      : ['Quality findings: none recorded']),
    '',
    'Policy: automatic suggestions never count as verified evidence until a coordinator acts.',
  ].join('\n');
  return [
    { label: 'Extracted text', text: firstText, highlight: true },
    { label: 'Classification explanation', text: explanation, highlight: false },
    { label: 'Extraction & quality note', text: storageNote, highlight: false },
  ];
}

interface ModelInfo {
  available: boolean; reason?: string; method?: string; model?: string; modelVersion?: string;
  dataset?: { name: string; type: string; trainingSamples: number; heldOutSamples: number; realInstitutionalData: boolean };
  metrics?: { accuracy: number; macroPrecision: number; macroRecall: number; macroF1: number };
  baselineComparison?: { method: string; accuracy: number; delta: number; note: string };
  limitations?: string[]; feedbackCount?: number; modelPolicy?: string;
  retrainedWithFeedback?: boolean; approvedFeedbackSamplesUsed?: number;
  approvedFeedbackCount?: number; pendingFeedbackCount?: number;
}

interface FeedbackItem {
  id: string; documentId: string; predictedCriterion: string; predictedSub: string;
  correctedCriterion: string; correctedSub: string; reviewerName: string; note: string;
  reviewStatus: 'pending' | 'approved' | 'rejected'; reviewedBy: string; reviewedAt: string | null; createdAt: string;
}

export default function Classification() {
  const { state, currentUser, reviewClassification, updateDocMetadata, toast } = useStore();
  const [modelInfo, setModelInfo] = useState<ModelInfo | null>(null);
  const [feedback, setFeedback] = useState<FeedbackItem[]>([]);
  const [miniSamples, setMiniSamples] = useState(3);
  const [retrainOpen, setRetrainOpen] = useState(false);
  const [governBusy, setGovernBusy] = useState('');

  const loadModelInfo = async () => {
    try { setModelInfo(await api<ModelInfo>('/api/classification/model')); } catch { /* model panel stays hidden */ }
  };
  const loadFeedback = async () => {
    try {
      const res = await api<{ items: FeedbackItem[]; total: number }>('/api/classification/feedback?limit=12');
      setFeedback(res.items);
    } catch { setFeedback([]); }
  };

  useEffect(() => { void loadModelInfo(); }, []);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = currentUser!;
  const canGovern = user.role === 'coordinator' || user.role === 'admin';
  const threshold = state.settings.lowConfidenceThreshold;

  useEffect(() => {
    if (canGovern) void loadFeedback();
  }, [canGovern]);

  async function reviewFeedback(id: string, decision: 'approved' | 'rejected') {
    setGovernBusy(id);
    try {
      await api(`/api/classification/feedback/${id}/review`, { method: 'POST', body: { decision } });
      toast(decision === 'approved' ? 'Feedback approved for controlled retraining.' : 'Feedback rejected and excluded from retraining.');
      await Promise.all([loadFeedback(), loadModelInfo()]);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setGovernBusy('');
    }
  }

  async function retrainModel() {
    setGovernBusy('retrain');
    try {
      const res = await api<{ model: { modelVersion: string; feedbackSamples: number }; note: string }>('/api/classification/retrain', {
        method: 'POST', body: { confirm: true, minSamples: miniSamples },
      });
      toast(`Model ${res.model.modelVersion} retrained from ${res.model.feedbackSamples} approved feedback sample(s). ${res.note}`);
      setRetrainOpen(false);
      await Promise.all([loadFeedback(), loadModelInfo()]);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setGovernBusy('');
    }
  }

  const pending = useMemo(
    () =>
      state.docs
        .filter((d) => d.status === 'review')
        .sort((a, b) => Number(a.confidence >= threshold) - Number(b.confidence >= threshold) || b.uploadedAt.localeCompare(a.uploadedAt)),
    [state.docs, threshold],
  );

  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('doc'));
  const selected = pending.find((d) => d.id === selectedId) ?? null;
  const [detailText, setDetailText] = useState<{ id: string; text: string } | null>(null);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    void api<EvidenceDetail>(`/api/evidence/${selected.id}`)
      .then((d) => { if (!cancelled) setDetailText({ id: selected.id, text: d.extractedText ?? '' }); })
      .catch(() => { if (!cancelled) setDetailText({ id: selected.id, text: '' }); });
    return () => { cancelled = true; };
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const fromUrl = searchParams.get('doc');
    if (fromUrl && pending.some((d) => d.id === fromUrl)) {
      setSelectedId(fromUrl);
      return;
    }
    if (!selectedId || !pending.some((d) => d.id === selectedId)) {
      setSelectedId(pending[0]?.id ?? null);
    }
  }, [pending, searchParams, selectedId]);

  const [choice, setChoice] = useState<{ criterionId: CriterionId; subItem: string }>({ criterionId: 'C3', subItem: '' });
  const [note, setNote] = useState('');
  const [pane, setPane] = useState(0);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [draft, setDraft] = useState({ title: '', category: '', semester: '', description: '' });
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!selected) return;
    setChoice({ criterionId: selected.criterionId, subItem: selected.subItem });
    setNote('');
    setPane(0);
    setDraft({ title: selected.title, category: selected.category, semester: selected.semester, description: selected.description });
    setEditErrors({});
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function pick(id: string) {
    setSelectedId(id);
    const next = new URLSearchParams(searchParams);
    next.set('doc', id);
    setSearchParams(next, { replace: true });
  }

  function goNext() {
    setSelectedId(null);
    const next = new URLSearchParams(searchParams);
    next.delete('doc');
    setSearchParams(next, { replace: true });
  }

  const panes = selected ? previewPanes(selected, detailText?.id === selected.id ? detailText.text : null, selected.extractedMeta ?? {}) : [];
  const low = selected ? selected.confidence < threshold : false;
  const cls = (selected?.classification ?? {}) as Record<string, unknown>;
  const clsModel = Boolean(cls.model_trained);
  const ranked = (Array.isArray(cls.ranked_candidates) ? cls.ranked_candidates : []) as {
    criterion_id: string; criterion_name?: string; sub_item?: string; model_probability?: number; score?: number;
    keyword_overlap_score?: number; supporting_terms?: string[];
  }[];
  const supportingTerms = (Array.isArray(cls.supporting_terms) ? cls.supporting_terms : []) as string[];
  const clsUncertain = Boolean(cls.uncertain);
  const changed = selected ? choice.criterionId !== selected.criterionId || choice.subItem !== selected.subItem : false;
  const alternatives = ranked
    .slice(1, 3)
    .filter((r) => r.criterion_id && r.criterion_id in CRITERION_MAP)
    .map((r) => ({ id: r.criterion_id as CriterionId, similarity: r.score ?? Math.round((r.model_probability ?? 0) * 1000) / 10 }));

  function accept() {
    if (!selected || low) return;
    reviewClassification(selected.id, 'accept');
    toast(`${selected.fileName} verified. Classification accepted and recorded in the audit trail.`);
    goNext();
  }

  function confirmCorrection() {
    if (!selected) return;
    reviewClassification(selected.id, 'correct', { criterionId: choice.criterionId, subItem: choice.subItem, note: note.trim() || 'Manual classification confirmed by coordinator.' });
    toast(changed ? `Classification corrected to ${choice.criterionId} and verified.` : `${selected.fileName} verified with a manual classification confirmation.`);
    goNext();
  }

  function requestInfo() {
    if (!selected) return;
    reviewClassification(selected.id, 'request_info', { note: note.trim() || 'Reviewer requested additional information from the uploading department. The document stays in the review queue.' });
    toast('Additional information requested. The record stays in the review queue.', 'info');
    setNote('');
  }

  function escalate() {
    if (!selected) return;
    reviewClassification(selected.id, 'escalate', { note: note.trim() || 'Marked for a second review. Document remains unverified.' });
    toast('Marked for further review. It stays unverified in the queue.', 'info');
    setNote('');
  }

  function reject() {
    if (!selected) return;
    reviewClassification(selected.id, 'reject', { note: note.trim() || 'Reviewer rejected the suggested classification. Document is not counted as evidence.' });
    toast('Classification rejected. The record is not counted as verified evidence.', 'info');
    goNext();
  }

  function saveMetadata() {
    if (!selected) return;
    const errs: Record<string, string> = {};
    if (!draft.title.trim()) errs.title = 'Document title is required.';
    if (!draft.category.trim()) errs.category = 'Document category is required.';
    setEditErrors(errs);
    if (Object.keys(errs).length > 0) return;
    updateDocMetadata(selected.id, { title: draft.title.trim(), category: draft.category.trim(), semester: draft.semester.trim() || 'Annual', description: draft.description.trim() }, 'Metadata corrected during classification review.');
    setEditOpen(false);
    toast('Document metadata corrected and recorded in the audit trail.');
  }

  const avgSimilarity = pending.length ? Math.round(pending.reduce((a, d) => a + d.confidence, 0) / pending.length) : 0;

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Evidence management"
        title="Classification review"
        description="Compare the stored extracted content with the classification suggestion and its explanation. Nothing counts as verified until you decide."
        actions={<Badge tone="gold" dot className="bg-ivory/80">Human decision required</Badge>}
      />

      {modelInfo && (
        <section className="card p-4 sm:p-5" aria-label="Classification model information">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="eyebrow">Classification model</p>
              <h2 className="section-title mt-1">Local TF-IDF + logistic regression model</h2>
            </div>
            <Badge tone={modelInfo.available ? 'olive' : 'gold'}>{modelInfo.available ? `${modelInfo.method ?? 'model'} · v${modelInfo.modelVersion ?? '—'}${modelInfo.retrainedWithFeedback ? ' · feedback-retrained' : ' · synthetic baseline'}` : 'Model unavailable · keyword fallback'}</Badge>
          </div>
          {modelInfo.available && modelInfo.metrics && modelInfo.dataset ? (
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-control border border-stone/60 bg-cream/40 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Held-out accuracy</p>
                <p className="mt-0.5 font-display text-[17px] font-extrabold text-charcoal">{(modelInfo.metrics.accuracy * 100).toFixed(1)}%</p>
              </div>
              <div className="rounded-control border border-stone/60 bg-cream/40 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Keyword baseline</p>
                <p className="mt-0.5 font-display text-[17px] font-extrabold text-charcoal">{((modelInfo.baselineComparison?.accuracy ?? 0) * 100).toFixed(1)}%</p>
              </div>
              <div className="rounded-control border border-stone/60 bg-cream/40 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Samples</p>
                <p className="mt-0.5 font-display text-[17px] font-extrabold text-charcoal">{modelInfo.dataset.trainingSamples} train · {modelInfo.dataset.heldOutSamples} held-out</p>
              </div>
              <div className="rounded-control border border-stone/60 bg-cream/40 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Human corrections stored</p>
                <p className="mt-0.5 font-display text-[17px] font-extrabold text-charcoal">{modelInfo.feedbackCount ?? 0}</p>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-[11.5px] text-muted">{modelInfo.reason ?? 'The model could not be evaluated with the active criteria.'}</p>
          )}
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            Trained on a small <strong>synthetic</strong> curated corpus, not real institutional documents. Probabilities are uncalibrated and are not semantic similarity. Human verification is always required. Corrections are stored as feedback and are not used for automatic retraining.
            {modelInfo.retrainedWithFeedback ? ` This active model includes ${modelInfo.approvedFeedbackSamplesUsed ?? 0} approved reviewer correction(s); held-out metrics still use synthetic wording and are not real-world accuracy.` : ''}
          </p>
        </section>
      )}

      {modelInfo && canGovern && (
        <section className="card p-4 sm:p-5" aria-label="Classification feedback and retraining">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="eyebrow">Governed feedback</p>
              <h2 className="section-title mt-1">Review corrections and controlled retraining</h2>
              <p className="mt-1 text-[11.5px] text-muted">Corrections are never applied automatically. Approve useful corrections, reject poor ones, then run retraining explicitly. Rejected feedback is excluded.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="olive">{modelInfo.approvedFeedbackCount ?? 0} approved</Badge>
              <Badge tone={modelInfo.pendingFeedbackCount ? 'gold' : 'neutral'}>{modelInfo.pendingFeedbackCount ?? 0} pending</Badge>
              <label className="flex items-center gap-1 text-[10.5px] text-muted">Min samples
                <input type="text" inputMode="numeric" className="input h-7 w-16 text-[11px]" value={miniSamples} onChange={(e) => setMiniSamples(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} />
              </label>
              <Btn variant="secondary" size="sm" icon={RefreshCw} onClick={() => setRetrainOpen(true)} disabled={governBusy === 'retrain' || (modelInfo.approvedFeedbackCount ?? 0) < miniSamples}>
                {governBusy === 'retrain' ? 'Retraining…' : 'Retrain from approved feedback'}
              </Btn>
            </div>
          </div>
          {feedback.length === 0 ? (
            <p className="mt-3 rounded-control border border-stone/60 bg-cream/40 px-3 py-2 text-[11.5px] text-muted">No reviewer corrections have been recorded yet. A correction is stored when a reviewer verifies a document under a different criterion.</p>
          ) : (
            <ul className="mt-3 divide-y divide-stone/55">
              {feedback.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[11.5px]">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={f.reviewStatus === 'approved' ? 'sage' : f.reviewStatus === 'rejected' ? 'danger' : 'gold'}>{f.reviewStatus}</Badge>
                      <span className="font-semibold text-charcoal">{f.predictedCriterion} → {f.correctedCriterion}</span>
                      <span className="text-muted">{f.reviewerName} · {fmtDateTime(f.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-[10.5px] text-muted">{f.predictedSub || '—'} → {f.correctedSub || '—'}{f.note ? ` · ${f.note}` : ''}{f.reviewedBy ? ` · reviewed by ${f.reviewedBy}` : ''}</p>
                  </div>
                  {f.reviewStatus === 'pending' && (
                    <div className="flex gap-1.5">
                      <Btn variant="secondary" size="sm" icon={Check} onClick={() => void reviewFeedback(f.id, 'approved')} disabled={governBusy === f.id}>Approve</Btn>
                      <Btn variant="ghost" size="sm" icon={XCircle} onClick={() => void reviewFeedback(f.id, 'rejected')} disabled={governBusy === f.id}>Reject</Btn>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {modelInfo.modelPolicy && <p className="mt-2 text-[10.5px] leading-relaxed text-muted">{modelInfo.modelPolicy}</p>}
        </section>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Awaiting review', value: pending.length, sub: 'All departments', icon: Clock, cls: 'bg-[#F6EEDD] border-gold-light text-[#6d5324]' },
          { label: 'Below confidence threshold', value: pending.filter((d) => d.confidence < threshold).length, sub: `Under ${threshold}% · manual queue`, icon: AlertTriangle, cls: 'bg-[#F8EAE3] border-terracotta/20 text-[#8a452f]' },
          { label: 'Average score', value: `${avgSimilarity}%`, sub: 'Uncalibrated model score or keyword match', icon: ScanSearch, cls: 'bg-[#E8EEDD] border-olive-100 text-forest' },
          { label: 'Linked corrections', value: pending.filter((d) => d.supportsGapId).length, sub: 'Replacement evidence for open gaps', icon: Link2, cls: 'bg-ivory border-stone/70 text-charcoal' },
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

      {pending.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={CheckCircle2}
            title="Review queue is clear"
            description="Every uploaded record has a human decision. New uploads and corrections will appear here after processing, and low-confidence items always stay in the manual queue."
            action={<Btn variant="primary" icon={ArrowRight} onClick={() => navigate('/queue')}>Open processing queue</Btn>}
          />
        </div>
      ) : (
        <>
          {/* Queue strip */}
          <section className="card p-3.5 sm:p-4" aria-label="Pending classification reviews">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 px-1">
              <div>
                <p className="eyebrow">Review queue</p>
                <p className="mt-0.5 text-[11.5px] text-muted">Low-confidence items are listed first. Select a record to review its stored content in the split workspace.</p>
              </div>
              <span className="text-[11px] text-muted">{pending.length} pending · {pending.filter((d) => d.reviewFlag === 'escalated').length} escalated · {pending.filter((d) => d.reviewFlag === 'info_requested').length} awaiting info</span>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {pending.map((d) => {
                const active = d.id === selectedId;
                const isLow = d.confidence < threshold;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => pick(d.id)}
                    aria-pressed={active}
                    className={cn(
                      'flex w-[248px] shrink-0 items-start gap-2.5 rounded-panel border px-3 py-2.5 text-left transition-all duration-200',
                      active ? 'border-olive-500 bg-olive-50 shadow-[0_8px_20px_-16px_rgba(65,79,43,0.8)] ring-1 ring-olive-500/20' : 'border-stone/65 bg-cream/35 hover:border-olive-300 hover:bg-cream/70',
                    )}
                  >
                    <FileTypeIcon type={d.fileType} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-1.5">
                        <span className="line-clamp-2 text-[12px] font-semibold leading-snug text-charcoal">{d.title}</span>
                        {d.supportsGapId && <Link2 size={12} className="mt-0.5 shrink-0 text-gold-dark" aria-label={`Linked to ${d.supportsGapId}`} />}
                      </span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-1">
                        <span className="chip chip-olive px-1.5 py-0.5 text-[9.5px]">{d.criterionId}</span>
                        <span className={cn('chip px-1.5 py-0.5 text-[9.5px]', isLow ? 'bg-burgundy/10 text-burgundy' : 'bg-linen text-charcoal/70')}>{d.confidence}% score</span>
                        {d.reviewFlag === 'escalated' && <span className="chip bg-terracotta/15 px-1.5 py-0.5 text-[9.5px] text-[#8a452f]">Escalated</span>}
                        {d.reviewFlag === 'info_requested' && <span className="chip bg-gold-light/60 px-1.5 py-0.5 text-[9.5px] text-[#6d5324]">Info requested</span>}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {selected && (
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.04fr)_minmax(0,0.96fr)]">
              {/* LEFT: Document preview */}
              <section className="card min-w-0 overflow-hidden" aria-labelledby="class-preview-title">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone/60 bg-cream/45 px-4 py-4 sm:px-5">
                  <div className="flex min-w-0 items-start gap-3">
                    <FileTypeIcon type={selected.fileType} size="md" />
                    <div className="min-w-0">
                      <p className="eyebrow">Source document · extracted context</p>
                      <h2 id="class-preview-title" className="mt-1 font-display text-[16px] font-extrabold leading-snug tracking-[-0.02em] text-charcoal sm:text-[18px]">{selected.title}</h2>
                      <p className="mt-1 break-all text-[11px] text-muted">{selected.fileName} · {selected.pages} pages · uploaded by {selected.uploadedBy} on {fmtDateTime(selected.uploadedAt).split(',')[0]}</p>
                    </div>
                  </div>
                  <Badge tone="neutral">Reviewer context</Badge>
                </div>

                <div className="border-b border-stone/60 px-4 py-3 sm:px-5">
                  <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Document pages and worksheets">
                    {panes.map((p, i) => (
                      <button
                        key={p.label}
                        type="button"
                        role="tab"
                        aria-selected={pane === i}
                        onClick={() => setPane(i)}
                        className={cn(
                          'rounded-control px-3 py-1.5 font-display text-[11.5px] font-bold transition-colors',
                          pane === i ? 'bg-olive-600 text-ivory' : 'bg-linen/70 text-muted hover:bg-olive-50 hover:text-olive-900',
                        )}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-4 sm:p-5">
                  <div className="paper-grain relative overflow-hidden rounded-panel border border-stone/70 bg-ivory shadow-[0_18px_40px_-28px_rgba(48,56,44,0.45)]">
                    <div className="flex items-center justify-between border-b border-stone/60 bg-linen/50 px-4 py-2.5">
                      <span className="font-display text-[9px] font-bold uppercase tracking-[0.16em] text-muted">{state.settings.institutionName?.trim() || 'Institution'} · {panes[pane].label}</span>
                      <span className="font-display text-[9.5px] font-bold text-muted">{pane + 1} / {panes.length}</span>
                    </div>
                    <div className="max-h-[500px] overflow-y-auto px-4 py-4 sm:px-5">
                      <pre className="whitespace-pre-wrap break-words font-sans text-[12px] leading-[1.85] text-charcoal/90">
                        {panes[pane].text.split('\n').map((line, i) => {
                          const lowerLine = line.toLowerCase();
                          const hot = panes[pane].highlight && supportingTerms.some((term) => term && lowerLine.includes(term.toLowerCase()));
                          return (
                            <span key={i} className={cn('block', hot && 'my-0.5 -mx-2 rounded-r-md border-l-[3px] border-gold bg-gold-light/45 px-2 py-0.5 font-medium text-charcoal')}>
                              {line || '\u00A0'}
                            </span>
                          );
                        })}
                      </pre>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10.5px] text-muted">
                    <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3 rounded-[2px] border-l-[3px] border-gold bg-gold-light/70" aria-hidden="true" /> Lines containing stored supporting terms</span>
                    <span className="inline-flex items-center gap-1.5"><Info size={12} aria-hidden="true" /> Extracted text is shown as stored. The original file is not rendered here.</span>
                  </div>

                  {selected.supportsGapId && (
                    <div className="mt-4 flex items-start gap-2.5 rounded-panel border border-gold-light bg-gold-light/30 px-3.5 py-3 text-[12px] leading-relaxed text-[#6d5324]">
                      <Link2 size={15} className="mt-[2px] shrink-0" aria-hidden="true" />
                      <span>
                        Uploaded as replacement evidence for <strong className="font-bold">{selected.supportsGapId}</strong>. If you verify this record, the coordinator can resolve that gap from Gap analysis and readiness indicators will update.
                      </span>
                    </div>
                  )}
                </div>
              </section>

              {/* RIGHT: Classification + review actions */}
              <section className="card min-w-0 overflow-hidden" aria-labelledby="class-decision-title">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone/60 bg-cream/45 px-4 py-4 sm:px-5">
                  <div>
                    <p className="eyebrow">Reviewer workspace</p>
                    <h2 id="class-decision-title" className="section-title mt-1">Classification decision</h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <DocStatusBadge status={selected.status} small />
                    {!selected.reviewer && <span className="chip chip-gold px-2 py-0.5 text-[10px]">Awaiting human review</span>}
                  </div>
                </div>

                <div className="space-y-4 p-4 sm:p-5">
                  {low && (
                    <Callout tone="warning" title="Low confidence — manual classification required">
                      The stored classification score is {selected.confidence}%, below the {threshold}% threshold. This item cannot be accepted as suggested. Choose the criterion and sub-item manually, or request more information from the department.
                    </Callout>
                  )}
                  {selected.reviewFlag === 'info_requested' && (
                    <Callout tone="info" title="Information requested">
                      A reviewer has asked the department for clarification. The record remains in the review queue until someone accepts, corrects or rejects it.
                    </Callout>
                  )}
                  {selected.reviewFlag === 'escalated' && (
                    <Callout tone="warning" title="Marked for further review">
                      This record has been escalated for a second opinion. It still does not count as verified evidence.
                    </Callout>
                  )}

                  {/* Suggestion */}
                  <div className="rounded-panel border border-olive-100 bg-olive-50/65 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="eyebrow text-olive-700">{clsModel ? 'Model suggestion · human review required' : 'Suggested classification (keyword baseline)'}</p>
                        <div className="mt-2 flex items-center gap-2.5">
                          <span className="flex h-10 w-11 shrink-0 items-center justify-center rounded-control bg-olive-600 font-display text-[15px] font-extrabold text-ivory">{selected.criterionId}</span>
                          <div className="min-w-0">
                            <p className="font-display text-[14px] font-extrabold leading-snug tracking-[-0.015em] text-charcoal">{CRITERION_MAP[selected.criterionId].name}</p>
                          </div>
                        </div>
                        <p className="mt-2 text-[12px] font-medium leading-snug text-olive-900">{selected.subItem}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-display text-[26px] font-extrabold leading-none tracking-[-0.04em] text-olive-800 tabular">{selected.confidence}%</p>
                        <p className="mt-1 text-[9.5px] font-bold uppercase tracking-[0.1em] text-muted">{clsModel ? 'uncalibrated probability' : 'keyword match score'}</p>
                      </div>
                    </div>
                    <div className="mt-3">
                      <ProgressBar value={selected.confidence} tone={low ? 'terra' : 'olive'} label={`${clsModel ? 'Model probability' : 'Keyword match score'} ${selected.confidence} percent`} />
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[10px] text-muted">
                        <span>Threshold {threshold}%</span>
                        <span className="font-semibold">{clsModel ? 'Uncalibrated model probability · not calibrated confidence or semantic similarity' : 'Keyword baseline · not a trained model probability'}</span>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {clsModel && <Badge tone="olive">{String(cls.method ?? 'tfidf_logreg_hybrid_v1')}</Badge>}
                      {clsModel && <Badge tone={clsUncertain ? 'gold' : 'sage'}>{clsUncertain ? 'Uncertain · human review required' : 'Suggested · human review required'}</Badge>}
                      {(cls.predicted_category as string) && <Badge tone="neutral">Category: {String(cls.predicted_category)}</Badge>}
                      {cls.calibrated_probability === null && clsModel && <Badge tone="neutral">Not calibrated</Badge>}
                    </div>
                    <div className="mt-3 rounded-control bg-ivory/80 px-3 py-2.5">
                      <p className="font-display text-[11.5px] font-bold text-charcoal">Why this suggestion was made</p>
                      <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
                        {typeof cls.rationale === 'string' && cls.rationale
                          ? cls.rationale
                          : low
                            ? 'The file name and extracted headings did not strongly match the expected vocabulary. Inspect the source and classify it manually.'
                            : `The suggestion is based on lexical cues for “${selected.subItem}”. It does not understand institutional context and is not an official NBA decision.`}
                      </p>
                      {supportingTerms.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {supportingTerms.slice(0, 8).map((term) => <span key={term} className="chip bg-olive-50 px-1.5 py-0.5 text-[9.5px] text-olive-800">{term}</span>)}
                        </div>
                      )}
                      {typeof cls.supporting_text === 'string' && cls.supporting_text && (
                        <p className="mt-2 text-[10.5px] italic leading-snug text-muted">Supporting text: “{cls.supporting_text.slice(0, 220)}”</p>
                      )}
                    </div>
                  </div>

                  {ranked.length > 0 && (
                    <div>
                      <p className="field-label">Ranked model candidates</p>
                      <ul className="mt-1.5 space-y-1.5">
                        {ranked.map((r) => (
                          <li key={`${r.criterion_id}-${r.sub_item ?? ''}`} className="flex items-start justify-between gap-2 rounded-control border border-stone/60 bg-cream/35 px-2.5 py-2 text-[11.5px]">
                            <span className="min-w-0">
                              <span className="font-semibold text-charcoal">{r.criterion_id}{r.criterion_name ? ` · ${r.criterion_name}` : ''}</span>
                              <span className="block text-[10.5px] text-muted">{r.sub_item}</span>
                              {(r.supporting_terms ?? []).length > 0 && <span className="mt-0.5 block text-[10px] text-muted">Terms: {(r.supporting_terms ?? []).slice(0, 5).join(', ')}</span>}
                            </span>
                            <span className="shrink-0 text-right">
                              <span className="block font-display text-[12px] font-extrabold text-charcoal tabular">{r.score ?? Math.round((r.model_probability ?? 0) * 1000) / 10}%</span>
                              <span className="text-[9.5px] text-muted">keyword {r.keyword_overlap_score ?? 0}%</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Alternatives */}
                  {alternatives.length > 0 && <div>
                    <p className="field-label">Alternative suggestions</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {alternatives.map((alt) => (
                        <button
                          key={alt.id}
                          type="button"
                          onClick={() => setChoice({ criterionId: alt.id, subItem: `${CRITERION_MAP[alt.id].checklist[0].id} · ${CRITERION_MAP[alt.id].checklist[0].label}` })}
                          className={cn(
                            'flex items-center justify-between gap-2 rounded-control border px-3 py-2.5 text-left transition-colors',
                            choice.criterionId === alt.id ? 'border-olive-400 bg-olive-50' : 'border-stone/70 bg-cream/35 hover:border-olive-200 hover:bg-olive-50/50',
                          )}
                        >
                          <span className="min-w-0">
                            <span className="block font-display text-[12px] font-extrabold text-charcoal">{alt.id} · {CRITERION_MAP[alt.id].shortName}</span>
                            <span className="mt-0.5 block text-[10.5px] text-muted">{alt.id === choice.criterionId ? 'Selected for review' : 'Use as reviewer choice'}</span>
                          </span>
                          <span className="shrink-0 font-display text-[12px] font-extrabold text-muted tabular">{alt.similarity}%</span>
                        </button>
                      ))}
                    </div>
                    <p className="field-hint">Scores come from the stored ranked model candidates; they are uncalibrated probabilities, not confidence guarantees.</p>
                  </div>}

                  {/* Decision fields */}
                  <div className="rounded-panel border border-stone/70 bg-cream/35 p-3.5">
                    <p className="eyebrow mb-3">Your decision</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="NBA criterion" htmlFor="class-criterion">
                        <SelectInput
                          id="class-criterion"
                          value={choice.criterionId}
                          onChange={(e) => {
                            const crit = e.target.value as CriterionId;
                            setChoice({ criterionId: crit, subItem: `${CRITERION_MAP[crit].checklist[0].id} · ${CRITERION_MAP[crit].checklist[0].label}` });
                          }}
                        >
                          {state.criteria.map((c) => (
                            <option key={c.id} value={c.id}>{c.id} · {c.shortName}</option>
                          ))}
                        </SelectInput>
                      </Field>
                      <Field label="Sub-item" htmlFor="class-subitem">
                        <SelectInput id="class-subitem" value={choice.subItem} onChange={(e) => setChoice({ ...choice, subItem: e.target.value })}>
                          {selected.subItem && !subItemsFor(choice.criterionId).some((s) => s.value === selected.subItem) && choice.criterionId === selected.criterionId && (
                            <option value={selected.subItem}>{selected.subItem}</option>
                          )}
                          {subItemsFor(choice.criterionId).map((s) => (
                            <option key={s.value} value={s.value}>{s.label}</option>
                          ))}
                        </SelectInput>
                      </Field>
                    </div>
                    <Field label="Reviewer note (optional)" htmlFor="class-note" className="mt-3" hint="Stored with the audit event. Required context helps the department respond when you request information.">
                      <TextArea id="class-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. CO2 must be recalculated using the approved weighted method. Please upload the corrected workbook linked to G-001." className="min-h-[74px] text-[12.5px]" />
                    </Field>
                    {changed && (
                      <p className="mt-2 flex items-start gap-1.5 rounded-control bg-gold-light/35 px-2.5 py-2 text-[11px] leading-snug text-[#6d5324]">
                        <Pencil size={12} className="mt-[2px] shrink-0" aria-hidden="true" />
                        Manual override: {selected.criterionId} → <strong className="font-bold">{choice.criterionId}</strong>. Confirming will verify the record under the chosen criterion and write the override to the audit trail.
                      </p>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="space-y-2">
                    <Tooltip text={low ? `Classification score is below ${threshold}%. Choose a criterion manually or request more information.` : 'Accept the suggestion and mark this record as verified evidence.'}>
                      <Btn variant="primary" className="w-full" icon={Check} disabled={low} onClick={accept}>
                        Accept suggestion &amp; verify
                      </Btn>
                    </Tooltip>
                    <Btn variant={low || changed ? 'dark' : 'secondary'} className="w-full" icon={ShieldCheck} disabled={!changed && !low} onClick={confirmCorrection}>
                      {changed ? `Confirm correction to ${choice.criterionId} & verify` : low ? 'Confirm manual classification & verify' : 'Confirm correction (select a different criterion)'}
                    </Btn>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <Btn variant="secondary" size="sm" icon={HelpCircle} onClick={requestInfo}>Request info</Btn>
                      <Btn variant="secondary" size="sm" icon={Flag} onClick={escalate}>Further review</Btn>
                      <Btn variant="secondary" size="sm" icon={XCircle} className="text-burgundy hover:border-burgundy/30 hover:bg-burgundy/[0.06]" onClick={() => setRejectOpen(true)}>Reject</Btn>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone/60 pt-3.5">
                    <button type="button" onClick={() => setEditOpen(true)} className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-olive-700 hover:text-olive-900 hover:underline">
                      <Pencil size={13} aria-hidden="true" /> Correct document metadata
                    </button>
                    <a href={`/evidence?doc=${selected.id}`} onClick={(e) => { e.preventDefault(); navigate(`/evidence?doc=${selected.id}`); }} className="text-[12px] font-semibold text-muted hover:text-olive-800 hover:underline">
                      Open full evidence record
                    </a>
                  </div>

                  <div className="rounded-control border border-stone/65 bg-cream/40 px-3.5 py-3">
                    <p className="flex items-start gap-2 text-[11px] leading-relaxed text-muted">
                      <Info size={13} className="mt-[2px] shrink-0 text-olive-600" aria-hidden="true" />
                      Accepting, correcting or rejecting writes an audit event with your name and role. Only a coordinator can verify evidence. Archived and rejected records never count toward readiness.
                    </p>
                  </div>
                </div>
              </section>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={retrainOpen}
        onClose={() => setRetrainOpen(false)}
        onConfirm={() => void retrainModel()}
        title="Retrain the classification model?"
        description={`The model will be trained on the synthetic corpus plus ${modelInfo?.approvedFeedbackCount ?? 0} approved reviewer correction(s). Rejected feedback is excluded. The new local artifact becomes active only for the current framework criteria; reviewers still verify every suggestion.`}
        confirmLabel="Start controlled retraining"
      >
        <Callout tone="info">Held-out evaluation will still use the synthetic split. These metrics do not measure accuracy on real institutional documents.</Callout>
      </ConfirmDialog>

      {/* Reject confirmation */}
      <ConfirmDialog
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        onConfirm={reject}
        title="Reject this classification?"
        description={selected ? `“${selected.title}” will be marked rejected and removed from the pending review queue. It will not count as verified evidence. The audit trail keeps the decision.` : ''}
        confirmLabel="Reject classification"
        tone="danger"
      >
        <Callout tone="warning">If the issue is only the suggested criterion, choose a different criterion and use “Confirm correction & verify” instead.</Callout>
      </ConfirmDialog>

      {/* Metadata modal */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Correct document metadata"
        description={selected ? `Update the record details for ${selected.fileName}. The change is saved to the audit trail.` : ''}
        size="md"
        footer={
          <>
            <Btn variant="ghost" onClick={() => setEditOpen(false)}>Cancel</Btn>
            <Btn variant="primary" icon={Check} onClick={saveMetadata}>Save metadata</Btn>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Document title" htmlFor="cm-title" required error={editErrors.title}>
            <TextInput id="cm-title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} aria-invalid={Boolean(editErrors.title)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category" htmlFor="cm-category" required error={editErrors.category}>
              <TextInput id="cm-category" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} aria-invalid={Boolean(editErrors.category)} />
            </Field>
            <Field label="Semester" htmlFor="cm-semester">
              <TextInput id="cm-semester" value={draft.semester} onChange={(e) => setDraft({ ...draft, semester: e.target.value })} />
            </Field>
          </div>
          <Field label="Description" htmlFor="cm-desc">
            <TextArea id="cm-desc" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          </Field>
          <div className="rounded-control border border-stone/65 bg-cream/45 px-3.5 py-1">
            <div className="flex items-start justify-between gap-3 border-b border-stone/50 py-2.5 text-[12px]"><span className="text-muted">File name</span><span className="text-right font-medium text-charcoal">{selected?.fileName}</span></div>
            <div className="flex items-start justify-between gap-3 border-b border-stone/50 py-2.5 text-[12px]"><span className="text-muted">Department / program</span><span className="text-right font-medium text-charcoal">{selected?.departmentId === 'INST' ? 'Institution-wide' : selected?.departmentId} · 2025–26</span></div>
            <div className="flex items-start justify-between gap-3 py-2.5 text-[12px]"><span className="text-muted">Suggested criterion</span><span className="text-right font-medium text-charcoal">{selected?.criterionId} · {selected ? CRITERION_MAP[selected.criterionId].shortName : ''}</span></div>
          </div>
          <p className="text-[11px] leading-relaxed text-muted">Criterion and sub-item are changed in the decision panel so the manual override is audited as a classification decision.</p>
        </div>
      </Modal>
    </div>
  );
}
