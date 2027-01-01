import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileUp,
  Link2,
  MessageSquare,
  Plus,
  RotateCcw,
  Send,
} from 'lucide-react';
import { Badge, Btn, Callout, Drawer, EmptyState, Modal, PageHead, PriorityBadge } from '../components/ui';
import { api, errorMessage, uploadForm } from '../lib/api';
import { useStore } from '../lib/store';
import { cn, fmtDateTime, fmtRelative, roleLabel } from '../lib/utils';
import type { Priority } from '../types';

interface TaskRow {
  id: string; title: string; description: string; instructions: string; criterionId: string | null; gapId: string | null;
  departmentId: string; assigneeId: string | null; assigneeName: string; createdByName: string; priority: Priority;
  startDate: string | null; dueDate: string | null; status: string; progress: number; createdAt: string; updatedAt: string;
  submittedAt: string | null; completedAt: string | null; reviewNote: string | null; isOverdue?: boolean; daysToDue?: number | null; gapTitle?: string | null;
}

interface TaskDetail extends TaskRow {
  comments: { id: string; authorName: string; body: string; createdAt: string }[];
  evidence: { id: string; documentId: string; fileName: string; note: string; addedBy: string; createdAt: string }[];
  activity: { at: string; by: string; action: string; details: string }[];
  gap: { id: string; title: string; status: string; criterionId: string } | null;
}

interface TaskListResponse {
  items: TaskRow[];
  summary: { total: number; open: number; overdue: number; submitted: number; completed: number; byStatus: Record<string, number> };
  today: string;
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'Unassigned', assigned: 'Assigned', in_progress: 'In progress', submitted: 'Submitted for review',
  changes_required: 'Changes required', completed: 'Completed',
};

const STATUS_TONE: Record<string, 'neutral' | 'olive' | 'gold' | 'sage' | 'danger'> = {
  pending: 'neutral', assigned: 'neutral', in_progress: 'olive', submitted: 'gold', changes_required: 'danger', completed: 'sage',
};

