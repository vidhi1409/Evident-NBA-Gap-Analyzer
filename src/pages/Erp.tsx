import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, FileSpreadsheet, Link2, Play, Plug, Plus, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import { Badge, Btn, Callout, EmptyState, PageHead, Segmented } from '../components/ui';
import { api, errorMessage, uploadForm } from '../lib/api';
import { useStore } from '../lib/store';
import { cn, fmtDateTime } from '../lib/utils';

interface ConnectionRow {
  id: string; name: string; kind: 'csv' | 'rest_api'; config: Record<string, string>; status: string;
  hasApiKey: boolean; lastTestedAt: string | null; lastTestResult: string | null; createdAt: string; createdBy: string;
}

interface ImportRow {
  id: string; connectionId: string | null; fileName: string; entity: string; status: string; totalRows: number;
  validRows: number; errorRows: number; duplicateRows: number; mapping: Record<string, string>; createdBy: string;
  createdAt: string; committedAt: string | null; errors: { row?: number; message?: string; field?: string }[];
  preview?: Record<string, unknown>[]; headers?: string[]; mappedCount?: number;
}

interface EntitySpec { key: string; label: string; [k: string]: unknown }

interface Overview {
  connections: ConnectionRow[];
  imports: ImportRow[];
  entitySpecs: EntitySpec[];
  recordCounts: Record<string, number>;
  canManage: boolean;
  notice: string;
}

