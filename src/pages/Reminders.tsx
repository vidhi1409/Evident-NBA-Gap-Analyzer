import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, BellRing, CheckCircle2, Clock, Mail, RefreshCw, Send, Settings2, UserCheck } from '../components/icons';
import { Badge, Btn, Callout, EmptyState, PageHead, PriorityBadge } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { useStore } from '../lib/store';
import { cn, fmtDateTime } from '../lib/utils';
import type { Priority } from '../types';

interface ReminderRow {
  id: string; type: string; title: string; body: string; priority: Priority; departmentId: string | null;
  departmentName: string | null; criterionId: string | null; dueDate: string | null; daysToDue: number | null;
  overdue: boolean; status: 'open' | 'resolved'; sourceRecordId: string | null; assigneeId: string | null;
  assigneeName: string | null; createdAt: string; resolvedAt: string | null;
  subCode: string | null; evidenceType: string | null; emailSentAt: string | null;
  emailStatus: 'not_sent' | 'sent' | 'failed'; emailError: string | null; emailAttempts: number;
  emailRecipients: string | null; emailLastAttemptAt: string | null;
}

interface EmailLogRow {
  id: string; at: string; action: string; userName: string; role: string; reminderTitle: string; details: string; sent: boolean;
}

interface ReminderResponse {
  items: ReminderRow[];
  summary: { open: number; resolved: number; overdue: number; highPriority: number; upcoming: number; unassigned: number; byType: Record<string, number> };
  today: string;
}

interface Prefs {
  reminderScheduleMinutes: number;
  reminderLeadDays: number;
  reminderExpiryLeadDays: number;
  emailReminders: boolean;
  emailRecipientsHod: boolean;
  emailRecipientsFaculty: boolean;
  emailConfigured: boolean;
  smtp?: { configured: boolean; host: string; port: number; from: string; usernameSet: boolean; passwordSet: boolean; starttls: boolean; ssl: boolean; timeoutSeconds: number; missing: string[] };
  canEdit: boolean;
  lastGeneratedAt: string | null;
}

const TYPE_LABEL: Record<string, string> = {
  overdue_task: 'Overdue task', task_deadline: 'Task due soon', due_soon_task: 'Task due soon',
  overdue_gap: 'Overdue gap', gap_deadline: 'Gap due soon', unassigned_gap: 'Unassigned gap',
  review_pending: 'Review pending', awaiting_verification: 'Awaiting verification', changes_required: 'Changes required',
  missing_document: 'Missing mandatory evidence', missing_subcriterion: 'Missing subcriterion evidence',
  expiring_document: 'Expiring document', expired_document: 'Expired document',
  outdated_academic_year: 'Outdated academic year', outdated_document: 'Outdated document',
  rejected_document: 'Rejected document', replacement_required: 'Replacement required',
  low_quality_evidence: 'Low-quality evidence', backup_stale: 'Backup stale', backup_never: 'No backup yet',
  framework_inactive: 'Framework inactive', deadline_approaching: 'Deadline approaching',
};

