import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  AppSettings,
  AppState,
  CriterionId,
  DerivedMetrics,
  EvidenceDoc,
  Gap,
  ProgramCriterionId,
  Role,
  User,
} from '../types';
import { createInitialState } from '../data/seed';
import { clamp, uid } from './utils';
import { api, ApiError, errorMessage, getToken, setToken } from './api';

export interface ToastItem {
  id: string;
  message: string;
  tone: 'success' | 'error' | 'info';
}

interface ApiStateResponse {
  state?: AppState;
  user?: User;
  token?: string;
  detail?: string;
}

interface StoreValue {
  state: AppState;
  metrics: DerivedMetrics;
  currentUser: User | null;
  authReady: boolean;
  toasts: ToastItem[];
  toast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
  refresh: () => Promise<void>;
  authenticate: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  loginAs: (userId: string) => Promise<void>;
  logout: () => Promise<void>;
  setAcademicYear: (year: string) => void;
  setProgram: (programId: string) => void;
  toggleSidebar: () => void;
  addUploadedDocs: (docs: EvidenceDoc[]) => void;
  retryProcessing: (docId: string) => void;
  reviewClassification: (
    docId: string,
    decision: 'accept' | 'correct' | 'request_info' | 'escalate' | 'reject',
    payload?: { criterionId?: CriterionId; subItem?: string; note?: string },
  ) => void;
  updateDocMetadata: (docId: string, patch: Partial<EvidenceDoc>, note?: string) => void;
  archiveDoc: (docId: string) => void;
  restoreDoc: (docId: string) => void;
  removeDoc: (docId: string) => void;
  assignGap: (gapId: string, assignee: string, dueDate: string) => void;
  linkReplacementDoc: (gapId: string, docId: string) => void;
  resolveGap: (gapId: string) => void;
  resolveConflict: (groupId: string, keepDocId: string, note?: string) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  logReport: (label: string, details: string) => void;
  saveSarDraft: (criterionId: CriterionId, text: string) => void;
  addFrameworkVersion: (input: { label: string; sarVersion: string; effectiveCycle: string; notes: string; activate: boolean }) => void;
  activateFramework: (id: string) => void;
  toggleUserStatus: (userId: string) => void;
  updateUserRole: (userId: string, role: Role) => void;
  addUser: (input: { name: string; email: string; role: Role; title: string; departmentId?: string; password?: string }) => Promise<boolean>;
  addDepartment: (input: { name: string; shortName: string; hod: string; intake: number }) => void;
  addProgram: (input: { name: string; departmentId: string; level: string }) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  resetDemo: () => Promise<void>;
}

const StoreContext = createContext<StoreValue | null>(null);

export function gapCanResolve(state: AppState, gap: Gap): { ok: boolean; reason: string; linkedDoc?: EvidenceDoc } {
  if (gap.status === 'resolved') return { ok: false, reason: 'This gap is already resolved.' };
  if (!gap.assignedTo) return { ok: false, reason: 'Assign a responsible owner before resolving this gap.' };
  const candidates = state.docs.filter(
    (d) => d.status === 'verified' && (d.supportsGapId === gap.id || d.id === gap.linkedReplacementDocId),
  );
  const linkedDoc = candidates[0];
  if (!linkedDoc) {
    return { ok: false, reason: 'A verified replacement evidence record must be linked to this gap first.' };
  }
  return { ok: true, reason: 'Owner assigned and verified replacement evidence is linked.', linkedDoc };
}

