import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Command,
  FileText,
  Flag,
  Globe2,
  Info,
  Landmark,
  LifeBuoy,
  Loader2,
  KeyRound,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  UserRoundCog,
  X,
} from 'lucide-react';
import { NAV_GROUPS, pageTitle } from '../lib/navigation';
import { LANGUAGES, useI18n, type Language } from '../lib/i18n';
import { institutionSnapshots, useStore, visibleDeptIds } from '../lib/store';
import { api, errorMessage, setToken } from '../lib/api';
import { cn, fmtDate, fmtRelative } from '../lib/utils';
import { BrandLockup, BrandMark } from './Brand';
import { Avatar, Badge, Btn, DocStatusBadge, Drawer, Modal, SearchInput } from './ui';
import type { Notification, Role } from '../types';

const NOTIF_ICON: Record<Notification['type'], typeof Bell> = {
  gap: AlertTriangle,
  evidence: FileText,
  milestone: CalendarDays,
  report: FileText,
  system: Sparkles,
};

export default function Shell() {
  const { state, metrics, currentUser, toasts, dismissToast, setAcademicYear, setProgram, toggleSidebar, logout, markNotificationRead, markAllNotificationsRead } = useStore();
  const { t, lang, setLang } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const mainRef = useRef<HTMLElement>(null);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('evident-nav-groups');
      return saved ? (JSON.parse(saved) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });

  const collapsed = state.sidebarCollapsed;
  const role: Role = currentUser?.role ?? 'hod';
  const baseline = institutionSnapshots(state)[0];
  const deadline = metrics.daysRemaining === null ? 'No deadline set' : fmtDate(state.settings.deadline);
  const activeNavGroup = NAV_GROUPS.find((g) =>
    g.items.some((i) => {
      if (!i.roles.includes(role)) return false;
      if (i.to === '/') return location.pathname === '/';
      return location.pathname === i.to || location.pathname.startsWith(`${i.to}/`);
    }),
  )?.label;

  useEffect(() => {
    if (!activeNavGroup) return;
    setOpenGroups((prev) => {
      if (prev[activeNavGroup] === true) return prev;
      const next = { ...prev, [activeNavGroup]: true };
      try {
        localStorage.setItem('evident-nav-groups', JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, [activeNavGroup]);

  function toggleNavGroup(label: string) {
    setOpenGroups((prev) => {
      const current = prev[label] ?? (label === 'Overview' || label === activeNavGroup);
      const next = { ...prev, [label]: !current };
      try {
        localStorage.setItem('evident-nav-groups', JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }
  const unread = state.notifications.filter((n) => !n.readAt).length;
  const openConflicts = state.conflictGroups.filter((g) => g.status === 'open').length;
  const queueCount = state.docs.filter((d) => d.status === 'processing' || d.status === 'review').length;

  useEffect(() => {
    setMobileOpen(false);
    setProfileOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const badgeValue: Record<string, number> = {
    notifications: unread,
    reviews: metrics.pendingReviews,
    gaps: metrics.openGaps,
    conflicts: openConflicts,
    queue: queueCount,
  };

  const primary = useMemo(() => {
    const p = location.pathname;
    const canReport = role === 'admin' || role === 'coordinator';
    if (p === '/gaps') return { label: 'Open recommendation engine', icon: Sparkles, to: '/recommendations' };
    if (canReport && p === '/simulator') return { label: 'Generate readiness report', icon: FileText, to: '/reports' };
    if (canReport && (p === '/progress' || p === '/progress/milestones')) return { label: 'Open reports', icon: FileText, to: '/reports' };
    if (p === '/attainment') return { label: 'Review linked gaps', icon: Flag, to: '/gaps' };
    if (p.startsWith('/admin')) return { label: 'Review audit trail', icon: ShieldCheck, to: '/audit' };
    if (role === 'admin') return { label: 'Open reports', icon: FileText, to: '/reports' };
    if (role === 'faculty') return { label: 'Tasks & assignments', icon: Flag, to: '/tasks' };
    return { label: 'Upload evidence', icon: UploadCloud, to: '/upload' };
  }, [location.pathname, role]);

  return (
    <div className={cn('app-bg min-h-screen', state.settings.compactTables && 'compact-table')}>
      {/* Mobile overlay */}
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-40 bg-olive-950/55 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          'olive-mesh paper-grain fixed inset-y-0 left-0 z-50 flex flex-col text-ivory transition-[width,transform] duration-300 ease-out lg:translate-x-0',
          collapsed ? 'w-[272px] lg:w-[84px]' : 'w-[272px]',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className={cn('relative z-10 flex h-[74px] shrink-0 items-center border-b border-ivory/10', collapsed ? 'justify-center px-3 lg:justify-center' : 'justify-between px-5')}>
          <Link to="/" aria-label="Evident home" className="min-w-0">
            {collapsed ? <span className="hidden lg:block"><BrandLockup compact size={40} /></span> : null}
            <span className={cn(collapsed && 'lg:hidden')}>
              <BrandLockup theme="dark" size={38} />
            </span>
          </Link>
          {!collapsed && (
            <button
              type="button"
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              onClick={toggleSidebar}
              className="hidden h-8 w-8 items-center justify-center rounded-lg text-ivory/50 transition-colors hover:bg-white/10 hover:text-ivory lg:inline-flex"
            >
              <PanelLeftClose size={17} />
            </button>
          )}
          {collapsed && (
            <button
              type="button"
              aria-label="Expand sidebar"
              title="Expand sidebar"
              onClick={toggleSidebar}
              className="absolute -right-3 top-[54px] hidden h-7 w-7 items-center justify-center rounded-full border border-ivory/15 bg-olive-900 text-ivory/75 shadow-md transition-colors hover:bg-olive-800 hover:text-ivory lg:inline-flex"
            >
              <PanelLeftOpen size={14} />
            </button>
          )}
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ivory/70 hover:bg-white/10 lg:hidden"
          >
            <X size={18} />
          </button>
        </div>

        <nav className={cn('relative z-10 min-h-0 flex-1 overflow-y-auto pb-4 pt-3', collapsed ? 'px-3' : 'px-4')}>
          {NAV_GROUPS.map((group) => {
            const items = group.items.filter((i) => i.roles.includes(role));
            if (items.length === 0) return null;
            const open = collapsed || (openGroups[group.label] ?? (group.label === 'Overview' || group.label === activeNavGroup));
            return (
              <div key={group.label} className={cn('mb-2.5 last:mb-1', collapsed && 'mb-1.5')}>
                {collapsed ? (
                  <div className="mx-auto mb-2 h-px w-6 bg-ivory/15" aria-hidden="true" />
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleNavGroup(group.label)}
                    aria-expanded={open}
                    className="group flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left font-display text-[9.5px] font-bold uppercase tracking-[0.19em] text-ivory/45 transition-colors hover:bg-white/[0.05] hover:text-ivory/80"
                  >
                    <span className="truncate">{t(group.label)}</span>
                    <ChevronDown size={13} className={cn('shrink-0 transition-transform duration-200', open && 'rotate-180')} aria-hidden="true" />
                  </button>
                )}
                {open && (
                  <ul className={cn('space-y-[3px]', !collapsed && 'mt-0.5')}>
                    {items.map((item) => {
                      const count = item.badge ? badgeValue[item.badge] : 0;
                      return (
                        <li key={item.to}>
                          <NavLink
                            to={item.to}
                            end={item.end}
                            title={collapsed ? t(item.label) : undefined}
                            className={({ isActive }) =>
                              cn(
                                'nav-item group',
                                isActive && 'nav-item-active',
                                collapsed && 'lg:justify-center lg:px-0',
                              )
                            }
                          >
                            {({ isActive }) => (
                              <>
                                <span className={cn('relative flex h-5 w-5 shrink-0 items-center justify-center', isActive ? 'text-olive-700' : 'text-ivory/55 group-hover:text-ivory')}>
                                  <item.icon size={18} strokeWidth={isActive ? 2.2 : 1.85} />
                                  {collapsed && count > 0 && (
                                    <span className="absolute -right-1.5 -top-1.5 h-2 w-2 rounded-full bg-gold ring-2 ring-olive-900 lg:block" aria-hidden="true" />
                                  )}
                                </span>
                                <span className={cn('min-w-0 flex-1 truncate', collapsed && 'lg:hidden')}>{t(item.label)}</span>
                                {count > 0 && (
                                  <span
                                    className={cn(
                                      'inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 font-display text-[10px] font-bold tabular',
                                      collapsed && 'lg:hidden',
                                      isActive ? 'bg-olive-100 text-olive-900' : 'bg-white/[0.09] text-ivory/70',
                                    )}
                                  >
                                    {count}
                                  </span>
                                )}
                                {isActive && !collapsed && <span className="ml-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" />}
                              </>
                            )}
                          </NavLink>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>

        <div className={cn('relative z-10 shrink-0 border-t border-ivory/10', collapsed ? 'p-3' : 'p-4')}>
          {!collapsed ? (
            <div className="rounded-[16px] border border-ivory/10 bg-white/[0.055] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-[11px] font-bold uppercase tracking-[0.13em] text-ivory/45">Cycle · Final review</span>
                {metrics.daysRemaining !== null && <span className="inline-flex items-center gap-1 rounded-full bg-gold/20 px-2 py-0.5 text-[10px] font-bold text-gold-light">
                  <Clock size={10} /> {metrics.daysRemaining}d left
                </span>}
              </div>
              <div className="mt-2.5 flex items-baseline justify-between">
                <span className="text-[12px] text-ivory/70">Evidence readiness</span>
                <span className="font-display text-[15px] font-extrabold text-ivory tabular">{metrics.readiness}%</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-gradient-to-r from-sage to-gold transition-[width] duration-700" style={{ width: `${metrics.readiness}%` }} />
              </div>
              <div className="mt-2 flex items-center justify-between text-[10.5px] text-ivory/40">
                <span>{baseline && `Baseline ${baseline.readiness}%`}</span>
                <span>{deadline}</span>
              </div>
            </div>
          ) : (
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06] text-[11px] font-bold text-gold-light tabular" title={metrics.daysRemaining === null ? deadline : `${metrics.daysRemaining} days remaining`}>
              {metrics.daysRemaining === null ? '—' : `${metrics.daysRemaining}d`}
            </div>
          )}
          {!collapsed && (
            <p className="mt-3 px-1 text-[10px] leading-relaxed text-ivory/30">
              Internal readiness workspace. Not an official NBA tool.
            </p>
          )}
        </div>
      </aside>

      {/* Main column */}
      <div className={cn('flex min-h-screen min-w-0 flex-col transition-[padding] duration-300', collapsed ? 'lg:pl-[84px]' : 'lg:pl-[272px]')}>
        <header className="sticky top-0 z-30 border-b border-stone/55 bg-cream/85 backdrop-blur-xl">
          <div className="flex h-[66px] items-center gap-1.5 px-3 sm:gap-3 sm:px-5 lg:px-7">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileOpen(true)}
              className="icon-btn -ml-1 lg:hidden"
            >
              <Menu size={20} />
            </button>

            <Link to="/" className="flex items-center gap-2 lg:hidden" aria-label="Evident home">
              <BrandMark size={30} />
              <span className="hidden font-display text-[17px] font-extrabold tracking-[-0.03em] text-olive-900 sm:inline">Evident</span>
            </Link>

            {/* Institution */}
            <div className="hidden min-w-0 items-center gap-2.5 lg:flex">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone/70 bg-ivory text-olive-700 shadow-sm">
                <Landmark size={16} strokeWidth={1.9} aria-hidden="true" />
              </span>
              <span className="hidden min-w-0 xl:block">
                <span className="block truncate font-display text-[12.5px] font-extrabold leading-tight text-charcoal">{state.settings.institutionName?.trim() || 'Institution'}</span>
                <span className="block truncate text-[10.5px] leading-tight text-muted">Accreditation workspace</span>
              </span>
            </div>

            <span className="mx-1 hidden h-6 w-px bg-stone lg:block" aria-hidden="true" />

            {/* Search trigger */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden h-9 min-w-0 flex-1 items-center gap-2 rounded-xl border border-stone/70 bg-ivory/70 px-3 text-left text-[12.5px] text-muted shadow-[var(--shadow-inset)] transition-all hover:border-olive-300 hover:bg-ivory md:flex lg:max-w-[230px] xl:max-w-[300px]"
              aria-label="Search everything"
            >
              <Search size={15} className="shrink-0" aria-hidden="true" />
              <span className="truncate">Search evidence, gaps, pages…</span>
              <span className="ml-auto hidden items-center gap-0.5 xl:inline-flex">
                <span className="kbd">⌘</span>
                <span className="kbd">K</span>
              </span>
            </button>

            <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
              {/* Language selector */}
              <label className="relative flex items-center" title={t('Choose language')}>
                <span className="sr-only">{t('Language')}</span>
                <Globe2 size={14} className="pointer-events-none absolute left-2.5 text-muted" aria-hidden="true" />
                <select
                  value={lang}
                  onChange={(e) => setLang(e.target.value as Language)}
                  aria-label={t('Language')}
                  className="h-9 appearance-none rounded-xl border border-stone/70 bg-ivory/70 pl-8 pr-2 font-display text-[12px] font-bold text-charcoal shadow-[var(--shadow-inset)] transition-colors hover:border-olive-300 focus:border-olive-500 focus:outline-none"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>{l.native}</option>
                  ))}
                </select>
              </label>

              {/* Academic year */}
              <label className="relative hidden items-center sm:flex" title="Selected academic year">
                <span className="sr-only">Academic year</span>
                <CalendarDays size={14} className="pointer-events-none absolute left-2.5 text-muted" aria-hidden="true" />
                <select
                  value={state.selectedAcademicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  className="h-9 appearance-none rounded-xl border border-stone/70 bg-ivory/70 pl-8 pr-6 font-display text-[12px] font-bold text-charcoal shadow-[var(--shadow-inset)] transition-colors hover:border-olive-300 focus:border-olive-500 focus:outline-none"
                >
                  <option value="2025-26">AY 2025–26</option>
                  <option value="2024-25">AY 2024–25</option>
                </select>
              </label>

              {/* Program */}
              <label className="relative hidden items-center xl:flex" title="Selected program">
                <span className="sr-only">Program</span>
                <select
                  value={state.selectedProgramId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setProgram(id);
                    const prog = state.programs.find((p) => p.id === id);
                    if (prog && prog.departmentId !== 'ALL') navigate(`/departments?dept=${prog.departmentId}`);
                    if (prog && prog.departmentId === 'ALL' && location.pathname === '/departments') navigate('/departments');
                  }}
                  className="h-9 max-w-[210px] appearance-none rounded-xl border border-stone/70 bg-ivory/70 pl-3 pr-7 font-display text-[12px] font-bold text-charcoal shadow-[var(--shadow-inset)] transition-colors hover:border-olive-300 focus:border-olive-500 focus:outline-none"
                >
                  {state.programs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id === 'all' ? 'All programs' : p.name.replace('Diploma in ', '')}
                    </option>
                  ))}
                </select>
              </label>

              <button type="button" onClick={() => setSearchOpen(true)} className="icon-btn md:hidden" aria-label="Search">
                <Search size={18} />
              </button>

              {/* Notifications */}
              <button
                type="button"
                onClick={() => setNotifOpen(true)}
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl text-charcoal/75 transition-colors hover:bg-olive-50 hover:text-olive-900"
                aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
              >
                <Bell size={18} strokeWidth={1.9} />
                {unread > 0 && (
                  <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-terracotta px-1 font-display text-[9px] font-bold text-ivory ring-2 ring-cream">
                    {unread}
                  </span>
                )}
              </button>

              {/* Profile */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setProfileOpen((v) => !v)}
                  className="flex items-center gap-2 rounded-xl p-0.5 pr-1 transition-colors hover:bg-olive-50"
                  aria-haspopup="menu"
                  aria-expanded={profileOpen}
                  aria-label="Open profile menu"
                >
                  <Avatar initials={currentUser?.initials ?? '—'} accent={currentUser?.accent} size={34} />
                  <ChevronDown size={14} className="hidden text-muted sm:block" aria-hidden="true" />
                </button>
                {profileOpen && (
                  <>
                    <button type="button" className="fixed inset-0 z-40 cursor-default" aria-label="Close profile menu" onClick={() => setProfileOpen(false)} />
                    <div className="absolute right-0 top-full z-50 mt-2 w-[292px] overflow-hidden rounded-[18px] border border-stone/80 bg-ivory shadow-[var(--shadow-float)] animate-scale-in" role="menu">
                      <div className="border-b border-stone/60 bg-cream/70 px-4 py-3.5">
                        <p className="font-display text-[14px] font-extrabold text-charcoal">{currentUser?.name}</p>
                        <p className="mt-0.5 text-[11.5px] text-muted">{currentUser?.title}</p>
                        <p className="mt-2 truncate text-[11px] text-muted/80">{currentUser?.email}</p>
                      </div>
                      <div className="p-1.5">
                        <button
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2.5 rounded-[11px] px-3 py-2 text-left text-[12.5px] font-medium text-charcoal hover:bg-olive-50"
                          onClick={() => {
                            setProfileOpen(false);
                            setPwOpen(true);
                          }}
                        >
                          <KeyRound size={15} className="text-muted" /> {t('Change password')}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2.5 rounded-[11px] px-3 py-2 text-left text-[12.5px] font-medium text-charcoal hover:bg-olive-50"
                          onClick={() => {
                            setProfileOpen(false);
                            navigate('/settings');
                          }}
                        >
                          <Settings size={15} className="text-muted" /> {t('Application settings')}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2.5 rounded-[11px] px-3 py-2 text-left text-[12.5px] font-medium text-charcoal hover:bg-olive-50"
                          onClick={() => {
                            setProfileOpen(false);
                            navigate('/help');
                          }}
                        >
                          <LifeBuoy size={15} className="text-muted" /> {t('Help & support')}
                        </button>
                      </div>
                      <div className="border-t border-stone/60 p-1.5">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setProfileOpen(false);
                            logout();
                            navigate('/login');
                          }}
                          className="flex w-full items-center gap-2.5 rounded-[11px] px-3 py-2 text-left text-[12.5px] font-semibold text-burgundy hover:bg-burgundy/[0.06]"
                        >
                          <LogOut size={15} /> {t('Sign out')}
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Contextual primary action */}
              <Btn variant="primary" size="sm" icon={primary.icon} className="ml-0.5 hidden sm:inline-flex" onClick={() => navigate(primary.to)}>
                <span className="hidden lg:inline">{primary.label}</span>
                <span className="lg:hidden">Upload</span>
              </Btn>
            </div>
          </div>

        </header>

        <main ref={mainRef} className="mx-auto w-full max-w-[1680px] flex-1 px-4 pb-20 pt-5 sm:px-6 lg:px-8 lg:pt-7">
          <div key={location.pathname} className="animate-fade-up">
            <Outlet />
          </div>
        </main>

        <footer className="mx-auto flex w-full max-w-[1680px] flex-wrap items-center justify-between gap-2 px-4 pb-7 text-[10.5px] text-muted/75 sm:px-6 lg:px-8">
          <span>Evident — Accreditation Readiness Platform</span>
          <span>Authorized institutional access only · Not an official NBA evaluation</span>
        </footer>
      </div>

      {/* Notifications drawer */}
      <Drawer
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        eyebrow="Inbox"
        title="Notifications"
        width="max-w-md"
        footer={
          <>
            <Btn variant="ghost" size="sm" icon={CheckCheck} onClick={markAllNotificationsRead} disabled={unread === 0}>
              Mark all as read
            </Btn>
            <Btn
              variant="secondary"
              size="sm"
              onClick={() => {
                setNotifOpen(false);
                navigate('/notifications');
              }}
            >
              View all notifications
            </Btn>
          </>
        }
      >
        <div className="mb-3 flex items-center justify-between">
          <p className="text-[12px] text-muted">{unread} unread · {state.notifications.length} total</p>
          <Badge tone="olive">Recent</Badge>
        </div>
        <ul className="space-y-2">
          {state.notifications.slice(0, 8).map((n) => {
            const Icon = NOTIF_ICON[n.type];
            return (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => {
                    markNotificationRead(n.id);
                    setNotifOpen(false);
                    navigate(n.route);
                  }}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-[15px] border px-3.5 py-3 text-left transition-colors',
                    n.readAt ? 'border-stone/55 bg-ivory hover:bg-linen/40' : 'border-olive-100 bg-olive-50/60 hover:bg-olive-50',
                  )}
                >
                  <span className={cn('mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', n.readAt ? 'bg-linen text-muted' : 'bg-olive-600 text-ivory')}>
                    <Icon size={15} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className={cn('text-[12.5px] leading-snug', n.readAt ? 'font-medium text-charcoal/85' : 'font-bold text-charcoal')}>{n.title}</span>
                      {!n.readAt && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-terracotta" aria-label="Unread" />}
                    </span>
                    <span className="mt-1 block text-[11.5px] leading-relaxed text-muted">{n.body}</span>
                    <span className="mt-1.5 block text-[10.5px] text-muted/70">{fmtRelative(n.createdAt)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </Drawer>

      {/* Global search */}
      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} query={query} setQuery={setQuery} onNavigate={(to) => { setSearchOpen(false); setQuery(''); navigate(to); }} />

      <ChangePasswordModal open={pwOpen} onClose={() => setPwOpen(false)} />

      {/* Toasts */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[120] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={cn(
              'pointer-events-auto flex items-start gap-2.5 rounded-[14px] border px-3.5 py-3 text-[12.5px] shadow-[var(--shadow-float)] animate-scale-in',
              t.tone === 'success' && 'border-olive-200 bg-olive-900 text-ivory',
              t.tone === 'error' && 'border-burgundy/30 bg-ivory text-wine',
              t.tone === 'info' && 'border-stone bg-ivory text-charcoal',
            )}
          >
            {t.tone === 'success' ? <Check size={16} className="mt-0.5 shrink-0 text-sage" /> : t.tone === 'error' ? <AlertTriangle size={16} className="mt-0.5 shrink-0 text-burgundy" /> : <Info size={16} className="mt-0.5 shrink-0 text-olive-600" />}
            <span className="min-w-0 flex-1 leading-snug">{t.message}</span>
            <button type="button" className="shrink-0 opacity-60 hover:opacity-100" aria-label="Dismiss notification" onClick={() => dismissToast(t.id)}>
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { toast } = useStore();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function close() {
    if (busy) return;
    setCurrent(''); setNext(''); setConfirm(''); setError('');
    onClose();
  }

  async function submit() {
    setError('');
    if (!current) { setError('Enter your current password.'); return; }
    if (next.length < 8) { setError('Use a new password with at least 8 characters.'); return; }
    if (next !== confirm) { setError('The new passwords do not match.'); return; }
    setBusy(true);
    try {
      const res = await api<{ ok: boolean; token: string }>('/api/auth/change-password', {
        method: 'POST', body: { currentPassword: current, newPassword: next },
      });
      if (res.token) setToken(res.token);
      toast('Password changed.');
      setBusy(false);
      close();
    } catch (err) {
      setBusy(false);
      setError(errorMessage(err));
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Change password"
      description="Confirm your current password, then set a new password of at least 8 characters. Other sessions will be signed out."
      footer={
        <>
          <Btn variant="ghost" onClick={close} disabled={busy}>Cancel</Btn>
          <Btn variant="primary" onClick={submit} disabled={busy}>{busy ? 'Saving…' : 'Update password'}</Btn>
        </>
      }
    >
      <div className="space-y-3.5">
        <div>
          <label className="field-label" htmlFor="pw-current">Current password</label>
          <input id="pw-current" type="password" autoComplete="current-password" className="input" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div>
          <label className="field-label" htmlFor="pw-new">New password</label>
          <input id="pw-new" type="password" autoComplete="new-password" className="input" value={next} onChange={(e) => setNext(e.target.value)} placeholder="At least 8 characters" />
        </div>
        <div>
          <label className="field-label" htmlFor="pw-confirm">Confirm new password</label>
          <input id="pw-confirm" type="password" autoComplete="new-password" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        {error && <div role="alert" className="rounded-[12px] border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">{error}</div>}
      </div>
    </Modal>
  );
}

function GlobalSearch({
  open,
  onClose,
  query,
  setQuery,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  query: string;
  setQuery: (v: string) => void;
  onNavigate: (to: string) => void;
}) {
  const { state, currentUser } = useStore();
  const q = query.trim().toLowerCase();
  const deptScope = visibleDeptIds(currentUser, state);
  const canSeeDocs = useMemo(() => {
    if (!currentUser) return () => false;
    if (currentUser.role === 'hod') return (deptId: string) => deptId === currentUser.departmentId || deptId === 'INST';
    return () => true;
  }, [currentUser]);
  const pages = NAV_GROUPS.flatMap((g) => g.items)
    .filter((i) => currentUser && i.roles.includes(currentUser.role))
    .filter((i) => !q || i.label.toLowerCase().includes(q))
    .slice(0, 4);
  const docs = state.docs
    .filter((d) => d.fileName && (canSeeDocs(d.departmentId) || deptScope.includes(d.departmentId)))
    .filter((d) => !q || `${d.title} ${d.fileName} ${d.criterionId} ${d.category}`.toLowerCase().includes(q))
    .slice(0, 5);
  const gaps = state.gaps
    .filter((g) => currentUser?.role !== 'hod' || g.departmentId === currentUser?.departmentId)
    .filter((g) => !q || `${g.id} ${g.title} ${g.criterionId}`.toLowerCase().includes(q))
    .slice(0, 4);
  const criteria = state.criteria.filter((c) => !q || `${c.id} ${c.name}`.toLowerCase().includes(q)).slice(0, 3);
  const empty = pages.length + docs.length + gaps.length + criteria.length === 0;

  return (
    <Modal open={open} onClose={onClose} title="Search Evident" description="Find evidence records, gaps, criteria and workspace pages." size="lg">
      <div className="relative">
        <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-olive-600" aria-hidden="true" />
        <input
          data-autofocus
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Try “attainment”, “Criterion 6”, “faculty”, “G-001”…"
          className="input h-12 pl-11 pr-4 text-[14px]"
          aria-label="Search everything"
        />
        <span className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 items-center gap-1 sm:flex">
          <span className="kbd">Esc</span>
        </span>
      </div>

      <div className="mt-4 max-h-[56vh] overflow-y-auto pr-1">
        {empty ? (
          <div className="rounded-[16px] border border-dashed border-stone bg-cream/50 px-5 py-9 text-center">
            <Search size={22} className="mx-auto text-muted" />
            <p className="mt-3 font-display text-[14px] font-bold text-charcoal">No results for “{query}”</p>
            <p className="mt-1 text-[12.5px] text-muted">Try a file name, gap ID, criterion code, or a shorter phrase.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {pages.length > 0 && (
              <SearchGroup label="Pages">
                {pages.map((p) => (
                  <SearchRow key={p.to} icon={<ChevronRight size={15} />} title={p.label} meta="Workspace page" onClick={() => onNavigate(p.to)} />
                ))}
              </SearchGroup>
            )}
            {docs.length > 0 && (
              <SearchGroup label="Evidence">
                {docs.map((d) => (
                  <SearchRow
                    key={d.id}
                    icon={<FileText size={15} />}
                    title={d.title}
                    meta={`${d.criterionId} · ${d.departmentId === 'INST' ? 'Institution-wide' : d.departmentId} · ${d.fileName}`}
                    right={<DocStatusBadge status={d.status} small />}
                    onClick={() => onNavigate(`/evidence?doc=${d.id}`)}
                  />
                ))}
              </SearchGroup>
            )}
            {gaps.length > 0 && (
              <SearchGroup label="Gaps">
                {gaps.map((g) => (
                  <SearchRow
                    key={g.id}
                    icon={<Flag size={15} />}
                    title={`${g.id} · ${g.title}`}
                    meta={`Criterion ${g.criterionId} · ${g.departmentId} · ${g.marksPotential > 0 ? `+${g.marksPotential} marks potential` : 'No marks estimate'}`}
                    right={<Badge tone={g.status === 'resolved' ? 'sage' : g.priority === 'critical' ? 'danger' : 'gold'}>{g.status === 'resolved' ? 'Resolved' : g.priority}</Badge>}
                    onClick={() => onNavigate(`/gaps?gap=${g.id}`)}
                  />
                ))}
              </SearchGroup>
            )}
            {criteria.length > 0 && (
              <SearchGroup label="NBA criteria">
                {criteria.map((c) => (
                  <SearchRow
                    key={c.id}
                    icon={<span className="font-display text-[11px] font-extrabold">{c.id}</span>}
                    title={c.name}
                    meta={`${c.maxMarks} marks · ${c.kind === 'program' ? 'Program-level' : 'Institution-level'}`}
                    onClick={() => onNavigate(`/criteria?c=${c.id}`)}
                  />
                ))}
              </SearchGroup>
            )}
          </div>
        )}
      </div>
      <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-stone/60 pt-3 text-[10.5px] text-muted">
        <span className="inline-flex items-center gap-1"><Command size={11} /> K to open search</span>
        <span>·</span>
        <span>Searches evidence, gaps, criteria and pages in your workspace.</span>
      </p>
    </Modal>
  );
}

function SearchGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="eyebrow mb-1.5 px-1">{label}</p>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

function SearchRow({ icon, title, meta, right, onClick }: { icon: React.ReactNode; title: string; meta: string; right?: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-[13px] border border-transparent px-2.5 py-2.5 text-left transition-colors hover:border-olive-100 hover:bg-olive-50/70">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-linen text-olive-700">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] font-semibold text-charcoal">{title}</span>
        <span className="block truncate text-[11px] text-muted">{meta}</span>
      </span>
      {right}
    </button>
  );
}
