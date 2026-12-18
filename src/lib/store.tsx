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
  AuditEvent,
  CriterionId,
  DerivedMetrics,
  EvidenceDoc,
  FrameworkVersion,
  Gap,
  ProgramCriterionId,
  Role,
  User,
} from '../types';
import { createInitialState, DEMO_TODAY } from '../data/seed';
import { clamp, nowIso, uid } from './utils';

const STORAGE_KEY = 'evident-demo-state-v1';

export interface ToastItem {
  id: string;
  message: string;
  tone: 'success' | 'error' | 'info';
}

interface StoreValue {
  state: AppState;
  metrics: DerivedMetrics;
  currentUser: User | null;
  toasts: ToastItem[];
  toast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
  authenticate: (email: string, password: string) => { ok: boolean; error?: string };
  loginAs: (userId: string) => void;
  logout: () => void;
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
  addUser: (input: { name: string; email: string; role: Role; title: string; departmentId?: string }) => void;
  addDepartment: (input: { name: string; shortName: string; hod: string; intake: number }) => void;
  addProgram: (input: { name: string; departmentId: string; level: string }) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  resetDemo: () => void;
}

const StoreContext = createContext<StoreValue | null>(null);

export function gapCanResolve(state: AppState, gap: Gap): { ok: boolean; reason: string; linkedDoc?: EvidenceDoc } {
  if (gap.status === 'resolved') return { ok: false, reason: 'This gap is already resolved.' };
  if (!gap.assignedTo) return { ok: false, reason: 'Assign a responsible owner before resolving this gap.' };
  const candidates = state.docs.filter(
    (d) =>
      d.status === 'verified' &&
      (d.supportsGapId === gap.id || d.id === gap.linkedReplacementDocId),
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
      criterionCoverage[c.id] = state.sharedCoverage[c.id as 'C8' | 'C9'];
    }
  }
  const weightedCoverage = state.criteria.reduce((acc, c) => acc + criterionCoverage[c.id] * c.maxMarks, 0);
  const totalMax = state.criteria.reduce((acc, c) => acc + c.maxMarks, 0);
  const readiness = Math.round(weightedCoverage / totalMax);

  const criterionScores = {} as Record<CriterionId, number>;
  for (const c of state.criteria) {
    const bonus = state.gaps
      .filter((g) => g.status === 'resolved' && !g.appliedToScore && g.criterionId === c.id)
      .reduce((acc, g) => acc + g.marksPotential, 0);
    criterionScores[c.id] = clamp(state.baseMarks[c.id] + bonus, 0, c.maxMarks);
  }
  const marks = state.criteria.reduce((acc, c) => acc + criterionScores[c.id], 0);

  const deptReadiness: Record<string, number> = {};
  const deptScores: Record<string, number> = {};
  const programMax = state.criteria.filter((c) => c.kind === 'program').reduce((a, c) => a + c.maxMarks, 0);
  for (const d of state.departments) {
    const row = state.matrix[d.id];
    if (!row) {
      deptReadiness[d.id] = 0;
      deptScores[d.id] = 0;
      continue;
    }
    const weighted = state.criteria
      .filter((c) => c.kind === 'program')
      .reduce((acc, c) => acc + (row[c.id as ProgramCriterionId] ?? 0) * c.maxMarks, 0);
    deptReadiness[d.id] = Math.round(weighted / programMax);
    deptScores[d.id] = Math.round(weighted / 100);
  }

  const projectedMax = state.criteria.reduce((acc, c) => {
    const extra = state.gaps
      .filter((g) => g.status !== 'resolved' && g.criterionId === c.id)
      .reduce((a, g) => a + g.marksPotential, 0);
    return acc + clamp(criterionScores[c.id] + extra, 0, c.maxMarks);
  }, 0);

  const liveDocs = state.docs.filter((d) => d.status !== 'archived' && d.status !== 'rejected');
  const openGaps = state.gaps.filter((g) => g.status !== 'resolved');
  const deadline = new Date(`${state.settings.deadline}T23:59:59+05:30`);
  const daysRemaining = Math.max(0, Math.floor((deadline.getTime() - DEMO_TODAY.getTime()) / 86400000));

  return {
    readiness,
    marks,
    maxMarks: totalMax,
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

function nextAuditId(state: AppState) {
  const max = state.audit.reduce((acc, e) => {
    const n = Number(e.id.replace(/\D/g, ''));
    return Number.isFinite(n) ? Math.max(acc, n) : acc;
  }, 1042);
  return `A-${max + 1}`;
}

function makeAudit(
  state: AppState,
  actor: { id: string; name: string; role: Role | 'system' },
  action: string,
  recordType: string,
  recordLabel: string,
  details: string,
  departmentId?: string,
): AuditEvent {
  return {
    id: nextAuditId(state),
    at: nowIso(),
    userId: actor.id,
    userName: actor.name,
    role: actor.role,
    action,
    recordType,
    recordLabel,
    departmentId,
    details,
  };
}

function systemActor() {
  return { id: 'system', name: 'Evident engine (deterministic demo)', role: 'system' as const };
}

function withAudit(
  state: AppState,
  actor: { id: string; name: string; role: Role | 'system' },
  action: string,
  recordType: string,
  recordLabel: string,
  details: string,
  departmentId?: string,
): AppState {
  return { ...state, audit: [makeAudit(state, actor, action, recordType, recordLabel, details, departmentId), ...state.audit] };
}

function withNotification(
  state: AppState,
  n: { title: string; body: string; type: AppState['notifications'][number]['type']; route: string },
): AppState {
  return {
    ...state,
    notifications: [
      { id: uid('N'), createdAt: nowIso(), readAt: null, ...n },
      ...state.notifications,
    ],
  };
}

/** Advance one deterministic stage. Stage 0 uploaded -> 1 validation -> 2 extraction -> 3 OCR -> 4 classification -> 5 human review */
function advanceDocState(state: AppState, docId: string): AppState {
  const doc = state.docs.find((d) => d.id === docId);
  if (!doc || doc.status !== 'processing') return state;
  const stage = doc.processingStage ?? 0;
  if (stage < 4) {
    return {
      ...state,
      docs: state.docs.map((d) => (d.id === docId ? { ...d, processingStage: stage + 1 } : d)),
    };
  }
  const low = doc.confidence < state.settings.lowConfidenceThreshold;
  const ocrOff = !state.settings.ocrEnabled;
  let next: AppState = {
    ...state,
    docs: state.docs.map((d) =>
      d.id === docId
        ? {
            ...d,
            processingStage: 5,
            status: 'review',
            flagged: low ? 'low_confidence' : d.flagged,
            uploadedAt: d.uploadedAt,
            extractionNote: ocrOff ? 'OCR simulation was disabled in application settings; classification used file name and category cues only.' : d.extractionNote,
          }
        : d,
    ),
  };
  next = withAudit(
    next,
    systemActor(),
    'Classification suggested',
    'Evidence',
    doc.fileName,
    `Demonstration similarity ${doc.confidence}% for ${doc.criterionId} (${doc.subItem}). ${ocrOff ? 'OCR simulation disabled in settings; file name and category cues were used. ' : ''}${low ? 'Below threshold; manual classification required.' : 'Routed to human review.'}`,
    doc.departmentId,
  );
  next = withNotification(next, {
    title: low ? 'Low-similarity document needs manual classification' : 'New document ready for classification review',
    body: `${doc.fileName} was assigned to ${doc.criterionId} with ${doc.confidence}% demonstration similarity.`,
    type: 'evidence',
    route: `/classification?doc=${doc.id}`,
  });
  return next;
}

function loadInitialState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppState;
      if (parsed && parsed.version === 1 && Array.isArray(parsed.docs) && Array.isArray(parsed.criteria)) {
        return parsed;
      }
    }
  } catch {
    /* ignore corrupt storage and start fresh */
  }
  return createInitialState();
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(loadInitialState);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Record<string, ReturnType<typeof setTimeout>[]>>({});

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* storage may be unavailable; the in-memory demo still works */
    }
  }, [state]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      Object.values(timers).flat().forEach(clearTimeout);
    };
  }, []);

  const currentUser = useMemo(
    () => state.users.find((u) => u.id === state.currentUserId) ?? null,
    [state.users, state.currentUserId],
  );
  const metrics = useMemo(() => computeMetrics(state), [state]);

  const toast = useCallback((message: string, tone: ToastItem['tone'] = 'success') => {
    const id = uid('toast');
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const actorNow = () => {
    if (!currentUser) return systemActor();
    return { id: currentUser.id, name: currentUser.name, role: currentUser.role };
  };

  const scheduleProcessing = useCallback((docId: string) => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (let step = 1; step <= 6; step += 1) {
      const t = setTimeout(() => {
        setState((prev) => advanceDocState(prev, docId));
      }, 650 * step);
      timers.push(t);
    }
    timersRef.current[docId] = timers;
  }, []);

  const authenticate: StoreValue['authenticate'] = (email, password) => {
    const user = state.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
    if (!user) return { ok: false, error: 'No demonstration account matches this email address.' };
    if (user.status !== 'active') return { ok: false, error: 'This account is deactivated. Contact the administrator.' };
    if (user.password !== password) return { ok: false, error: 'Incorrect password. Use evident2026 for demonstration accounts.' };
    setState((prev) => ({
      ...prev,
      currentUserId: user.id,
      users: prev.users.map((u) => (u.id === user.id ? { ...u, lastActive: nowIso() } : u)),
    }));
    return { ok: true };
  };

  const loginAs = (userId: string) => {
    setState((prev) => {
      const user = prev.users.find((u) => u.id === userId);
      if (!user || user.status !== 'active') return prev;
      return { ...prev, currentUserId: userId, users: prev.users.map((u) => (u.id === userId ? { ...u, lastActive: nowIso() } : u)) };
    });
  };

  const logout = () => {
    setState((prev) => ({ ...prev, currentUserId: null }));
  };

  const value: StoreValue = {
    state,
    metrics,
    currentUser,
    toasts,
    toast,
    dismissToast,
    authenticate,
    loginAs,
    logout,
    setAcademicYear: (year) => setState((prev) => ({ ...prev, selectedAcademicYear: year })),
    setProgram: (programId) => setState((prev) => ({ ...prev, selectedProgramId: programId })),
    toggleSidebar: () => setState((prev) => ({ ...prev, sidebarCollapsed: !prev.sidebarCollapsed })),
    addUploadedDocs: (docs) => {
      if (!currentUser || (currentUser.role !== 'coordinator' && currentUser.role !== 'hod')) return;
      setState((prev) => {
        let next = prev;
        for (const d of docs) {
          next = {
            ...next,
            docs: [d, ...next.docs],
          };
          next = withAudit(
            next,
            actorNow(),
            'Evidence uploaded',
            'Evidence',
            d.fileName,
            `Uploaded as version ${d.version} for ${d.criterionId} (${d.subItem}). Validation passed. Deterministic processing simulation started.`,
            d.departmentId,
          );
        }
        return next;
      });
      docs.forEach((d) => scheduleProcessing(d.id));
    },
    retryProcessing: (docId) => {
      setState((prev) => ({
        ...prev,
        docs: prev.docs.map((d) =>
          d.id === docId ? { ...d, status: 'processing', processingStage: 0, reviewFlag: undefined } : d,
        ),
      }));
      scheduleProcessing(docId);
    },
    reviewClassification: (docId, decision, payload) => {
      if (!currentUser || currentUser.role !== 'coordinator') return;
      setState((prev) => {
        const doc = prev.docs.find((d) => d.id === docId);
        if (!doc) return prev;
        const actor = actorNow();
        let next = prev;
        if (decision === 'accept') {
          if (doc.confidence < prev.settings.lowConfidenceThreshold) return prev;
          next = {
            ...next,
            docs: next.docs.map((d) =>
              d.id === docId
                ? { ...d, status: 'verified', reviewer: actor.name, flagged: undefined, reviewFlag: undefined, criterionId: doc.criterionId }
                : d,
            ),
          };
          next = withAudit(next, actor, 'Document verified', 'Evidence', doc.fileName, `Classification accepted at ${doc.confidence}% demonstration similarity for ${doc.criterionId}: ${doc.subItem}. Counted as verified evidence.`, doc.departmentId);
        } else if (decision === 'correct') {
          const crit = payload?.criterionId ?? doc.criterionId;
          const sub = payload?.subItem ?? doc.subItem;
          next = {
            ...next,
            docs: next.docs.map((d) =>
              d.id === docId
                ? { ...d, status: 'verified', criterionId: crit, subItem: sub, reviewer: actor.name, flagged: undefined, reviewFlag: undefined }
                : d,
            ),
          };
          const changed = crit !== doc.criterionId || sub !== doc.subItem;
          next = withAudit(next, actor, changed ? 'Classification corrected' : 'Document verified', 'Evidence', doc.fileName, changed ? `Human reviewer changed classification from ${doc.criterionId} (${doc.subItem}) to ${crit} (${sub}). ${payload?.note ?? 'Manual override recorded.'}` : `Manual confirmation at ${doc.confidence}% demonstration similarity. ${payload?.note ?? ''}`, doc.departmentId);
        } else if (decision === 'request_info') {
          next = {
            ...next,
            docs: next.docs.map((d) => (d.id === docId ? { ...d, status: 'review', reviewFlag: 'info_requested' } : d)),
          };
          next = withAudit(next, actor, 'Additional information requested', 'Evidence', doc.fileName, payload?.note ?? 'Reviewer requested clarification from the uploading department. Document remains in the review queue.', doc.departmentId);
        } else if (decision === 'escalate') {
          next = {
            ...next,
            docs: next.docs.map((d) => (d.id === docId ? { ...d, status: 'review', reviewFlag: 'escalated' } : d)),
          };
          next = withAudit(next, actor, 'Marked for further review', 'Evidence', doc.fileName, payload?.note ?? 'Reviewer escalated the document for a second opinion. It remains unverified.', doc.departmentId);
        } else if (decision === 'reject') {
          next = {
            ...next,
            docs: next.docs.map((d) => (d.id === docId ? { ...d, status: 'rejected', reviewFlag: undefined, reviewer: actor.name } : d)),
          };
          next = withAudit(next, actor, 'Classification rejected', 'Evidence', doc.fileName, payload?.note ?? 'Reviewer rejected the suggested classification. Document is not counted as evidence.', doc.departmentId);
        }
        return next;
      });
    },
    updateDocMetadata: (docId, patch, note) => {
      if (!currentUser || currentUser.role !== 'coordinator') return;
      setState((prev) => {
        const doc = prev.docs.find((d) => d.id === docId);
        if (!doc) return prev;
        const actor = actorNow();
        const changedKeys = Object.keys(patch).filter((k) => (doc as unknown as Record<string, unknown>)[k] !== (patch as Record<string, unknown>)[k]);
        if (changedKeys.length === 0) return prev;
        let next: AppState = {
          ...prev,
          docs: prev.docs.map((d) => (d.id === docId ? { ...d, ...patch } : d)),
        };
        next = withAudit(next, actor, 'Metadata edited', 'Evidence', patch.fileName ?? doc.fileName, note ?? `Updated ${changedKeys.join(', ')}. Previous values remain in the audit trail.`, doc.departmentId);
        return next;
      });
    },
    archiveDoc: (docId) => {
      if (!currentUser || currentUser.role !== 'coordinator') return;
      setState((prev) => {
        const doc = prev.docs.find((d) => d.id === docId);
        if (!doc) return prev;
        let next: AppState = {
          ...prev,
          docs: prev.docs.map((d) => (d.id === docId ? { ...d, status: 'archived' } : d)),
        };
        next = withAudit(next, actorNow(), 'Evidence archived', 'Evidence', doc.fileName, 'Record moved to archive. Historical versions and audit trail preserved; not counted in current readiness.', doc.departmentId);
        return next;
      });
    },
    restoreDoc: (docId) => {
      if (!currentUser || currentUser.role !== 'coordinator') return;
      setState((prev) => {
        const doc = prev.docs.find((d) => d.id === docId);
        if (!doc) return prev;
        let next: AppState = {
          ...prev,
          docs: prev.docs.map((d) => (d.id === docId ? { ...d, status: 'review', reviewFlag: undefined } : d)),
        };
        next = withAudit(next, actorNow(), 'Evidence restored', 'Evidence', doc.fileName, 'Archived record restored to the review queue. It requires review before it counts as verified.', doc.departmentId);
        return next;
      });
    },
    removeDoc: (docId) => {
      setState((prev) => {
        if (!currentUser || (currentUser.role !== 'coordinator' && currentUser.role !== 'admin')) return prev;
        const doc = prev.docs.find((d) => d.id === docId);
        if (!doc) return prev;
        let next: AppState = { ...prev, docs: prev.docs.filter((d) => d.id !== docId) };
        next = withAudit(next, actorNow(), 'Evidence removed', 'Evidence', doc.fileName, 'Authorized removal after confirmation. Audit record retained; gap links may need reassignment.', doc.departmentId);
        return next;
      });
    },
    assignGap: (gapId, assignee, dueDate) => {
      setState((prev) => {
        const gap = prev.gaps.find((g) => g.id === gapId);
        if (!gap || gap.status === 'resolved') return prev;
        if (!currentUser || currentUser.role !== 'coordinator') return prev;
        const actor = actorNow();
        let next: AppState = {
          ...prev,
          gaps: prev.gaps.map((g) =>
            g.id === gapId
              ? {
                  ...g,
                  status: 'in_progress',
                  assignedTo: assignee,
                  dueDate,
                  resolutionHistory: [
                    ...g.resolutionHistory,
                    { at: nowIso(), by: actor.name, note: `Corrective action assigned to ${assignee}. Due ${dueDate}.` },
                  ],
                }
              : g,
          ),
        };
        next = withAudit(next, actor, 'Gap assigned', 'Gap', `${gap.id} · ${gap.title}`, `Assigned to ${assignee}; due ${dueDate}. Criterion ${gap.criterionId}, ${gap.departmentId}.`, gap.departmentId);
        if (next.settings.notifyOnGap) {
          next = withNotification(next, {
            title: `Action assigned: ${gap.title}`,
            body: `${assignee} is responsible for ${gap.id}. Target date ${dueDate}.`,
            type: 'gap',
            route: `/gaps?gap=${gap.id}`,
          });
        }
        return next;
      });
    },
    linkReplacementDoc: (gapId, docId) => {
      setState((prev) => {
        const gap = prev.gaps.find((g) => g.id === gapId);
        const doc = prev.docs.find((d) => d.id === docId);
        if (!gap || !doc || doc.status !== 'verified' || gap.status === 'resolved') return prev;
        if (!currentUser || currentUser.role !== 'coordinator') return prev;
        const actor = actorNow();
        let next: AppState = {
          ...prev,
          docs: nextDocsWithGapLink(prev.docs, docId, gapId),
          gaps: prev.gaps.map((g) =>
            g.id === gapId
              ? {
                  ...g,
                  status: g.status === 'open' ? 'in_progress' : g.status,
                  linkedReplacementDocId: docId,
                  resolutionHistory: [
                    ...g.resolutionHistory,
                    { at: nowIso(), by: actor.name, note: `Verified replacement evidence linked: ${doc.fileName}.` },
                  ],
                }
              : g,
          ),
        };
        next = withAudit(next, actor, 'Replacement evidence linked', 'Gap', `${gap.id} · ${gap.title}`, `Linked verified document ${doc.fileName} (${doc.id}) as replacement evidence.`, gap.departmentId);
        return next;
      });
    },
    resolveGap: (gapId) => {
      setState((prev) => {
        const gap = prev.gaps.find((g) => g.id === gapId);
        if (!gap) return prev;
        const check = gapCanResolve(prev, gap);
        if (!check.ok || !check.linkedDoc) return prev;
        const linked = check.linkedDoc;
        const actor = actorNow();
        const at = nowIso();
        let matrix = prev.matrix;
        let sharedCoverage = prev.sharedCoverage;
        if (gap.criterionId === 'C8' || gap.criterionId === 'C9') {
          sharedCoverage = { ...sharedCoverage, [gap.criterionId]: clamp(sharedCoverage[gap.criterionId] + gap.coverageDelta, 0, 100) };
        } else {
          const row = { ...(matrix[gap.departmentId] ?? {}) } as Record<ProgramCriterionId, number>;
          const crit = gap.criterionId as ProgramCriterionId;
          row[crit] = clamp((row[crit] ?? 0) + gap.coverageDelta, 0, 100);
          matrix = { ...matrix, [gap.departmentId]: row };
        }
        let next: AppState = {
          ...prev,
          matrix,
          sharedCoverage,
          gaps: prev.gaps.map((g) =>
            g.id === gapId
              ? {
                  ...g,
                  status: 'resolved',
                  linkedReplacementDocId: linked.id,
                  resolvedAt: at,
                  appliedToScore: false,
                  resolutionHistory: [
                    ...g.resolutionHistory,
                    { at, by: actor.name, note: `Requirements verified: ${linked.fileName}. Gap resolved; readiness and illustrative marks updated.` },
                  ],
                }
              : g,
          ),
        };
        next = withAudit(next, actor, 'Gap resolved', 'Gap', `${gap.id} · ${gap.title}`, `Verified replacement ${linked.fileName} linked. ${linked.id}. Evidence cell ${gap.departmentId}/${gap.criterionId} increased by ${gap.coverageDelta} points; illustrative marks +${gap.marksPotential}, capped at criterion maximum.`, gap.departmentId);
        next = withNotification(next, {
          title: `Gap resolved: ${gap.title}`,
          body: `${gap.id} closed after verified replacement evidence was linked. Readiness indicators recalculated.`,
          type: 'gap',
          route: `/gaps?gap=${gap.id}`,
        });
        return next;
      });
    },
    resolveConflict: (groupId, keepDocId, note) => {
      setState((prev) => {
        const group = prev.conflictGroups.find((g) => g.id === groupId);
        if (!group || group.status === 'resolved') return prev;
        if (!currentUser || currentUser.role !== 'coordinator') return prev;
        const keep = prev.docs.find((d) => d.id === keepDocId);
        if (!keep || !group.docIds.includes(keepDocId)) return prev;
        const actor = actorNow();
        const archivedIds = group.docIds.filter((id) => id !== keepDocId);
        let next: AppState = {
          ...prev,
          docs: prev.docs.map((d) =>
            d.id === keepDocId
              ? { ...d, status: 'verified', reviewer: actor.name, flagged: undefined, reviewFlag: undefined }
              : archivedIds.includes(d.id)
                ? { ...d, status: 'archived', flagged: undefined }
                : d,
          ),
          conflictGroups: prev.conflictGroups.map((g) =>
            g.id === groupId
              ? {
                  ...g,
                  status: 'resolved',
                  resolvedNote: note ?? `Retained ${keep.fileName}. Other version archived with history preserved.`,
                }
              : g,
          ),
        };
        if (keep.supportsGapId) {
          next = {
            ...next,
            gaps: next.gaps.map((g) =>
              g.id === keep.supportsGapId && g.status !== 'resolved'
                ? {
                    ...g,
                    status: g.status === 'open' ? 'in_progress' : g.status,
                    linkedReplacementDocId: keep.id,
                    resolutionHistory: [
                      ...g.resolutionHistory,
                      { at: nowIso(), by: actor.name, note: `Conflict resolved: ${keep.fileName} retained and verified; eligible replacement evidence linked.` },
                    ],
                  }
                : g,
            ),
          };
        }
        next = withAudit(next, actor, 'Conflict resolved', 'Conflict', `${group.id} · ${group.title}`, `Retained ${keep.fileName} as verified evidence. Archived: ${archivedIds.map((id) => prev.docs.find((d) => d.id === id)?.fileName ?? id).join(', ')}. History preserved, nothing deleted.`, group.departmentId);
        next = withNotification(next, {
          title: `Conflict resolved: ${group.title}`,
          body: `${keep.fileName} is retained. The other version is archived and remains traceable in version history.`,
          type: 'evidence',
          route: `/evidence?doc=${keep.id}`,
        });
        return next;
      });
    },
    markNotificationRead: (id) => {
      setState((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) => (n.id === id ? { ...n, readAt: n.readAt ?? nowIso() } : n)),
      }));
    },
    markAllNotificationsRead: () => {
      setState((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) => ({ ...n, readAt: n.readAt ?? nowIso() })),
      }));
    },
    logReport: (label, details) => {
      if (!currentUser || (currentUser.role !== 'coordinator' && currentUser.role !== 'admin')) return;
      setState((prev) => {
        let next = withAudit(prev, actorNow(), 'Report generated', 'Report', label, details);
        next = withNotification(next, {
          title: 'Readiness report generated',
          body: `${label} was exported as a PDF from demonstration data. It is an internal readiness assessment.`,
          type: 'report',
          route: '/reports',
        });
        return next;
      });
    },
    saveSarDraft: (criterionId, text) => {
      if (!currentUser || currentUser.role !== 'coordinator') return;
      setState((prev) => {
        const actor = actorNow();
        const existing = prev.sarDrafts.find((d) => d.criterionId === criterionId);
        const drafts = existing
          ? prev.sarDrafts.map((d) => (d.criterionId === criterionId ? { ...d, text, updatedAt: nowIso(), updatedBy: actor.name } : d))
          : [...prev.sarDrafts, { criterionId, text, updatedAt: nowIso(), updatedBy: actor.name }];
        let next = { ...prev, sarDrafts: drafts };
        next = withAudit(next, actor, 'SAR draft saved', 'SAR draft', `Criterion ${criterionId} narrative`, `Narrative draft saved (${text.trim().split(/\s+/).filter(Boolean).length} words). Marked as requiring human review.`);
        return next;
      });
    },
    addFrameworkVersion: (input) => {
      setState((prev) => {
        if (!currentUser || currentUser.role !== 'admin') return prev;
        const id = uid('fw');
        const version: FrameworkVersion = {
          id,
          label: input.label.trim(),
          sarVersion: input.sarVersion.trim(),
          effectiveCycle: input.effectiveCycle.trim(),
          status: input.activate ? 'provisional' : 'draft',
          createdAt: nowIso().slice(0, 10),
          notes: input.notes.trim(),
          totalMarks: prev.criteria.reduce((a, c) => a + c.maxMarks, 0),
        };
        let next: AppState = {
          ...prev,
          frameworkVersions: [version, ...prev.frameworkVersions],
          activeFrameworkId: input.activate ? id : prev.activeFrameworkId,
        };
        next = withAudit(next, actorNow(), 'Framework configuration changed', 'Framework', version.label, `New framework configuration created (${version.status}) for cycle ${version.effectiveCycle}. ${version.notes}`, undefined);
        return next;
      });
    },
    activateFramework: (id) => {
      setState((prev) => {
        if (!currentUser || currentUser.role !== 'admin') return prev;
        const fw = prev.frameworkVersions.find((f) => f.id === id);
        if (!fw) return prev;
        let next = { ...prev, activeFrameworkId: id };
        next = withAudit(next, actorNow(), 'Framework configuration changed', 'Framework', fw.label, `Activated as working framework for demonstration. Status: ${fw.status}. Criterion weights were not changed.`, undefined);
        return next;
      });
    },
    toggleUserStatus: (userId) => {
      setState((prev) => {
        if (!currentUser || currentUser.role !== 'admin') return prev;
        const user = prev.users.find((u) => u.id === userId);
        if (!user || user.id === currentUser.id) return prev;
        const nextStatus = user.status === 'active' ? 'inactive' : 'active';
        let next: AppState = { ...prev, users: prev.users.map((u) => (u.id === userId ? { ...u, status: nextStatus } : u)) };
        next = withAudit(next, actorNow(), nextStatus === 'active' ? 'Account activated' : 'Account deactivated', 'User', user.name, `Account ${user.email} set to ${nextStatus}.`, user.departmentId);
        return next;
      });
    },
    updateUserRole: (userId, role) => {
      setState((prev) => {
        if (!currentUser || currentUser.role !== 'admin') return prev;
        const user = prev.users.find((u) => u.id === userId);
        if (!user || user.role === role) return prev;
        let next: AppState = { ...prev, users: prev.users.map((u) => (u.id === userId ? { ...u, role, departmentId: role === 'hod' ? u.departmentId ?? prev.departments[0].id : u.departmentId } : u)) };
        next = withAudit(next, actorNow(), 'Role changed', 'User', user.name, `Role changed from ${user.role} to ${role}.`, user.departmentId);
        return next;
      });
    },
    addUser: (input) => {
      setState((prev) => {
        if (!currentUser || currentUser.role !== 'admin') return prev;
        const name = input.name.trim();
        const email = input.email.trim().toLowerCase();
        if (!name || !email || prev.users.some((u) => u.email.toLowerCase() === email)) return prev;
        const initials = name.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
        const user: User = {
          id: uid('u'),
          name,
          email,
          password: 'evident2026',
          role: input.role,
          title: input.title.trim() || (input.role === 'hod' ? 'Department Head' : input.role === 'admin' ? 'Administrator' : 'Accreditation Coordinator'),
          departmentId: input.role === 'hod' ? input.departmentId : undefined,
          status: 'active',
          lastActive: '',
          initials,
          accent: '#556B2F',
        };
        let next: AppState = { ...prev, users: [...prev.users, user] };
        next = withAudit(next, actorNow(), 'Account created', 'User', user.name, `Role ${user.role}. Default demonstration password applies.`, user.departmentId);
        return next;
      });
    },
    addDepartment: (input) => {
      setState((prev) => {
        if (!currentUser || currentUser.role !== 'admin') return prev;
        const shortName = input.shortName.trim();
        const name = input.name.trim();
        if (!name || !shortName) return prev;
        const baseId = shortName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || `D${prev.departments.length + 1}`;
        if (prev.departments.some((d) => d.id === baseId || d.name.toLowerCase() === name.toLowerCase())) return prev;
        const dept = {
          id: baseId,
          name,
          shortName,
          hod: input.hod.trim() || 'To be assigned',
          programName: `Diploma in ${name}`,
          intake: input.intake || 60,
          established: 2026,
          accent: '#556B2F',
        };
        let next: AppState = {
          ...prev,
          departments: [...prev.departments, dept],
          matrix: { ...prev.matrix, [baseId]: { C1: 50, C2: 50, C3: 50, C4: 50, C5: 50, C6: 50, C7: 50 } },
          programs: [...prev.programs, { id: `${baseId.toLowerCase()}-dip`, name: dept.programName, departmentId: baseId, level: 'Diploma' }],
        };
        next = withAudit(next, actorNow(), 'Department created', 'Department', dept.name, `New department ${baseId} created with an illustrative baseline matrix of 50%. Configure evidence before relying on its readiness.`, baseId);
        return next;
      });
    },
    addProgram: (input) => {
      setState((prev) => {
        if (!currentUser || currentUser.role !== 'admin') return prev;
        if (!input.name.trim() || !input.departmentId) return prev;
        const program = { id: uid('prog'), name: input.name.trim(), departmentId: input.departmentId, level: input.level };
        let next: AppState = { ...prev, programs: [...prev.programs, program] };
        next = withAudit(next, actorNow(), 'Program created', 'Program', program.name, `Program added under ${program.departmentId} (${program.level}).`, program.departmentId);
        return next;
      });
    },
    updateSettings: (patch) => {
      setState((prev) => {
        let next = { ...prev, settings: { ...prev.settings, ...patch } };
        next = withAudit(next, actorNow(), 'Settings updated', 'Settings', 'Application settings', `Updated: ${Object.keys(patch).join(', ')}.`, undefined);
        return next;
      });
    },
    resetDemo: () => {
      Object.values(timersRef.current).flat().forEach(clearTimeout);
      timersRef.current = {};
      const fresh = createInitialState();
      setState(fresh);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      } catch {
        /* ignore */
      }
    },
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

function nextDocsWithGapLink(docs: EvidenceDoc[], docId: string, gapId: string): EvidenceDoc[] {
  return docs.map((d) => (d.id === docId ? { ...d, supportsGapId: gapId } : d));
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}

export function visibleDeptIds(user: User | null, state: AppState): string[] {
  if (!user) return [];
  if (user.role === 'hod') return user.departmentId ? [user.departmentId] : [];
  return state.departments.map((d) => d.id);
}