export default function Tasks() {
  const { state, currentUser, refresh, toast } = useStore();
  const user = currentUser!;
  const isCoord = user.role === 'coordinator';
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState<TaskListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('task'));
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState('');
  const [note, setNote] = useState('');
  const [comment, setComment] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    title: '', description: '', instructions: '', departmentId: state.departments[0]?.id ?? '', assigneeId: '', criterionId: '',
    gapId: '', priority: 'medium' as Priority, dueDate: '',
  });
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState('');
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [evidenceNote, setEvidenceNote] = useState('');
  const [linkDocId, setLinkDocId] = useState('');
  const [editAssignee, setEditAssignee] = useState('');
  const [editDue, setEditDue] = useState('');
  const [editPriority, setEditPriority] = useState<Priority>('medium');

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (statusFilter) p.set('status', statusFilter);
    if (priorityFilter) p.set('priority', priorityFilter);
    if (assigneeFilter) p.set('assigneeId', assigneeFilter);
    if (overdueOnly) p.set('overdue', 'true');
    return p.toString();
  }, [statusFilter, priorityFilter, assigneeFilter, overdueOnly]);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await api<TaskListResponse>(`/api/tasks${query ? `?${query}` : ''}`));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => { void loadList(); }, [loadList]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailBusy(true);
    try {
      setDetail(await api<TaskDetail>(`/api/tasks/${id}`));
    } catch (err) {
      toast(errorMessage(err), 'error');
      setDetail(null);
    } finally {
      setDetailBusy(false);
    }
  }, [toast]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
    else setDetail(null);
  }, [selectedId, loadDetail]);

  useEffect(() => {
    if (detail) {
      setEditAssignee(detail.assigneeId ?? '');
      setEditDue(detail.dueDate ?? '');
      setEditPriority(detail.priority);
    }
  }, [detail?.id, detail?.assigneeId, detail?.dueDate, detail?.priority]);

  function openTask(id: string | null) {
    setSelectedId(id);
    setNote('');
    setComment('');
    const next = new URLSearchParams(searchParams);
    if (id) next.set('task', id);
    else next.delete('task');
    setSearchParams(next, { replace: true });
  }

  async function runAction(key: string, fn: () => Promise<unknown>, success: string) {
    setActionBusy(key);
    try {
      await fn();
      toast(success);
      await refresh();
      await loadList();
      if (selectedId) await loadDetail(selectedId);
      setNote('');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setActionBusy('');
    }
  }

  const assignees = state.users.filter((u) => u.status === 'active' && ['coordinator', 'hod', 'faculty'].includes(u.role));
  const formGaps = state.gaps.filter((g) => g.departmentId === form.departmentId && g.status !== 'resolved');
  const formAssignees = assignees.filter((u) => !u.departmentId || u.departmentId === form.departmentId || u.role === 'coordinator');

  async function createTask() {
    if (!form.title.trim()) { setCreateError('Enter a task title.'); return; }
    if (!form.departmentId) { setCreateError('Choose a department.'); return; }
    setCreateBusy(true);
    setCreateError('');
    try {
      const res = await api<{ task: TaskDetail }>('/api/tasks', {
        method: 'POST',
        body: {
          title: form.title.trim(), description: form.description.trim(), instructions: form.instructions.trim(),
          departmentId: form.departmentId, assigneeId: form.assigneeId || null, criterionId: form.criterionId || null,
          gapId: form.gapId || null, priority: form.priority, dueDate: form.dueDate || null,
        },
      });
      toast('Task created.');
      setCreateOpen(false);
      setForm({ title: '', description: '', instructions: '', departmentId: state.departments[0]?.id ?? '', assigneeId: '', criterionId: '', gapId: '', priority: 'medium', dueDate: '' });
      await refresh();
      await loadList();
      openTask(res.task.id);
    } catch (err) {
      setCreateError(errorMessage(err));
    } finally {
      setCreateBusy(false);
    }
  }

  const isAssignee = detail?.assigneeId === user.id;
  const canEdit = isCoord || isAssignee;
  const linkableDocs = detail ? state.docs.filter((d) => d.departmentId === detail.departmentId && d.hasFile && d.status !== 'archived') : [];
  const detailAssignees = state.users.filter(
    (u) => u.status === 'active' && ['coordinator', 'hod', 'faculty'].includes(u.role) && (!u.departmentId || u.departmentId === detail?.departmentId || u.role === 'coordinator'),
  );

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Workspace"
        title="Tasks & assignments"
        description="Assign accreditation work to coordinators, department heads and faculty, track progress, collect evidence and review submissions. Completion never awards marks without verified evidence."
        actions={
          <div className="flex flex-wrap gap-2">
            <Badge tone="olive" className="bg-ivory/80">{data?.summary.open ?? 0} open · {data?.summary.overdue ?? 0} overdue · {data?.summary.submitted ?? 0} awaiting review</Badge>
            {isCoord && <Btn variant="primary" size="sm" icon={Plus} onClick={() => { setCreateError(''); setCreateOpen(true); }}>New task</Btn>}
          </div>
        }
      />

      <Callout tone="info" title="Who sees what">
        Coordinators see and manage all tasks. Department Heads see tasks for their department. Faculty see only tasks assigned to them. Faculty can attach only documents they uploaded themselves. Submitting a task requires at least one linked or uploaded evidence item, and only the coordinator can approve or return it.
      </Callout>

      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Filter by status" className="input h-9 w-auto text-[12px]" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select aria-label="Filter by priority" className="input h-9 w-auto text-[12px]" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
          <option value="">All priorities</option>
          {['critical', 'high', 'medium', 'low'].map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        {user.role !== 'faculty' && (
          <select aria-label="Filter by assignee" className="input h-9 w-auto text-[12px]" value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)}>
            <option value="">All assignees</option>
            {assignees.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        )}
        <label className="flex items-center gap-1.5 text-[12px] text-charcoal">
          <input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} /> Overdue only
        </label>
        <button type="button" className="link ml-auto inline-flex items-center gap-1 text-[11.5px]" onClick={() => void loadList()}><RotateCcw size={12} className={loading ? 'animate-spin' : ''} /> Refresh</button>
      </div>

      {error && <div role="alert" className="rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">{error}</div>}

      <section className="space-y-2.5">
          {loading && !data ? (
            Array.from({ length: 4 }).map((_, i) => <div key={i} className="card h-24 animate-pulse" />)
          ) : !data || data.items.length === 0 ? (
            <div className="card p-6">
              <EmptyState
                icon={CheckCircle2}
                title="No tasks match these filters"
                description="Create a task or change the filters to see assignments."
                action={isCoord ? <Btn variant="primary" size="sm" icon={Plus} onClick={() => { setCreateError(''); setCreateOpen(true); }}>New task</Btn> : undefined}
              />
            </div>
          ) : (
            data.items.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => openTask(t.id)}
                className={cn('card w-full p-4 text-left transition-shadow hover:shadow-[var(--shadow-float)]', selectedId === t.id && 'ring-2 ring-olive-500/50')}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[10.5px] text-muted">{t.id}</span>
                      <Badge tone={STATUS_TONE[t.status] ?? 'neutral'}>{STATUS_LABEL[t.status] ?? t.status}</Badge>
                      <PriorityBadge priority={t.priority} />
                      {t.isOverdue && <Badge tone="danger"><AlertTriangle size={10} /> Overdue</Badge>}
                    </div>
                    <p className="mt-1.5 font-display text-[13px] font-extrabold text-charcoal">{t.title}</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {t.assigneeName ? `Assigned to ${t.assigneeName}` : 'Unassigned'} · {t.departmentId}
                      {t.criterionId ? ` · ${t.criterionId}` : ''}
                      {t.dueDate ? ` · due ${t.dueDate}` : ' · no deadline'}
                    </p>
                  </div>
                  <div className="w-24 shrink-0">
                    <div className="flex items-center justify-between text-[10px] font-semibold text-muted"><span>Progress</span><span>{t.progress}%</span></div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-stone/60"><div className="h-full rounded-full bg-olive-600" style={{ width: `${t.progress}%` }} /></div>
                  </div>
                </div>
              </button>
            ))
          )}
      </section>

      <Drawer
        open={Boolean(selectedId)}
        onClose={() => openTask(null)}
        eyebrow={detail ? `${detail.id} · ${detail.assigneeName || 'Unassigned'}` : 'Task'}
        title={detail?.title ?? 'Task details'}
        width="max-w-2xl"
      >
          {detailBusy && !detail ? (
            <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-9 animate-pulse rounded-control bg-stone/40" />)}</div>
          ) : detail ? (
            <div className="space-y-4">
              <div>
                  <p className="font-mono text-[10.5px] text-muted">{detail.id} · created by {detail.createdByName} · {fmtRelative(detail.createdAt)}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge tone={STATUS_TONE[detail.status] ?? 'neutral'}>{STATUS_LABEL[detail.status] ?? detail.status}</Badge>
                    <PriorityBadge priority={detail.priority} />
                    <Badge tone="neutral">{detail.departmentId}</Badge>
                    {detail.criterionId && <Badge tone="olive">{detail.criterionId}</Badge>}
                    {detail.isOverdue && <Badge tone="danger">Overdue</Badge>}
                  </div>
              </div>

              <dl className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-control border border-stone/60 bg-cream/40 px-2.5 py-2"><dt className="text-muted">Assignee</dt><dd className="mt-0.5 font-semibold text-charcoal">{detail.assigneeName || 'Unassigned'}</dd></div>
                <div className="rounded-control border border-stone/60 bg-cream/40 px-2.5 py-2"><dt className="text-muted">Deadline</dt><dd className="mt-0.5 font-semibold text-charcoal">{detail.dueDate || 'Not set'}</dd></div>
                <div className="rounded-control border border-stone/60 bg-cream/40 px-2.5 py-2"><dt className="text-muted">Progress</dt><dd className="mt-0.5 font-semibold text-charcoal">{detail.progress}%</dd></div>
                <div className="rounded-control border border-stone/60 bg-cream/40 px-2.5 py-2"><dt className="text-muted">Linked gap</dt><dd className="mt-0.5 truncate font-semibold text-charcoal">{detail.gap ? `${detail.gap.id} · ${detail.gap.status}` : 'None'}</dd></div>
              </dl>

              {isCoord && detail.status !== 'completed' && (
                <details className="rounded-control border border-stone/60 bg-cream/40 p-3 text-[11.5px]">
                  <summary className="cursor-pointer font-display text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Assignment &amp; deadline</summary>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    <label className="block"><span className="field-label">Assignee</span>
                      <select className="input h-9 text-[11.5px]" value={editAssignee} onChange={(e) => setEditAssignee(e.target.value)}>
                        <option value="">Unassigned</option>
                        {detailAssignees.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </select>
                    </label>
                    <label className="block"><span className="field-label">Priority</span>
                      <select className="input h-9 text-[11.5px]" value={editPriority} onChange={(e) => setEditPriority(e.target.value as Priority)}>
                        {['low', 'medium', 'high', 'critical'].map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </label>
                    <label className="block"><span className="field-label">Deadline</span>
                      <input type="date" className="input h-9 text-[11.5px]" value={editDue} onChange={(e) => setEditDue(e.target.value)} />
                    </label>
                  </div>
                  <div className="mt-2 flex justify-end">
                    <Btn variant="secondary" size="sm" disabled={actionBusy === 'update'} onClick={() => {
                      if (!detail) return;
                      void runAction('update', () => api(`/api/tasks/${detail.id}`, {
                        method: 'PATCH',
                        body: { assigneeId: editAssignee || null, priority: editPriority, ...(editDue ? { dueDate: editDue } : {}) },
                      }), 'Task assignment updated.');
                    }}>Save changes</Btn>
                  </div>
                </details>
              )}

              {detail.description && <p className="text-[12px] leading-relaxed text-charcoal">{detail.description}</p>}
              {detail.instructions && <div className="rounded-control border border-stone/60 bg-cream/40 px-3 py-2 text-[11.5px] leading-relaxed text-muted"><strong className="text-charcoal">Instructions:</strong> {detail.instructions}</div>}
              {detail.reviewNote && <div className="rounded-control border border-gold/40 bg-gold-light/40 px-3 py-2 text-[11.5px] leading-relaxed text-[#6d5324]"><strong>Review note:</strong> {detail.reviewNote}</div>}

              {canEdit && detail.status !== 'completed' && (
                <div className="flex flex-wrap gap-2">
                  {(detail.status === 'assigned' || detail.status === 'changes_required' || (isCoord && detail.status === 'pending')) && (
                    <Btn variant="primary" size="sm" icon={Clock} disabled={actionBusy === 'status'} onClick={() => void runAction('status', () => api(`/api/tasks/${detail.id}/status`, { method: 'POST', body: { status: 'in_progress' } }), 'Task marked in progress.')}>Start work</Btn>
                  )}
                  {detail.status === 'in_progress' && (
                    <Btn variant="primary" size="sm" icon={Send} disabled={actionBusy === 'status'} onClick={() => void runAction('status', () => api(`/api/tasks/${detail.id}/status`, { method: 'POST', body: { status: 'submitted' } }), 'Task submitted for coordinator review.')}>Submit for review</Btn>
                  )}
                </div>
              )}

              {isCoord && detail.status === 'submitted' && (
                <div className="rounded-control border border-olive-300/70 bg-olive-50/50 p-3">
                  <h3 className="font-display text-[12px] font-bold text-charcoal">Coordinator review</h3>
                  <textarea className="input mt-2 min-h-[60px] text-[12px]" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Review note (required when returning for changes)" />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Btn variant="primary" size="sm" icon={CheckCircle2} disabled={actionBusy === 'approve'} onClick={() => void runAction('approve', () => api(`/api/tasks/${detail.id}/review`, { method: 'POST', body: { decision: 'approve', note } }), 'Task approved.')}>Approve & complete</Btn>
                    <Btn variant="secondary" size="sm" icon={RotateCcw} disabled={actionBusy === 'return'} onClick={() => void runAction('return', () => api(`/api/tasks/${detail.id}/review`, { method: 'POST', body: { decision: 'changes_required', note } }), 'Task returned for changes.')}>Return for changes</Btn>
                  </div>
                </div>
              )}

              <div>
                <h3 className="font-display text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Evidence ({detail.evidence.length})</h3>
                {detail.evidence.length === 0 ? <p className="mt-1 text-[11.5px] text-muted">No evidence attached yet. At least one evidence item is required before submitting.</p> : (
                  <ul className="mt-1.5 space-y-1.5">
                    {detail.evidence.map((ev) => (
                      <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-stone/60 bg-cream/30 px-3 py-2 text-[11.5px]">
                        <span className="min-w-0"><span className="font-semibold text-charcoal">{ev.fileName}</span><span className="block text-[10.5px] text-muted">{ev.addedBy} · {fmtDateTime(ev.createdAt)} · doc {ev.documentId}</span></span>
                        {ev.note && <span className="text-[10.5px] text-muted">{ev.note}</span>}
                      </li>
                    ))}
                  </ul>
                )}
                {canEdit && detail.status !== 'completed' && (
                  <div className="mt-2.5 space-y-2 rounded-control border border-stone/60 bg-cream/30 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <input type="file" accept=".pdf,.docx,.xlsx,.csv,.png,.jpg,.jpeg" aria-label="Upload evidence file for task" onChange={(e) => setEvidenceFile(e.target.files?.[0] ?? null)} className="text-[11px]" />
                      <input className="input h-8 max-w-[180px] text-[11.5px]" placeholder="Optional note" value={evidenceNote} onChange={(e) => setEvidenceNote(e.target.value)} />
                      <Btn variant="secondary" size="sm" icon={FileUp} disabled={!evidenceFile || actionBusy === 'upload'} onClick={() => {
                        if (!evidenceFile || !detail) return;
                        const form = new FormData();
                        form.append('file', evidenceFile, evidenceFile.name);
                        form.append('note', evidenceNote);
                        void runAction('upload', () => uploadForm(`/api/tasks/${detail.id}/evidence`, form), 'Evidence uploaded to task. Processing and verification required before it counts.').then(() => { setEvidenceFile(null); setEvidenceNote(''); });
                      }}>Upload evidence</Btn>
                    </div>
                    {linkableDocs.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <select className="input h-8 max-w-[260px] text-[11.5px]" aria-label="Link existing evidence" value={linkDocId} onChange={(e) => setLinkDocId(e.target.value)}>
                          <option value="">Link existing department document…</option>
                          {linkableDocs.map((d) => <option key={d.id} value={d.id}>{d.title} ({d.status})</option>)}
                        </select>
                        <Btn variant="ghost" size="sm" icon={Link2} disabled={!linkDocId || actionBusy === 'link'} onClick={() => {
                          if (!detail) return;
                          void runAction('link', () => api(`/api/tasks/${detail.id}/evidence/link`, { method: 'POST', body: { documentId: linkDocId } }), 'Existing document linked to task.').then(() => setLinkDocId(''));
                        }}>Link document</Btn>
                      </div>
                    )}
                    <p className="text-[10.5px] leading-snug text-muted">Uploaded evidence is a new evidence record in the department library. It must still be reviewed/verified before it counts toward readiness or resolves a gap.</p>
                  </div>
                )}
              </div>

              <div>
                <h3 className="flex items-center gap-1.5 font-display text-[11px] font-bold uppercase tracking-[0.12em] text-muted"><MessageSquare size={12} /> Comments ({detail.comments.length})</h3>
                <ul className="mt-1.5 space-y-1.5">
                  {detail.comments.map((c) => (
                    <li key={c.id} className="rounded-control border border-stone/60 bg-cream/30 px-3 py-2 text-[11.5px]">
                      <span className="font-semibold text-charcoal">{c.authorName}</span> <span className="text-[10.5px] text-muted">· {fmtDateTime(c.createdAt)}</span>
                      <p className="mt-0.5 leading-snug text-charcoal">{c.body}</p>
                    </li>
                  ))}
                </ul>
                <div className="mt-2 flex items-start gap-2">
                  <textarea className="input min-h-[40px] flex-1 text-[12px]" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Add a comment…" />
                  <Btn variant="secondary" size="sm" icon={Send} disabled={!comment.trim() || actionBusy === 'comment'} onClick={() => {
                    if (!detail) return;
                    void runAction('comment', async () => { await api(`/api/tasks/${detail.id}/comments`, { method: 'POST', body: { body: comment.trim() } }); setComment(''); }, 'Comment added.');
                  }}>Post</Btn>
                </div>
              </div>

              {detail.activity.length > 0 && (
                <details>
                  <summary className="cursor-pointer font-display text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Activity history ({detail.activity.length})</summary>
                  <ul className="mt-1.5 space-y-1 text-[11px] text-muted">
                    {detail.activity.map((a, i) => <li key={i}><span className="font-semibold text-charcoal">{a.action}</span> by {a.by} · {fmtDateTime(a.at)} — {a.details}</li>)}
                  </ul>
                </details>
              )}
            </div>
          ) : null}
      </Drawer>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create task" size="lg">
        <div className="space-y-3">
          <label className="block"><span className="field-label">Title</span><input className="input" data-autofocus value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Upload CO PO attainment sheets for Sem V" /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="field-label">Department</span>
              <select className="input" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value, assigneeId: '', gapId: '' })}>
                {state.departments.map((d) => <option key={d.id} value={d.id}>{d.shortName} — {d.name}</option>)}
              </select>
            </label>
            <label className="block"><span className="field-label">Assign to</span>
              <select className="input" value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}>
                <option value="">Unassigned (assign later)</option>
                {formAssignees.map((u) => <option key={u.id} value={u.id}>{u.name} — {roleLabel(u.role)}{u.departmentId ? ` (${u.departmentId})` : ''}</option>)}
              </select>
            </label>
            <label className="block"><span className="field-label">Priority</span>
              <select className="input" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as Priority })}>
                {['low', 'medium', 'high', 'critical'].map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <label className="block"><span className="field-label">Deadline</span><input type="date" className="input" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></label>
            <label className="block"><span className="field-label">Criterion (optional)</span>
              <select className="input" value={form.criterionId} onChange={(e) => setForm({ ...form, criterionId: e.target.value })}>
                <option value="">None</option>
                {state.criteria.map((c) => <option key={c.id} value={c.id}>{c.id} — {c.shortName}</option>)}
              </select>
            </label>
            <label className="block"><span className="field-label">Link to gap (optional)</span>
              <select className="input" value={form.gapId} onChange={(e) => setForm({ ...form, gapId: e.target.value })}>
                <option value="">No gap link</option>
                {formGaps.map((g) => <option key={g.id} value={g.id}>{g.id} — {g.title}</option>)}
              </select>
            </label>
          </div>
          <label className="block"><span className="field-label">Description</span><textarea className="input min-h-[60px]" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <label className="block"><span className="field-label">Instructions</span><textarea className="input min-h-[60px]" value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} placeholder="What exactly should be done and attached?" /></label>
          {createError && <p role="alert" className="rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2 text-[12px] text-wine">{createError}</p>}
          <div className="flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setCreateOpen(false)}>Cancel</Btn>
            <Btn variant="primary" icon={Plus} onClick={() => void createTask()} disabled={createBusy}>{createBusy ? 'Creating…' : 'Create task'}</Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
}
