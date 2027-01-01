import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  Download,
  FileSpreadsheet,
  Info,
  RefreshCw,
  Save,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { Badge, Btn, Callout, EmptyState, Field, PageHead, SelectInput } from '../components/ui';
import { api, downloadFile, errorMessage } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useStore } from '../lib/store';
import { cn } from '../lib/utils';

type AttRecord = {
  id: string; code: string; kind: 'CO' | 'PO' | 'PSO'; name: string; target: number | null;
  internalScore: number | null; endSemScore: number | null; indirectScore: number | null;
  reportedScore: number | null; calculatedScore: number | null; sourceRef: string; note: string;
};
type AttMapping = { id: number; coCode: string; outcomeCode: string; outcomeKind: string; strength: number; sourceRef: string };
type AttFinding = { id: string; outcomeCode: string; category: string; severity: string; message: string; recommendation: string; field: string; createdAt: string };
type AttDataset = {
  id: string; departmentId: string; programmeId: string; courseCode: string; courseName: string; semester: string;
  academicYear: string; frameworkId: string; methodName: string; internalWeight: number; endSemWeight: number; indirectWeight: number;
  target: number; rounding: string; sourceFileName: string; hasStoredFile: boolean; evidenceDocId: string | null;
  status: string; validationSummary: { findingCount?: number; severityCounts?: Record<string, number>; outcomesChecked?: number; outcomesCalculated?: number; meanCalculated?: number | null; inconsistentOutcomeCount?: number };
  notes: string; uploadedBy: string; updatedBy: string; createdAt: string; updatedAt: string;
  records: AttRecord[]; mappings: AttMapping[]; findings: AttFinding[];
};
type Overview = {
  datasets: AttDataset[]; departments: { id: string; name: string; code: string }[];
  methods: { name: string; internalWeight: number; endSemWeight: number; indirectWeight: number; note: string }[];
  totals: { datasets: number; outcomes: number; findings: number; highSeverity: number; needsCorrection: number; consistent: number };
};

const SEV_TONE: Record<string, 'sage' | 'olive' | 'gold' | 'danger' | 'neutral'> = {
  critical: 'danger', high: 'danger', medium: 'gold', low: 'neutral',
};
const STATUS_TONE: Record<string, 'sage' | 'gold' | 'danger' | 'neutral'> = {
  consistent: 'sage', needs_review: 'gold', needs_correction: 'danger',
};
const numberOrNull = (v: string) => (v.trim() === '' ? null : Number(v.replace(/[०-९]/g, (c) => String('०१२३४५६७८९'.indexOf(c)))));