export default function Erp() {
  const { toast } = useStore();
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'import' | 'connections' | 'history' | 'records'>('import');
  const [busy, setBusy] = useState('');
  const [connOpen, setConnOpen] = useState(false);
  const [connForm, setConnForm] = useState({ id: '', name: '', kind: 'csv' as 'csv' | 'rest_api', baseUrl: '', healthPath: 'health', apiKey: '' });
  const [connError, setConnError] = useState('');
  const [entity, setEntity] = useState('students');
  const [connectionId, setConnectionId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [mappingText, setMappingText] = useState('');
  const [preview, setPreview] = useState<ImportRow | null>(null);
  const [importError, setImportError] = useState('');
  const [records, setRecords] = useState<{ id: string; key: string; data: Record<string, unknown>; createdAt: string; importId: string | null }[]>([]);
  const [recordsEntity, setRecordsEntity] = useState('students');
  const [recordsBusy, setRecordsBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api<Overview>('/api/erp');
      setData(res);
      if (res.entitySpecs.length && !res.entitySpecs.some((e) => e.key === entity)) setEntity(res.entitySpecs[0].key);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [entity]);

  useEffect(() => { void load(); }, [load]);

  const loadRecords = useCallback(async (ent: string) => {
    setRecordsBusy(true);
    try {
      const res = await api<{ items: typeof records }>(`/api/erp/records?entity=${encodeURIComponent(ent)}`);
      setRecords(res.items);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setRecordsBusy(false);
    }
  }, [toast]);

  useEffect(() => {
    if (tab === 'records') void loadRecords(recordsEntity);
  }, [tab, recordsEntity, loadRecords]);

  function openConnection(c?: ConnectionRow) {
    setConnError('');
    if (c) setConnForm({ id: c.id, name: c.name, kind: c.kind, baseUrl: c.config.baseUrl ?? '', healthPath: c.config.healthPath ?? 'health', apiKey: '' });
    else setConnForm({ id: '', name: '', kind: 'csv', baseUrl: '', healthPath: 'health', apiKey: '' });
    setConnOpen(true);
  }

  async function saveConnection() {
    if (!connForm.name.trim()) { setConnError('Enter a connection name.'); return; }
    setBusy('conn');
    setConnError('');
    const body = {
      name: connForm.name.trim(), kind: connForm.kind,
      config: connForm.kind === 'rest_api' ? { baseUrl: connForm.baseUrl.trim(), healthPath: connForm.healthPath.trim() } : {},
      apiKey: connForm.kind === 'rest_api' ? connForm.apiKey : '',
    };
    try {
      if (connForm.id) await api(`/api/erp/connections/${connForm.id}`, { method: 'PUT', body });
      else await api('/api/erp/connections', { method: 'POST', body });
      toast(connForm.id ? 'Connection updated.' : 'Connection configured.');
      setConnOpen(false);
      await load();
    } catch (err) {
      setConnError(errorMessage(err));
    } finally {
      setBusy('');
    }
  }

  async function testConnection(c: ConnectionRow) {
    setBusy(c.id);
    try {
      const res = await api<{ ok: boolean; connection: ConnectionRow }>(`/api/erp/connections/${c.id}/test`, { method: 'POST' });
      toast(res.connection.lastTestResult ?? (res.ok ? 'Connection ready.' : 'Connection test failed.'), res.ok ? 'success' : 'error');
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function deleteConnection(c: ConnectionRow) {
    setBusy(c.id);
    try {
      await api(`/api/erp/connections/${c.id}`, { method: 'DELETE' });
      toast('Connection removed. Previously imported records are preserved.');
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function runPreview() {
    if (!file) { setImportError('Choose a CSV or XLSX file to preview.'); return; }
    setBusy('preview');
    setImportError('');
    setPreview(null);
    const fd = new FormData();
    fd.append('file', file, file.name);
    fd.append('entity', entity);
    fd.append('connectionId', connectionId);
    if (mappingText.trim()) fd.append('mapping', mappingText.trim());
    try {
      const res = await uploadForm<ImportRow>('/api/erp/imports/preview', fd);
      setPreview(res);
      toast(`Preview ready: ${res.validRows} valid, ${res.errorRows} invalid, ${res.duplicateRows} duplicate rows. Nothing imported yet.`);
      await load();
    } catch (err) {
      setImportError(errorMessage(err));
    } finally {
      setBusy('');
    }
  }

  async function commitPreview() {
    if (!preview) return;
    setBusy('commit');
    try {
      const res = await api<{ imported?: number }>(`/api/erp/imports/${preview.id}/commit`, { method: 'POST', body: {} });
      toast(`Import committed. ${res.imported ?? preview.validRows} record(s) imported.`);
      setPreview(null);
      setFile(null);
      setMappingText('');
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function cancelPreview() {
    if (!preview) return;
    setBusy('cancel');
    try {
      await api(`/api/erp/imports/${preview.id}/cancel`, { method: 'POST' });
      toast('Preview cancelled. No records were imported.');
      setPreview(null);
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  const entityLabel = (key: string) => data?.entitySpecs.find((e) => e.key === key)?.label ?? key;
  const rows = preview?.preview ?? [];
  const rowKeys = rows.length ? Object.keys(rows[0]) : [];

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Administration"
        title="ERP integration"
        description="Import students, faculty, courses, admissions and results from ERP exports (CSV/XLSX) with a validated preview before commit. A generic REST connector is available for a future vendor API."
        actions={<Badge tone="olive" className="bg-ivory/80">ERPs: CSV/XLSX import tested · live vendor API pending</Badge>}
      />

      <Callout tone="info" title="Vendor not finalised">
        {data?.notice ?? 'No ERP vendor has been finalised. CSV/XLSX import is fully functional. A live connection needs the vendor API documentation, base URL and credentials; API keys are stored encrypted on the server and never returned to the browser.'}
      </Callout>

      {error && <div role="alert" className="rounded-[12px] border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">{error}</div>}

      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label="ERP workspace"
          value={tab}
          onChange={(v) => setTab(v)}
          options={[
            { value: 'import', label: 'Import' },
            { value: 'connections', label: `Connections (${data?.connections.length ?? 0})` },
            { value: 'history', label: `History (${data?.imports.length ?? 0})` },
            { value: 'records', label: 'Imported records' },
          ]}
        />
        <button type="button" className="link ml-auto inline-flex items-center gap-1 text-[11.5px]" onClick={() => void load()}><RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh</button>
      </div>

      {!data && loading ? (
        <div className="card h-48 animate-pulse" />
      ) : data ? (
        <>
          {tab === 'import' && (
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
              <section className="card p-5">
                <h2 className="section-title">1 · Choose file and entity</h2>
                <p className="mt-1 text-[11.5px] text-muted">Upload an ERP export (CSV or XLSX, up to 10 MB). Rows are validated and previewed; nothing is saved until you press Commit.</p>
                <div className="mt-3 space-y-3">
                  <label className="block"><span className="field-label">Data entity</span>
                    <select className="input" value={entity} onChange={(e) => setEntity(e.target.value)}>
                      {data.entitySpecs.map((e) => <option key={e.key} value={e.key}>{e.label}</option>)}
                    </select>
                  </label>
                  <label className="block"><span className="field-label">Source connection (optional)</span>
                    <select className="input" value={connectionId} onChange={(e) => setConnectionId(e.target.value)}>
                      <option value="">No connection / direct file</option>
                      {data.connections.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.kind})</option>)}
                    </select>
                  </label>
                  <label className="block"><span className="field-label">CSV or XLSX file</span>
                    <input type="file" accept=".csv,.xlsx" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); }} className="text-[12px]" />
                  </label>
                  <label className="block"><span className="field-label">Explicit field mapping (optional JSON)</span>
                    <textarea className="input min-h-[70px] font-mono text-[11px]" value={mappingText} onChange={(e) => setMappingText(e.target.value)} placeholder='{"rollNo":"Enrollment No","name":"Student Name"}' />
                    <span className="mt-1 block text-[10.5px] text-muted">Leave empty to auto-map columns by common ERP header names. Keys are Evident fields, values are columns in your file.</span>
                  </label>
                  {importError && <p role="alert" className="rounded-[11px] border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2 text-[12px] text-wine">{importError}</p>}
                  <Btn variant="primary" icon={Upload} onClick={() => void runPreview()} disabled={busy === 'preview' || !file}>{busy === 'preview' ? 'Validating…' : 'Preview import'}</Btn>
                </div>
              </section>

              <section className="card p-5">
                <h2 className="section-title">2 · Preview & commit</h2>
                {!preview ? (
                  <div className="mt-3"><EmptyState icon={FileSpreadsheet} title="No preview yet" description="Choose an entity and file on the left, then Preview import to see mapped columns, valid rows and validation errors before committing." /></div>
                ) : (
                  <div className="mt-3 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={preview.status === 'previewed' ? 'gold' : preview.status === 'committed' ? 'sage' : 'neutral'}>{preview.status}</Badge>
                      <span className="font-mono text-[11px] text-muted">{preview.fileName}</span>
                      <span className="text-[11px] text-muted">· {entityLabel(preview.entity)}</span>
                    </div>
                    <dl className="grid grid-cols-4 gap-2">
                      {[['Total rows', preview.totalRows], ['Valid', preview.validRows], ['Errors', preview.errorRows], ['Duplicates', preview.duplicateRows]].map(([l, v]) => (
                        <div key={String(l)} className="rounded-[11px] border border-stone/60 bg-cream/40 px-2.5 py-2">
                          <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">{l}</dt>
                          <dd className="mt-0.5 font-display text-[18px] font-extrabold text-charcoal">{v}</dd>
                        </div>
                      ))}
                    </dl>
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Column mapping ({Object.keys(preview.mapping ?? {}).length})</p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {Object.entries(preview.mapping ?? {}).map(([k, v]) => <Badge key={k} tone="olive">{k} ← {String(v)}</Badge>)}
                      </div>
                    </div>
                    {preview.errors.length > 0 && (
                      <div className="rounded-[11px] border border-burgundy/25 bg-burgundy/[0.05] px-3 py-2">
                        <p className="flex items-center gap-1.5 text-[11.5px] font-bold text-wine"><AlertTriangle size={13} /> Row errors ({preview.errors.length}) — invalid rows will be skipped on commit</p>
                        <ul className="mt-1 max-h-28 space-y-0.5 overflow-y-auto text-[11px] text-wine">
                          {preview.errors.slice(0, 30).map((e, i) => <li key={i}>Row {e.row ?? '?'}: {e.message ?? JSON.stringify(e)}</li>)}
                        </ul>
                      </div>
                    )}
                    {rows.length > 0 && (
                      <div className="overflow-x-auto rounded-[11px] border border-stone/60">
                        <table className="min-w-full text-left text-[11px]">
                          <thead className="bg-cream/60 text-[10px] uppercase tracking-wide text-muted">
                            <tr>{rowKeys.map((k) => <th key={k} className="px-2.5 py-1.5 font-semibold">{k}</th>)}</tr>
                          </thead>
                          <tbody className="divide-y divide-stone/50">
                            {rows.slice(0, 8).map((r, i) => (
                              <tr key={i}>{rowKeys.map((k) => <td key={k} className="max-w-[200px] truncate px-2.5 py-1.5 text-charcoal">{String(r[k] ?? '')}</td>)}</tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {preview.status === 'previewed' && (
                      <div className="flex flex-wrap gap-2">
                        <Btn variant="primary" size="sm" icon={CheckCircle2} onClick={() => void commitPreview()} disabled={busy === 'commit' || preview.validRows === 0}>{busy === 'commit' ? 'Committing…' : `Commit ${preview.validRows} valid row(s)`}</Btn>
                        <Btn variant="secondary" size="sm" icon={X} onClick={() => void cancelPreview()} disabled={busy === 'cancel'}>Cancel import</Btn>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'connections' && (
            <div className="space-y-3">
              <div className="flex justify-end">
                <Btn variant="primary" size="sm" icon={Plus} onClick={() => openConnection()} disabled={!data.canManage}>Add connection</Btn>
              </div>
              {data.connections.length === 0 ? (
                <div className="card p-6"><EmptyState icon={Plug} title="No ERP connections configured" description="The CSV/XLSX pipeline works without a connection. Add a file connection to label a source, or a REST connection when the ERP vendor provides API details." /></div>
              ) : (
                data.connections.map((c) => (
                  <section key={c.id} className="card p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-display text-[13px] font-extrabold text-charcoal">{c.name}</p>
                          <Badge tone={c.kind === 'csv' ? 'olive' : 'gold'}>{c.kind === 'csv' ? 'CSV / XLSX file' : 'REST API'}</Badge>
                          <Badge tone={c.status === 'connected' || c.status === 'ready' || c.status === 'configured' ? 'sage' : c.status === 'error' ? 'danger' : 'neutral'}>{c.status.replace('_', ' ')}</Badge>
                          {c.kind === 'rest_api' && <Badge tone={c.hasApiKey ? 'olive' : 'neutral'}>{c.hasApiKey ? 'API key stored encrypted' : 'No API key'}</Badge>}
                        </div>
                        <p className="mt-1 text-[11px] text-muted">
                          {c.kind === 'rest_api' ? `Base URL: ${c.config.baseUrl || '—'} · Health path: ${c.config.healthPath || '—'}` : 'Import source label for CSV/XLSX exports. No live vendor link.'}
                          {' · '}created {fmtDateTime(c.createdAt)} by {c.createdBy}
                        </p>
                        {c.lastTestResult && <p className={cn('mt-1 text-[11px] leading-snug', c.status === 'error' ? 'text-wine' : 'text-muted')}>{c.lastTestResult} {c.lastTestedAt ? `(${fmtDateTime(c.lastTestedAt)})` : ''}</p>}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <Btn variant="secondary" size="sm" icon={Play} onClick={() => void testConnection(c)} disabled={busy === c.id || !data.canManage}>{busy === c.id ? 'Testing…' : 'Test'}</Btn>
                        <Btn variant="ghost" size="sm" icon={Link2} onClick={() => openConnection(c)} disabled={!data.canManage}>Edit</Btn>
                        <Btn variant="ghost" size="sm" icon={Trash2} onClick={() => void deleteConnection(c)} disabled={busy === c.id || !data.canManage}>Remove</Btn>
                      </div>
                    </div>
                  </section>
                ))
              )}
              {!data.canManage && <p className="text-[11.5px] text-muted">Only administrators can change ERP connections.</p>}
            </div>
          )}

          {tab === 'history' && (
            <section className="card overflow-hidden">
              <div className="border-b border-stone/60 px-4 py-3"><h2 className="section-title">Import history</h2></div>
              {data.imports.length === 0 ? (
                <div className="p-6"><EmptyState icon={Database} title="No imports yet" description="Preview and commit a CSV/XLSX file to see history here." /></div>
              ) : (
                <ul className="divide-y divide-stone/55">
                  {data.imports.map((i) => (
                    <li key={i.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] font-bold text-charcoal">{i.fileName}</span>
                          <Badge tone={i.status === 'committed' ? 'sage' : i.status === 'previewed' ? 'gold' : 'neutral'}>{i.status}</Badge>
                          <Badge tone="neutral">{entityLabel(i.entity)}</Badge>
                        </div>
                        <p className="mt-1 text-[11px] text-muted">{i.totalRows} rows · {i.validRows} valid · {i.errorRows} errors · {i.duplicateRows} duplicates · by {i.createdBy} · {fmtDateTime(i.createdAt)}{i.committedAt ? ` · committed ${fmtDateTime(i.committedAt)}` : ''}</p>
                      </div>
                      {i.status === 'previewed' && data.canManage && (
                        <div className="flex gap-1.5">
                          <Btn variant="secondary" size="sm" icon={CheckCircle2} onClick={async () => {
                            try { const res = await api<{ imported?: number }>(`/api/erp/imports/${i.id}/commit`, { method: 'POST', body: {} }); toast(`Import committed. ${res.imported ?? i.validRows} record(s) imported.`); await load(); } catch (err) { toast(errorMessage(err), 'error'); }
                          }}>Commit</Btn>
                          <Btn variant="ghost" size="sm" icon={X} onClick={async () => {
                            try { await api(`/api/erp/imports/${i.id}/cancel`, { method: 'POST' }); toast('Import cancelled.'); await load(); } catch (err) { toast(errorMessage(err), 'error'); }
                          }}>Cancel</Btn>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {tab === 'records' && (
            <section className="card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone/60 px-4 py-3">
                <h2 className="section-title">Imported records</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <select aria-label="Entity" className="input h-8 w-auto text-[11.5px]" value={recordsEntity} onChange={(e) => setRecordsEntity(e.target.value)}>
                    {data.entitySpecs.map((e) => <option key={e.key} value={e.key}>{e.label} ({data.recordCounts[e.key] ?? 0})</option>)}
                  </select>
                  <button type="button" className="link inline-flex items-center gap-1 text-[11.5px]" onClick={() => void loadRecords(recordsEntity)}><RefreshCw size={12} className={recordsBusy ? 'animate-spin' : ''} /> Refresh</button>
                </div>
              </div>
              {recordsBusy && records.length === 0 ? (
                <div className="p-4"><div className="h-24 animate-pulse rounded-[10px] bg-stone/40" /></div>
              ) : records.length === 0 ? (
                <div className="p-6"><EmptyState icon={Database} title="No records imported for this entity" description="Use the Import tab to preview and commit an ERP export." /></div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-[11.5px]">
                    <thead className="bg-cream/60 text-[10px] uppercase tracking-wide text-muted">
                      <tr><th className="px-3 py-2 font-semibold">Natural key</th><th className="px-3 py-2 font-semibold">Data</th><th className="px-3 py-2 font-semibold">Imported</th></tr>
                    </thead>
                    <tbody className="divide-y divide-stone/50">
                      {records.map((r) => (
                        <tr key={r.id}>
                          <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] font-semibold text-charcoal">{r.key}</td>
                          <td className="px-3 py-2 text-charcoal">{Object.entries(r.data ?? {}).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => <span key={k} className="mr-2 inline-block"><span className="text-muted">{k}:</span> {String(v)}</span>)}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-[10.5px] text-muted">{fmtDateTime(r.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      ) : null}

      {connOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-charcoal/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="ERP connection">
          <div className="mt-8 w-full max-w-[520px] rounded-[20px] border border-stone/70 bg-ivory p-5 shadow-[var(--shadow-float)]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-[16px] font-extrabold text-charcoal">{connForm.id ? 'Edit ERP connection' : 'Add ERP connection'}</h2>
                <p className="mt-0.5 text-[11.5px] text-muted">Read-only import configuration. Secrets are stored encrypted and never sent back to the browser.</p>
              </div>
              <button type="button" className="icon-btn h-8 w-8" aria-label="Close" onClick={() => setConnOpen(false)}><X size={16} /></button>
            </div>
            <div className="mt-4 space-y-3">
              <label className="block"><span className="field-label">Connection name</span><input className="input" value={connForm.name} onChange={(e) => setConnForm({ ...connForm, name: e.target.value })} placeholder="e.g. College ERP export" /></label>
              <label className="block"><span className="field-label">Connector type</span>
                <select className="input" value={connForm.kind} onChange={(e) => setConnForm({ ...connForm, kind: e.target.value as 'csv' | 'rest_api' })}>
                  <option value="csv">CSV / XLSX file source (works now)</option>
                  <option value="rest_api">REST API (connectivity test only until vendor API is known)</option>
                </select>
              </label>
              {connForm.kind === 'rest_api' && (
                <>
                  <label className="block"><span className="field-label">Base URL</span><input className="input" value={connForm.baseUrl} onChange={(e) => setConnForm({ ...connForm, baseUrl: e.target.value })} placeholder="https://erp.example.edu/api" /></label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block"><span className="field-label">Health-check path</span><input className="input" value={connForm.healthPath} onChange={(e) => setConnForm({ ...connForm, healthPath: e.target.value })} placeholder="health" /></label>
                    <label className="block"><span className="field-label">API key {connForm.id ? '(leave empty to keep current)' : ''}</span><input type="password" className="input" value={connForm.apiKey} onChange={(e) => setConnForm({ ...connForm, apiKey: e.target.value })} autoComplete="new-password" /></label>
                  </div>
                </>
              )}
              {connError && <p role="alert" className="rounded-[11px] border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2 text-[12px] text-wine">{connError}</p>}
              <div className="flex justify-end gap-2">
                <Btn variant="ghost" onClick={() => setConnOpen(false)}>Cancel</Btn>
                <Btn variant="primary" onClick={() => void saveConnection()} disabled={busy === 'conn'}>{busy === 'conn' ? 'Saving…' : 'Save connection'}</Btn>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
