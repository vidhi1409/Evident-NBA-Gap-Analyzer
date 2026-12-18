import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  BellOff,
  CalendarRange,
  Check,
  CheckCheck,
  FileText,
  Flag,
  GitCompareArrows,
  Info,
  Settings,
} from 'lucide-react';
import { Badge, Btn, EmptyState, PageHead, Segmented } from '../components/ui';
import { useStore } from '../lib/store';
import { cn, fmtRelative } from '../lib/utils';
import type { Notification, Role } from '../types';

const TYPE_META: Record<Notification['type'], { label: string; icon: typeof Flag; tone: string }> = {
  gap: { label: 'Gap', icon: Flag, tone: 'bg-[#F8EAE3] text-[#8a452f]' },
  evidence: { label: 'Evidence', icon: FileText, tone: 'bg-[#EEF2E6] text-olive-800' },
  milestone: { label: 'Milestone', icon: CalendarRange, tone: 'bg-gold-light/55 text-[#6d5324]' },
  report: { label: 'Report', icon: FileText, tone: 'bg-[#E8EEDD] text-forest' },
  system: { label: 'System', icon: Settings, tone: 'bg-linen text-charcoal/75' },
};

type FilterKey = 'all' | 'unread' | Notification['type'];

function canSeeRoute(role: Role, route: string) {
  const path = route.split('?')[0];
  if (role === 'coordinator') return true;
  if (role === 'hod') {
    return ['/', '/departments', '/notifications', '/evidence', '/upload', '/queue', '/gaps', '/criteria', '/attainment', '/recommendations', '/progress', '/progress/milestones', '/settings', '/design-system'].some((p) => (p === '/' ? path === '/' : path === p || path.startsWith(`${p}/`)));
  }
  return ['/', '/departments', '/notifications', '/evidence', '/gaps', '/criteria', '/attainment', '/recommendations', '/progress', '/progress/milestones', '/reports', '/admin', '/audit', '/settings', '/design-system'].some((p) => (p === '/' ? path === '/' : path === p || path.startsWith(`${p}/`)));
}

