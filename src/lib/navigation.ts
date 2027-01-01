import {
  Activity,
  AlertTriangle,
  ArchiveRestore,
  BarChart3,
  Bell,
  BellRing,
  BookOpen,
  Building2,
  Calculator,
  CalendarRange,
  ClipboardCheck,
  DatabaseBackup,
  FileSearch,
  FileText,
  Flag,
  FolderCog,
  Gauge,
  GitCompareArrows,
  History,
  LayoutDashboard,
  Library,
  LifeBuoy,
  ListChecks,
  ListTodo,
  MessagesSquare,
  Palette,
  PenLine,
  Plug,
  Settings,
  SlidersHorizontal,
  Sparkles,
  UploadCloud,
  Users,
} from '../components/icons';
import type { ComponentType } from 'react';
import type { Role } from '../types';

export type BadgeKey = 'notifications' | 'reviews' | 'gaps' | 'conflicts' | 'queue' | 'reminders';

export interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  roles: Role[];
  badge?: BadgeKey;
  end?: boolean;
}

export interface NavGroup {
  label: string;
  shortLabel?: string;
  items: NavItem[];
}

const STAFF: Role[] = ['coordinator', 'hod', 'admin'];
const ALL: Role[] = ['coordinator', 'hod', 'admin', 'faculty'];
const COORD: Role[] = ['coordinator'];
const COORD_HOD: Role[] = ['coordinator', 'hod'];
const COORD_ADMIN: Role[] = ['coordinator', 'admin'];
const ADMIN: Role[] = ['admin'];

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { to: '/', label: 'Overview', icon: LayoutDashboard, roles: ALL, end: true },
      { to: '/departments', label: 'Department overview', icon: Building2, roles: STAFF },
    ],
  },
  {
    label: 'Evidence management',
    shortLabel: 'Evidence',
    items: [
      { to: '/evidence', label: 'Evidence library', icon: Library, roles: ALL },
      { to: '/upload', label: 'Upload evidence', icon: UploadCloud, roles: COORD_HOD },
      { to: '/queue', label: 'Processing queue', icon: ListChecks, roles: COORD_HOD, badge: 'queue' },
      { to: '/classification', label: 'Classification review', icon: FileSearch, roles: COORD, badge: 'reviews' },
      { to: '/conflicts', label: 'Duplicate & version conflicts', icon: GitCompareArrows, roles: COORD, badge: 'conflicts' },
    ],
  },
  {
    label: 'Accreditation analysis',
    shortLabel: 'Analysis',
    items: [
      { to: '/criteria', label: 'NBA criteria', icon: BookOpen, roles: STAFF },
      { to: '/gaps', label: 'Gap analysis', icon: AlertTriangle, roles: STAFF, badge: 'gaps' },
      { to: '/recommendations', label: 'AI recommendations', icon: Sparkles, roles: STAFF },
      { to: '/attainment', label: 'Attainment validator', icon: Calculator, roles: STAFF },
      { to: '/scoring', label: 'Scoring & evidence readiness', icon: Gauge, roles: ALL },
      { to: '/simulator', label: 'Score simulator', icon: Gauge, roles: COORD },
    ],
  },
  {
    label: 'Tasks & reminders',
    shortLabel: 'Tasks',
    items: [
      { to: '/tasks', label: 'Tasks & assignments', icon: ListTodo, roles: ALL },
      { to: '/reminders', label: 'Reminders & deadlines', icon: BellRing, roles: ALL, badge: 'reminders' },
      { to: '/notifications', label: 'Notifications', icon: Bell, roles: ALL, badge: 'notifications' },
    ],
  },
  {
    label: 'Progress & reports',
    shortLabel: 'Reports',
    items: [
      { to: '/progress', label: 'Preparation progress', icon: Activity, roles: STAFF },
      { to: '/progress/milestones', label: 'Milestone comparisons', icon: CalendarRange, roles: STAFF },
      { to: '/reports', label: 'Reports & exports', icon: FileText, roles: COORD_ADMIN },
      { to: '/sar', label: 'SAR draft assistant', icon: PenLine, roles: COORD },
      { to: '/mock-visit', label: 'Mock expert visit', icon: MessagesSquare, roles: COORD },
    ],
  },
  {
    label: 'Administration',
    items: [
      { to: '/admin/users', label: 'User management', icon: Users, roles: ADMIN },
      { to: '/admin/departments', label: 'Department management', icon: FolderCog, roles: ADMIN },
      { to: '/admin/framework', label: 'Accreditation framework', icon: SlidersHorizontal, roles: ADMIN },
      { to: '/admin/erp', label: 'ERP integration', icon: Plug, roles: ADMIN },
      { to: '/admin/backup', label: 'Backup & recovery', icon: DatabaseBackup, roles: ADMIN },
      { to: '/audit', label: 'Audit trail', icon: History, roles: COORD_ADMIN },
      { to: '/settings', label: 'Application settings', icon: Settings, roles: ALL },
    ],
  },
  {
    label: 'Help & support',
    shortLabel: 'Help',
    items: [{ to: '/help', label: 'Help & support', icon: LifeBuoy, roles: ALL }],
  },
];

export const PAGE_TITLES: Record<string, string> = {
  '/': 'Overview',
  '/departments': 'Department overview',
  '/notifications': 'Notifications',
  '/reminders': 'Reminders & deadlines',
  '/tasks': 'Tasks & assignments',
  '/evidence': 'Evidence library',
  '/upload': 'Upload evidence',
  '/queue': 'Processing queue',
  '/classification': 'Classification review',
  '/conflicts': 'Duplicate & version conflicts',
  '/gaps': 'Gap analysis',
  '/criteria': 'NBA criteria',
  '/attainment': 'Attainment validator',
  '/scoring': 'Scoring & evidence readiness',
  '/recommendations': 'AI recommendations',
  '/simulator': 'Score simulator',
  '/progress': 'Preparation progress',
  '/progress/milestones': 'Milestone comparisons',
  '/reports': 'Reports & exports',
  '/sar': 'SAR draft assistant',
  '/mock-visit': 'Mock expert visit',
  '/admin/users': 'User management',
  '/admin/departments': 'Department management',
  '/audit': 'Audit trail',
  '/admin/framework': 'Accreditation framework',
  '/admin/backup': 'Backup & recovery',
  '/admin/erp': 'ERP integration',
  '/help': 'Help & support',
  '/settings': 'Application settings',
  '/design-system': 'Design system',
};

export function pageTitle(pathname: string) {
  if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname];
  const match = Object.keys(PAGE_TITLES).find((k) => k !== '/' && pathname.startsWith(k));
  return match ? PAGE_TITLES[match] : 'Evident';
}

export const SEARCHABLE_PAGES = NAV_GROUPS.flatMap((g) => g.items.map((i) => ({ to: i.to, label: i.label, group: g.label })));

// Icons used only in page components are re-exported here to keep one icon vocabulary.
export const icons = {
  Activity,
  AlertTriangle,
  ArchiveRestore,
  BarChart3,
  Bell,
  BellRing,
  BookOpen,
  Building2,
  Calculator,
  CalendarRange,
  ClipboardCheck,
  DatabaseBackup,
  FileSearch,
  FileText,
  Flag,
  FolderCog,
  Gauge,
  GitCompareArrows,
  History,
  LayoutDashboard,
  Library,
  LifeBuoy,
  ListChecks,
  ListTodo,
  MessagesSquare,
  Palette,
  PenLine,
  Plug,
  Settings,
  SlidersHorizontal,
  Sparkles,
  UploadCloud,
  Users,
};
