import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Bell, Home, ShieldCheck } from 'lucide-react';
import Shell from './components/Shell';
import { Badge, Btn } from './components/ui';
import { useStore } from './lib/store';
import { roleLabel } from './lib/utils';
import type { Role } from './types';

import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Departments from './pages/Departments';
import Notifications from './pages/Notifications';
import EvidenceLibrary from './pages/EvidenceLibrary';
import Upload from './pages/Upload';
import Queue from './pages/Queue';
import Classification from './pages/Classification';
import Conflicts from './pages/Conflicts';
import Gaps from './pages/Gaps';
import Criteria from './pages/Criteria';
import Attainment from './pages/Attainment';
import Recommendations from './pages/Recommendations';
import Simulator from './pages/Simulator';
import Progress from './pages/Progress';
import Milestones from './pages/Milestones';
import Reports from './pages/Reports';
import SAR from './pages/SAR';
import MockVisit from './pages/MockVisit';
import AdminUsers from './pages/AdminUsers';
import AdminDepartments from './pages/AdminDepartments';
import Audit from './pages/Audit';
import Framework from './pages/Framework';
import Settings from './pages/Settings';
import DesignSystem from './pages/DesignSystem';
import Tasks from './pages/Tasks';
import Reminders from './pages/Reminders';
import Help from './pages/Help';
import Backup from './pages/Backup';
import Erp from './pages/Erp';
import Scoring from './pages/Scoring';

const ALL: Role[] = ['coordinator', 'hod', 'admin', 'faculty'];
const COORD: Role[] = ['coordinator'];
const COORD_HOD: Role[] = ['coordinator', 'hod'];
const COORD_ADMIN: Role[] = ['coordinator', 'admin'];
const ADMIN: Role[] = ['admin'];

const ACCESS_COPY: Record<string, string> = {
  '/upload': 'Uploading and processing-queue pages are available to the Accreditation Coordinator and Department Head roles.',
  '/queue': 'The processing queue is available to the Accreditation Coordinator and Department Head roles.',
  '/classification': 'Classification review is a coordinator-only workspace. Human review decisions are deliberately restricted to this role.',
  '/conflicts': 'Duplicate and version conflict decisions are reserved for the Accreditation Coordinator.',
  '/simulator': 'The score simulator is a coordinator-only planning tool.',
  '/reports': 'Reports and exports are available to the Accreditation Coordinator and Administrator roles.',
  '/sar': 'The SAR draft assistant is a coordinator-only workspace.',
  '/mock-visit': 'The mock expert visit practice session is available to the Accreditation Coordinator only.',
  '/audit': 'The audit trail is available to the Accreditation Coordinator and Administrator roles.',
  '/admin/users': 'Administration pages are available to the Administrator role only.',
  '/admin/departments': 'Administration pages are available to the Administrator role only.',
  '/admin/framework': 'Framework configuration is available to the Administrator role only.',
  '/admin/backup': 'Backup and recovery are restricted to the Administrator role.',
  '/admin/erp': 'ERP integration settings are restricted to the Administrator role.',
};

function loginRedirect(location: { pathname: string; search: string }) {
  return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { currentUser, authReady } = useStore();
  const location = useLocation();
  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cream" role="status" aria-live="polite">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="h-8 w-8 animate-spin-slow rounded-full border-2 border-olive-200 border-t-olive-600" aria-hidden="true" />
          <p className="font-display text-[13px] font-bold text-charcoal">Restoring your workspace…</p>
          <p className="text-[11.5px] text-muted">Connecting to the Evident API.</p>
        </div>
      </div>
    );
  }
  if (!currentUser) return loginRedirect(location);
  return <>{children}</>;
}

function Allow({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { currentUser } = useStore();
  const location = useLocation();
  if (!currentUser) return loginRedirect(location);
  if (!roles.includes(currentUser.role)) {
    return <Forbidden roles={roles} path={location.pathname} />;
  }
  return <>{children}</>;
}

function Forbidden({ roles, path }: { roles: Role[]; path: string }) {
  const { currentUser, logout } = useStore();
  const navigate = useNavigate();
  const user = currentUser!;
  const prefix = Object.keys(ACCESS_COPY).find((p) => path === p || path.startsWith(`${p}/`));
  const message = (prefix && ACCESS_COPY[prefix]) ?? `This page is restricted to ${roles.map((r) => roleLabel(r)).join(' and ')} roles.`;
  const allowedRoles = roles.map((r) => roleLabel(r)).join(' · ');

  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center px-2 py-10 text-center sm:py-16">
      <div className="relative mb-5 flex h-16 w-16 items-center justify-center rounded-[20px] bg-olive-50 text-olive-700 ring-8 ring-olive-50/60">
        <ShieldCheck size={28} strokeWidth={1.8} aria-hidden="true" />
      </div>
      <Badge tone="gold" dot className="bg-ivory/80">403 · Role restriction</Badge>
      <h1 className="mt-4 font-display text-[25px] font-extrabold leading-tight tracking-[-0.03em] text-charcoal sm:text-[30px]">This workspace is not open for your role</h1>
      <p className="mt-3 max-w-lg text-[13px] leading-relaxed text-muted">{message}</p>

      <div className="mt-5 w-full max-w-md rounded-[16px] border border-stone/70 bg-ivory px-4 py-3.5 text-left shadow-[var(--shadow-card)]">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Current session</p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-charcoal">{user.name}</p>
            <p className="mt-0.5 text-[11px] text-muted">{roleLabel(user.role)}</p>
          </div>
          <Badge tone="olive">{roleLabel(user.role)}</Badge>
        </div>
        <p className="mt-3 border-t border-stone/55 pt-2.5 text-[11px] leading-relaxed text-muted">
          Permitted for this page: <span className="font-semibold text-charcoal">{allowedRoles}</span>. To test another role, sign out and use a demonstration account from the login screen.
        </p>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <Btn variant="primary" icon={Home} onClick={() => navigate('/')}>Back to overview</Btn>
        <Btn variant="secondary" icon={Bell} onClick={() => navigate('/notifications')}>Open notifications</Btn>
        <Btn variant="ghost" icon={ArrowLeft} onClick={() => { logout(); navigate('/login', { replace: true }); }}>Sign out</Btn>
      </div>
      <p className="mt-5 text-[10.5px] leading-relaxed text-muted">Access is enforced by workspace route guards and store-level role checks. These demonstration guards are not a substitute for server-side authorisation in production.</p>
    </div>
  );
}

