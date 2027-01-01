import { useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Camera,
  FileUp,
  Info,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
  XCircle,
} from '../components/icons';
import { Badge, Btn, Callout, FileTypeIcon, PageHead } from '../components/ui';
import { uploadForm, errorMessage, ApiError } from '../lib/api';
import { useStore } from '../lib/store';
import { cn, fmtBytes } from '../lib/utils';

interface QueueItem {
  id: string;
  file: File;
  status: 'pending' | 'uploading' | 'done' | 'error' | 'cancelled';
  progress: number;
  error?: string;
  duplicate?: boolean;
  docId?: string | null;
}

interface UploadResult {
  results: { fileName: string; ok: boolean; error: string; docId?: string | null; duplicate?: boolean; duplicateOf?: string | null }[];
  summary: { total: number; accepted: number; failed: number; duplicates: number };
}

const ACCEPT = '.pdf,.docx,.xlsx,.csv,.png,.jpg,.jpeg';
const MAX_MB = 25;

function prettyTitle(name: string) {
  return name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export default function Upload() {
  const { state, currentUser, refresh, toast } = useStore();
  const user = currentUser!;
  const isHod = user.role === 'hod';
  const departments = useMemo(
    () => (isHod ? state.departments.filter((d) => d.id === user.departmentId) : state.departments),
    [state.departments, isHod, user.departmentId],
  );

  const [departmentId, setDepartmentId] = useState(isHod ? (user.departmentId ?? '') : (state.departments[0]?.id ?? ''));
  const [academicYear, setAcademicYear] = useState(state.selectedAcademicYear || '2025-26');
  const [category, setCategory] = useState('Course file');
  const [semester, setSemester] = useState('');
  const [evidenceDate, setEvidenceDate] = useState('');
  const [description, setDescription] = useState('');
  const [gapId, setGapId] = useState('');
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [optimizePhotos, setOptimizePhotos] = useState(false);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState(0);
  const [summary, setSummary] = useState<UploadResult['summary'] | null>(null);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);

  async function optimizeImage(file: File): Promise<File> {
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size < 1.5 * 1024 * 1024) return file;
    try {
      const bitmap = await createImageBitmap(file);
      const maxEdge = 2400;
      const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
      if (!blob || blob.size >= file.size) return file;
      return new File([blob], file.name, { type: 'image/jpeg', lastModified: file.lastModified });
    } catch {
      return file;
    }
  }

  const deptGaps = state.gaps.filter((g) => g.departmentId === departmentId && g.status !== 'resolved');

  function addFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList);
    if (!incoming.length) return;
    setError('');
    setSummary(null);
    setItems((prev) => {
      const existing = new Set(prev.map((i) => `${i.file.name}:${i.file.size}:${i.file.lastModified}`));
      const next: QueueItem[] = [];
      for (const f of incoming) {
        const key = `${f.name}:${f.size}:${f.lastModified}`;
        if (existing.has(key)) continue;
        existing.add(key);
        next.push({ id: `${key}:${Math.random().toString(36).slice(2, 8)}`, file: f, status: 'pending', progress: 0 });
      }
      return [...prev, ...next];
    });
  }

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    if (e.target.files) addFiles(e.target.files);
    e.target.value = '';
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
  }

  function removeItem(id: string) {
    setItems((prev) => prev.filter((i) => i.id !== id));
  }

  function clearFinished() {
    setItems((prev) => prev.filter((i) => i.status === 'pending' || i.status === 'error' || i.status === 'uploading'));
    setSummary(null);
  }

  async function runBatch(targets: QueueItem[]) {
    if (!departmentId) {
      setError('Choose a department before uploading.');
      return;
    }
    const files = optimizePhotos ? await Promise.all(targets.map((t) => optimizeImage(t.file))) : targets.map((t) => t.file);
    const targetIds = new Set(targets.map((t) => t.id));
    setError('');
    setBatchBusy(true);
    setBatchProgress(0);
    setItems((prev) => prev.map((i) => (targetIds.has(i.id) ? { ...i, status: 'uploading', progress: 0, error: undefined, duplicate: false } : i)));

    const form = new FormData();
    for (const f of files) form.append('files', f, f.name);
    form.append('departmentId', departmentId);
    form.append('academicYear', academicYear);
    form.append('category', category);
    form.append('semester', semester);
    form.append('evidenceDate', evidenceDate);
    form.append('description', description);
    form.append('gapId', gapId);
    form.append('allowDuplicate', String(allowDuplicate));
    form.append(
      'items',
      JSON.stringify(files.map((f) => ({ fileName: f.name, title: prettyTitle(f.name) }))),
    );

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await uploadForm<UploadResult>(
        '/api/evidence/upload',
        form,
        (pct) => {
          setBatchProgress(pct);
          setItems((prev) => prev.map((i) => (targetIds.has(i.id) ? { ...i, progress: pct } : i)));
        },
        controller.signal,
      );
      const byName = new Map<string, UploadResult['results'][number]>();
      for (const r of res.results) {
        if (!byName.has(r.fileName)) byName.set(r.fileName, r);
      }
      setItems((prev) =>
        prev.map((i) => {
          if (!targetIds.has(i.id)) return i;
          const r = res.results.find((x) => x.fileName === i.file.name);
          if (!r) return { ...i, status: 'error', error: 'The server did not return a result for this file.', progress: 0 };
          return r.ok
            ? { ...i, status: 'done', progress: 100, docId: r.docId, error: undefined, duplicate: false }
            : { ...i, status: 'error', progress: 0, error: r.error, duplicate: r.duplicate, docId: r.duplicateOf };
        }),
      );
      setSummary(res.summary);
      if (res.summary.accepted > 0) {
        toast(`${res.summary.accepted} file${res.summary.accepted === 1 ? '' : 's'} uploaded and queued for processing.`);
        await refresh();
      }
    } catch (err) {
      const cancelled = err instanceof ApiError && err.message === 'Upload cancelled.';
      const message = cancelled ? 'Upload cancelled by user.' : errorMessage(err);
      setItems((prev) =>
        prev.map((i) => (targetIds.has(i.id) ? { ...i, status: cancelled ? 'cancelled' : 'error', error: message } : i)),
      );
      if (!cancelled) setError(message);
    } finally {
      abortRef.current = null;
      setBatchBusy(false);
    }
  }

  function cancelBatch() {
    abortRef.current?.abort();
  }

  function startUpload() {
    const pending = items.filter((i) => i.status === 'pending');
    if (!pending.length) {
      setError('Add at least one file to upload.');
      return;
    }
    void runBatch(pending);
  }

  function retryFailed() {
    const failed = items.filter((i) => i.status === 'error' || i.status === 'cancelled');
    if (failed.length) void runBatch(failed);
  }

  const pendingCount = items.filter((i) => i.status === 'pending').length;
  const failedCount = items.filter((i) => i.status === 'error' || i.status === 'cancelled').length;
  const doneCount = items.filter((i) => i.status === 'done').length;
  const totalBytes = items.reduce((a, i) => a + i.file.size, 0);

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Evidence management"
        title="Upload evidence"
        description="Upload one or many files in a batch. Every file is validated, stored in protected storage and queued for real extraction and quality checks on the server."
        actions={<Badge tone="olive" className="bg-ivory/80">Bulk upload · real server processing</Badge>}
      />

      <Callout tone="info" title="What happens after upload">
        Files are checked for type, size, empty content and duplicates. Text is extracted from PDF, DOCX, XLSX, CSV and images. A rule-based classifier suggests a criterion, and a quality check lists concrete issues (blur, missing text, expired date, low extractable text). Nothing becomes verified evidence until a coordinator reviews it.
      </Callout>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(300px,0.75fr)]">
        <div className="space-y-5">
          <section className="card p-5 sm:p-6">
            <h2 className="section-title">1 · Upload details</h2>
            <p className="mt-1 text-[12px] text-muted">These values apply to every file in this batch. Individual file titles are taken from the file name and can be edited later.</p>
            <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <div>
                <label className="field-label" htmlFor="up-dept">Department</label>
                <select id="up-dept" className="input" value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setGapId(''); }} disabled={isHod}>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.shortName} — {d.name}</option>)}
                </select>
                {isHod && <p className="mt-1 text-[10.5px] text-muted">Department Heads upload for their own department only.</p>}
              </div>
              <div>
                <label className="field-label" htmlFor="up-year">Academic year</label>
                <select id="up-year" className="input" value={academicYear} onChange={(e) => setAcademicYear(e.target.value)}>
                  {Array.from(new Set([state.selectedAcademicYear, '2025-26', '2024-25'])).map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="up-cat">Category</label>
                <select id="up-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
                  {['Course file', 'Exam record', 'Question bank', 'Lab manual', 'Faculty record', 'Placement', 'Result analysis', 'Student project', 'Policy', 'Other'].map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="up-sem">Semester / term (optional)</label>
                <input id="up-sem" className="input" value={semester} onChange={(e) => setSemester(e.target.value)} placeholder="e.g. Sem V" />
              </div>
              <div>
                <label className="field-label" htmlFor="up-date">Evidence date on document (optional)</label>
                <input id="up-date" type="date" className="input" value={evidenceDate} onChange={(e) => setEvidenceDate(e.target.value)} />
              </div>
              <div>
                <label className="field-label" htmlFor="up-gap">Link to an open gap (optional)</label>
                <select id="up-gap" className="input" value={gapId} onChange={(e) => setGapId(e.target.value)}>
                  <option value="">No gap link</option>
                  {deptGaps.map((g) => <option key={g.id} value={g.id}>{g.id} — {g.title}</option>)}
                </select>
              </div>
            </div>
            <div className="mt-3.5">
              <label className="field-label" htmlFor="up-desc">Batch description (optional)</label>
              <textarea id="up-desc" className="input min-h-[74px]" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short note about this set of documents" />
            </div>
            <label className="mt-3 flex items-start gap-2 text-[11.5px] text-charcoal">
              <input type="checkbox" checked={allowDuplicate} onChange={(e) => setAllowDuplicate(e.target.checked)} className="mt-0.5" />
              <span>Keep byte-identical files as a new version instead of rejecting them as duplicates. A conflict is still recorded for reviewer decision.</span>
            </label>
          </section>

          <section className="card p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="section-title">2 · Choose files</h2>
                <p className="mt-1 text-[12px] text-muted">Drag and drop multiple files or use the file picker. Supported: PDF, DOCX, XLSX, CSV, PNG, JPG. Maximum {MAX_MB} MB per file.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Btn variant="secondary" size="sm" icon={FileUp} onClick={() => inputRef.current?.click()} disabled={batchBusy}>Browse files</Btn>
                <Btn variant="secondary" size="sm" icon={Camera} onClick={() => cameraRef.current?.click()} disabled={batchBusy}>Take photo</Btn>
              </div>
            </div>
            <input ref={inputRef} type="file" multiple accept={ACCEPT} className="sr-only" onChange={onPick} aria-label="Choose evidence files" />
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={onPick} aria-label="Take a photo of evidence with the device camera" />
            <label className="mt-3 flex items-start gap-2 text-[11.5px] text-charcoal">
              <input type="checkbox" checked={optimizePhotos} onChange={(e) => setOptimizePhotos(e.target.checked)} className="mt-0.5" />
              <span>Optimise large photos for slow connections. Images over 1.5 MB are resized to a maximum 2400 px edge as a high-quality JPEG (90%) before upload. The original file stays on your device. Leave this off when you need to upload the original scan unchanged.</span>
            </label>
            <div
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              className={cn(
                'mt-4 flex flex-col items-center justify-center rounded-panel border-2 border-dashed px-4 py-9 text-center transition-colors',
                dragOver ? 'border-olive-500 bg-olive-50/70' : 'border-stone bg-cream/40',
              )}
            >
              <UploadCloud size={28} className="text-olive-600" aria-hidden="true" />
              <p className="mt-2 font-display text-[13px] font-bold text-charcoal">Drop files here to add them to the batch</p>
              <p className="mt-1 text-[11px] text-muted">You can add more files before starting the upload. Nothing is sent until you press Upload.</p>
            </div>

            {error && (
              <div role="alert" className="mt-3 flex items-start gap-2 rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {items.length > 0 && (
              <div className="mt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted">
                  <span>{items.length} file{items.length === 1 ? '' : 's'} · {fmtBytes(totalBytes)} · {doneCount} uploaded · {failedCount} failed · {pendingCount} waiting</span>
                  {!batchBusy && (doneCount > 0 || failedCount > 0) && (
                    <button type="button" className="link text-[11.5px]" onClick={clearFinished}>Clear completed and failed</button>
                  )}
                </div>
                <ul className="mt-2 space-y-2">
                  {items.map((it) => (
                    <li key={it.id} className="rounded-control border border-stone/70 bg-ivory px-3 py-2.5">
                      <div className="flex items-start gap-2.5">
                        <FileTypeIcon type={it.file.name.split('.').pop()?.toLowerCase() === 'pdf' ? 'pdf' : /xlsx?|csv/.test(it.file.name.split('.').pop()?.toLowerCase() ?? '') ? 'xlsx' : /docx?/.test(it.file.name.split('.').pop()?.toLowerCase() ?? '') ? 'docx' : 'image'} size="md" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate font-display text-[12px] font-bold text-charcoal">{it.file.name}</p>
                            <span className="text-[10.5px] text-muted">{fmtBytes(it.file.size)}</span>
                            {it.status === 'pending' && <Badge tone="neutral">Waiting</Badge>}
                            {it.status === 'uploading' && <Badge tone="olive"><Loader2 size={11} className="animate-spin" /> Uploading {it.progress}%</Badge>}
                            {it.status === 'done' && <Badge tone="sage"><CheckCircle2 size={11} /> Uploaded</Badge>}
                            {it.status === 'error' && <Badge tone="danger"><XCircle size={11} /> Failed</Badge>}
                            {it.status === 'cancelled' && <Badge tone="neutral">Cancelled</Badge>}
                          </div>
                          {it.status === 'uploading' && (
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-stone/60">
                              <div className="h-full rounded-full bg-olive-600 transition-all" style={{ width: `${it.progress}%` }} />
                            </div>
                          )}
                          {it.error && <p className={cn('mt-1 text-[11px] leading-snug', it.duplicate ? 'text-[#6d5324]' : 'text-wine')}>{it.error}</p>}
                          {it.status === 'done' && it.docId && (
                            <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                              <span>Queued for extraction, quality checks and classification.</span>
                              <Link className="link" to={`/queue?doc=${it.docId}`}>Track in processing queue</Link>
                              {it.duplicate && <span className="text-[#6d5324]">Stored as a new version; a conflict was logged.</span>}
                            </p>
                          )}
                        </div>
                        {it.status !== 'uploading' && (
                          <button type="button" aria-label={`Remove ${it.file.name}`} className="icon-btn h-7 w-7 shrink-0" onClick={() => removeItem(it.id)} disabled={batchBusy}>
                            {it.status === 'pending' ? <X size={14} /> : <Trash2 size={14} />}
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>

                {batchBusy && (
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-olive-800">
                      <span>Uploading batch… {batchProgress}%</span>
                      <button type="button" className="link" onClick={cancelBatch}>Cancel upload</button>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-stone/60">
                      <div className="h-full rounded-full bg-olive-600 transition-all" style={{ width: `${batchProgress}%` }} />
                    </div>
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Btn variant="primary" icon={UploadCloud} onClick={startUpload} disabled={batchBusy || pendingCount === 0}>
                    Upload {pendingCount > 0 ? `${pendingCount} file${pendingCount === 1 ? '' : 's'}` : 'files'}
                  </Btn>
                  {failedCount > 0 && (
                    <Btn variant="secondary" icon={RotateCcw} onClick={retryFailed} disabled={batchBusy}>Retry failed ({failedCount})</Btn>
                  )}
                  <Link to="/queue" className="btn btn-ghost btn-sm">Go to processing queue</Link>
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="space-y-5">
          {summary && (
            <section className="card p-5">
              <h2 className="section-title">Batch summary</h2>
              <p className="mt-1 text-[11.5px] text-muted">Result returned by the server for this batch.</p>
              <dl className="mt-3 grid grid-cols-2 gap-2.5">
                {[
                  ['Total files', summary.total],
                  ['Accepted', summary.accepted],
                  ['Failed / rejected', summary.failed],
                  ['Duplicates', summary.duplicates],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-control border border-stone/70 bg-cream/40 px-3 py-2.5">
                    <dt className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">{label}</dt>
                    <dd className="mt-0.5 font-display text-[20px] font-extrabold text-charcoal">{value}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link to="/queue" className="btn btn-secondary btn-sm">Processing queue</Link>
                <Link to="/evidence" className="btn btn-ghost btn-sm">Evidence library</Link>
              </div>
            </section>
          )}

          <section className="card p-5">
            <div className="flex items-start gap-2">
              <ShieldCheck size={17} className="mt-0.5 shrink-0 text-olive-600" aria-hidden="true" />
              <div>
                <h2 className="section-title">Upload rules</h2>
                <ul className="mt-2 space-y-1.5 text-[11.5px] leading-relaxed text-muted">
                  <li>• Accepted formats: PDF, DOCX, XLSX, CSV, PNG, JPG. File contents are checked, not only the extension.</li>
                  <li>• Files above {MAX_MB} MB or empty files are rejected individually; valid files in the same batch still upload.</li>
                  <li>• Byte-identical files are flagged as duplicates unless you allow a new version.</li>
                  <li>• Uploaded files are stored under protected server storage and served only to authenticated users.</li>
                  <li>• Extraction, OCR (when available) and classification run in the background. OCR is available only when Tesseract is installed on the server.</li>
                </ul>
              </div>
            </div>
            <p className="mt-3 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
              <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
              An upload never verifies itself. A coordinator must review the extracted details before a document counts toward readiness.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