export default function Attainment() {
  const { state, currentUser, toast } = useStore();
  const { lang } = useI18n();
  const user = currentUser!;
  const canEdit = ['admin', 'coordinator', 'hod', 'faculty'].includes(user.role);
  const isHod = user.role === 'hod';
  const fileRef = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<Overview | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [edits, setEdits] = useState<Record<string, { internal: string; end: string; reported: string }>>({});
  const [form, setForm] = useState({
    departmentId: isHod ? user.departmentId ?? 'CSE' : 'CSE', courseCode: '', courseName: '',
    semester: 'Semester 4', academicYear: '2025-26', methodName: 'Weighted 30% internal + 70% end-semester',
    internalWeight: '0.30', endWeight: '0.70', indirectWeight: '0.0', target: '65', rounding: 'nearest_integer',
  });
  const [file, setFile] = useState<File | null>(null);

  const load = useCallback(async (keepId?: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await api<Overview>('/api/attainment/overview');
      setData(res);
      setSelectedId((prev) => {
        const want = keepId || prev;
        if (want && res.datasets.some((d) => d.id === want)) return want;
        return res.datasets[0]?.id ?? '';
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const selected = useMemo(() => data?.datasets.find((d) => d.id === selectedId) ?? null, [data, selectedId]);
  const coRecords = useMemo(() => selected?.records.filter((r) => r.kind === 'CO') ?? [], [selected]);
  const outcomeRecords = useMemo(() => selected?.records.filter((r) => r.kind !== 'CO') ?? [], [selected]);
  const mapCols = useMemo(() => Array.from(new Set((selected?.mappings ?? []).map((m) => m.outcomeCode))).sort(), [selected]);

  useEffect(() => {
    if (!selected) { setEdits({}); return; }
    const next: typeof edits = {};
    for (const r of selected.records.filter((x) => x.kind === 'CO')) {
      next[r.id] = { internal: r.internalScore === null ? '' : String(r.internalScore), end: r.endSemScore === null ? '' : String(r.endSemScore), reported: r.reportedScore === null ? '' : String(r.reportedScore) };
    }
    setEdits(next);
  }, [selected?.id, selected?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  async function importWorkbook() {
    if (!file) { toast('Choose an attainment workbook (.xlsx or .csv).', 'error'); return; }
    setBusy('import');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('department_id', form.departmentId);
      fd.append('programme_id', 'ALL');
      fd.append('course_code', form.courseCode);
      fd.append('course_name', form.courseName);
      fd.append('semester', form.semester);
      fd.append('academic_year', form.academicYear);
      fd.append('method_name', form.methodName);
      fd.append('internal_weight', form.internalWeight);
      fd.append('end_sem_weight', form.endWeight);
      fd.append('indirect_weight', form.indirectWeight);
      fd.append('target', form.target);
      fd.append('rounding', form.rounding);
      const created = await api<AttDataset>('/api/attainment/import', { method: 'POST', formData: fd });
      toast('Workbook parsed and attainment recalculated from actual input values.');
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      await load(created.id);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally { setBusy(''); }
  }

  async function recalc(id: string) {
    setBusy('recalc');
    try {
      await api(`/api/attainment/datasets/${id}/recalculate`, { method: 'POST' });
      toast('Attainment recalculated and validation findings refreshed.');
      await load(id);
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setBusy(''); }
  }

  async function saveRecord(dsId: string, rec: AttRecord) {
    const e = edits[rec.id];
    if (!e) return;
    setBusy(`rec-${rec.id}`);
    try {
      await api(`/api/attainment/datasets/${dsId}/records/${rec.id}`, {
        method: 'PATCH',
        body: { internalScore: numberOrNull(e.internal), endSemScore: numberOrNull(e.end), reportedScore: numberOrNull(e.reported) },
      });
      toast('Attainment record corrected and recalculated.');
      await load(dsId);
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setBusy(''); }
  }

  async function setMapping(dsId: string, coCode: string, outcomeCode: string, strength: number) {
    setBusy(`map-${coCode}-${outcomeCode}`);
    try {
      await api(`/api/attainment/datasets/${dsId}/mappings`, { method: 'POST', body: { coCode, outcomeCode, strength } });
      toast('Mapping strength saved and aggregation recalculated.');
      await load(dsId);
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setBusy(''); }
  }

  async function applyToScoring(id: string) {
    setBusy('apply');
    try {
      const res = await api<{ applied: { key: string; value: number }[]; frameworkId: string }>(`/api/attainment/datasets/${id}/apply-scoring`, { method: 'POST' });
      toast(`Attainment applied to ${res.applied.map((a) => `${a.key}=${a.value}`).join(', ')} in ${res.frameworkId}.`);
      await load(id);
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setBusy(''); }
  }

  async function downloadWorkbook(ds: AttDataset) {
    try { await downloadFile(`/api/attainment/datasets/${ds.id}/download`, ds.sourceFileName || 'attainment.xlsx'); }
    catch (err) { toast(errorMessage(err), 'error'); }
  }

  return (
    <div className="space-y-5" data-lang={lang}>
      <PageHead
        eyebrow="Accreditation intelligence"
        title="Attainment validator"
        description="Import actual CO-PO-PSO workbooks, recalculate attainment with the configured method, detect inconsistent data and persist every finding."
        actions={<Badge tone={data && data.totals.highSeverity > 0 ? 'gold' : 'sage'} dot className="bg-ivory/80">{selected?.status?.replace(/_/g, ' ') ?? 'Loading'}</Badge>}
      />

      <Callout tone="warning" title="Configured method must be confirmed by the institution">
        CO attainment = internal weight × internal score + end-semester weight × end-semester score (+ indirect weight if configured), rounded as selected. CO-PO-PSO aggregation is the mapping-strength-weighted average of recalculated CO scores. The default 30/70 method is a synthetic demonstration methodology, not an approved institutional policy. Unsupported or missing values are never assumed.
      </Callout>

      {/* Import */}
      {canEdit && (
        <section className="card p-4 sm:p-5" aria-labelledby="att-import-title">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="eyebrow">Workbook import</p>
              <h2 id="att-import-title" className="section-title mt-1">Import attainment spreadsheet</h2>
            </div>
            <FileSpreadsheet size={18} className="text-olive-600" aria-hidden="true" />
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Field label="Department" htmlFor="att-dept"><SelectInput id="att-dept" value={form.departmentId} disabled={isHod} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="h-10 text-[12.5px]">
              {(data?.departments ?? state.departments.map((d) => ({ id: d.id, name: d.name, code: d.id }))).filter((d) => !isHod || d.id === user.departmentId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </SelectInput></Field>
            <Field label="Course code" htmlFor="att-code"><input id="att-code" className="input h-10 text-[12.5px]" value={form.courseCode} onChange={(e) => setForm({ ...form, courseCode: e.target.value })} placeholder="e.g. 22317" /></Field>
            <Field label="Course name" htmlFor="att-name"><input id="att-name" className="input h-10 text-[12.5px]" value={form.courseName} onChange={(e) => setForm({ ...form, courseName: e.target.value })} placeholder="e.g. Data Structures" /></Field>
            <Field label="Academic year" htmlFor="att-year"><input id="att-year" className="input h-10 text-[12.5px]" value={form.academicYear} onChange={(e) => setForm({ ...form, academicYear: e.target.value })} /></Field>
            <Field label="Semester" htmlFor="att-sem"><SelectInput id="att-sem" value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })} className="h-10 text-[12.5px]">
              {['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6'].map((s) => <option key={s}>{s}</option>)}
            </SelectInput></Field>
            <Field label="Internal weight" htmlFor="att-iw"><input id="att-iw" inputMode="decimal" className="input h-10 text-[12.5px]" value={form.internalWeight} onChange={(e) => setForm({ ...form, internalWeight: e.target.value })} /></Field>
            <Field label="End-semester weight" htmlFor="att-ew"><input id="att-ew" inputMode="decimal" className="input h-10 text-[12.5px]" value={form.endWeight} onChange={(e) => setForm({ ...form, endWeight: e.target.value })} /></Field>
            <Field label="Target %" htmlFor="att-target"><input id="att-target" inputMode="decimal" className="input h-10 text-[12.5px]" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} /></Field>
            <Field label="Rounding" htmlFor="att-round"><SelectInput id="att-round" value={form.rounding} onChange={(e) => setForm({ ...form, rounding: e.target.value })} className="h-10 text-[12.5px]">
              <option value="nearest_integer">Nearest integer</option>
              <option value="two_decimals">Two decimals</option>
            </SelectInput></Field>
            <Field label="Workbook (.xlsx or .csv)" htmlFor="att-file" className="md:col-span-2 xl:col-span-3">
              <input ref={fileRef} id="att-file" type="file" accept=".xlsx,.xlsm,.csv" className="block w-full rounded-control border border-stone/70 bg-ivory px-2.5 py-2 text-[12px]" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </Field>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Btn variant="primary" icon={UploadCloud} onClick={() => void importWorkbook()} disabled={busy === 'import' || !file}>{busy === 'import' ? 'Parsing workbook…' : 'Import and recalculate'}</Btn>
            <span className="text-[11px] text-muted">Expected columns: CO Code, CO Statement, Internal, End Semester, Indirect, Reported, Target and mapping columns PO1..PO5 / PSO1..PSO2. A separate sheet with CO, Outcome, Strength is also accepted.</span>
          </div>
        </section>
      )}

      {error && <div role="alert" className="rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">{error}</div>}

      {loading && !data ? <div className="card h-40 animate-pulse" /> : data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {[
              { label: 'Datasets stored', value: String(data.totals.datasets), icon: FileSpreadsheet, cls: 'bg-ivory border-stone/70 text-charcoal' },
              { label: 'Course outcomes checked', value: String(data.totals.outcomes), icon: Calculator, cls: 'bg-ivory border-stone/70 text-charcoal' },
              { label: 'Findings persisted', value: String(data.totals.findings), icon: Info, cls: 'bg-[#F6EEDD] border-gold-light text-[#6d5324]' },
              { label: 'High-severity findings', value: String(data.totals.highSeverity), icon: AlertTriangle, cls: data.totals.highSeverity ? 'bg-[#F8EAE3] border-terracotta/20 text-[#8a452f]' : 'bg-[#E8EEDD] border-olive-100 text-forest' },
              { label: 'Datasets needing correction', value: String(data.totals.needsCorrection), icon: ShieldCheck, cls: data.totals.needsCorrection ? 'bg-[#F8EAE3] border-terracotta/20 text-[#8a452f]' : 'bg-[#E8EEDD] border-olive-100 text-forest' },
            ].map((s) => (
              <div key={s.label} className={cn('rounded-panel border p-4 shadow-[var(--shadow-card)]', s.cls)}>
                <div className="flex items-center justify-between gap-2"><p className="text-[11px] font-semibold opacity-75">{s.label}</p><s.icon size={17} aria-hidden="true" /></div>
                <p className="mt-2.5 font-display text-[26px] font-extrabold leading-none tracking-[-0.04em] tabular">{s.value}</p>
              </div>
            ))}
          </div>

          <section className="card p-4 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <Field label="Attainment dataset" htmlFor="att-dataset" className="min-w-[260px] flex-1">
                <SelectInput id="att-dataset" value={selectedId} onChange={(e) => setSelectedId(e.target.value)} className="h-10 text-[12.5px]">
                  {data.datasets.map((d) => <option key={d.id} value={d.id}>{d.courseCode} · {d.courseName || 'Course'} · {d.departmentId} · {d.semester} · {d.academicYear} · {d.status.replace(/_/g, ' ')}</option>)}
                </SelectInput>
              </Field>
              {selected && (
                <div className="flex flex-wrap gap-2">
                  <Btn variant="secondary" size="sm" icon={RefreshCw} onClick={() => void recalc(selected.id)} disabled={busy === 'recalc' || !canEdit}>Recalculate</Btn>
                  {canEdit && <Btn variant="secondary" size="sm" icon={Save} onClick={() => void applyToScoring(selected.id)} disabled={busy === 'apply' || selected.status === 'needs_correction'}>Apply to scoring rules</Btn>}
                  {selected.hasStoredFile && <Btn variant="ghost" size="sm" icon={Download} onClick={() => void downloadWorkbook(selected)}>Source workbook</Btn>}
                </div>
              )}
            </div>
            {data.datasets.length === 0 ? (
              <EmptyState icon={FileSpreadsheet} tone="gold" title="No attainment datasets stored" description="Import an approved CO-PO-PSO workbook to create persisted attainment records. The validator will not invent values." />
            ) : selected && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                <Badge tone={STATUS_TONE[selected.status] ?? 'neutral'}>{selected.status.replace(/_/g, ' ')}</Badge>
                <span>{selected.methodName}</span>
                <span>·</span><span>weights {selected.internalWeight}/{selected.endSemWeight}/{selected.indirectWeight}</span>
                <span>·</span><span>target {selected.target}%</span>
                <span>·</span><span>framework {selected.frameworkId || '—'}</span>
                <span>·</span><span>source {selected.sourceFileName || 'manual entry'}</span>
                <span>·</span><span>{outcomeRecords.filter((r) => r.kind === 'PO').length} PO, {outcomeRecords.filter((r) => r.kind === 'PSO').length} PSO</span>
                {selected.notes && <span className="w-full text-[10.5px]">Note: {selected.notes}</span>}
              </div>
            )}
          </section>

          {selected && (
            <>
              {/* CO table */}
              <section className="card p-4 sm:p-5" aria-labelledby="att-co-title">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="eyebrow">Course outcome calculation</p>
                    <h2 id="att-co-title" className="section-title mt-1">CO attainment, reported values and calculation trail</h2>
                    <p className="mt-1 text-[12px] text-muted">Edit internal, end-semester or reported values and save. Every save persists the correction and recalculates all outcomes, PO/PSO aggregation and validation findings.</p>
                  </div>
                  <Badge tone="neutral">{coRecords.length} CO</Badge>
                </div>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[880px] text-left text-[11.5px]">
                    <thead>
                      <tr className="border-b border-stone/65 bg-linen/70 text-[10px] font-bold uppercase tracking-[0.08em] text-olive-800">
                        <th scope="col" className="px-2 py-2.5">Outcome</th>
                        <th scope="col" className="px-2 py-2.5">Statement</th>
                        <th scope="col" className="px-2 py-2.5">Internal</th>
                        <th scope="col" className="px-2 py-2.5">End semester</th>
                        <th scope="col" className="px-2 py-2.5">Reported</th>
                        <th scope="col" className="px-2 py-2.5 text-right">Calculated</th>
                        <th scope="col" className="px-2 py-2.5">Source</th>
                        <th scope="col" className="px-2 py-2.5" />
                      </tr>
                    </thead>
                    <tbody>
                      {coRecords.map((r) => {
                        const e = edits[r.id] ?? { internal: '', end: '', reported: '' };
                        const diff = r.reportedScore !== null && r.calculatedScore !== null ? r.reportedScore - r.calculatedScore : null;
                        const bad = diff !== null && Math.abs(diff) > (selected.rounding === 'nearest_integer' ? 0.5 : 0.05);
                        return (
                          <tr key={r.id} className={cn('border-b border-stone/45 align-top last:border-b-0', bad && 'bg-gold-light/20')}>
                            <td className="px-2 py-2.5 font-display text-[12px] font-extrabold text-charcoal">{r.code}</td>
                            <td className="max-w-[240px] px-2 py-2.5 text-[11px] text-charcoal/85">{r.name}{r.note && <span className="mt-1 block text-[10px] text-muted">{r.note}</span>}</td>
                            <td className="px-2 py-2"><input aria-label={`${r.code} internal score`} inputMode="decimal" disabled={!canEdit} className="input h-8 w-[68px] px-2 text-[11.5px]" value={e.internal} onChange={(ev) => setEdits({ ...edits, [r.id]: { ...e, internal: ev.target.value } })} /></td>
                            <td className="px-2 py-2"><input aria-label={`${r.code} end semester score`} inputMode="decimal" disabled={!canEdit} className="input h-8 w-[68px] px-2 text-[11.5px]" value={e.end} onChange={(ev) => setEdits({ ...edits, [r.id]: { ...e, end: ev.target.value } })} /></td>
                            <td className="px-2 py-2"><input aria-label={`${r.code} reported score`} inputMode="decimal" disabled={!canEdit} className="input h-8 w-[68px] px-2 text-[11.5px]" value={e.reported} onChange={(ev) => setEdits({ ...edits, [r.id]: { ...e, reported: ev.target.value } })} /></td>
                            <td className={cn('px-2 py-2.5 text-right font-display text-[13px] font-extrabold tabular', bad ? 'text-burgundy' : 'text-forest')}>{r.calculatedScore === null ? '—' : `${r.calculatedScore}%`}</td>
                            <td className="max-w-[120px] break-words font-mono text-[10px] text-muted">{r.sourceRef || '—'}</td>
                            <td className="px-2 py-2">{canEdit && <Btn variant="secondary" size="sm" icon={Save} onClick={() => void saveRecord(selected.id, r)} disabled={busy === `rec-${r.id}`}>Save</Btn>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              <div className="grid gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
                {/* Mapping matrix */}
                <section className="card min-w-0 p-4 sm:p-5" aria-labelledby="att-map-title">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="eyebrow">CO–PO–PSO mapping</p>
                      <h2 id="att-map-title" className="section-title mt-1">Mapping strengths stored in the database</h2>
                      <p className="mt-1 text-[12px] text-muted">Strength: 3 strong, 2 moderate, 1 slight, 0 removed. PO/PSO attainment is the strength-weighted average of recalculated CO attainment.</p>
                    </div>
                  </div>
                  {selected.mappings.length === 0 ? (
                    <EmptyState compact icon={Info} title="No mappings stored" description="Add mapping strengths to aggregate PO and PSO attainment. Unmapped COs are flagged for review." />
                  ) : (
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full min-w-[560px] border-separate border-spacing-1.5">
                        <thead>
                          <tr>
                            <th scope="col" className="px-2 pb-1 text-left font-display text-[10px] font-bold uppercase tracking-[0.1em] text-muted">Course outcome</th>
                            {mapCols.map((c) => <th key={c} scope="col" className="px-1 pb-1 text-center font-display text-[11px] font-extrabold text-charcoal/80">{c}</th>)}
                          </tr>
                        </thead>
                        <tbody>
                          {coRecords.map((co) => (
                            <tr key={co.code}>
                              <th scope="row" className="px-2 py-1 text-left font-display text-[11px] font-extrabold text-charcoal">{co.code}</th>
                              {mapCols.map((oc) => {
                                const m = selected.mappings.find((x) => x.coCode === co.code && x.outcomeCode === oc);
                                const val = m?.strength ?? 0;
                                return (
                                  <td key={oc} className="p-0 text-center">
                                    <select aria-label={`${co.code} to ${oc} mapping strength`} disabled={!canEdit || busy === `map-${co.code}-${oc}`} value={val}
                                      onChange={(e) => void setMapping(selected.id, co.code, oc, Number(e.target.value))}
                                      className={cn('mx-auto h-8 w-12 rounded-[8px] border text-center font-display text-[11.5px] font-extrabold', val === 3 ? 'border-olive-600 bg-olive-600 text-ivory' : val === 2 ? 'border-sage bg-sage text-olive-900' : val === 1 ? 'border-stone bg-linen text-charcoal' : 'border-dashed border-stone/70 bg-ivory text-muted')}>
                                      {[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n === 0 ? '—' : n}</option>)}
                                    </select>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* PO/PSO aggregation */}
                <section className="card min-w-0 p-4 sm:p-5" aria-labelledby="att-out-title">
                  <div>
                    <p className="eyebrow">Programme outcome aggregation</p>
                    <h2 id="att-out-title" className="section-title mt-1">Recalculated PO and PSO attainment</h2>
                    <p className="mt-1 text-[12px] text-muted">Weighted average of mapped recalculated CO scores. Reported PO/PSO values found in the workbook are compared against this result.</p>
                  </div>
                  {outcomeRecords.length === 0 ? (
                    <EmptyState compact icon={Calculator} title="No PO/PSO aggregation available" description="Aggregated outcomes appear when CO values and valid mappings exist." />
                  ) : (
                    <div className="mt-4 grid gap-2 sm:grid-cols-2">
                      {outcomeRecords.map((r) => (
                        <div key={r.id} className="rounded-control border border-stone/65 bg-cream/35 px-3.5 py-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display text-[12px] font-extrabold text-charcoal">{r.code}</span>
                            <Badge tone={r.kind === 'PSO' ? 'olive' : 'neutral'}>{r.kind}</Badge>
                          </div>
                          <p className="mt-1.5 font-display text-[22px] font-extrabold leading-none text-olive-800 tabular">{r.calculatedScore === null ? '—' : `${r.calculatedScore}%`}</p>
                          <p className="mt-1 text-[10.5px] text-muted">Reported in workbook: {r.reportedScore === null ? 'not provided' : `${r.reportedScore}%`}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Findings */}
              <section className="card p-4 sm:p-5" aria-labelledby="att-find-title">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="eyebrow">Validation findings</p>
                    <h2 id="att-find-title" className="section-title mt-1">Persisted anomalies and corrective recommendations</h2>
                    <p className="mt-1 text-[12px] text-muted">{selected.findings.length} finding(s) from the latest recalculation of {selected.courseCode || selected.id}.</p>
                  </div>
                  <Badge tone={STATUS_TONE[selected.status] ?? 'neutral'}>{selected.status.replace(/_/g, ' ')}</Badge>
                </div>
                {selected.findings.length === 0 ? (
                  <Callout tone="success" title="No validation findings">All checked inputs reconcile with the configured method and mappings.</Callout>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {selected.findings.map((f) => (
                      <li key={f.id} className={cn('rounded-control border px-3.5 py-3', f.severity === 'high' || f.severity === 'critical' ? 'border-burgundy/25 bg-burgundy/[0.045]' : f.severity === 'medium' ? 'border-gold-light bg-gold-light/25' : 'border-stone/65 bg-cream/35')}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={SEV_TONE[f.severity] ?? 'neutral'}>{f.severity}</Badge>
                          {f.outcomeCode && <span className="chip chip-neutral font-display">{f.outcomeCode}</span>}
                          <span className="font-mono text-[10.5px] text-muted">{f.category}</span>
                        </div>
                        <p className="mt-1.5 text-[12px] font-medium leading-relaxed text-charcoal">{f.message}</p>
                        {f.recommendation && <p className="mt-1 text-[11.5px] leading-relaxed text-muted">Action: {f.recommendation}</p>}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 flex items-start gap-1.5 border-t border-stone/55 pt-3 text-[10.5px] leading-snug text-muted">
                  <ShieldCheck size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
                  Datasets in 'needs_correction' cannot be applied to scoring rule inputs. Applying a corrected dataset writes only to declared attainment inputs of the active framework; same-course method and mapping strengths are also compared across departments.
                </p>
              </section>
            </>
          )}
        </>
      )}

      {!data?.datasets.length && !loading && !canEdit && (
        <div className="card"><EmptyState icon={AlertTriangle} tone="gold" title="Attainment data is not available" description="Your role can view attainment results but cannot import or edit them. Ask a coordinator or department head to upload the workbook." /></div>
      )}
      <p className="flex items-center gap-1.5 px-1 text-[10.5px] text-muted"><ArrowRight size={12} aria-hidden="true" /> Attainment findings also feed the evidence-driven recommendation engine and mock expert visit questions.</p>
    </div>
  );
}