export function computeMetrics(state: AppState): DerivedMetrics {
  const programDepts = state.departments;
  const criterionCoverage = {} as Record<CriterionId, number>;
  for (const c of state.criteria) {
    if (c.kind === 'program') {
      const id = c.id as ProgramCriterionId;
      const sum = programDepts.reduce((acc, d) => acc + (state.matrix[d.id]?.[id] ?? 0), 0);
      criterionCoverage[c.id] = Math.round(sum / Math.max(1, programDepts.length));
    } else {
      criterionCoverage[c.id] = state.sharedCoverage[c.id as 'C8' | 'C9'] ?? 0;
    }
  }
  const weightedCoverage = state.criteria.reduce((acc, c) => acc + (criterionCoverage[c.id] ?? 0) * c.maxMarks, 0);
  const totalMax = state.criteria.reduce((acc, c) => acc + c.maxMarks, 0);
  const readiness = totalMax ? Math.round(weightedCoverage / totalMax) : 0;

  const criterionScores = {} as Record<CriterionId, number>;
  for (const c of state.criteria) {
    const bonus = state.gaps
      .filter((g) => g.status === 'resolved' && !g.appliedToScore && g.criterionId === c.id)
      .reduce((acc, g) => acc + g.marksPotential, 0);
    criterionScores[c.id] = clamp((state.baseMarks[c.id] ?? 0) + bonus, 0, c.maxMarks);
  }
  const marks = state.criteria.reduce((acc, c) => acc + criterionScores[c.id], 0);

  const deptReadiness: Record<string, number> = {};
  const deptScores: Record<string, number> = {};
  const programCriteria = state.criteria.filter((c) => c.kind === 'program');
  const programMax = programCriteria.reduce((a, c) => a + c.maxMarks, 0);
  for (const d of state.departments) {
    const row = state.matrix[d.id];
    if (!row) {
      deptReadiness[d.id] = 0;
      deptScores[d.id] = 0;
      continue;
    }
    const weighted = programCriteria.reduce((acc, c) => acc + (row[c.id as ProgramCriterionId] ?? 0) * c.maxMarks, 0);
    deptReadiness[d.id] = programMax ? Math.round(weighted / programMax) : 0;
    deptScores[d.id] = Math.round(weighted / 100);
  }

  const projectedMax = state.criteria.reduce((acc, c) => {
    const extra = state.gaps
      .filter((g) => g.status !== 'resolved' && g.criterionId === c.id)
      .reduce((a, g) => a + g.marksPotential, 0);
    return acc + clamp((criterionScores[c.id] ?? 0) + extra, 0, c.maxMarks);
  }, 0);

  const liveDocs = state.docs.filter((d) => d.status !== 'archived' && d.status !== 'rejected');
  const openGaps = state.gaps.filter((g) => g.status !== 'resolved');
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const deadline = Date.parse(`${state.settings.deadline}T00:00:00Z`);
  const daysRemaining = Number.isFinite(deadline) ? Math.max(0, (deadline - today) / 86400000) : null;

  return {
    readiness,
    marks,
    maxMarks: totalMax,
    programMaxMarks: programMax,
    totalDocs: liveDocs.length,
    verifiedDocs: state.docs.filter((d) => d.status === 'verified').length,
    pendingReviews: state.docs.filter((d) => d.status === 'review').length,
    openGaps: openGaps.length,
    urgentGaps: openGaps.filter((g) => g.priority === 'critical' || g.priority === 'high').length,
    criticalGaps: openGaps.filter((g) => g.priority === 'critical').length,
    resolvedGaps: state.gaps.filter((g) => g.status === 'resolved').length,
    daysRemaining,
    criterionScores,
    criterionCoverage,
    deptReadiness,
    deptScores,
    projectedMax,
  };
}

export function institutionSnapshots(state: AppState) {
  return state.snapshots.filter((snapshot) => !snapshot.departmentId
    && (!snapshot.programmeId || snapshot.programmeId.toLowerCase() === 'all')
    && (!snapshot.frameworkId || snapshot.frameworkId === state.activeFrameworkId)
    && (!snapshot.cycleLabel || snapshot.cycleLabel === state.selectedAcademicYear));
}