export default function Reminders() {
  const { state, currentUser, toast } = useStore();
  const user = currentUser!;
  const canManage = user.role === 'coordinator' || user.role === 'admin';
  const [data, setData] = useState<ReminderResponse | null>(null);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [typeFilter, setTypeFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [busy, setBusy] = useState('');
  const [prefForm, setPrefForm] = useState({ reminderScheduleMinutes: 60, reminderLeadDays: 3, reminderExpiryLeadDays: 30, emailReminders: false, emailRecipientsHod: true, emailRecipientsFaculty: true });
  const [emailLog, setEmailLog] = useState<EmailLogRow[]>([]);
  const [assignDraft, setAssignDraft] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [list, p, log] = await Promise.all([
        api<ReminderResponse>('/api/reminders'),
        api<Prefs>('/api/reminders/preferences'),
        canManage ? api<{ items: EmailLogRow[] }>('/api/reminders/email-log?limit=8').catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      ]);
      setData(list);
      setPrefs(p);
      setEmailLog(log.items);
      setPrefForm({ reminderScheduleMinutes: p.reminderScheduleMinutes, reminderLeadDays: p.reminderLeadDays, reminderExpiryLeadDays: p.reminderExpiryLeadDays ?? 30, emailReminders: p.emailReminders, emailRecipientsHod: p.emailRecipientsHod ?? true, emailRecipientsFaculty: p.emailRecipientsFaculty ?? true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const items = (data?.items ?? []).filter((r) => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (typeFilter && r.type !== typeFilter) return false;
    if (priorityFilter && r.priority !== priorityFilter) return false;
    if (overdueOnly && !r.overdue) return false;
    return true;
  });

  const types = Array.from(new Set((data?.items ?? []).map((r) => r.type))).sort();
  const assignableUsers = state.users.filter((u) => u.status === 'active' && ['coordinator', 'hod', 'faculty'].includes(u.role));

  async function regenerate() {
    setBusy('generate');
    try {
      const res = await api<{ created: number; reopened: number; resolved: number; active: number }>('/api/reminders/generate', { method: 'POST' });
      toast(`Reminders updated: ${res.created} created, ${res.reopened} reopened, ${res.resolved} auto-resolved from ${res.active} checked conditions.`);
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function savePrefs() {
    setBusy('prefs');
    try {
      const res = await api<{ preferences: Prefs }>('/api/reminders/preferences', { method: 'PUT', body: prefForm });
      setPrefs(res.preferences);
      toast('Reminder preferences saved.');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function sendTestEmail() {
    setBusy('test-email');
    try {
      const res = await api<{ to: string; sentAt: string; note: string }>('/api/reminders/test-email', { method: 'POST' });
      toast(`SMTP server accepted the test email for ${res.to}. ${res.note}`);
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function retryEmail(reminder: ReminderRow) {
    setBusy(`email-${reminder.id}`);
    try {
      const res = await api<{ sent: boolean; note: string }>(`/api/reminders/${reminder.id}/retry-email`, { method: 'POST' });
      toast(res.note, res.sent ? 'success' : 'error');
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function assign(reminder: ReminderRow) {
    const uid = assignDraft[reminder.id];
    if (!uid) return;
    setBusy(reminder.id);
    try {
      await api(`/api/reminders/${reminder.id}`, { method: 'PATCH', body: { assigneeId: uid } });
      toast('Reminder assigned and the assignee was notified.');
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function setPriority(reminder: ReminderRow, priority: Priority) {
    setBusy(reminder.id);
    try {
      await api(`/api/reminders/${reminder.id}`, { method: 'PATCH', body: { priority } });
      toast('Reminder priority updated.');
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Workspace"
        title="Reminders & deadlines"
        description="Automatic reminders generated from real workspace conditions: overdue tasks, gaps without owners, reviews pending, stale backups, expiring documents and low-quality evidence."
        actions={
          <div className="flex flex-wrap gap-2">
            <Badge tone={data && data.summary.overdue > 0 ? 'danger' : 'olive'} className="bg-ivory/80">
              {data?.summary.open ?? 0} open · {data?.summary.overdue ?? 0} overdue · {data?.summary.highPriority ?? 0} high priority
            </Badge>
            {canManage && <Btn variant="primary" size="sm" icon={RefreshCw} onClick={() => void regenerate()} disabled={busy === 'generate'}>{busy === 'generate' ? 'Checking…' : 'Regenerate now'}</Btn>}
          </div>
        }
      />

      <Callout tone="info" title="Reminders follow the workspace, not a fixed timer">
        The reminder engine (and the background scheduler when enabled) checks active conditions and creates, reopens or auto-resolves reminders. A reminder closes automatically when its condition is fixed, such as assigning an owner, completing a review or taking a fresh backup. Reminders are visible only for records you are allowed to see. Email delivery is optional and works only when SMTP is configured on the server.
      </Callout>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { label: 'Open reminders', value: data?.summary.open ?? 0, icon: BellRing, tone: 'text-olive-700' },
          { label: 'Overdue', value: data?.summary.overdue ?? 0, icon: AlertTriangle, tone: 'text-burgundy' },
          { label: 'High / critical', value: data?.summary.highPriority ?? 0, icon: Clock, tone: 'text-[#8a6420]' },
          { label: 'Due within 7 days', value: data?.summary.upcoming ?? 0, icon: Clock, tone: 'text-olive-700' },
          { label: 'Without an owner', value: data?.summary.unassigned ?? 0, icon: UserCheck, tone: 'text-muted' },
        ].map((s) => (
          <div key={s.label} className="card flex items-center gap-3 p-3.5">
            <s.icon size={18} className={cn('shrink-0', s.tone)} aria-hidden="true" />
            <div><p className="font-display text-[19px] font-extrabold leading-none text-charcoal">{s.value}</p><p className="mt-1 text-[10.5px] font-semibold uppercase tracking-wide text-muted">{s.label}</p></div>
          </div>
        ))}
      </div>

      {canManage && prefs && (
        <section className="card p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Settings2 size={16} className="text-olive-600" aria-hidden="true" />
            <h2 className="section-title">Reminder schedule & email</h2>
            {prefs.lastGeneratedAt && <span className="ml-auto text-[10.5px] text-muted">Last generated {fmtDateTime(prefs.lastGeneratedAt)}</span>}
          </div>
          <div className="mt-3 grid items-end gap-3 sm:grid-cols-5">
            <label className="block">
              <span className="field-label">Check interval (minutes, 5–1440)</span>
              <input type="text" inputMode="numeric" className="input h-9 text-[12px]" value={prefForm.reminderScheduleMinutes} onChange={(e) => setPrefForm({ ...prefForm, reminderScheduleMinutes: Number(e.target.value) || 0 })} />
            </label>
            <label className="block">
              <span className="field-label">Lead time for due-soon (days, 0–30)</span>
              <input type="text" inputMode="numeric" className="input h-9 text-[12px]" value={prefForm.reminderLeadDays} onChange={(e) => setPrefForm({ ...prefForm, reminderLeadDays: Number(e.target.value) || 0 })} />
            </label>
            <label className="block">
              <span className="field-label">Expiry warning lead (days, 0–180)</span>
              <input type="text" inputMode="numeric" className="input h-9 text-[12px]" value={prefForm.reminderExpiryLeadDays} onChange={(e) => setPrefForm({ ...prefForm, reminderExpiryLeadDays: Number(e.target.value) || 0 })} />
            </label>
            <label className="flex items-start gap-2 text-[11.5px] text-charcoal">
              <input type="checkbox" className="mt-1" checked={prefForm.emailReminders} disabled={!prefs.emailConfigured} onChange={(e) => setPrefForm({ ...prefForm, emailReminders: e.target.checked })} />
              <span>Send email digests {prefs.emailConfigured ? '(SMTP configured)' : '(SMTP not configured on server)'}</span>
            </label>
            <div className="sm:text-right"><Btn variant="secondary" size="sm" onClick={() => void savePrefs()} disabled={busy === 'prefs'}>{busy === 'prefs' ? 'Saving…' : 'Save preferences'}</Btn></div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-stone/60 pt-3">
            <span className="text-[11px] font-semibold text-charcoal">Email recipients:</span>
            <label className="flex items-center gap-1.5 text-[11.5px] text-charcoal"><input type="checkbox" checked={prefForm.emailRecipientsHod} onChange={(e) => setPrefForm({ ...prefForm, emailRecipientsHod: e.target.checked })} /> Department Heads</label>
            <label className="flex items-center gap-1.5 text-[11.5px] text-charcoal"><input type="checkbox" checked={prefForm.emailRecipientsFaculty} onChange={(e) => setPrefForm({ ...prefForm, emailRecipientsFaculty: e.target.checked })} /> Faculty members</label>
            <span className="text-[10.5px] text-muted">Assigned owners receive their own task reminders. Institution reminders go to coordinators.</span>
            {prefs.emailConfigured && <Btn variant="secondary" size="sm" icon={Mail} onClick={() => void sendTestEmail()} disabled={busy === 'test-email'}>{busy === 'test-email' ? 'Sending…' : 'Send test email'}</Btn>}
          </div>
          <div className={cn('mt-3 rounded-control border px-3 py-2 text-[11px] leading-relaxed', prefs.emailConfigured ? 'border-olive-100 bg-olive-50/60 text-forest' : 'border-gold-light bg-[#F6EEDD]/70 text-[#6d5324]')}>
            {prefs.emailConfigured ? (
              <span>SMTP server configured: <strong>{prefs.smtp?.host}:{prefs.smtp?.port}</strong> · From {prefs.smtp?.from} · {prefs.smtp?.ssl ? 'implicit TLS' : prefs.smtp?.starttls ? 'STARTTLS when offered' : 'no TLS'} · credentials {prefs.smtp?.usernameSet ? 'set on server' : 'not set'}. Emails are marked sent only after the SMTP server accepts them.</span>
            ) : (
              <span>Email delivery is not configured. A server administrator must set <code>EVIDENT_EMAIL_ENABLED=true</code>, <code>EVIDENT_SMTP_HOST</code>, <code>EVIDENT_SMTP_FROM</code> and optional credentials in the server environment. Missing: {(prefs.smtp?.missing ?? []).join(', ') || 'SMTP host/from'}.</span>
            )}
          </div>
        </section>
      )}

      {canManage && emailLog.length > 0 && (
        <section className="card p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Mail size={16} className="text-olive-600" aria-hidden="true" />
            <h2 className="section-title">Email delivery log</h2>
            <span className="ml-auto text-[10.5px] text-muted">Last {emailLog.length} attempt(s)</span>
          </div>
          <ul className="mt-2.5 divide-y divide-stone/50">
            {emailLog.map((e) => (
              <li key={e.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2 text-[11px]">
                <Badge tone={e.sent ? 'sage' : 'danger'}>{e.sent ? 'Accepted by SMTP' : 'Failed'}</Badge>
                <span className="font-semibold text-charcoal">{e.reminderTitle}</span>
                <span className="text-muted">{fmtDateTime(e.at)}{e.userName ? ` · ${e.userName}` : ''}</span>
                <span className="w-full text-[10.5px] text-muted">{e.details}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Reminder status" className="input h-9 w-auto text-[12px]" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'open' | 'resolved' | 'all')}>
          <option value="open">Open</option>
          <option value="resolved">Resolved</option>
          <option value="all">All</option>
        </select>
        <select aria-label="Reminder type" className="input h-9 w-auto text-[12px]" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="">All types</option>
          {types.map((tp) => <option key={tp} value={tp}>{TYPE_LABEL[tp] ?? tp}</option>)}
        </select>
        <select aria-label="Reminder priority" className="input h-9 w-auto text-[12px]" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
          <option value="">All priorities</option>
          {['critical', 'high', 'medium', 'low'].map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-[12px] text-charcoal"><input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} /> Overdue only</label>
        <button type="button" className="link ml-auto inline-flex items-center gap-1 text-[11.5px]" onClick={() => void load()}><RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh</button>
      </div>

      {error && <div role="alert" className="rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">{error}</div>}

      {loading && !data ? (
        <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="card h-20 animate-pulse" />)}</div>
      ) : items.length === 0 ? (
        <div className="card p-6"><EmptyState icon={CheckCircle2} title={statusFilter === 'resolved' ? 'No resolved reminders' : 'No open reminders in this view'} description="When a real condition needs attention you'll see it here. Use filters to view resolved or all reminders." /></div>
      ) : (
        <ul className="space-y-2.5">
          {items.map((r) => (
            <li key={r.id} className={cn('card p-4', r.status === 'resolved' && 'opacity-75')}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={r.status === 'resolved' ? 'sage' : r.overdue ? 'danger' : 'olive'}>{r.status === 'resolved' ? 'Resolved' : r.overdue ? 'Overdue' : 'Open'}</Badge>
                    <PriorityBadge priority={r.priority} />
                    <Badge tone="neutral">{TYPE_LABEL[r.type] ?? r.type}</Badge>
                    {r.departmentName && <Badge tone="neutral">{r.departmentName}</Badge>}
                    {r.criterionId && <Badge tone="olive">{r.criterionId}{r.subCode ? ` · ${r.subCode}` : ''}</Badge>}
                    {r.evidenceType && <Badge tone="neutral">{r.evidenceType}</Badge>}
                    {r.emailStatus === 'sent' && r.emailSentAt && <Badge tone="sage">Email accepted {fmtDateTime(r.emailSentAt)}</Badge>}
                    {r.emailStatus === 'failed' && <Badge tone="danger">Email failed · {r.emailAttempts} attempt(s)</Badge>}
                    {r.emailStatus === 'not_sent' && prefs?.emailConfigured && prefs?.emailReminders && r.status === 'open' && <Badge tone="neutral">Email not sent</Badge>}
                  </div>
                  {r.emailStatus === 'failed' && r.emailError && (
                    <p className="mt-1.5 rounded-control border border-burgundy/20 bg-burgundy/[0.05] px-2.5 py-1.5 text-[10.5px] text-wine">{r.emailError}{r.emailRecipients ? ` · Recipients: ${r.emailRecipients}` : ''}</p>
                  )}
                  {r.emailRecipients && r.emailStatus === 'sent' && <p className="mt-1 text-[10px] text-muted">Email recipients: {r.emailRecipients}</p>}
                  <p className="mt-1.5 font-display text-[13px] font-extrabold text-charcoal">{r.title}</p>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{r.body}</p>
                  <p className="mt-1 text-[10.5px] text-muted">
                    {r.dueDate ? (r.daysToDue !== null ? `Due ${r.dueDate} (${r.daysToDue < 0 ? `${Math.abs(r.daysToDue)} day(s) overdue` : r.daysToDue === 0 ? 'due today' : `in ${r.daysToDue} day(s)`})` : `Due ${r.dueDate}`) : 'No due date'}
                    {r.assigneeName ? ` · Owner: ${r.assigneeName}` : ' · No owner assigned'}
                    {r.resolvedAt ? ` · Resolved ${fmtDateTime(r.resolvedAt)}` : ''}
                  </p>
                  {r.sourceRecordId && (
                    <p className="mt-1 text-[10.5px] text-muted">
                      Linked record: <span className="font-mono">{r.sourceRecordId}</span>
                      {r.type.includes('task') && <> · <Link className="link" to="/tasks">Open tasks</Link></>}
                      {r.type.includes('gap') && <> · <Link className="link" to="/gaps">Open gap analysis</Link></>}
                      {r.type.includes('review') && <> · <Link className="link" to="/classification">Open classification review</Link></>}
                      {r.type.includes('backup') && user.role === 'admin' && <> · <Link className="link" to="/admin/backup">Open backup & recovery</Link></>}
                    </p>
                  )}
                </div>
                {canManage && r.status === 'open' && (
                  <div className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-[230px]">
                    <div className="flex gap-1.5">
                      <select aria-label={`Assign reminder ${r.id}`} className="input h-8 flex-1 text-[11.5px]" value={assignDraft[r.id] ?? r.assigneeId ?? ''} onChange={(e) => setAssignDraft({ ...assignDraft, [r.id]: e.target.value })}>
                        <option value="">Assign owner…</option>
                        {assignableUsers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </select>
                      <Btn variant="secondary" size="sm" icon={UserCheck} onClick={() => void assign(r)} disabled={busy === r.id || !(assignDraft[r.id] ?? r.assigneeId)}>Assign</Btn>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10.5px] text-muted">Priority</span>
                      <select aria-label={`Priority for reminder ${r.id}`} className="input h-8 flex-1 text-[11.5px]" value={r.priority} onChange={(e) => void setPriority(r, e.target.value as Priority)} disabled={busy === r.id}>
                        {['low', 'medium', 'high', 'critical'].map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </div>
                    {prefs?.emailConfigured && (
                      <Btn variant="secondary" size="sm" icon={Send} onClick={() => void retryEmail(r)} disabled={busy === `email-${r.id}`}>
                        {busy === `email-${r.id}` ? 'Sending…' : r.emailStatus === 'failed' ? 'Retry email' : r.emailStatus === 'sent' ? 'Send again' : 'Send email'}
                      </Btn>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