export default function Notifications() {
  const { state, currentUser, markNotificationRead, markAllNotificationsRead, toast } = useStore();
  const navigate = useNavigate();
  const user = currentUser!;
  const [filter, setFilter] = useState<FilterKey>('all');

  const visibleAll = useMemo(
    () => state.notifications.filter((n) => canSeeRoute(user.role, n.route)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [state.notifications, user.role],
  );
  const unreadCount = visibleAll.filter((n) => !n.readAt).length;
  const readCount = visibleAll.length - unreadCount;

  const counts = useMemo(() => {
    const base = { all: visibleAll.length, unread: unreadCount, evidence: 0, gap: 0, milestone: 0, report: 0, system: 0 };
    for (const n of visibleAll) base[n.type] += 1;
    return base;
  }, [visibleAll, unreadCount]);

  const filtered = useMemo(() => {
    if (filter === 'all') return visibleAll;
    if (filter === 'unread') return visibleAll.filter((n) => !n.readAt);
    return visibleAll.filter((n) => n.type === filter);
  }, [filter, visibleAll]);

  function openNotification(n: Notification) {
    if (!n.readAt) markNotificationRead(n.id);
    navigate(n.route);
  }

  function markAll() {
    if (unreadCount === 0) return;
    markAllNotificationsRead();
    toast('All notifications marked as read.');
  }

  const filterOptions: { value: FilterKey; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: counts.all },
    { value: 'unread', label: 'Unread', count: counts.unread },
    { value: 'gap', label: 'Gaps', count: counts.gap },
    { value: 'evidence', label: 'Evidence', count: counts.evidence },
    { value: 'milestone', label: 'Milestones', count: counts.milestone },
    { value: 'report', label: 'Reports', count: counts.report },
    { value: 'system', label: 'System', count: counts.system },
  ];

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Workspace"
        title="Notifications"
        description={user.role === 'hod' ? 'Updates relevant to your department and role. Selecting a notification opens the related workspace record and marks it as read.' : 'Workspace updates for uploads, reviews, gaps, milestones and reports. Selecting a notification opens the related record and marks it as read.'}
        actions={<Btn variant="secondary" icon={CheckCheck} onClick={markAll} disabled={unreadCount === 0}>Mark all as read</Btn>}
      />

      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Unread', value: unreadCount, sub: 'Awaiting your attention', cls: 'bg-gold-light/35 border-gold/25 text-[#6d5324]' },
          { label: 'Read', value: readCount, sub: 'Already reviewed', cls: 'bg-ivory border-stone/70 text-charcoal' },
          { label: 'In your view', value: visibleAll.length, sub: user.role === 'coordinator' ? 'All workspace updates' : 'Filtered for your role', cls: 'bg-olive-50/70 border-olive-100 text-olive-900' },
        ].map((s) => (
          <div key={s.label} className={cn('rounded-[18px] border p-4 shadow-[var(--shadow-card)]', s.cls)}>
            <p className="text-[11px] font-semibold opacity-70">{s.label}</p>
            <p className="mt-2 font-display text-[27px] font-extrabold leading-none tracking-[-0.04em] tabular">{s.value}</p>
            <p className="mt-1.5 hidden text-[10.5px] opacity-60 sm:block">{s.sub}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto pb-1">
          <Segmented value={filter} onChange={(v) => setFilter(v as FilterKey)} options={filterOptions} label="Filter notifications" size="sm" />
        </div>
        <p className="text-[11px] text-muted">Showing {filtered.length} of {visibleAll.length}</p>
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={filter === 'unread' ? CheckCheck : BellOff}
            title={filter === 'unread' ? 'You are all caught up' : 'No notifications here'}
            description={filter === 'unread' ? 'Every notification in your view has been read. New reviews, gap changes and report events will appear here.' : 'There are no notifications in this category yet. Try another filter or return to all updates.'}
            action={<Btn variant="secondary" onClick={() => setFilter('all')}>Show all notifications</Btn>}
          />
        </div>
      ) : (
        <ul className="space-y-2.5" aria-label="Notifications list">
          {filtered.map((n) => {
            const meta = TYPE_META[n.type];
            const Icon = meta.icon;
            const unread = !n.readAt;
            return (
              <li key={n.id}>
                <article className={cn('group flex items-start gap-3.5 rounded-[18px] border px-4 py-4 shadow-[var(--shadow-card)] transition-all duration-200 sm:px-5', unread ? 'border-gold/35 bg-ivory' : 'border-stone/65 bg-ivory/70')}>
                  <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px]', meta.tone)}>
                    <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
                  </span>
                  <button type="button" onClick={() => openNotification(n)} className="min-w-0 flex-1 text-left focus-visible:outline-none">
                    <div className="flex flex-wrap items-center gap-2">
                      {unread && <span className="h-2 w-2 rounded-full bg-gold" aria-label="Unread" />}
                      <span className={cn('font-display text-[13px] font-bold leading-snug tracking-[-0.01em] sm:text-[13.5px]', unread ? 'text-charcoal' : 'text-charcoal/75')}>{n.title}</span>
                      <Badge tone="neutral" className="px-2 py-0.5 text-[9.5px]">{meta.label}</Badge>
                        {unread ? <span className="rounded-full bg-gold-light/45 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.08em] text-[#6d5324]">Unread</span> : <span className="text-[10px] font-semibold text-muted">Read</span>}
                    </div>
                    <p className={cn('mt-1.5 text-[12.5px] leading-relaxed', unread ? 'text-charcoal/80' : 'text-muted')}>{n.body}</p>
                    <p className="mt-2 text-[10.5px] text-muted">{fmtRelative(n.createdAt)} · {n.readAt ? `Read ${fmtRelative(n.readAt)}` : 'Not yet read'}</p>
                  </button>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <button
                      type="button"
                      onClick={() => openNotification(n)}
                      className="inline-flex items-center gap-1.5 rounded-[10px] border border-stone/70 bg-ivory px-2.5 py-2 font-display text-[11px] font-bold text-olive-800 transition-colors hover:border-olive-300 hover:bg-olive-50"
                      aria-label={`Open notification: ${n.title}`}
                    >
                      Open <ArrowRight size={13} aria-hidden="true" />
                    </button>
                    {unread ? (
                      <button
                        type="button"
                        onClick={() => { markNotificationRead(n.id); toast('Notification marked as read.'); }}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-semibold text-muted transition-colors hover:bg-cream hover:text-charcoal"
                        aria-label={`Mark as read: ${n.title}`}
                      >
                        <Check size={12} aria-hidden="true" /> Mark read
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-semibold text-forest"><Check size={12} aria-hidden="true" /> Read</span>
                    )}
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}

      {user.role !== 'coordinator' && (
        <div className="flex items-start gap-2.5 rounded-[14px] border border-stone/65 bg-cream/45 px-4 py-3 text-[11.5px] leading-relaxed text-muted">
          <Info size={14} className="mt-[2px] shrink-0 text-olive-600" aria-hidden="true" />
          <span>
            {user.role === 'hod'
              ? `Notifications for coordinator-only workspaces (classification review, conflicts, simulator, SAR and mock visit) are filtered out for the Department Head role.`
              : `Notifications for coordinator-only workspaces and department upload activity are filtered out for the Administrator role. Reports and institution updates remain visible.`}{' '}
            Notifications link to real demonstration records; marking one as read is recorded in the workspace state.
          </span>
        </div>
      )}

      {user.role === 'coordinator' && unreadCount > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-[14px] border border-gold/30 bg-gold-light/20 px-4 py-3 text-[11.5px] text-[#6d5324]">
          <span className="flex items-start gap-2"><GitCompareArrows size={14} className="mt-[2px] shrink-0" aria-hidden="true" /> {unreadCount} unread update{unreadCount === 1 ? '' : 's'} in the coordinator view. Open each item to act on the linked record.</span>
          <button type="button" onClick={markAll} className="shrink-0 rounded-lg border border-gold/35 bg-ivory px-2.5 py-1.5 font-display text-[11px] font-bold text-[#6d5324] transition-colors hover:bg-gold-light/30">Mark all read</button>
        </div>
      )}
      {user.role !== 'coordinator' && null}
      <span className="sr-only"><Bell size={12} aria-hidden="true" /></span>
    </div>
  );
}