function readSidebar(): boolean {
  try {
    return localStorage.getItem('evident-sidebar-collapsed') === '1';
  } catch {
    return false;
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => ({ ...createInitialState(), sidebarCollapsed: readSidebar() }));
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const mounted = useRef(true);

  const toast = useCallback((message: string, tone: ToastItem['tone'] = 'success') => {
    const id = uid('toast');
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 5000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const apply = useCallback((res: ApiStateResponse | null | undefined) => {
    if (!mounted.current || !res) return;
    if (res.state) setState({ ...res.state, sidebarCollapsed: readSidebar() });
    if (res.user !== undefined) setCurrentUser(res.user);
  }, []);

  const refresh = useCallback(async () => {
    if (!getToken()) return;
    try {
      const res = await api<ApiStateResponse>('/api/state');
      if (res && res.state) apply({ state: res.state });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setCurrentUser(null);
      }
    }
  }, [apply]);

  // Restore session from the token on first load
  useEffect(() => {
    mounted.current = true;
    (async () => {
      if (!getToken()) {
        setAuthReady(true);
        return;
      }
      try {
        const res = await api<ApiStateResponse>('/api/auth/me');
        apply(res);
      } catch {
        setToken(null);
        setCurrentUser(null);
      } finally {
        if (mounted.current) setAuthReady(true);
      }
    })();
    return () => {
      mounted.current = false;
    };
  }, [apply]);

  useEffect(() => {
    const onUnauthorized = () => {
      setCurrentUser(null);
      toast('Your session has expired. Sign in again.', 'error');
    };
    window.addEventListener('evident-unauthorized', onUnauthorized);
    return () => window.removeEventListener('evident-unauthorized', onUnauthorized);
  }, [toast]);

  // Poll the backend so background processing, reminders and notifications stay in sync
  useEffect(() => {
    if (!currentUser) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      refresh();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [currentUser, refresh]);

  const metrics = useMemo(() => computeMetrics(state), [state]);

  const run = useCallback(
    async (fn: () => Promise<ApiStateResponse | void>, successMessage?: string) => {
      try {
        const res = await fn();
        if (res) apply(res as ApiStateResponse);
        if (successMessage) toast(successMessage);
        return res;
      } catch (err) {
        toast(errorMessage(err), 'error');
        return undefined;
      }
    },
    [apply, toast],
  );

  const currentUserId = currentUser?.id ?? null;
  void currentUserId;

  const authenticate: StoreValue['authenticate'] = async (email, password) => {
    try {
      const res = await api<ApiStateResponse>('/api/auth/login', {
        method: 'POST',
        auth: false,
        body: { email: email.trim().toLowerCase(), password },
      });
      if (!res.token) return { ok: false, error: 'Sign-in failed. Try again.' };
      setToken(res.token);
      apply(res);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: errorMessage(err) };
    }
  };

  const loginAs: StoreValue['loginAs'] = async (userId) => {
    try {
      const res = await api<ApiStateResponse>('/api/auth/demo-login', { method: 'POST', auth: false, body: { userId } });
      if (res.token) {
        setToken(res.token);
        apply(res);
        toast('Switched account.');
      }
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const logout: StoreValue['logout'] = async () => {
    const request = api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setToken(null);
    setCurrentUser(null);
    setState({ ...createInitialState(), sidebarCollapsed: readSidebar() });
    await request;
  };

  const action = (fn: () => Promise<ApiStateResponse>, successMessage?: string) => {
    void run(fn, successMessage);
  };

  const value: StoreValue = {
    state,
    metrics,
    currentUser,
    authReady,
    toasts,
    toast,
    dismissToast,
    refresh,
    authenticate,
    loginAs,
    logout,
    setAcademicYear: (year) => {
      setState((prev) => ({ ...prev, selectedAcademicYear: year }));
      void api('/api/context', { method: 'PATCH', body: { academicYear: year } }).catch(() => undefined);
    },
    setProgram: (programId) => {
      setState((prev) => ({ ...prev, selectedProgramId: programId }));
      void api('/api/context', { method: 'PATCH', body: { programId } }).catch(() => undefined);
    },
    toggleSidebar: () => {
      setState((prev) => {
        const next = !prev.sidebarCollapsed;
        try {
          localStorage.setItem('evident-sidebar-collapsed', next ? '1' : '0');
        } catch {
          /* ignore */
        }
        return { ...prev, sidebarCollapsed: next };
      });
    },
    addUploadedDocs: () => {
      toast('Use the Upload evidence workspace to add files. Uploads are processed by the server.', 'info');
    },
    retryProcessing: (docId) => action(() => api<ApiStateResponse>(`/api/evidence/${docId}/retry`, { method: 'POST' }), 'Document queued for reprocessing.'),
    reviewClassification: (docId, decision, payload) =>
      action(
        () => api<ApiStateResponse>(`/api/evidence/${docId}/review`, { method: 'POST', body: { decision, ...payload } }),
        decision === 'accept' || decision === 'correct' ? 'Review saved. Evidence is now verified.' : 'Review decision saved.',
      ),
    updateDocMetadata: (docId, patch, note) =>
      action(() => api<ApiStateResponse>(`/api/evidence/${docId}`, { method: 'PATCH', body: { patch, note } }), 'Metadata saved.'),
    archiveDoc: (docId) => action(() => api<ApiStateResponse>(`/api/evidence/${docId}/archive`, { method: 'POST' }), 'Document archived.'),
    restoreDoc: (docId) => action(() => api<ApiStateResponse>(`/api/evidence/${docId}/restore`, { method: 'POST' }), 'Document restored to the review queue.'),
    removeDoc: (docId) => action(() => api<ApiStateResponse>(`/api/evidence/${docId}`, { method: 'DELETE' }), 'Document removed. Audit history is retained.'),
    assignGap: (gapId, assignee, dueDate) =>
      action(() => api<ApiStateResponse>(`/api/gaps/${gapId}/assign`, { method: 'POST', body: { assignee, dueDate } }), 'Owner assigned.'),
    linkReplacementDoc: (gapId, docId) =>
      action(() => api<ApiStateResponse>(`/api/gaps/${gapId}/link`, { method: 'POST', body: { docId } }), 'Replacement evidence linked.'),
    resolveGap: (gapId) =>
      action(() => api<ApiStateResponse>(`/api/gaps/${gapId}/resolve`, { method: 'POST' }), 'Gap resolved. Readiness and provisional marks recalculated.'),
    resolveConflict: (groupId, keepDocId, note) =>
      action(() => api<ApiStateResponse>(`/api/conflicts/${groupId}/resolve`, { method: 'POST', body: { keepDocId, note } }), 'Conflict resolved.'),
    markNotificationRead: (id) => {
      setState((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) => (n.id === id ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n)),
      }));
      void api(`/api/notifications/${id}/read`, { method: 'POST' }).catch(() => undefined);
    },
    markAllNotificationsRead: () => {
      const now = new Date().toISOString();
      setState((prev) => ({ ...prev, notifications: prev.notifications.map((n) => ({ ...n, readAt: n.readAt ?? now })) }));
      void api('/api/notifications/read-all', { method: 'POST' }).catch(() => undefined);
    },
    logReport: (label, details) => action(() => api<ApiStateResponse>('/api/reports/log', { method: 'POST', body: { label, details } })),
    saveSarDraft: (criterionId, text) =>
      action(() => api<ApiStateResponse>(`/api/sar/${criterionId}`, { method: 'PUT', body: { text } }), 'SAR draft saved.'),
    addFrameworkVersion: (input) => {
      void (async () => {
        try {
          const created = await api<{ framework: { id: string }; state?: AppState }>('/api/frameworks', {
            method: 'POST',
            body: { label: input.label, sarVersion: input.sarVersion, effectiveCycle: input.effectiveCycle, notes: input.notes, isDemoConfiguration: true },
          });
          if (input.activate) {
            await api(`/api/frameworks/${created.framework.id}/submit`, { method: 'POST' });
            await api(`/api/frameworks/${created.framework.id}/publish`, { method: 'POST' });
            const res = await api<ApiStateResponse>(`/api/frameworks/${created.framework.id}/activate`, { method: 'POST', body: {} });
            apply(res);
            toast('Framework version created and activated for the current cycle.');
          } else {
            await refresh();
            toast('Framework draft created.');
          }
        } catch (err) {
          toast(errorMessage(err), 'error');
        }
      })();
    },
    activateFramework: (id) =>
      action(() => api<ApiStateResponse>(`/api/frameworks/${id}/activate`, { method: 'POST', body: {} }), 'Framework activated for the current cycle.'),
    toggleUserStatus: (userId) => action(() => api<ApiStateResponse>(`/api/admin/users/${userId}/toggle`, { method: 'POST' }), 'Account status updated.'),
    updateUserRole: (userId, role) => action(() => api<ApiStateResponse>(`/api/admin/users/${userId}/role`, { method: 'POST', body: { role } }), 'Role updated.'),
    addUser: async (input) => Boolean(await run(() => api<ApiStateResponse>('/api/admin/users', { method: 'POST', body: input }), 'Account created. Share the sign-in details privately with the user.')),
    addDepartment: (input) => action(() => api<ApiStateResponse>('/api/admin/departments', { method: 'POST', body: input }), 'Department created.'),
    addProgram: (input) => action(() => api<ApiStateResponse>('/api/admin/programs', { method: 'POST', body: input }), 'Programme created.'),
    updateSettings: (patch) => {
      setState((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
      action(() => api<ApiStateResponse>('/api/settings', { method: 'PATCH', body: { patch } }));
    },
    resetDemo: async () => {
      try {
        await api('/api/admin/reset', { method: 'POST' });
        await logout();
      } catch (err) {
        toast(errorMessage(err), 'error');
      }
    },
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}

export function visibleDeptIds(user: User | null, state: AppState): string[] {
  if (!user) return [];
  if (user.role === 'hod' || user.role === 'faculty') return user.departmentId ? [user.departmentId] : [];
  return state.departments.map((d) => d.id);
}
