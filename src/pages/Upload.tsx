import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  FileText,
  Info,
  Link2,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  Badge,
  Btn,
  Callout,
  Field,
  FileTypeIcon,
  Modal,
  PageHead,
  ProgressBar,
  SelectInput,
  TextArea,
  TextInput,
} from '../components/ui';
import { CRITERION_MAP } from '../data/seed';
import { useStore } from '../lib/store';
import {
  cn,
  fileTypeFromName,
  fmtFileSize,
  nowIso,
  simulateClassification,
  uid,
} from '../lib/utils';
import type { CriterionId, EvidenceDoc, EvidenceFileType } from '../types';

const CATEGORIES = [
  'Attainment sheet',
  'Assessment record',
  'Attendance record',
  'Faculty qualification',
  'Faculty contribution',
  'Infrastructure record',
  'Student feedback',
  'Placement record',
  'Policy document',
  'Laboratory manual',
  'Continuous improvement',
  'Institutional report',
  'Governance record',
  'Other',
];

const SEMESTERS = ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6', 'Annual'];

const ACCEPT = '.pdf,.xlsx,.xls,.docx,.doc,.csv,.png,.jpg,.jpeg,.webp';

interface QueueItem {
  key: string;
  name: string;
  sizeKb: number;
  fileType: EvidenceFileType | null;
  error?: string;
  duplicateOf?: EvidenceDoc;
  duplicateInBatch?: boolean;
}

interface SubmittedSummary {
  id: string;
  title: string;
  fileName: string;
  fileType: EvidenceFileType;
  criterionId: CriterionId;
  confidence: number;
  supportsGapId?: string;
  departmentId: string;
}

