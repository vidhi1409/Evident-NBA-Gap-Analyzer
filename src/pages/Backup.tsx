import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, DatabaseBackup, Download, HardDrive, History, RotateCcw, ShieldCheck, X } from '../components/icons';
import { Badge, Btn, Callout, EmptyState, PageHead } from '../components/ui';
import { api, downloadFile, errorMessage } from '../lib/api';
import { useStore } from '../lib/store';
import { cn, fmtBytes, fmtDateTime } from '../lib/utils';

interface BackupRow {
  id: string; filename: string; sizeBytes: number; sha256: string; status: string; backupType: string;
  createdAt: string; createdBy: string; includes: Record<string, unknown>; note: string;
  restoredAt: string | null; restoredBy: string | null;
}

interface BackupResponse {
  items: BackupRow[];
  settings: { backupRetentionDays: number; backupIntervalHours: number; backupAutoEnabled: boolean };
  capabilities: {
    dbEngine: string; productionEngine: string; pgDumpAvailable: boolean; psqlAvailable: boolean;
    storageProtected: boolean; backupLocationSeparate: boolean; lastBackupAt: string | null;
  };
  notice: string;
}

interface VerifyResult {
  ok: boolean;
  checks: { name: string; passed: boolean; detail: string }[];
}

export default function Backup() {
  const { refresh, toast } = useStore();
  const [data, setData] = useState<BackupResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [verify, setVerify] = useState<{ id: string; result: VerifyResult } | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<BackupRow | null>(null);
  const [restoreText, setRestoreText] = useState('');
  const [restoreError, setRestoreError] = useState('');
  const [settingsForm, setSettingsForm] = useState({ backupRetentionDays: 14, backupIntervalHours: 24, backupAutoEnabled: true });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api<BackupResponse>('/api/backups');
      setData(res);
      setSettingsForm(res.settings);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function createBackup() {
    setBusy('create');
    try {
      const res = await api<{ backup: BackupRow }>('/api/backups', { method: 'POST' });
      toast(`Backup ${res.backup.filename} created (${fmtBytes(res.backup.sizeBytes)}).`);
      await load();
      await refresh();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function saveSettings() {
    setBusy('settings');
    try {
      await api('/api/backups/settings', { method: 'PATCH', body: settingsForm });
      toast('Backup policy saved.');
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function runVerify(row: BackupRow) {
    setBusy(row.id);
    try {
      const result = await api<VerifyResult>(`/api/backups/${row.id}/verify`, { method: 'POST' });
      setVerify({ id: row.id, result });
      toast(result.ok ? 'Backup verified: all integrity checks passed.' : 'Backup verification failed. See the checks.', result.ok ? 'success' : 'error');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function runRestore() {
    if (!restoreTarget) return;
    if (restoreText.trim().toUpperCase() !== 'RESTORE') {
      setRestoreError('Type RESTORE exactly to confirm.');
      return;
    }
    setBusy('restore');
    setRestoreError('');
    try {
      const res = await api<{ ok: boolean; restoredAt?: string; preRestoreBackupId?: string }>(`/api/backups/${restoreTarget.id}/restore`, {
        method: 'POST',
        body: { confirm: restoreText.trim().toUpperCase() },
      });
      setRestoreTarget(null);
      setRestoreText('');
      toast(`Restore complete. A safety backup was taken first${res.preRestoreBackupId ? ` (${res.preRestoreBackupId})` : ''}. Reloading workspace state…`, 'info');
      await refresh();
      await load();
    } catch (err) {
      setRestoreError(errorMessage(err));
    } finally {
      setBusy('');
    }
  }

  function download(row: BackupRow) {
    downloadFile(`/api/backups/${row.id}/download`, row.filename)
      .then((n) => toast(`Downloaded ${n}. Store it outside the server for real disaster recovery.`))
      .catch((err) => toast(errorMessage(err), 'error'));
  }

  const capabilities = data?.capabilities;
  const restoreChecksPassed = verify?.id === restoreTarget?.id && verify?.result.ok;

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Administration"
        title="Backup & recovery"
        description="Create, verify, download and restore real backups. A backup is marked successful only after a genuine database dump, stored-file archive and SHA-256 checksum complete."
        actions={
          <div className="flex flex-wrap gap-2">
            <Badge tone={capabilities?.pgDumpAvailable ? 'olive' : 'gold'} className="bg-ivory/80">
              {capabilities ? `${capabilities.dbEngine === 'sqlite' ? 'SQLite fallback' : 'PostgreSQL'} · pg_dump ${capabilities.pgDumpAvailable ? 'available' : 'not found'}` : 'Checking…'}
            </Badge>
            <Btn variant="primary" size="sm" icon={DatabaseBackup} onClick={() => void createBackup()} disabled={busy === 'create'}>{busy === 'create' ? 'Creating backup…' : 'Create backup now'}</Btn>
          </div>
        }
      />

      <Callout tone="info" title="What a backup contains">
        {data?.notice ?? 'A backup archive contains a SQL dump of the database and a copy of all stored evidence files, with a SHA-256 checksum for integrity verification.'} In production the database is PostgreSQL and the dump uses <code>pg_dump</code>. The backup folder is separate from the evidence storage folder. Download important backups and keep a copy off this server.
      </Callout>

      {capabilities && (!capabilities.pgDumpAvailable || capabilities.dbEngine === 'sqlite') && (
        <div className="flex items-start gap-2 rounded-control border border-gold/50 bg-gold-light/40 px-3 py-2.5 text-[12px] leading-relaxed text-[#6d5324]">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            {capabilities.dbEngine === 'sqlite'
              ? 'This server is using the SQLite development fallback. Backups work using a consistent SQLite copy, but production recovery should run on PostgreSQL with pg_dump/psql on the server PATH.'
              : 'pg_dump/psql were not found on the server PATH, so a PostgreSQL backup cannot be completed. Install the PostgreSQL client tools on the backend server and try again.'}
          </span>
        </div>
      )}

      {error && <div role="alert" className="rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">{error}</div>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Database engine', value: capabilities?.productionEngine ?? '—', icon: HardDrive },
          { label: 'Backup folder separate', value: capabilities?.backupLocationSeparate ? 'Yes' : 'No', icon: ShieldCheck },
          { label: 'Stored files protected', value: capabilities?.storageProtected ? 'Yes' : 'No', icon: ShieldCheck },
          { label: 'Last backup', value: capabilities?.lastBackupAt ? fmtDateTime(capabilities.lastBackupAt) : 'Never', icon: History },
        ].map((c) => (
          <div key={c.label} className="card flex items-start gap-2.5 p-3.5">
            <c.icon size={17} className="mt-0.5 shrink-0 text-olive-600" aria-hidden="true" />
            <div className="min-w-0"><p className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">{c.label}</p><p className="mt-0.5 truncate font-display text-[12.5px] font-extrabold text-charcoal">{c.value}</p></div>
          </div>
        ))}
      </div>

      <section className="card p-4 sm:p-5">
        <h2 className="section-title">Backup policy</h2>
        <p className="mt-1 text-[11.5px] text-muted">The background scheduler creates automatic backups at the chosen interval when automatic backups are on.</p>
        <div className="mt-3 grid items-end gap-3 sm:grid-cols-4">
          <label className="block"><span className="field-label">Retention (days, 1–365)</span><input type="text" inputMode="numeric" className="input h-9 text-[12px]" value={settingsForm.backupRetentionDays} onChange={(e) => setSettingsForm({ ...settingsForm, backupRetentionDays: Number(e.target.value) || 0 })} /></label>
          <label className="block"><span className="field-label">Automatic interval (hours, 1–168)</span><input type="text" inputMode="numeric" className="input h-9 text-[12px]" value={settingsForm.backupIntervalHours} onChange={(e) => setSettingsForm({ ...settingsForm, backupIntervalHours: Number(e.target.value) || 0 })} /></label>
          <label className="flex items-center gap-2 pb-2 text-[12px] text-charcoal"><input type="checkbox" checked={settingsForm.backupAutoEnabled} onChange={(e) => setSettingsForm({ ...settingsForm, backupAutoEnabled: e.target.checked })} /> Automatic backups enabled</label>
          <div className="sm:text-right"><Btn variant="secondary" size="sm" onClick={() => void saveSettings()} disabled={busy === 'settings'}>{busy === 'settings' ? 'Saving…' : 'Save policy'}</Btn></div>
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-stone/60 px-4 py-3">
          <h2 className="section-title">Backup history ({data?.items.length ?? 0})</h2>
          <button type="button" className="link inline-flex items-center gap-1 text-[11.5px]" onClick={() => void load()}><RotateCcw size={12} className={loading ? 'animate-spin' : ''} /> Refresh</button>
        </div>
        {loading && !data ? (
          <div className="space-y-2 p-4">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-16 animate-pulse rounded-control bg-stone/40" />)}</div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-6"><EmptyState icon={DatabaseBackup} title="No backups yet" description="Create the first backup to protect evidence records, audit history and settings." /></div>
        ) : (
          <ul className="divide-y divide-stone/55">
            {data.items.map((b) => (
              <li key={b.id} className="px-4 py-3.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11.5px] font-bold text-charcoal">{b.filename}</span>
                      <Badge tone={b.status === 'success' ? 'sage' : 'danger'}>{b.status === 'success' ? <><CheckCircle2 size={11} /> Success</> : b.status}</Badge>
                      <Badge tone="neutral">{b.backupType}</Badge>
                      {b.restoredAt && <Badge tone="gold">Restored {fmtDateTime(b.restoredAt)}</Badge>}
                    </div>
                    <p className="mt-1 text-[11px] text-muted">{fmtBytes(b.sizeBytes)} · created {fmtDateTime(b.createdAt)} by {b.createdBy} · SHA-256 <span className="font-mono">{b.sha256.slice(0, 20)}…</span></p>
                    {b.note && <p className="mt-0.5 text-[11px] text-muted">{b.note}</p>}
                    {verify?.id === b.id && (
                      <div className={cn('mt-2 rounded-control border px-3 py-2 text-[11px]', verify.result.ok ? 'border-olive-300 bg-olive-50/60' : 'border-burgundy/25 bg-burgundy/[0.05]')}>
                        <p className="font-semibold text-charcoal">{verify.result.ok ? 'All integrity checks passed' : 'Verification found problems'}</p>
                        <ul className="mt-1 space-y-0.5">
                          {verify.result.checks.map((c, i) => (
                            <li key={i} className={c.passed ? 'text-olive-800' : 'text-wine'}>{c.passed ? '✓' : '✗'} {c.name}: {c.detail}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                  {b.status === 'success' && (
                    <div className="flex flex-wrap gap-1.5">
                      <Btn variant="secondary" size="sm" icon={ShieldCheck} onClick={() => void runVerify(b)} disabled={busy === b.id}>{busy === b.id ? 'Verifying…' : 'Verify'}</Btn>
                      <Btn variant="secondary" size="sm" icon={Download} onClick={() => download(b)}>Download</Btn>
                      <Btn variant="ghost" size="sm" icon={RotateCcw} onClick={() => { setRestoreTarget(b); setRestoreText(''); setRestoreError(''); if (verify?.id !== b.id) void runVerify(b); }}>Restore…</Btn>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {restoreTarget && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-charcoal/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Restore backup">
          <div className="mt-8 w-full max-w-[560px] rounded-panel border border-burgundy/30 bg-ivory p-5 shadow-[var(--shadow-float)]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="eyebrow text-burgundy">Dangerous action</p>
                <h2 className="mt-1 font-display text-[16px] font-extrabold text-charcoal">Restore backup {restoreTarget.filename}</h2>
              </div>
              <button type="button" className="icon-btn h-8 w-8" aria-label="Close restore dialog" onClick={() => setRestoreTarget(null)}><X size={16} /></button>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-muted">
              Restoring replaces the current database and stored evidence files with this backup from {fmtDateTime(restoreTarget.createdAt)}. A safety backup of the current state is taken first. All other sessions are signed out. This cannot be undone beyond restoring the safety backup.
            </p>
            <div className="mt-3 rounded-control border border-stone/70 bg-cream/40 px-3 py-2.5">
              <p className="text-[11.5px] font-semibold text-charcoal">Integrity verification before restore</p>
              {verify?.id === restoreTarget.id ? (
                <ul className="mt-1 space-y-0.5 text-[11px]">
                  {verify.result.checks.map((c, i) => <li key={i} className={c.passed ? 'text-olive-800' : 'text-wine'}>{c.passed ? '✓' : '✗'} {c.name}: {c.detail}</li>)}
                </ul>
              ) : (
                <p className="mt-1 text-[11px] text-muted">Verifying backup integrity…</p>
              )}
            </div>
            <label className="mt-3 block">
              <span className="field-label">Type RESTORE to confirm</span>
              <input className="input font-mono" value={restoreText} onChange={(e) => { setRestoreText(e.target.value); setRestoreError(''); }} placeholder="RESTORE" autoComplete="off" />
            </label>
            {restoreError && <p role="alert" className="mt-2 rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2 text-[12px] text-wine">{restoreError}</p>}
            {!restoreChecksPassed && verify?.id === restoreTarget.id && <p className="mt-2 text-[11.5px] font-semibold text-wine">Restore is blocked because integrity checks failed.</p>}
            <div className="mt-4 flex justify-end gap-2">
              <Btn variant="ghost" onClick={() => setRestoreTarget(null)}>Cancel</Btn>
              <Btn variant="danger" icon={RotateCcw} disabled={busy === 'restore' || !restoreChecksPassed || restoreText.trim().toUpperCase() !== 'RESTORE'} onClick={() => void runRestore()}>{busy === 'restore' ? 'Restoring…' : 'Restore database and files'}</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
