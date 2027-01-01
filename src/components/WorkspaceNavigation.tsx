import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, Menu, PanelTopClose, PanelTopOpen } from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';
import { useI18n } from '../lib/i18n';
import { NAV_GROUPS, type BadgeKey, type NavItem } from '../lib/navigation';
import { cn } from '../lib/utils';
import type { Role } from '../types';
import { Drawer } from './ui';

type NavCounts = Partial<Record<BadgeKey, number>>;

function WorkspaceLinks({ items, counts, onSelect }: { items: NavItem[]; counts: NavCounts; onSelect: () => void }) {
  const { t } = useI18n();
  return (
    <ul className="workspace-links">
      {items.map(({ to, label, icon: Icon, badge }) => {
        const count = badge ? counts[badge] ?? 0 : 0;
        return (
          <li key={to}>
            <NavLink to={to} end onClick={onSelect} className="workspace-page-link">
              <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
              <span>{t(label)}</span>
              {count > 0 && <span className="workspace-link-count tabular">{count}</span>}
            </NavLink>
          </li>
        );
      })}
    </ul>
  );
}

function readOpenGroups(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem('evident-nav-groups') ?? '{}') ?? {};
  } catch {
    return {};
  }
}

interface WorkspaceNavigationProps {
  role: Role;
  compact: boolean;
  onToggleCompact: () => void;
  counts: NavCounts;
  readiness: number;
  baselineReadiness?: number;
  daysRemaining: number | null;
  deadline: string;
}