function prettyName(name: string) {
  return name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export default function Upload() {
  const { state, currentUser, addUploadedDocs, toast } = useStore();
  const navigate = useNavigate();
  const user = currentUser!;
  const isHod = user.role === 'hod';
  const allowedDepts = isHod ? state.departments.filter((d) => d.id === user.departmentId) : state.departments;

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [bump, setBump] = useState(0);
  const [formError, setFormError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [successOpen, setSuccessOpen] = useState(false);
  const [submitted, setSubmitted] = useState<SubmittedSummary[]>([]);
  const [submittedGapNote, setSubmittedGapNote] = useState('');

  const [title, setTitle] = useState('');
  const [dept, setDept] = useState(isHod ? user.departmentId ?? 'CSE' : 'CSE');
  const [semester, setSemester] = useState('Semester 4');
  const [evidenceDate, setEvidenceDate] = useState('2026-12-15');
  const [category, setCategory] = useState('Attainment sheet');
  const [description, setDescription] = useState('');
  const [gapId, setGapId] = useState('auto');
  const [allowVersion, setAllowVersion] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const program = state.programs.find((p) => p.departmentId === dept);
  const openGaps = useMemo(
    () =>
      state.gaps.filter(
        (g) => g.status !== 'resolved' && (g.departmentId === dept || (dept === 'INST' && g.departmentId === 'INST')),
      ),
    [state.gaps, dept],
  );

  useEffect(() => {
    if (gapId !== 'auto' && !openGaps.some((g) => g.id === gapId)) setGapId('auto');
  }, [dept, gapId, openGaps]);

  function addFiles(files: FileList | File[]) {
    const incoming = Array.from(files);
    if (incoming.length === 0) return;
    setFormError('');
    setQueue((prev) => {
      const next = [...prev];
      for (const f of incoming) {
        const ft = fileTypeFromName(f.name);
        const sizeKb = Math.max(0, Math.round(f.size / 1024));
        const base: QueueItem = { key: uid('q'), name: f.name, sizeKb, fileType: ft };
        if (!ft) {
          base.error = 'Unsupported file format. Use PDF, XLSX/XLS, DOCX/DOC, CSV, PNG or JPG.';
        } else if (f.size === 0) {
          base.error = 'This file is empty or corrupted. Choose another copy and try again.';
        } else if (f.size > 25 * 1024 * 1024) {
          base.error = 'File is larger than the 25 MB upload limit. Compress it or split it into smaller files.';
        }
        if (!base.error) {
          const existing = state.docs.find((d) => d.fileName.toLowerCase() === f.name.toLowerCase());
          if (existing) base.duplicateOf = existing;
          else if (next.some((q) => q.name.toLowerCase() === f.name.toLowerCase() && !q.error)) base.duplicateInBatch = true;
        }
        next.push(base);
      }
      return next;
    });
    setTitle((prev) => (prev.trim() ? prev : prettyName(incoming[0].name)));
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
  }

  function removeItem(key: string) {
    setQueue((prev) => prev.filter((q) => q.key !== key));
    setFormError('');
  }

  function validate(): boolean {
    const errs: Record<string, string> = {};
    if (!title.trim()) errs.title = 'Enter a document title.';
    if (!dept) errs.dept = 'Choose a department.';
    if (!evidenceDate) errs.evidenceDate = 'Choose the date shown on the evidence.';
    else if (evidenceDate > '2026-12-15') errs.evidenceDate = 'Evidence date cannot be in the future for this demonstration cycle.';
    if (!category.trim()) errs.category = 'Choose a document category.';
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!validate()) {
      setFormError('Check the highlighted fields before uploading.');
      return;
    }
    const valid = queue.filter((q) => !q.error);
    if (queue.length === 0) {
      setFormError('Add at least one evidence file before uploading.');
      return;
    }
    if (valid.length === 0) {
      setFormError('No valid files are ready to upload. Remove the invalid files and add a supported copy.');
      return;
    }
    const duplicates = valid.filter((q) => q.duplicateOf || q.duplicateInBatch);
    if (duplicates.length > 0 && !allowVersion) {
      setFormError(`${duplicates.length} file${duplicates.length === 1 ? ' is' : 's are'} already in the library. Remove the duplicate or turn on “Upload duplicates as a new version”.`);
      return;
    }

    setSubmitting(true);
    setBump(0);
    const t1 = window.setTimeout(() => setBump(1), 180);
    window.setTimeout(() => {
      const gap = gapId === 'auto' ? null : state.gaps.find((g) => g.id === gapId) ?? null;
      const created: EvidenceDoc[] = [];
      const summary: SubmittedSummary[] = [];
      let linkedNote = '';

      valid.forEach((item, index) => {
        if (!item.fileType) return;
        const sim = simulateClassification(item.name, category, title);
        const autoLink =
          !gap && gapId === 'auto' && /correct|revis|updated|replacement|final/i.test(item.name)
            ? state.gaps.find((g) => g.status !== 'resolved' && g.departmentId === dept && g.criterionId === sim.criterionId)
            : null;
        const linkedGap = gap ?? autoLink ?? null;
        const criterionId = linkedGap?.criterionId ?? sim.criterionId;
        const criterion = CRITERION_MAP[criterionId];
        const subItem = criterionId === sim.criterionId ? sim.subItem : `${criterionId}.1 · ${criterion.checklist[0].label}`;
        const docTitle = valid.length === 1 ? title.trim() : `${title.trim()} — ${prettyName(item.name)}`;
        const duplicateOf = item.duplicateOf ?? (item.duplicateInBatch ? state.docs.find((d) => d.fileName.toLowerCase() === item.name.toLowerCase()) : undefined);
        const version = (allowVersion && duplicateOf ? duplicateOf.version + 1 : 1) + (item.duplicateInBatch && !duplicateOf ? 1 : 0);
        const id = uid('d-up');
        const isImage = item.fileType === 'image';
        const excerpt = buildExcerpt({ title: docTitle, fileName: item.name, dept, criterionId, subItem, linkedGapTitle: linkedGap?.title, corrected: /correct|revis|updated|replacement/i.test(item.name), isImage, category });
        created.push({
          id,
          title: docTitle,
          fileName: item.name,
          fileType: item.fileType,
          sizeKb: item.sizeKb,
          departmentId: dept,
          criterionId,
          subItem,
          academicYear: state.selectedAcademicYear,
          semester,
          category,
          evidenceDate,
          uploadedAt: nowIso(),
          uploadedBy: user.name,
          status: 'processing',
          confidence: linkedGap && criterionId !== sim.criterionId ? 88 : sim.confidence,
          version,
          reviewer: undefined,
          description: description.trim() || `Uploaded through evidence ingestion for ${criterionId} — ${criterion.shortName}.`,
          excerpt,
          pages: isImage ? 1 : Math.max(2, Math.round(item.sizeKb / 45)),
          flagged: undefined,
          supportsGapId: linkedGap?.id,
          uploadSource: item.fileType === 'image' && /image|camera|photo|scan|img|whatsapp/i.test(item.name) ? 'camera' : 'web',
          extractionNote: isImage ? 'OCR extraction simulated from captured image' : 'Text extraction simulated from uploaded file',
          isDemoSeed: false,
        });
        summary.push({ id, title: docTitle, fileName: item.name, fileType: item.fileType, criterionId, confidence: linkedGap && criterionId !== sim.criterionId ? 88 : sim.confidence, supportsGapId: linkedGap?.id, departmentId: dept });
        if (linkedGap) linkedNote = linkedGap.id;
      });

      addUploadedDocs(created);
      setSubmitted(summary);
      setSubmittedGapNote(linkedNote);
      setQueue([]);
      setBump(0);
      setSubmitting(false);
      setSuccessOpen(true);
      setTitle('');
      setDescription('');
      setGapId('auto');
      setAllowVersion(false);
      if (fileRef.current) fileRef.current.value = '';
      if (cameraRef.current) cameraRef.current.value = '';
      void t1;
    }, 820);
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Evidence management"
        title="Upload evidence"
        description="Add documents continuously, describe them once, and let the deterministic demonstration pipeline route them for human review."
        actions={<Badge tone="gold" dot className="bg-ivory/80">Classification is simulated</Badge>}
      />

      <Callout tone="info" title="Prototype disclosure" className="border-olive-100 bg-olive-50/70">
        No real OCR, NLP or AI model runs in this prototype. Text extraction, OCR, classification similarity and linked-gap suggestions are deterministic simulations based on file name, category and title. Files stay on this device; only synthetic metadata and a generated preview are saved. Nothing counts as verified until a coordinator reviews it.
      </Callout>

      <form onSubmit={submit} noValidate className="grid gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        {/* Left: dropzone + queue */}
        <div className="min-w-0 space-y-4">
          <section className="card overflow-hidden" aria-labelledby="drop-title">
            <div className="border-b border-stone/60 px-5 py-4">
              <p className="eyebrow">Step 1</p>
              <h2 id="drop-title" className="section-title mt-1">Add files to this upload</h2>
              <p className="mt-1 text-[12px] text-muted">PDF, spreadsheets, Word documents, CSV and images. Scanned pages are supported through the simulated OCR stage.</p>
            </div>

            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
              onDrop={onDrop}
              className={cn(
                'relative m-4 flex flex-col items-center justify-center rounded-[18px] border-2 border-dashed px-5 py-9 text-center transition-all duration-200 sm:m-5 sm:py-11',
                dragging ? 'border-olive-500 bg-olive-50 scale-[1.005]' : 'border-olive-200 bg-cream/55 hover:border-olive-400 hover:bg-olive-50/50',
              )}
            >
              <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[16px]" aria-hidden="true">
                <svg className="absolute -right-10 -top-12 h-44 w-44 text-olive-200/60" viewBox="0 0 200 200" fill="none">
                  <circle cx="100" cy="100" r="90" stroke="currentColor" />
                  <circle cx="100" cy="100" r="66" stroke="currentColor" />
                  <circle cx="100" cy="100" r="42" stroke="currentColor" strokeDasharray="3 5" />
                </svg>
              </div>
              <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-olive-600 text-ivory shadow-[0_14px_28px_-14px_rgba(65,79,43,0.8)]">
                <UploadCloud size={25} strokeWidth={1.8} aria-hidden="true" />
              </div>
              <h3 className="relative mt-4 font-display text-[17px] font-extrabold tracking-[-0.02em] text-charcoal">
                {dragging ? 'Drop files to add them' : 'Drag and drop evidence files here'}
              </h3>
              <p className="relative mt-1 max-w-sm text-[12.5px] leading-relaxed text-muted">
                Or choose files from this device. You can add several documents and edit their shared details on the right.
              </p>
              <div className="relative mt-5 flex flex-wrap items-center justify-center gap-2">
                <input
                  ref={fileRef}
                  id="file-picker"
                  type="file"
                  multiple
                  accept={ACCEPT}
                  className="sr-only"
                  onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }}
                />
                <Btn variant="primary" icon={Plus} onClick={() => fileRef.current?.click()}>
                  Browse files
                </Btn>
                <input
                  ref={cameraRef}
                  id="camera-picker"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }}
                />
                <Btn variant="secondary" icon={Camera} onClick={() => cameraRef.current?.click()}>
                  Take photo
                </Btn>
              </div>
              <p className="relative mt-4 text-[10.5px] text-muted">Up to 25 MB per file · Supported: PDF, XLSX, XLS, DOCX, DOC, CSV, PNG, JPG, WEBP</p>
            </div>

            <div className="border-t border-stone/60 bg-cream/35 px-5 py-3">
              <div className="flex items-start gap-2 text-[11.5px] leading-snug text-muted">
                <Info size={14} className="mt-[1px] shrink-0 text-olive-600" aria-hidden="true" />
                <span>On a phone, “Take photo” opens the camera. The prototype stores a synthetic preview and the captured file name, not a real OCR transcript.</span>
              </div>
            </div>
          </section>

          {/* Queue */}
          <section className="card overflow-hidden" aria-labelledby="queue-title">
            <div className="flex items-center justify-between gap-3 border-b border-stone/60 px-5 py-4">
              <div>
                <p className="eyebrow">Upload queue</p>
                <h2 id="queue-title" className="section-title mt-1">{queue.length} file{queue.length === 1 ? '' : 's'} selected</h2>
              </div>
              {queue.length > 0 && !submitting && (
                <Btn variant="ghost" size="sm" icon={Trash2} onClick={() => setQueue([])}>Clear all</Btn>
              )}
            </div>

            {queue.length === 0 ? (
              <div className="flex flex-col items-center px-5 py-9 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-linen text-muted">
                  <FileText size={20} strokeWidth={1.7} aria-hidden="true" />
                </div>
                <p className="mt-3 font-display text-[13.5px] font-bold text-charcoal">No files selected yet</p>
                <p className="mt-1 max-w-xs text-[12px] leading-relaxed text-muted">Add files above. Each file will show its type, size, duplicate warning and upload status here.</p>
              </div>
            ) : (
              <ul className="divide-y divide-stone/50">
                {queue.map((q) => {
                  const duplicate = Boolean(q.duplicateOf || q.duplicateInBatch);
                  return (
                    <li key={q.key} className="px-5 py-3.5">
                      <div className="flex items-start gap-3">
                        {q.fileType ? <FileTypeIcon type={q.fileType} size="md" /> : (
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-burgundy/10 text-burgundy"><AlertTriangle size={18} /></span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-semibold text-charcoal">{q.name}</p>
                              <p className="mt-0.5 text-[11px] text-muted">{q.sizeKb > 0 ? fmtFileSize(q.sizeKb) : '0 KB'} · {q.fileType ? q.fileType.toUpperCase() : 'Unsupported format'}</p>
                            </div>
                            {!submitting && (
                              <button type="button" onClick={() => removeItem(q.key)} className="icon-btn h-7 w-7 shrink-0 text-muted hover:bg-burgundy/[0.07] hover:text-burgundy" aria-label={`Remove ${q.name}`}>
                                <X size={15} />
                              </button>
                            )}
                          </div>

                          {q.error && (
                            <div className="mt-2 flex items-start justify-between gap-2 rounded-[10px] border border-burgundy/20 bg-burgundy/[0.05] px-2.5 py-2 text-[11.5px] leading-snug text-wine" role="alert">
                              <span className="flex items-start gap-1.5"><AlertTriangle size={13} className="mt-[1px] shrink-0" /> {q.error}</span>
                            </div>
                          )}

                          {duplicate && !q.error && (
                            <div className="mt-2 rounded-[10px] border border-gold/35 bg-gold-light/30 px-2.5 py-2 text-[11.5px] leading-snug text-[#6d5324]">
                              <p className="flex items-start gap-1.5 font-semibold">
                                <AlertTriangle size={13} className="mt-[1px] shrink-0" />
                                {q.duplicateOf ? `Already in the library: “${q.duplicateOf.title}” (v${q.duplicateOf.version}, ${q.duplicateOf.departmentId === 'INST' ? 'Institution' : q.duplicateOf.departmentId}).` : 'The same file name appears more than once in this upload.'}
                              </p>
                              <p className="mt-1 pl-[19px] text-[11px] opacity-90">Remove it, or turn on “Upload duplicates as a new version” in Document details.</p>
                            </div>
                          )}

                          {submitting && (
                            <div className="mt-2.5">
                              <div className="mb-1 flex items-center justify-between text-[10.5px] text-muted">
                                <span className="inline-flex items-center gap-1.5"><Loader2 size={11} className="animate-spin-slow" /> Uploading to local prototype…</span>
                                <span className="tabular">{bump ? 92 : 38}%</span>
                              </div>
                              <ProgressBar value={bump ? 92 : 38} tone="olive" label={`Uploading ${q.name}`} />
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Right: metadata */}
        <div className="min-w-0">
          <section className="card overflow-hidden xl:sticky xl:top-[82px]" aria-labelledby="details-title">
            <div className="border-b border-stone/60 px-5 py-4">
              <p className="eyebrow">Step 2</p>
              <h2 id="details-title" className="section-title mt-1">Document details</h2>
              <p className="mt-1 text-[12px] text-muted">These details apply to every file in this upload. You can refine individual records in the Evidence Library afterwards.</p>
            </div>

            <div className="space-y-4 px-5 py-5">
              <Field label="Document title" htmlFor="up-title" required error={errors.title} hint="For one file this becomes the record title. For several files, each file name is appended.">
                <TextInput id="up-title" value={title} onChange={(e) => { setTitle(e.target.value); setErrors((p) => ({ ...p, title: '' })); }} placeholder="e.g. CO–PO Attainment — Semester 4 (Corrected)" aria-invalid={Boolean(errors.title)} />
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Department" htmlFor="up-dept" required error={errors.dept} hint={isHod ? 'You can upload only for your authorized department.' : undefined}>
                  <SelectInput id="up-dept" value={dept} onChange={(e) => { setDept(e.target.value); setErrors((p) => ({ ...p, dept: '' })); }} disabled={isHod} aria-invalid={Boolean(errors.dept)}>
                    {allowedDepts.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                    {!isHod && <option value="INST">Institution-wide (shared)</option>}
                  </SelectInput>
                </Field>
                <Field label="Academic program" htmlFor="up-program" hint="Derived from the department.">
                  <SelectInput id="up-program" value={dept === 'INST' ? 'inst' : program?.id ?? ''} disabled>
                    {dept === 'INST' ? <option value="inst">Institution-wide evidence</option> : <option value={program?.id}>{program?.name}</option>}
                  </SelectInput>
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Academic year" htmlFor="up-year">
                  <SelectInput id="up-year" value={state.selectedAcademicYear} disabled>
                    <option value="2025-26">2025–26 (active cycle)</option>
                  </SelectInput>
                </Field>
                <Field label="Semester" htmlFor="up-semester">
                  <SelectInput id="up-semester" value={semester} onChange={(e) => setSemester(e.target.value)}>
                    {SEMESTERS.map((s) => <option key={s} value={s}>{s}</option>)}
                  </SelectInput>
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Evidence date" htmlFor="up-date" required error={errors.evidenceDate} hint="Date printed on the source document.">
                  <TextInput id="up-date" type="date" value={evidenceDate} max="2026-12-15" onChange={(e) => { setEvidenceDate(e.target.value); setErrors((p) => ({ ...p, evidenceDate: '' })); }} aria-invalid={Boolean(errors.evidenceDate)} />
                </Field>
                <Field label="Document category" htmlFor="up-category" required error={errors.category}>
                  <SelectInput id="up-category" value={category} onChange={(e) => { setCategory(e.target.value); setErrors((p) => ({ ...p, category: '' })); }}>
                    {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </SelectInput>
                </Field>
              </div>

              <Field label="Related open gap" htmlFor="up-gap" hint="Optional. “Auto-detect” links corrected or replacement files to a matching open gap in this department.">
                <div className="relative">
                  <Link2 size={15} className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-muted" aria-hidden="true" />
                  <SelectInput id="up-gap" value={gapId} onChange={(e) => setGapId(e.target.value)} className="pl-9">
                    <option value="auto">Auto-detect from file name (recommended)</option>
                    {openGaps.map((g) => (
                      <option key={g.id} value={g.id}>{g.id} · {g.criterionId} · {g.title}</option>
                    ))}
                  </SelectInput>
                </div>
              </Field>

              <Field label="Description (optional)" htmlFor="up-desc" hint="Add context for the reviewer — what changed, who signed it, or why it is being submitted.">
                <TextArea id="up-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Corrected Semester 4 CO–PO workbook. CO2 recomputed using the approved weighted method with a signed calculation note." />
              </Field>

              <div className="rounded-[14px] border border-stone/70 bg-cream/55 p-3.5">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={allowVersion}
                    onChange={(e) => { setAllowVersion(e.target.checked); setFormError(''); }}
                    className="mt-1 h-4 w-4 shrink-0 accent-[#556B2F]"
                  />
                  <span>
                    <span className="block font-display text-[12.5px] font-bold text-charcoal">Upload duplicates as a new version</span>
                    <span className="mt-0.5 block text-[11.5px] leading-relaxed text-muted">Keeps the earlier file as history, creates a new version and flags a possible version conflict for review. Nothing is overwritten.</span>
                  </span>
                </label>
              </div>

              <div className="rounded-[14px] border border-olive-100 bg-olive-50/60 px-3.5 py-3">
                <p className="flex items-start gap-2 text-[11.5px] leading-relaxed text-olive-900">
                  <ShieldCheck size={14} className="mt-[2px] shrink-0" aria-hidden="true" />
                  <span><strong className="font-semibold">What happens next:</strong> validation → simulated text extraction → simulated OCR if image → classification suggestion → human review. AI suggestions never count as verified evidence automatically.</span>
                </p>
              </div>

              {formError && (
                <div role="alert" className="flex items-start gap-2 rounded-[13px] border border-burgundy/25 bg-burgundy/[0.06] px-3.5 py-3 text-[12px] font-medium leading-snug text-wine">
                  <AlertTriangle size={15} className="mt-[1px] shrink-0" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex flex-col gap-2 border-t border-stone/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[11px] text-muted">All files are synthetic demonstration records.</p>
                <Btn type="submit" variant="primary" size="lg" disabled={submitting || queue.length === 0} icon={submitting ? undefined : UploadCloud}>
                  {submitting ? (
                    <><Loader2 size={16} className="animate-spin-slow" /> Uploading…</>
                  ) : (
                    <>Upload &amp; start processing{queue.length > 0 ? ` (${queue.length})` : ''}</>
                  )}
                </Btn>
              </div>
            </div>
          </section>
        </div>
      </form>

      {/* Success confirmation */}
      <Modal
        open={successOpen}
        onClose={() => setSuccessOpen(false)}
        title="Files entered the processing pipeline"
        description="Upload accepted. Each file now moves through the deterministic demonstration stages and stops for human review."
        size="md"
        footer={
          <>
            <Btn variant="ghost" onClick={() => setSuccessOpen(false)}>Upload more evidence</Btn>
            <Btn variant="primary" iconRight={ArrowRight} onClick={() => { setSuccessOpen(false); navigate('/queue'); }}>
              Open processing queue
            </Btn>
          </>
        }
      >
        <div className="flex items-center gap-3 rounded-[15px] border border-sage bg-sage/35 px-3.5 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-forest text-ivory"><CheckCircle2 size={20} /></span>
          <div>
            <p className="font-display text-[13px] font-bold text-forest">{submitted.length} file{submitted.length === 1 ? '' : 's'} accepted for processing</p>
            <p className="mt-0.5 text-[11.5px] leading-snug text-forest/80">Uploaded by {user.name}. Evidence is not verified yet.</p>
          </div>
        </div>
        {submittedGapNote && (
          <div className="mt-3 flex items-start gap-2 rounded-[13px] border border-gold-light bg-gold-light/35 px-3.5 py-2.5 text-[11.5px] leading-snug text-[#6d5324]">
            <Link2 size={14} className="mt-[2px] shrink-0" aria-hidden="true" />
            <span>A corrected or replacement file was linked to <strong className="font-bold">{submittedGapNote}</strong>. Verify it in Classification Review, then resolve the gap from Gap analysis.</span>
          </div>
        )}
        <ul className="mt-4 space-y-2">
          {submitted.map((s) => (
            <li key={s.id} className="flex items-start gap-3 rounded-[13px] border border-stone/65 bg-cream/45 px-3 py-2.5">
              <FileTypeIcon type={s.fileType} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] font-semibold text-charcoal">{s.title}</p>
                <p className="mt-0.5 truncate text-[11px] text-muted">{s.fileName}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <Badge tone="olive">{s.criterionId} · {CRITERION_MAP[s.criterionId].shortName}</Badge>
                  <Badge tone="neutral">{s.confidence}% similarity</Badge>
                  {s.supportsGapId && <Badge tone="gold">Linked · {s.supportsGapId}</Badge>}
                </div>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-[11px] leading-relaxed text-muted">
          Similarity and classification are simulated for this prototype. The file waits in Classification Review until a coordinator accepts, corrects or rejects the suggestion.
        </p>
      </Modal>

      {/* live region for form errors */}
      <div className="sr-only" aria-live="polite">{formError}</div>
    </div>
  );
}

function buildExcerpt(input: {
  title: string;
  fileName: string;
  dept: string;
  criterionId: CriterionId;
  subItem: string;
  linkedGapTitle?: string;
  corrected: boolean;
  isImage: boolean;
  category: string;
}) {
  const deptLine = input.dept === 'INST' ? 'INSTITUTION-WIDE' : `${input.dept} DEPARTMENT`;
  if (input.criterionId === 'C3' && input.corrected) {
    return `DEMO POLYTECHNIC · ${deptLine}
COURSE OUTCOME ATTAINMENT REPORT — CORRECTED SUBMISSION
Academic year 2025–26 · ${input.subItem}

CO1  78%   Target 65%   Met
CO2  82%   Target 65%   Met (recalculated using the approved weighted average of internal assessment and end-semester marks)
CO3  74%   Target 65%   Met
CO4  69%   Target 65%   Met

Method note: CO2 is now computed from the approved weighted method. The earlier best-of-two-attempts calculation has been removed. A signed calculation note from the course coordinator is attached on page 4.

Linked corrective action: ${input.linkedGapTitle ?? 'Attainment consistency review'}.
Synthetic demonstration preview generated for ${input.fileName}. The prototype does not read the original binary file.`;
  }
  if (input.isImage) {
    return `DEMO POLYTECHNIC · ${deptLine}
SIMULATED OCR PREVIEW · CAPTURED IMAGE

Source file: ${input.fileName}
Category: ${input.category}
Suggested sub-item: ${input.subItem}

The captured page appears to contain a signed academic record with a heading block and a table of entries. OCR text is simulated for this prototype; no character recognition was actually performed. A reviewer must compare the original image with the extracted details before verifying the record.

Synthetic demonstration preview.`;
  }
  return `DEMO POLYTECHNIC · ${deptLine}
${CRITERION_MAP[input.criterionId].name.toUpperCase()}

Document: ${input.title}
Source file: ${input.fileName}
Suggested sub-item: ${input.subItem}

This synthetic demonstration record was created through the Evident upload workflow. The extracted preview below summarises the expected structure of a ${input.category.toLowerCase()} for this criterion. The prototype does not read the original binary file and does not run a real language model.

Linked corrective action: ${input.linkedGapTitle ?? 'None specified — auto-detect was used.'}

A human reviewer must confirm or correct the classification before this file counts as verified evidence.`;
}
