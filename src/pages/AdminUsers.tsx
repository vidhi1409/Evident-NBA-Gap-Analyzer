import { useMemo, useState } from 'react';
import {
  Info,
  SearchX,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import {
  Avatar,
  Badge,
  Btn,
  Callout,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  PageHead,
  SearchInput,
  SelectInput,
  TextInput,
} from '../components/ui';
import { useStore } from '../lib/store';
import { useI18n } from '../lib/i18n';
import { api, errorMessage } from '../lib/api';
import { cn, fmtDateTime, fmtRelative, roleLabel } from '../lib/utils';
import type { Role, User } from '../types';

const ROLE_OPTIONS: { value: Role; label: string; hint: string }[] = [
  { value: 'coordinator', label: 'Accreditation Coordinator', hint: 'Full operational workflow: upload, review, conflicts, gaps, simulator, SAR, reports and audit.' },
  { value: 'hod', label: 'Department Head', hint: 'Department-scoped workspace: upload and monitor own-department evidence, gaps and progress.' },
  { value: 'admin', label: 'Administrator', hint: 'Users, departments, framework configuration, backup, ERP, reports and audit. No review, conflict or gap-resolution actions.' },
  { value: 'faculty', label: 'Faculty', hint: 'Department-scoped read access and own assigned tasks: view evidence, upload task evidence, comment and submit tasks.' },
];

const ROLE_TONE: Record<Role, 'olive' | 'gold' | 'sage'> = { coordinator: 'olive', hod: 'gold', admin: 'sage', faculty: 'sage' };

export default function AdminUsers() {
  const { state, currentUser, updateUserRole, toggleUserStatus, toast } = useStore();
  const { t } = useI18n();
  const me = currentUser!;
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | Role>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [addOpen, setAddOpen] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<User | null>(null);
  const [recoveryInfo, setRecoveryInfo] = useState<{ name: string; code: string; minutes: number } | null>(null);
  const [recoveryBusyId, setRecoveryBusyId] = useState('');

  async function issueRecovery(user: User) {
    setRecoveryBusyId(user.id);
    try {
      const res = await api<{ code: string; expiresInMinutes: number }>(`/api/admin/users/${user.id}/recovery-code`, { method: 'POST' });
      setRecoveryInfo({ name: user.name, code: res.code, minutes: res.expiresInMinutes });
      toast('Recovery code issued. Share it privately.');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setRecoveryBusyId('');
    }
  }

  const users = useMemo(
    () =>
      [...state.users].sort((a, b) => {
        const rank: Record<Role, number> = { coordinator: 0, hod: 1, admin: 2, faculty: 3 };
        return rank[a.role] - rank[b.role] || a.name.localeCompare(b.name);
      }),
    [state.users],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (q) {
        const dept = u.departmentId ? state.departments.find((d) => d.id === u.departmentId)?.name ?? u.departmentId : '';
        const hay = `${u.name} ${u.email} ${u.title} ${dept} ${roleLabel(u.role)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [users, search, roleFilter, statusFilter, state.departments]);

  const activeCount = users.filter((u) => u.status === 'active').length;
  const inactiveCount = users.length - activeCount;
  const coordinatorCount = users.filter((u) => u.role === 'coordinator').length;
  const hodCount = users.filter((u) => u.role === 'hod').length;

  function changeRole(user: User, role: Role) {
    if (user.id === me.id && user.role !== role) {
      toast('You cannot change your own role. Ask another administrator to do it.', 'info');
      return;
    }
    if (user.role === role) return;
    updateUserRole(user.id, role);
    toast(`${user.name} is now ${roleLabel(role)}. The change is recorded in the audit trail.`);
  }

  function confirmToggle() {
    if (!toggleTarget) return;
    const wasActive = toggleTarget.status === 'active';
    toggleUserStatus(toggleTarget.id);
    toast(wasActive ? `${toggleTarget.name} was deactivated and can no longer sign in.` : `${toggleTarget.name} was reactivated.`);
    setToggleTarget(null);
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Administration"
        title="User management"
        description="Review institutional accounts, assign roles, add users and control account status. Role definitions are enforced by the server, route guards and workspace actions."
        actions={<Btn variant="primary" icon={UserPlus} onClick={() => setAddOpen(true)}>Add user</Btn>}
      />

      <Callout tone="info" title="Institutional accounts">
        Accounts, hashed passwords and role changes are stored on the server and recorded in the audit trail. New accounts need an initial password of at least 8 characters. Users can change their own password, and administrators can issue a one-time recovery code when email delivery is not configured.
      </Callout>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Total accounts', value: users.length, sub: `${activeCount} active · ${inactiveCount} inactive`, icon: Users, cls: 'bg-ivory border-stone/70 text-charcoal' },
          { label: 'Coordinators', value: coordinatorCount, sub: 'Operational workflow access', icon: ShieldCheck, cls: 'bg-olive-50/70 border-olive-100 text-olive-900' },
          { label: 'Department heads', value: hodCount, sub: 'Department-scoped access', icon: UserCheck, cls: 'bg-gold-light/30 border-gold/25 text-[#6d5324]' },
          { label: 'Inactive accounts', value: inactiveCount, sub: 'Blocked from sign-in', icon: UserX, cls: 'bg-[#F8EAE3] border-terracotta/20 text-[#8a452f]' },
        ].map((s) => (
          <div key={s.label} className={cn('rounded-[18px] border p-4 shadow-[var(--shadow-card)]', s.cls)}>
            <div className="flex items-start justify-between gap-2"><p className="text-[11px] font-semibold opacity-70">{s.label}</p><s.icon size={16} className="opacity-55" aria-hidden="true" /></div>
            <p className="mt-2 font-display text-[27px] font-extrabold leading-none tracking-[-0.04em] tabular">{s.value}</p>
            <p className="mt-1.5 text-[10.5px] opacity-60">{s.sub}</p>
          </div>
        ))}
      </div>

      <section className="card p-4 sm:p-5" aria-label="User filters">
        <div className="grid gap-3 md:grid-cols-[minmax(220px,1fr)_200px_180px_auto] md:items-end">
          <div>
            <label htmlFor="users-search" className="field-label text-[11px]">Search users</label>
            <SearchInput value={search} onChange={setSearch} placeholder="Name, email, title or department…" label="Search users" />
          </div>
          <div>
            <label htmlFor="users-role" className="field-label text-[11px]">Role</label>
            <SelectInput id="users-role" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as 'all' | Role)} className="h-11 text-[12.5px]">
              <option value="all">All roles</option>
              {ROLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </SelectInput>
          </div>
          <div>
            <label htmlFor="users-status" className="field-label text-[11px]">Status</label>
            <SelectInput id="users-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')} className="h-11 text-[12.5px]">
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </SelectInput>
          </div>
          <p className="pb-3 text-[11.5px] text-muted md:text-right">Showing <strong className="font-semibold text-charcoal tabular">{filtered.length}</strong> of {users.length}</p>
        </div>
      </section>

      <section className="card overflow-hidden" aria-labelledby="users-table-title">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone/60 bg-cream/45 px-5 py-4">
          <div>
            <p className="eyebrow">Accounts</p>
            <h2 id="users-table-title" className="section-title mt-0.5">People and access</h2>
          </div>
          <Badge tone="olive">Role guards active</Badge>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No users match these filters"
            description="Try a different search, role or status. You can also add a new account."
            action={<Btn variant="secondary" onClick={() => { setSearch(''); setRoleFilter('all'); setStatusFilter('all'); }}>Clear filters</Btn>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table min-w-[940px]">
              <thead>
                <tr>
                  <th scope="col">User</th>
                  <th scope="col" className="w-[218px]">Role</th>
                  <th scope="col" className="w-[150px]">Department</th>
                  <th scope="col" className="w-[104px]">Status</th>
                  <th scope="col" className="w-[165px]">Last active</th>
                  <th scope="col" className="w-[140px] text-right">Account</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((u) => {
                  const isSelf = u.id === me.id;
                  const dept = u.departmentId ? state.departments.find((d) => d.id === u.departmentId) : null;
                  return (
                    <tr key={u.id} className={cn(u.status === 'inactive' && 'opacity-70', isSelf && 'bg-olive-50/35')}>
                      <td>
                        <div className="flex items-center gap-3">
                          <Avatar initials={u.initials} accent={u.accent} size={36} title={u.name} />
                          <div className="min-w-0">
                            <p className="flex flex-wrap items-center gap-1.5 text-[12.5px] font-semibold leading-snug text-charcoal">
                              {u.name}
                              {isSelf && <span className="rounded-full bg-olive-100 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.07em] text-olive-900">You</span>}
                            </p>
                            <p className="mt-0.5 break-all text-[11px] text-muted">{u.email}</p>
                            <p className="mt-0.5 text-[10.5px] text-muted/85">{u.title}</p>
                          </div>
                        </div>
                      </td>
                      <td>
                        {isSelf ? (
                          <div>
                            <Badge tone={ROLE_TONE[u.role]}>{roleLabel(u.role)}</Badge>
                            <p className="mt-1 text-[10px] text-muted">Your own role is locked.</p>
                          </div>
                        ) : (
                          <div>
                            <label htmlFor={`role-${u.id}`} className="sr-only">Role for {u.name}</label>
                            <SelectInput id={`role-${u.id}`} value={u.role} onChange={(e) => changeRole(u, e.target.value as Role)} className="h-9 w-full min-w-[170px] text-[11.5px]" disabled={u.status === 'inactive'}>
                              <option value="coordinator">Coordinator</option>
                              <option value="hod">Department Head</option>
                              <option value="admin">Administrator</option>
                              <option value="faculty">Faculty</option>
                            </SelectInput>
                            <p className="mt-1 text-[10px] leading-snug text-muted">{(u.role === 'hod' || u.role === 'faculty') && !dept ? 'No department mapped — assign one before use.' : roleLabel(u.role)}</p>
                          </div>
                        )}
                      </td>
                      <td>
                        {dept ? (
                          <div>
                            <p className="text-[12px] font-medium text-charcoal">{dept.name}</p>
                            <p className="mt-0.5 text-[10.5px] text-muted">{dept.id}</p>
                          </div>
                        ) : u.role === 'hod' || u.role === 'faculty' ? (
                          <Badge tone="gold">Unassigned</Badge>
                        ) : (
                          <span className="text-[11.5px] text-muted">All departments</span>
                        )}
                      </td>
                      <td>
                        <Badge tone={u.status === 'active' ? 'sage' : 'neutral'} dot>{u.status === 'active' ? 'Active' : 'Inactive'}</Badge>
                      </td>
                      <td>
                        {u.lastActive ? (
                          <div>
                            <p className="text-[11.5px] text-charcoal">{fmtDateTime(u.lastActive)}</p>
                            <p className="mt-0.5 text-[10px] text-muted">{fmtRelative(u.lastActive)}</p>
                          </div>
                        ) : (
                          <span className="text-[11.5px] text-muted">Never signed in</span>
                        )}
                      </td>
                      <td className="text-right">
                        {isSelf ? (
                          <span className="text-[10.5px] text-muted">Signed in</span>
                        ) : (
                          <div className="flex flex-col items-end gap-1.5">
                            <Btn
                              variant={u.status === 'active' ? 'secondary' : 'primary'}
                              size="sm"
                              icon={u.status === 'active' ? UserX : UserCheck}
                              onClick={() => setToggleTarget(u)}
                            >
                              {u.status === 'active' ? 'Deactivate' : 'Reactivate'}
                            </Btn>
                            {u.status === 'active' && (
                              <button
                                type="button"
                                disabled={recoveryBusyId === u.id}
                                onClick={() => issueRecovery(u)}
                                className="text-[10.5px] font-semibold text-olive-700 hover:text-olive-900 hover:underline disabled:opacity-50"
                              >
                                {recoveryBusyId === u.id ? 'Working…' : 'Issue recovery code'}
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid gap-3 md:grid-cols-3">
        {ROLE_OPTIONS.map((r) => (
          <div key={r.value} className="rounded-[16px] border border-stone/65 bg-ivory/70 px-4 py-3.5">
            <p className="flex items-center gap-2 font-display text-[12px] font-extrabold text-charcoal"><Badge tone={ROLE_TONE[r.value]}>{r.label}</Badge></p>
            <p className="mt-2 text-[11.5px] leading-relaxed text-muted">{r.hint}</p>
          </div>
        ))}
      </div>

      <p className="flex items-start gap-2 px-1 text-[11px] leading-relaxed text-muted">
        <Info size={14} className="mt-[2px] shrink-0 text-olive-600" aria-hidden="true" />
        <span>Role changes and deactivations are recorded in the audit trail. Deactivated accounts cannot sign in, and existing session actions are blocked by store-level role guards. You cannot deactivate your own account or change your own role.</span>
      </p>

      <AddUserModal open={addOpen} onClose={() => setAddOpen(false)} />
      <Modal
        open={Boolean(recoveryInfo)}
        onClose={() => setRecoveryInfo(null)}
        title="One-time recovery code"
        description={recoveryInfo ? t('Share this code privately with {name}. It works once and expires in {minutes} minutes.', { name: recoveryInfo.name, minutes: recoveryInfo.minutes }) : ''}
        footer={<Btn variant="primary" onClick={() => setRecoveryInfo(null)}>Close</Btn>}
      >
        {recoveryInfo && (
          <div className="space-y-3">
            <div className="rounded-[14px] border border-olive-200 bg-olive-50/60 px-4 py-3.5 text-center">
              <p className="font-mono text-[17px] font-bold tracking-[0.04em] text-olive-900 break-all select-all">{recoveryInfo.code}</p>
            </div>
            <p className="text-[11.5px] leading-relaxed text-muted">The code is stored only as a one-time hash. It is shown once and cannot be viewed again. The user enters it in the recovery form on the sign-in page with a new password.</p>
          </div>
        )}
      </Modal>
      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onClose={() => setToggleTarget(null)}
        onConfirm={confirmToggle}
        title={toggleTarget?.status === 'active' ? 'Deactivate this account?' : 'Reactivate this account?'}
        description={toggleTarget?.status === 'active' ? `${toggleTarget.name} will no longer be able to sign in to the workspace. Their existing records, assignments and audit history are kept.` : `${toggleTarget?.name} will be able to sign in again with role ${toggleTarget ? roleLabel(toggleTarget.role) : ''}.`}
        confirmLabel={toggleTarget?.status === 'active' ? 'Deactivate account' : 'Reactivate account'}
        tone={toggleTarget?.status === 'active' ? 'danger' : 'primary'}
      />
    </div>
  );
}

function AddUserModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, addUser } = useStore();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('hod');
  const [title, setTitle] = useState('');
  const [departmentId, setDepartmentId] = useState(state.departments[0]?.id ?? '');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const scoped = role === 'hod' || role === 'faculty';

  const roleHint = ROLE_OPTIONS.find((r) => r.value === role)?.hint ?? '';

  function reset() {
    setName('');
    setEmail('');
    setRole('hod');
    setTitle('');
    setDepartmentId(state.departments[0]?.id ?? '');
    setPassword('');
    setErrors({});
  }

  function close() {
    if (saving) return;
    reset();
    onClose();
  }

  async function submit() {
    if (saving) return;
    const next: Record<string, string> = {};
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (cleanName.length < 3) next.name = 'Enter the person’s full name (at least 3 characters).';
    if (!cleanEmail) next.email = 'Enter an email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) next.email = 'Enter a valid email address.';
    else if (state.users.some((u) => u.email.toLowerCase() === cleanEmail)) next.email = 'An account with this email already exists.';
    if (scoped && !state.departments.some((department) => department.id === departmentId)) next.departmentId = 'Select a valid department for this account.';
    if (password.length < 8) next.password = 'Set an initial password with at least 8 characters.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    const created = await addUser({ name: cleanName, email: cleanEmail, role, title: title.trim(), departmentId: scoped ? departmentId : undefined, password });
    setSaving(false);
    if (!created) return;
    reset();
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Add a user"
      description="Create an institutional account with a role, initial password and optional department scope. The account is active immediately."
      size="lg"
      footer={
        <>
          <Btn variant="ghost" onClick={close} disabled={saving}>Cancel</Btn>
          <Btn variant="primary" icon={UserPlus} onClick={() => void submit()} disabled={saving}>Create account</Btn>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Full name" htmlFor="new-user-name" required error={errors.name}>
            <TextInput id="new-user-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Priya Nair" autoComplete="off" />
          </Field>
          <Field label="Email address" htmlFor="new-user-email" required error={errors.email} hint="Used to sign in. Must be unique.">
            <TextInput id="new-user-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@institution.ac.in" autoComplete="off" />
          </Field>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Role" htmlFor="new-user-role" required hint={roleHint}>
            <SelectInput id="new-user-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </SelectInput>
          </Field>
          <Field label="Initial password" htmlFor="new-user-password" required error={errors.password} hint="At least 8 characters. Share it privately; the user can change it later.">
            <TextInput id="new-user-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Set an initial password" autoComplete="new-password" />
          </Field>
          <Field label="Designation / title" htmlFor="new-user-title" hint="Optional. Defaults from the role if left blank.">
            <TextInput id="new-user-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Head, Computer Engineering" autoComplete="off" />
          </Field>
        </div>

        {scoped && (
          <Field label="Department" htmlFor="new-user-dept" required error={errors.departmentId} hint="Department access is scoped to this selection.">
            <SelectInput id="new-user-dept" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">Select a department</option>
              {state.departments.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.id})</option>)}
            </SelectInput>
          </Field>
        )}

        <Callout tone="info" title="Sign-in details for the new account">
          The account is active immediately and signs in with the initial password you set. Share it privately; the user can change it after signing in. Account creation is logged in the audit trail.
        </Callout>
      </div>
    </Modal>
  );
}