export default function WorkspaceNavigation({ role, compact, onToggleCompact, counts, readiness, baselineReadiness, daysRemaining, deadline }: WorkspaceNavigationProps) {
  const { t } = useI18n();
  const { key, pathname } = useLocation();
  const id = useId();
  const toolbar = useRef<HTMLDivElement>(null);
  const [openSection, setOpenSection] = useState<string | null>(null);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState(readOpenGroups);
  const groups = NAV_GROUPS.map((group) => ({ ...group, items: group.items.filter((item) => item.roles.includes(role)) }))
    .filter((group) => group.items.length > 0);
  const activeGroup = groups.find((group) => group.items.some(({ to }) => to === pathname || (to !== '/' && pathname.startsWith(`${to}/`))))?.label;
  const cycleOpen = openSection === 'cycle';

  useEffect(() => {
    setOpenSection(null);
    setBrowseOpen(false);
  }, [key]);

  useEffect(() => {
    if (!openSection) return;
    const closeOutside = (event: PointerEvent) => {
      if (!toolbar.current?.contains(event.target as Node)) setOpenSection(null);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [openSection]);

  function toggleGroup(label: string, currentlyOpen: boolean) {
    const next = { ...openGroups, [label]: !currentlyOpen };
    setOpenGroups(next);
    try {
      localStorage.setItem('evident-nav-groups', JSON.stringify(next));
    } catch {
      // Navigation is still available when storage is disabled.
    }
  }

  function openBrowser() {
    setOpenSection(null);
    setOpenGroups((groups) => activeGroup ? { ...groups, [activeGroup]: true } : groups);
    setBrowseOpen(true);
  }

  function closeOnEscape(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Escape' || !openSection) return;
    event.preventDefault();
    event.currentTarget.querySelector<HTMLButtonElement>('button[data-workspace-disclosure][aria-expanded="true"]')?.focus();
    setOpenSection(null);
  }

  return (
    <>
      <div
        ref={toolbar}
        className="workspace-navigation"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setOpenSection(null);
        }}
        onKeyDown={closeOnEscape}
      >
        <div className={cn('workspace-header-inner workspace-nav-row', compact && 'workspace-nav-compact')}>
          <button type="button" className={cn('workspace-section-link gap-2', !compact && 'xl:hidden')} onClick={openBrowser} aria-haspopup="dialog" aria-expanded={browseOpen}>
            <Menu size={17} aria-hidden="true" /> {t('Browse workspace')}
          </button>

          <nav id={`${id}-sections`} className={cn('hidden min-w-0', !compact && 'xl:block')} aria-label={t('Workspace navigation')}>
            <ul className="workspace-section-list">
              {groups.map((group, index) => {
                const active = activeGroup === group.label;
                const expanded = openSection === group.label;
                const panelId = `${id}-section-${index}`;
                const label = t(group.shortLabel ?? group.label);
                const [first] = group.items;

                return (
                  <li key={group.label} className="relative">
                    {group.items.length === 1 ? (
                      <NavLink to={first.to} end className="workspace-section-link" onClick={() => setOpenSection(null)}>{label}</NavLink>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="workspace-section-link"
                          data-current={active || undefined}
                          data-workspace-disclosure
                          aria-expanded={expanded}
                          aria-controls={panelId}
                          onClick={() => setOpenSection(expanded ? null : group.label)}
                        >
                          {label} <ChevronDown size={13} aria-hidden="true" />
                        </button>
                        <div id={panelId} className="workspace-nav-popover" hidden={!expanded}>
                          <p className="workspace-nav-caption">{t(group.label)}</p>
                          <WorkspaceLinks items={group.items} counts={counts} onSelect={() => setOpenSection(null)} />
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <div className="relative">
              <button
                type="button"
                className="workspace-cycle-trigger"
                data-workspace-disclosure
                aria-expanded={cycleOpen}
                aria-controls={`${id}-cycle`}
                onClick={() => setOpenSection(cycleOpen ? null : 'cycle')}
              >
                <span>{t('Readiness')}</span>
                <strong className="tabular">{readiness}%</strong>
                <ChevronDown size={13} aria-hidden="true" />
              </button>
              <div id={`${id}-cycle`} className="workspace-nav-popover workspace-cycle-popover" hidden={!cycleOpen}>
                <div className="flex items-start justify-between gap-3">
                  <p className="workspace-nav-caption">{t('Cycle · Final review')}</p>
                  {daysRemaining !== null && <span className="text-xs font-semibold text-olive-800">{t('{days} days remaining', { days: daysRemaining })}</span>}
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm text-muted">{t('Evidence readiness')}</p>
                  <strong className="tabular text-lg text-charcoal">{readiness}%</strong>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-linen" role="progressbar" aria-label={t('Evidence readiness')} aria-valuenow={readiness}>
                  <div className="h-full rounded-full bg-olive-600" style={{ width: `${readiness}%` }} />
                </div>
                <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-muted">
                  {baselineReadiness !== undefined && <span>{t('Baseline {readiness}%', { readiness: baselineReadiness })}</span>}
                  <span className="ml-auto">{deadline}</span>
                </div>
                <p className="mt-3 border-t border-stone pt-3 text-xs text-muted">{t('Internal readiness workspace. Not an official NBA tool.')}</p>
              </div>
            </div>
            <button
              type="button"
              className="icon-btn hidden xl:inline-flex"
              title={compact ? t('Expand workspace navigation') : t('Collapse workspace navigation')}
              aria-label={compact ? t('Expand workspace navigation') : t('Collapse workspace navigation')}
              aria-expanded={!compact}
              aria-controls={`${id}-sections`}
              onClick={() => {
                setOpenSection(null);
                onToggleCompact();
              }}
            >
              {compact ? <PanelTopOpen size={17} aria-hidden="true" /> : <PanelTopClose size={17} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>

      <Drawer open={browseOpen} onClose={() => setBrowseOpen(false)} title={t('Workspace navigation')} width="max-w-md">
        <nav aria-label={t('Workspace pages')}>
          {groups.map((group, index) => {
            const expanded = openGroups[group.label] ?? group.label === 'Overview';
            const panelId = `${id}-browse-${index}`;
            return (
              <section key={group.label} className="workspace-browse-group">
                <button type="button" className="workspace-browse-heading" aria-expanded={expanded} aria-controls={panelId} onClick={() => toggleGroup(group.label, expanded)}>
                  {t(group.label)} <ChevronDown size={15} aria-hidden="true" />
                </button>
                <div id={panelId} hidden={!expanded}>
                  <WorkspaceLinks items={group.items} counts={counts} onSelect={() => setBrowseOpen(false)} />
                </div>
              </section>
            );
          })}
        </nav>
      </Drawer>
    </>
  );
}