function NotFound() {
  const navigate = useNavigate();
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-2 py-12 text-center sm:py-20">
      <p className="font-serif-display text-[64px] leading-none text-olive-200">404</p>
      <Badge tone="neutral" className="mt-4">Page not found</Badge>
      <h1 className="mt-3 font-display text-[24px] font-extrabold tracking-[-0.03em] text-charcoal sm:text-[28px]">This page is not in the workspace</h1>
      <p className="mt-2 max-w-md text-[13px] leading-relaxed text-muted">The link may be outdated, or the page belongs to a different demonstration flow. Use the navigation to return to a valid workspace.</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <Btn variant="primary" icon={Home} onClick={() => navigate('/')}>Back to overview</Btn>
        <Btn variant="secondary" icon={Bell} onClick={() => navigate('/notifications')}>Open notifications</Btn>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <RequireAuth>
            <Shell />
          </RequireAuth>
        }
      >
        <Route index element={<Allow roles={ALL}><Dashboard /></Allow>} />
        <Route path="departments" element={<Allow roles={ALL}><Departments /></Allow>} />
        <Route path="notifications" element={<Allow roles={ALL}><Notifications /></Allow>} />
        <Route path="tasks" element={<Allow roles={ALL}><Tasks /></Allow>} />
        <Route path="reminders" element={<Allow roles={ALL}><Reminders /></Allow>} />
        <Route path="help" element={<Allow roles={ALL}><Help /></Allow>} />
        <Route path="evidence" element={<Allow roles={ALL}><EvidenceLibrary /></Allow>} />
        <Route path="upload" element={<Allow roles={COORD_HOD}><Upload /></Allow>} />
        <Route path="queue" element={<Allow roles={COORD_HOD}><Queue /></Allow>} />
        <Route path="classification" element={<Allow roles={COORD}><Classification /></Allow>} />
        <Route path="conflicts" element={<Allow roles={COORD}><Conflicts /></Allow>} />
        <Route path="gaps" element={<Allow roles={ALL}><Gaps /></Allow>} />
        <Route path="criteria" element={<Allow roles={ALL}><Criteria /></Allow>} />
        <Route path="attainment" element={<Allow roles={ALL}><Attainment /></Allow>} />
        <Route path="recommendations" element={<Allow roles={ALL}><Recommendations /></Allow>} />
        <Route path="simulator" element={<Allow roles={COORD}><Simulator /></Allow>} />
        <Route path="scoring" element={<Allow roles={ALL}><Scoring /></Allow>} />
        <Route path="progress" element={<Allow roles={ALL}><Progress /></Allow>} />
        <Route path="progress/milestones" element={<Allow roles={ALL}><Milestones /></Allow>} />
        <Route path="reports" element={<Allow roles={COORD_ADMIN}><Reports /></Allow>} />
        <Route path="sar" element={<Allow roles={COORD}><SAR /></Allow>} />
        <Route path="mock-visit" element={<Allow roles={COORD}><MockVisit /></Allow>} />
        <Route path="admin/users" element={<Allow roles={ADMIN}><AdminUsers /></Allow>} />
        <Route path="admin/departments" element={<Allow roles={ADMIN}><AdminDepartments /></Allow>} />
        <Route path="audit" element={<Allow roles={COORD_ADMIN}><Audit /></Allow>} />
        <Route path="admin/framework" element={<Allow roles={ADMIN}><Framework /></Allow>} />
        <Route path="admin/backup" element={<Allow roles={ADMIN}><Backup /></Allow>} />
        <Route path="admin/erp" element={<Allow roles={ADMIN}><Erp /></Allow>} />
        <Route path="settings" element={<Allow roles={ALL}><Settings /></Allow>} />
        <Route path="design-system" element={<Allow roles={ALL}><DesignSystem /></Allow>} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
