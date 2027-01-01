import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  FileText,
  Flag,
  Gauge,
  Info,
  Layers,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  UploadCloud,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartTooltip, LegendDots, ReadinessRing } from '../components/Charts';
import { Badge, Btn, Tooltip } from '../components/ui';
import { api } from '../lib/api';
import { institutionSnapshots, useStore } from '../lib/store';
import { cn, fmtDate, localDateIso, PRIORITY_ORDER, priorityLabel, scoreTone } from '../lib/utils';
import type { CriterionId, Gap, Priority } from '../types';

const PRIORITY_DOT: Record<Priority, string> = {
  critical: 'bg-burgundy',
  high: 'bg-terracotta',
  medium: 'bg-gold',
  low: 'bg-olive-400',
};

const PRIORITY_TEXT: Record<Priority, string> = {
  critical: 'text-burgundy',
  high: 'text-[#8a452f]',
  medium: 'text-gold-dark',
  low: 'text-muted',
};

const PRIORITY_CHART_COLOR: Record<Priority, string> = {
  critical: '#A34B4B',
  high: '#B76B51',
  medium: '#BA9655',
  low: '#C6D2AE',
};

function heatClass(v: number) {
  if (v >= 75) return 'bg-[#52682F] text-ivory hover:bg-[#414F2B]';
  if (v >= 65) return 'bg-[#9DB07C] text-[#1f2817] hover:bg-[#8A9D63]';
  if (v >= 55) return 'bg-[#EAD9B8] text-[#6d5324] hover:bg-[#e0cba2]';
  return 'bg-[#B76B51]/30 text-[#7c3a26] hover:bg-[#B76B51]/40';
}

function heatLabel(v: number) {
  if (v >= 75) return 'Strong';
  if (v >= 65) return 'Satisfactory';
  if (v >= 55) return 'Moderate gap';
  return 'Significant gap';
}

function greetingFor(name: string) {
  return name.split(' ')[0] || 'there';
}

type EarlyWarning = {
  id: string; kind: string; group: string; severity: string; title: string; triggeredBy: string;
  whyItMatters: string; criterionId: string | null; departmentId: string | null;
  recommendedAction: string; autoResolveNote: string;
  records: { type: string; id: string; label: string }[];
};
type EarlyWarningResponse = {
  warnings: EarlyWarning[]; counts: Record<string, number>; predictiveLimitation: string;
  dedupeNote: string; disclaimer: string; scope: string;
};

function warningRoute(w: EarlyWarning): string {
  if (w.kind.includes('eligibility')) return '/scoring';
  if (w.group === 'attainment') return '/attainment';
  if (w.group === 'tasks') return '/tasks';
  if (w.group === 'gaps') return w.records[0] ? `/gaps?gap=${w.records[0].id}` : '/gaps';
  if (w.group === 'verification') return '/classification';
  if (w.group === 'progress') return '/progress/milestones';
  if (w.group === 'framework') return '/admin/framework';
  if (w.kind === 'quantitative_inputs_missing') return '/scoring';
  return '/evidence';
}

export default function Dashboard() {
  const { state, metrics, currentUser } = useStore();
  const navigate = useNavigate();
  const user = currentUser!;
  const role = user.role;
  const isHod = role === 'hod' || role === 'faculty';
  const canUpload = role === 'coordinator' || role === 'hod';
  const isAdmin = role === 'admin';

  const scopedGaps = useMemo(
    () => state.gaps.filter((g) => g.status !== 'resolved' && (!isHod || g.departmentId === user.departmentId)),
    [state.gaps, isHod, user.departmentId],
  );
  const sortedGaps = useMemo(
    () =>
      [...scopedGaps].sort(
        (a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential,
      ),
    [scopedGaps],
  );

  const dept = state.departments.find((d) => d.id === user.departmentId);
  const deptRank = [...state.departments].sort((a, b) => (metrics.deptReadiness[b.id] ?? 0) - (metrics.deptReadiness[a.id] ?? 0)).findIndex((d) => d.id === user.departmentId) + 1;
  const deptDocs = state.docs.filter((d) => d.departmentId === user.departmentId && d.status !== 'archived' && d.status !== 'rejected');
  const deptVerified = deptDocs.filter((d) => d.status === 'verified').length;
  const deptOpen = sortedGaps.length;

  const activeUsers = state.users.filter((u) => u.status === 'active').length;
  const openConflicts = state.conflictGroups.filter((g) => g.status === 'open').length;
  const snapshots = useMemo(() => institutionSnapshots(state), [state]);
  const baseline = snapshots[0];
  const readinessChange = baseline ? metrics.readiness - baseline.readiness : null;
  const baselineSummary = readinessChange === null ? 'No saved baseline' : `${readinessChange >= 0 ? '+' : ''}${readinessChange} pts since baseline`;
  const deadline = metrics.daysRemaining === null ? 'No deadline set' : fmtDate(state.settings.deadline);
  const deadlineValue = metrics.daysRemaining === null ? '—' : String(metrics.daysRemaining);
  const frameworkLabel = state.frameworkVersions.find((version) => version.id === state.activeFrameworkId)?.label;
  const milestone = state.milestones.find((entry) => entry.state === 'current');

  const heroReadiness = isHod ? metrics.deptReadiness[user.departmentId ?? ''] ?? 0 : metrics.readiness;
  const heroRingLabel = isHod ? 'Department readiness' : isAdmin ? 'Institution readiness' : 'Evidence readiness';
  const heroRingSub = isHod ? `${dept?.name ?? 'Department'} · C1–C7 weighted` : 'Weighted across nine criteria';
  const firstName = greetingFor(user.name);
  const [early, setEarly] = useState<EarlyWarningResponse | null>(null);
  const [earlyOpen, setEarlyOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    void api<EarlyWarningResponse>('/api/early-warnings').then((r) => { if (alive) setEarly(r); }).catch(() => { if (alive) setEarly(null); });
    return () => { alive = false; };
  }, [state.gaps.length, state.docs.length, state.activeFrameworkId, state.selectedAcademicYear]);
  const urgentWarnings = early?.warnings.filter((w) => w.severity === 'critical' || w.severity === 'high') ?? [];
  const shownWarnings = (earlyOpen ? early?.warnings ?? [] : urgentWarnings.slice(0, 3));

  const nextActions = useMemo(() => {
    if (isAdmin) {
      return [
        { id: 'admin-fw', title: 'Confirm the applicable NBA framework and SAR version', meta: 'Framework configuration is provisional', label: 'Governance', criterion: 'C1–C9', dept: 'INST', impact: 'Removes assumptions', route: '/admin/framework', priority: 'critical' as Priority },
        { id: 'admin-users', title: 'Review accounts and department access permissions', meta: `${activeUsers} active accounts · ${state.users.length - activeUsers} deactivated`, label: 'Access', criterion: 'C9', dept: 'INST', impact: 'Keeps roles current', route: '/admin/users', priority: 'medium' as Priority },
        { id: 'admin-audit', title: 'Verify the final-review audit record', meta: `${state.audit.length} traceable events in this cycle`, label: 'Audit', criterion: 'C9', dept: 'INST', impact: 'Traceability', route: '/audit', priority: 'low' as Priority },
      ];
    }
    return sortedGaps.slice(0, 4).map((g) => ({
      id: g.id,
      title: g.title,
      meta: g.assignedTo ? `Assigned to ${g.assignedTo}` : 'Unassigned corrective action',
      label: priorityLabel(g.priority),
      criterion: g.criterionId,
      dept: g.departmentId === 'INST' ? 'Institution' : g.departmentId,
      impact: g.marksPotential > 0 ? `+${g.marksPotential} marks potential` : 'Readiness impact',
      route: `/gaps?gap=${g.id}`,
      priority: g.priority,
    }));
  }, [isAdmin, sortedGaps, activeUsers, state.audit.length, state.users.length]);

  const kpis = useMemo(() => {
    if (isHod) {
      return [
        { label: 'Department readiness', value: `${metrics.deptReadiness[user.departmentId ?? ''] ?? 0}%`, sub: `Rank ${deptRank} of ${state.departments.length} departments`, icon: ShieldCheck, tone: 'sage', tip: 'Weighted verified-evidence coverage across program-level criteria C1–C7.' },
        { label: 'Illustrative program marks', value: `${metrics.deptScores[user.departmentId ?? ''] ?? 0}`, suffix: `/ ${metrics.programMaxMarks}`, sub: 'Estimate, not an NBA score', icon: Gauge, tone: 'gold', tip: 'Illustrative estimate for program-level criteria only. It is separate from evidence readiness.' },
        { label: 'Department evidence', value: String(deptDocs.length), sub: `${deptVerified} verified · ${deptDocs.length - deptVerified} need review`, icon: FileText, tone: 'cream', tip: 'Current evidence records for your department.' },
        { label: 'Open department gaps', value: String(deptOpen), sub: `${sortedGaps.filter((g) => g.priority === 'critical' || g.priority === 'high').length} high priority`, icon: AlertTriangle, tone: 'terra', tip: 'Gaps assigned to your department that are open or in progress.' },
        { label: 'Pending reviews', value: String(deptDocs.filter((d) => d.status === 'review').length), sub: 'Coordinator approval required', icon: Clock, tone: 'linen', tip: 'Uploaded records waiting for coordinator review.' },
        { label: 'Days to final review', value: deadlineValue, sub: deadline, icon: CalendarClock, tone: 'olive', tip: 'Days remaining in the three-month preparation cycle.' },
      ];
    }
    if (isAdmin) {
      return [
        { label: 'Institution readiness', value: `${metrics.readiness}%`, sub: baselineSummary, icon: ShieldCheck, tone: 'sage', tip: 'Weighted verified-evidence coverage across all nine criteria.' },
        { label: 'Illustrative marks', value: String(metrics.marks), suffix: `/ ${metrics.maxMarks}`, sub: 'Estimate, not an official score', icon: Gauge, tone: 'gold', tip: 'Illustrative estimate only. Eligibility is not confirmed by marks alone.' },
        { label: 'Active accounts', value: String(activeUsers), sub: `${state.users.length - activeUsers} deactivated`, icon: Building2, tone: 'cream', tip: 'Users with access to this workspace.' },
        { label: 'Open evidence gaps', value: String(metrics.openGaps), sub: `${metrics.urgentGaps} high priority`, icon: AlertTriangle, tone: 'terra', tip: 'Institution-wide gaps that remain open or in progress.' },
        { label: 'Open conflicts', value: String(openConflicts), sub: 'Awaiting coordinator decision', icon: Layers, tone: 'linen', tip: 'Duplicate, version or metadata conflicts that need a reviewer.' },
        { label: 'Days to final review', value: deadlineValue, sub: deadline, icon: CalendarClock, tone: 'olive', tip: 'Days remaining in the preparation cycle.' },
      ];
    }
    return [
      { label: 'Evidence readiness', value: `${metrics.readiness}%`, sub: baselineSummary, icon: ShieldCheck, tone: 'sage', tip: 'Weighted coverage of verified evidence across the nine criteria. It is separate from simulated marks.' },
      { label: 'Illustrative marks', value: String(metrics.marks), suffix: `/ ${metrics.maxMarks}`, sub: `${metrics.projectedMax - metrics.marks} more marks in reach`, icon: Gauge, tone: 'gold', tip: 'Sum of illustrative criterion estimates. Not an official NBA score and not proof of eligibility.' },
      { label: 'Evidence records', value: String(metrics.totalDocs), sub: `${metrics.verifiedDocs} verified · ${metrics.totalDocs - metrics.verifiedDocs} pending`, icon: FileText, tone: 'cream', tip: 'Current, non-archived evidence records in the library.' },
      { label: 'Open gaps', value: String(metrics.openGaps), sub: `${metrics.criticalGaps} critical · ${metrics.urgentGaps} high priority`, icon: AlertTriangle, tone: 'terra', tip: 'Gaps that remain open or in progress across all departments.' },
      { label: 'Pending reviews', value: String(metrics.pendingReviews), sub: 'Awaiting human classification', icon: Clock, tone: 'linen', tip: 'AI suggestions never count as verified evidence until a coordinator reviews them.' },
      { label: 'Days to deadline', value: deadlineValue, sub: deadline, icon: CalendarClock, tone: 'olive', tip: 'Days remaining in the three-month preparation cycle.' },
    ];
  }, [isHod, isAdmin, state, metrics, user, deptRank, deptDocs, deptVerified, deptOpen, sortedGaps, activeUsers, openConflicts, baselineSummary, deadline, deadlineValue]);

  const trend = useMemo(
    () => [
      ...snapshots.map((s) => ({ name: s.shortLabel, readiness: s.readiness, marks: s.marks, evidence: s.evidenceCount })),
      { name: 'Today', readiness: metrics.readiness, marks: metrics.marks, evidence: metrics.totalDocs },
    ],
    [snapshots, metrics],
  );

  const gapMix = useMemo(() => {
    const scope = isHod ? sortedGaps : state.gaps.filter((g) => g.status !== 'resolved');
    return (['critical', 'high', 'medium', 'low'] as Priority[]).map((p) => ({
      name: priorityLabel(p),
      key: p,
      value: scope.filter((g) => g.priority === p).length,
      color: PRIORITY_CHART_COLOR[p],
    }));
  }, [state.gaps, sortedGaps, isHod]);

  const gapTotal = gapMix.reduce((a, b) => a + b.value, 0);

  const visibleDepts = isHod ? state.departments.filter((d) => d.id === user.departmentId) : state.departments;
  const criteriaRows = state.criteria;
  const programCriteria = state.criteria.filter((c) => c.kind === 'program');
  const institutionCriteria = state.criteria.filter((c) => c.kind === 'institution');

  const heroCopy = isHod
    ? `${dept?.name ?? 'Your department'} is at ${heroReadiness}% evidence readiness — rank ${deptRank} of ${state.departments.length}. ${deptOpen} open ${deptOpen === 1 ? 'gap needs' : 'gaps need'} action before the final review.`
    : isAdmin
      ? `${activeUsers} active accounts across ${state.departments.length} configured departments.`
      : `${metrics.readiness}% evidence readiness · ${metrics.openGaps} open gaps remain in scope.`;

  const heroStats = isHod
    ? [
        { value: String(metrics.deptScores[user.departmentId ?? ''] ?? 0), suffix: `/ ${metrics.programMaxMarks}`, label: 'Illustrative program marks' },
        { value: String(deptVerified), label: 'Verified department records' },
        { value: String(deptOpen), label: 'Open department gaps' },
      ]
    : isAdmin
      ? [
          { value: String(activeUsers), label: 'Active user accounts' },
          { value: String(state.departments.length), label: 'Departments configured' },
          { value: String(openConflicts), label: 'Open evidence conflicts' },
        ]
      : [
          { value: String(metrics.marks), suffix: `/ ${metrics.maxMarks}`, label: 'Illustrative marks' },
          { value: String(metrics.verifiedDocs), label: 'Verified evidence records' },
          { value: String(metrics.openGaps), label: 'Open evidence gaps' },
        ];

  return (
    <div className="space-y-5 lg:space-y-6">
      {/* Page heading */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Overview · {fmtDate(localDateIso())}</p>
          <h1 className="page-title mt-1">Accreditation readiness</h1>
          <p className="mt-1 text-[13px] text-muted">
            {isHod ? `${dept?.name ?? 'Department'} workspace · ${state.settings.institutionName?.trim() || 'Institution'}` : `A connected view of evidence, gaps and readiness for ${state.settings.institutionName?.trim() || 'your institution'}.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {frameworkLabel && <Badge tone="gold" dot className="bg-gold-light/50">{frameworkLabel}</Badge>}
          <Badge tone="olive" className="bg-ivory/80">AY {state.selectedAcademicYear.replace('-', '–')}</Badge>
          {role === 'hod' && <Badge tone="sage" className="bg-ivory/80">Department Head view</Badge>}
          {isAdmin && <Badge tone="olive" className="bg-ivory/80">Administrator view</Badge>}
        </div>
      </div>

      {early && early.warnings.length > 0 && (
        <section className="rounded-[18px] border border-terracotta/25 bg-[#FBF4EC] px-4 py-3.5 shadow-[var(--shadow-card)]" aria-labelledby="early-warning-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#F8EAE3] text-[#8a452f]"><AlertTriangle size={16} aria-hidden="true" /></span>
              <div>
                <h2 id="early-warning-title" className="font-display text-[12.5px] font-extrabold text-charcoal">Early-warning system · {early.warnings.length} live signal(s)</h2>
                <p className="text-[10.5px] text-muted">{early.counts.critical ?? 0} critical · {early.counts.high ?? 0} high · {early.counts.medium ?? 0} medium · {early.scope} scope · updates automatically as records change</p>
              </div>
            </div>
            <button type="button" onClick={() => setEarlyOpen((v) => !v)} className="rounded-lg border border-stone/70 bg-ivory px-2.5 py-1.5 text-[10.5px] font-bold text-olive-800 transition-colors hover:border-olive-200 hover:bg-olive-50">{earlyOpen ? 'Show urgent only' : 'Show all warnings'}</button>
          </div>
          <ul className="mt-2.5 space-y-1.5">
            {shownWarnings.map((w) => (
              <li key={w.id}>
                <button type="button" onClick={() => navigate(warningRoute(w))} className="flex w-full items-start justify-between gap-3 rounded-[11px] border border-stone/60 bg-ivory px-3 py-2 text-left transition-colors hover:border-terracotta/30 hover:bg-cream/45">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className={cn('rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide', w.severity === 'critical' ? 'bg-burgundy text-ivory' : w.severity === 'high' ? 'bg-terracotta text-ivory' : w.severity === 'medium' ? 'bg-gold-light text-[#6d5324]' : 'bg-linen text-muted')}>{w.severity}</span>
                      {w.criterionId && <span className="chip chip-olive bg-ivory px-1.5 py-0 text-[9px]">{w.criterionId}</span>}
                      {w.departmentId && <span className="chip chip-neutral bg-ivory px-1.5 py-0 text-[9px]">{w.departmentId}</span>}
                    </span>
                    <span className="mt-1 block text-[11.5px] font-semibold leading-snug text-charcoal">{w.title}</span>
                    <span className="mt-0.5 block text-[10.5px] leading-snug text-muted">{w.triggeredBy} {w.whyItMatters} <span className="font-semibold text-olive-800">Action: {w.recommendedAction}</span></span>
                  </span>
                  <ArrowRight size={14} className="mt-1 shrink-0 text-muted" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {(early.predictiveLimitation || early.dedupeNote) && <p className="mt-2 text-[9.5px] leading-snug text-muted">{early.predictiveLimitation} {early.disclaimer}</p>}
        </section>
      )}

      {/* Hero + next best actions */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.62fr)_minmax(330px,0.78fr)]">
        <section className="olive-mesh paper-grain relative overflow-hidden rounded-[26px] p-5 text-ivory shadow-[0_28px_60px_-34px_rgba(35,43,23,0.85)] sm:p-7 lg:p-8" aria-labelledby="hero-greeting">
          {/* decorative concentric arcs */}
          <svg className="pointer-events-none absolute -right-[130px] -top-[170px] h-[520px] w-[520px] text-ivory/[0.07]" viewBox="0 0 520 520" fill="none" aria-hidden="true">
            <circle cx="260" cy="260" r="250" stroke="currentColor" />
            <circle cx="260" cy="260" r="210" stroke="currentColor" />
            <circle cx="260" cy="260" r="170" stroke="currentColor" />
            <circle cx="260" cy="260" r="130" stroke="currentColor" strokeDasharray="3 7" />
          </svg>
          <div className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-gold/10 blur-3xl" aria-hidden="true" />

          <div className="relative z-10 flex flex-col gap-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-display text-[10.5px] font-bold uppercase tracking-[0.16em] text-gold-light/85">
                <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" />
                {milestone?.label ?? 'Preparation cycle'}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-ivory/15 bg-white/[0.06] px-2.5 py-1 text-[10.5px] font-semibold text-ivory/70">
                <Clock size={11} aria-hidden="true" /> {metrics.daysRemaining === null ? deadline : `${deadlineValue} days remaining`}
              </span>
            </div>

            <div className="grid gap-7 md:grid-cols-[minmax(0,1fr)_208px] md:items-center">
              <div className="min-w-0">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.16em] text-ivory/40">{state.settings.institutionName?.trim() || 'Institution'} · Three-month preparation cycle</p>
                <h2 id="hero-greeting" className="font-serif-display text-[34px] leading-[1.05] tracking-[-0.015em] text-ivory sm:text-[42px]">
                  Good morning, {firstName}.
                </h2>
                <p className="mt-3 max-w-[560px] text-[13.5px] leading-relaxed text-ivory/70">{heroCopy}</p>

                <div className="mt-6 flex flex-wrap items-center gap-2.5">
                  {isAdmin ? (
                    <>
                      <Btn variant="gold" icon={ShieldCheck} onClick={() => navigate('/audit')}>Review audit trail</Btn>
                      <button type="button" onClick={() => navigate('/admin/users')} className="btn border border-ivory/20 bg-white/[0.06] text-ivory hover:bg-white/[0.12]">
                        Manage accounts <ArrowRight size={15} />
                      </button>
                    </>
                  ) : (
                    <>
                      {canUpload && <Btn variant="gold" icon={UploadCloud} onClick={() => navigate('/upload')}>Upload evidence</Btn>}
                      {role === 'faculty' && <Btn variant="gold" icon={ClipboardCheck} onClick={() => navigate('/tasks')}>Tasks &amp; assignments</Btn>}
                      <button
                        type="button"
                        onClick={() => navigate(isHod ? '/progress' : '/reports')}
                        className="btn border border-ivory/20 bg-white/[0.06] text-ivory hover:bg-white/[0.12]"
                      >
                        {isHod ? 'View preparation progress' : 'Open readiness report'} <ArrowRight size={15} />
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-col items-center justify-center gap-3 md:items-end">
                <ReadinessRing value={heroReadiness} size={196} stroke={13} dark label={heroRingLabel} sublabel={heroRingSub} />
                <div className="inline-flex items-center gap-1.5 rounded-full border border-ivory/12 bg-white/[0.06] px-3 py-1.5 text-[11px] font-medium text-ivory/70">
                  <TrendingUp size={13} className="text-gold-light" aria-hidden="true" />
                  {isHod ? 'C1–C7 weighted coverage' : baselineSummary}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 border-t border-ivory/12 pt-5 sm:grid-cols-3 sm:gap-0">
              {heroStats.map((s, i) => (
                <div key={s.label} className={cn('sm:px-6', i === 0 && 'sm:pl-0', i === heroStats.length - 1 && 'sm:pr-0', i > 0 && 'sm:border-l sm:border-ivory/12')}>
                  <p className="font-display text-[26px] font-extrabold leading-none tracking-[-0.035em] text-ivory tabular">
                    {s.value}
                    {'suffix' in s && s.suffix && <span className="ml-1 text-[13px] font-semibold tracking-normal text-ivory/45">{s.suffix}</span>}
                  </p>
                  <p className="mt-1.5 text-[11.5px] text-ivory/50">{s.label}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Next best actions */}
        <section className="card flex min-h-0 flex-col p-5 sm:p-6" aria-labelledby="next-actions-title">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow flex items-center gap-1.5"><Sparkles size={12} className="text-gold-dark" aria-hidden="true" /> Priority action centre</p>
              <h2 id="next-actions-title" className="section-title mt-1">Next best actions</h2>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold-light/50 text-gold-dark">
              <Target size={17} aria-hidden="true" />
            </span>
          </div>

          <div className="mt-4 min-h-0 flex-1 space-y-1">
            {nextActions.map((a, i) => (
              <button
                key={a.id}
                type="button"
                onClick={() => navigate(a.route)}
                className={cn(
                  'group flex w-full items-start gap-3 rounded-[14px] border px-3 py-2.5 text-left transition-all duration-200',
                  i === 0 ? 'border-olive-100 bg-olive-50/70 hover:border-olive-200 hover:bg-olive-50' : 'border-transparent hover:border-stone/80 hover:bg-cream/60',
                )}
              >
                <span className={cn('mt-[3px] flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] text-ivory', i === 0 ? 'bg-olive-600' : 'bg-linen text-olive-700')}>
                  {i === 0 ? <Sparkles size={14} aria-hidden="true" /> : <Flag size={13} aria-hidden="true" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] font-bold uppercase tracking-[0.1em]">
                    <span className={PRIORITY_TEXT[a.priority]}>{a.label}</span>
                    <span className="text-muted/40">·</span>
                    <span className="text-muted">{a.criterion} · {a.dept}</span>
                  </span>
                  <span className="mt-0.5 block text-[13px] font-semibold leading-snug text-charcoal">{a.title}</span>
                  <span className="mt-1 block text-[11px] leading-snug text-muted">{a.meta} · <span className="font-semibold text-olive-700">{a.impact}</span></span>
                </span>
                <ArrowUpRight size={15} className="mt-1 shrink-0 text-muted/50 transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-olive-700" aria-hidden="true" />
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => navigate(isAdmin ? '/admin/framework' : '/gaps')}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-[12px] border border-stone/70 bg-linen/40 px-3 py-2.5 font-display text-[12px] font-bold text-olive-800 transition-colors hover:border-olive-200 hover:bg-olive-50"
          >
            {isAdmin ? 'Open framework settings' : isHod ? `View all ${sortedGaps.length} department gaps` : `View all ${metrics.openGaps} open gaps`}
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </section>
      </div>

      {/* KPI strip */}
      <section aria-label="Key readiness indicators" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k, i) => {
          const styleMap: Record<string, string> = {
            sage: 'border-olive-100/80 bg-[#E8EEDD]',
            gold: 'border-gold-light/80 bg-[#F6EEDD]',
            cream: 'border-stone/70 bg-ivory',
            terra: 'border-terracotta/15 bg-[#F8EAE3]',
            linen: 'border-stone/70 bg-linen/65',
            olive: 'border-olive-700 olive-mesh-soft text-ivory',
          };
          const dark = k.tone === 'olive';
          return (
            <div key={k.label} className={cn('group relative flex flex-col justify-between overflow-hidden rounded-[18px] border p-4 shadow-[var(--shadow-card)] transition-transform duration-200 hover:-translate-y-0.5', styleMap[k.tone], i >= 4 && 'xl:col-span-1')}>
              <div className="flex items-start justify-between gap-2">
                <p className={cn('text-[11px] font-semibold leading-snug', dark ? 'text-ivory/60' : 'text-muted')}>{k.label}</p>
                <Tooltip text={k.tip}>
                  <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px]', dark ? 'bg-white/10 text-gold-light' : 'bg-ivory/70 text-olive-700')} tabIndex={0} aria-label={k.tip}>
                    <k.icon size={15} strokeWidth={1.9} aria-hidden="true" />
                  </span>
                </Tooltip>
              </div>
              <div className="mt-3">
                <p className={cn('font-display text-[27px] font-extrabold leading-none tracking-[-0.04em] tabular', dark ? 'text-ivory' : 'text-charcoal')}>
                  {k.value}
                  {'suffix' in k && k.suffix && <span className={cn('ml-1 text-[12px] font-semibold tracking-normal', dark ? 'text-ivory/45' : 'text-muted')}>{k.suffix}</span>}
                </p>
                <p className={cn('mt-1.5 text-[10.5px] leading-snug', dark ? 'text-ivory/50' : 'text-muted')}>{k.sub}</p>
              </div>
            </div>
          );
        })}
      </section>
      <p className="-mt-2 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted/80">
        <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
        Evidence readiness measures verified coverage. Illustrative marks are a separate estimate, not an official NBA score or proof of eligibility.
      </p>

      {/* Criterion marks + gap severity */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,0.85fr)]">
        <section className="card p-5 sm:p-6" aria-labelledby="cw-marks-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Accreditation intelligence</p>
              <h2 id="cw-marks-title" className="section-title mt-1">Criterion-wise marks</h2>
              <p className="mt-1 text-[12px] text-muted">Illustrative estimate against reference maximum · click a row to open the criterion.</p>
            </div>
            <Link to="/simulator" className="inline-flex items-center gap-1.5 rounded-xl border border-stone/70 bg-linen/40 px-3 py-2 font-display text-[11.5px] font-bold text-olive-800 transition-colors hover:border-olive-200 hover:bg-olive-50">
              <Gauge size={14} aria-hidden="true" /> Open simulator
            </Link>
          </div>

          <ul className="mt-5 space-y-1.5">
            {criteriaRows.map((c) => {
              const score = metrics.criterionScores[c.id];
              const ratio = (score / c.maxMarks) * 100;
              return (
                <li key={c.id}>
                  <Link
                    to={`/criteria?c=${c.id}`}
                    className="group grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-3 rounded-[12px] px-2 py-2 transition-colors hover:bg-cream/70 sm:grid-cols-[40px_140px_minmax(0,1fr)_116px]"
                  >
                    <span className="flex h-8 w-9 items-center justify-center rounded-[10px] bg-linen font-display text-[11px] font-extrabold text-olive-800">{c.id}</span>
                    <span className="hidden min-w-0 sm:block">
                      <span className="block truncate text-[12px] font-semibold text-charcoal">{c.shortName}</span>
                      <span className="block text-[10px] text-muted">{c.kind === 'program' ? 'Program' : 'Institution'}</span>
                    </span>
                    <span className="min-w-0">
                      <span className="relative block h-[9px] overflow-hidden rounded-full bg-linen/80">
                        <span
                          className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-700', c.id === 'C6' ? 'bg-gold' : c.id === 'C3' ? 'bg-olive-500' : 'bg-olive-600')}
                          style={{ width: `${Math.max(2, ratio)}%` }}
                        />
                        <span className="absolute inset-y-0 w-px bg-olive-900/20" style={{ left: `${(60 / 100) * 100}%` }} aria-hidden="true" />
                      </span>
                      <span className="mt-1.5 block text-[10.5px] text-muted sm:hidden">{c.shortName} · {Math.round(ratio)}% of maximum</span>
                    </span>
                    <span className="text-right">
                      <span className="font-display text-[12.5px] font-extrabold text-charcoal tabular">{score}<span className="text-[11px] font-medium text-muted"> / {c.maxMarks}</span></span>
                      <span className="block text-[10px] text-muted tabular">{Math.round(ratio)}% of max</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[13px] bg-cream/70 px-3.5 py-2.5">
            <span className="text-[11.5px] text-muted">Total illustrative estimate</span>
            <span className="font-display text-[13px] font-extrabold text-charcoal tabular">{metrics.marks} <span className="font-medium text-muted">/ {metrics.maxMarks}</span></span>
          </div>
        </section>

        <section className="card flex flex-col p-5 sm:p-6" aria-labelledby="cw-mix-title">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Gap severity</p>
              <h2 id="cw-mix-title" className="section-title mt-1">Where attention is needed</h2>
              <p className="mt-1 text-[12px] text-muted">{isHod ? 'Open gaps in your department.' : 'Open and in-progress gaps by priority.'}</p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-terracotta/10 text-terracotta"><AlertTriangle size={17} aria-hidden="true" /></span>
          </div>

          <div className="mt-2 grid flex-1 grid-cols-[minmax(0,168px)_minmax(0,1fr)] items-center gap-3">
            <div className="relative h-[178px] w-full" role="img" aria-label={`Gap severity breakdown: ${gapMix.map((g) => `${g.name} ${g.value}`).join(', ')}`}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={gapMix} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={53} outerRadius={74} paddingAngle={3} stroke="none" startAngle={90} endAngle={-270} animationDuration={700}>
                    {gapMix.map((g) => (
                      <Cell key={g.key} fill={g.color} />
                    ))}
                  </Pie>
                  <ReTooltip content={<ChartTooltip formatter={(v) => `${v} gaps`} />} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-display text-[28px] font-extrabold leading-none tracking-[-0.04em] text-charcoal tabular">{gapTotal}</span>
                <span className="mt-1 text-[9.5px] font-bold uppercase tracking-[0.14em] text-muted">open gaps</span>
              </div>
            </div>
            <ul className="space-y-2.5">
              {gapMix.map((g) => (
                <li key={g.key} className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2 text-[12px] text-charcoal/85">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: g.color }} aria-hidden="true" />
                    {g.name}
                  </span>
                  <span className="font-display text-[13px] font-extrabold text-charcoal tabular">{g.value}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-4 border-t border-stone/60 pt-4">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-muted">Resolved in this cycle</span>
              <span className="font-display font-bold text-forest tabular">{metrics.resolvedGaps} gaps</span>
            </div>
            <Link to="/gaps" className="mt-3 flex items-center justify-between rounded-[12px] bg-olive-50/80 px-3.5 py-2.5 font-display text-[12px] font-bold text-olive-800 transition-colors hover:bg-olive-100/70">
              Review prioritized gaps <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </section>
      </div>

      {/* Trend + milestone timeline */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,0.85fr)]">
        <section className="card min-w-0 p-5 sm:p-6" aria-labelledby="cw-trend-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Three-month preparation cycle</p>
              <h2 id="cw-trend-title" className="section-title mt-1">Progress trend</h2>
              <p className="mt-1 text-[12px] text-muted">Readiness and illustrative marks across preserved snapshots.</p>
            </div>
            <LegendDots items={[{ label: 'Readiness', color: '#556B2F' }, { label: 'Illustrative marks', color: '#BA9655' }]} />
          </div>
          <div className="mt-5 h-[248px] w-full min-w-0" role="img" aria-label={`Progress trend. Today ${metrics.readiness}% and ${metrics.marks} marks.`}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={trend} margin={{ top: 8, right: 2, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#788B50" stopOpacity={0.34} />
                    <stop offset="100%" stopColor="#788B50" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#E6E1D3" strokeDasharray="3 5" vertical={false} />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tickMargin={10} />
                <YAxis yAxisId="left" domain={[0, 100]} tickFormatter={(v) => `${v}%`} axisLine={false} tickLine={false} width={42} />
                <YAxis yAxisId="right" orientation="right" domain={[0, metrics.maxMarks]} axisLine={false} tickLine={false} width={36} />
                <ReTooltip
                  content={
                    <ChartTooltip
                      formatter={(value, name) => (name === 'Readiness' ? `${value}%` : `${value} / ${metrics.maxMarks}`)}
                    />
                  }
                />
                <Area yAxisId="left" type="monotone" dataKey="readiness" name="Readiness" stroke="#556B2F" strokeWidth={2.5} fill="url(#trendFill)" dot={{ r: 4, fill: '#556B2F', stroke: '#FDFBF5', strokeWidth: 2 }} activeDot={{ r: 6, stroke: '#FDFBF5', strokeWidth: 2 }} animationDuration={700} />
                <Line yAxisId="right" type="monotone" dataKey="marks" name="Illustrative marks" stroke="#BA9655" strokeWidth={2} dot={{ r: 3.5, fill: '#BA9655', stroke: '#FDFBF5', strokeWidth: 1.5 }} activeDot={{ r: 5 }} animationDuration={700} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 rounded-[14px] bg-cream/70 p-3">
            {[
              ['Readiness change', baseline ? `${metrics.readiness - baseline.readiness} pts` : '—'],
              ['Marks change', baseline ? `${metrics.marks - baseline.marks}` : '—'],
              ['Evidence change', baseline ? `${metrics.totalDocs - baseline.evidenceCount} records` : '—'],
            ].map(([l, v]) => (
              <div key={l} className="text-center">
                <p className="font-display text-[16px] font-extrabold text-olive-800 tabular">{v}</p>
                <p className="mt-0.5 text-[10px] text-muted">{l}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Milestone timeline */}
        <section className="card flex flex-col p-5 sm:p-6" aria-labelledby="cw-milestones-title">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Preparation cycle</p>
              <h2 id="cw-milestones-title" className="section-title mt-1">Milestone path</h2>
              <p className="mt-1 text-[12px] text-muted">{state.selectedAcademicYear}</p>
            </div>
            <Link to="/progress/milestones" className="icon-btn -mr-1 -mt-1" aria-label="Open milestone comparisons">
              <ArrowUpRight size={17} />
            </Link>
          </div>

          <ol className="relative mt-5 flex-1 space-y-4 pl-1">
            {state.milestones.map((m, i) => {
              const complete = m.state === 'complete';
              const current = m.state === 'current';
              return (
                <li key={m.id} className="relative flex gap-3.5">
                  {i < state.milestones.length - 1 && (
                    <span className={cn('absolute left-[11px] top-6 h-[calc(100%-6px)] w-px', complete ? 'bg-olive-500/60' : 'bg-stone')} aria-hidden="true" />
                  )}
                  <span
                    className={cn(
                      'relative z-10 mt-0.5 flex h-[23px] w-[23px] shrink-0 items-center justify-center rounded-full ring-4 ring-ivory',
                      complete ? 'bg-olive-600 text-ivory' : current ? 'bg-gold text-olive-950' : 'border border-stone bg-linen text-muted',
                    )}
                  >
                    {complete ? <CheckCircle2 size={13} strokeWidth={2.4} aria-hidden="true" /> : current ? <span className="h-2 w-2 rounded-full bg-olive-950" aria-hidden="true" /> : <span className="h-1.5 w-1.5 rounded-full bg-muted/50" aria-hidden="true" />}
                  </span>
                  <div className="min-w-0 flex-1 pb-0.5">
                    <div className="flex flex-wrap items-center justify-between gap-x-2">
                      <p className={cn('font-display text-[12.5px] font-extrabold', current ? 'text-charcoal' : complete ? 'text-charcoal/80' : 'text-muted')}>{m.label.replace(' — ', ' · ')}</p>
                      <span className={cn('text-[10px] font-semibold tabular', current ? 'text-gold-dark' : 'text-muted')}>{fmtDate(m.date, { day: 'numeric', month: 'short' })}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-muted">{m.description}</p>
                    {current && metrics.daysRemaining !== null && (
                      <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-gold-light/45 px-2 py-0.5 text-[10px] font-bold text-[#6d5324]">
                        <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" /> In progress · {metrics.daysRemaining} days left
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      </div>

      {/* Department heatmap + evidence coverage */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,0.85fr)]">
        <section className="card min-w-0 p-5 sm:p-6" aria-labelledby="cw-heat-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="eyebrow">{isHod ? 'Department profile' : 'Department comparison'}</p>
              <h2 id="cw-heat-title" className="section-title mt-1">{isHod ? 'Criterion coverage in your department' : 'Department readiness heatmap'}</h2>
              <p className="mt-1 text-[12px] text-muted">
                {isHod ? 'Verified evidence coverage (%) for program-level criteria. Institution-level criteria are shown separately.' : 'Verified evidence coverage (%) by department and program-level criterion. Click a cell for detail.'}
              </p>
            </div>
            <Link to="/departments" className="inline-flex items-center gap-1.5 rounded-xl border border-stone/70 bg-linen/40 px-3 py-2 font-display text-[11.5px] font-bold text-olive-800 transition-colors hover:border-olive-200 hover:bg-olive-50">
              <Building2 size={14} aria-hidden="true" /> Departments
            </Link>
          </div>

          {isHod ? (
            <ul className="mt-5 space-y-2.5">
              {programCriteria.map((c) => {
                const v = state.matrix[user.departmentId ?? '']?.[c.id as keyof (typeof state.matrix)[string]] ?? 0;
                return (
                  <li key={c.id}>
                    <button type="button" onClick={() => navigate(`/departments?dept=${user.departmentId}&crit=${c.id}`)} className="grid w-full grid-cols-[38px_minmax(0,1fr)_44px] items-center gap-3 rounded-[11px] px-1 py-1.5 text-left transition-colors hover:bg-cream/70">
                      <span className="flex h-8 w-9 items-center justify-center rounded-[10px] bg-linen font-display text-[11px] font-extrabold text-olive-800">{c.id}</span>
                      <span className="min-w-0">
                        <span className="flex items-center justify-between gap-2 text-[11.5px]">
                          <span className="truncate font-semibold text-charcoal">{c.shortName}</span>
                          <span className="text-[10.5px] text-muted">{heatLabel(v)}</span>
                        </span>
                        <span className="mt-1.5 block h-[9px] overflow-hidden rounded-full bg-linen/80">
                          <span className={cn('block h-full rounded-full transition-[width] duration-700', v >= 75 ? 'bg-olive-600' : v >= 65 ? 'bg-[#8A9D63]' : v >= 55 ? 'bg-gold' : 'bg-terracotta')} style={{ width: `${v}%` }} />
                        </span>
                      </span>
                      <span className="text-right font-display text-[13px] font-extrabold text-charcoal tabular">{v}%</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="mt-5 overflow-x-auto pb-1">
              <table className="w-full min-w-[600px] border-separate border-spacing-1.5">
                <caption className="sr-only">Department readiness heatmap: verified evidence coverage by department and criterion.</caption>
                <thead>
                  <tr>
                    <th scope="col" className="w-[150px] px-1 pb-1 text-left font-display text-[10px] font-bold uppercase tracking-[0.1em] text-muted">Department</th>
                    {programCriteria.map((c) => (
                      <th key={c.id} scope="col" className="px-1 pb-1 text-center">
                        <Tooltip text={`${c.name} · ${c.maxMarks} marks`}>
                          <span className="cursor-help font-display text-[11px] font-extrabold text-charcoal/80">{c.id}</span>
                        </Tooltip>
                      </th>
                    ))}
                    <th scope="col" className="px-1 pb-1 text-right font-display text-[10px] font-bold uppercase tracking-[0.1em] text-muted">Overall</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleDepts.map((d) => (
                    <tr key={d.id}>
                      <th scope="row" className="px-1 py-1 text-left">
                        <Link to={`/departments?dept=${d.id}`} className="group block">
                          <span className="block truncate text-[12px] font-bold text-charcoal group-hover:text-olive-700">{d.shortName}</span>
                          <span className="block truncate text-[10px] font-normal text-muted">{d.id}</span>
                        </Link>
                      </th>
                      {programCriteria.map((c) => {
                        const v = state.matrix[d.id]?.[c.id as keyof (typeof state.matrix)[string]] ?? 0;
                        return (
                          <td key={c.id} className="p-0">
                            <button
                              type="button"
                              onClick={() => navigate(`/departments?dept=${d.id}&crit=${c.id}`)}
                              title={`${d.name} · ${c.id} ${c.shortName}: ${v}% (${heatLabel(v)})`}
                              aria-label={`${d.name}, ${c.id} ${c.shortName}: ${v} percent, ${heatLabel(v)}. Open department detail.`}
                              className={cn('flex h-9 w-full items-center justify-center rounded-[9px] font-display text-[12px] font-extrabold tabular transition-all duration-200 hover:scale-[1.04] hover:shadow-sm', heatClass(v))}
                            >
                              {v}
                            </button>
                          </td>
                        );
                      })}
                      <td className="px-1 text-right">
                        <span className="font-display text-[13px] font-extrabold text-charcoal tabular">{metrics.deptReadiness[d.id] ?? 0}%</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-4 flex flex-col gap-3 rounded-[14px] bg-cream/70 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-display text-[12px] font-extrabold text-charcoal">Shared institution-level criteria</p>
                  <p className="text-[10.5px] text-muted">Not duplicated by department to avoid double counting.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {institutionCriteria.map((c) => (
                    <span key={c.id} className="inline-flex items-center gap-2 rounded-[10px] border border-stone/70 bg-ivory px-2.5 py-1.5 text-[11px] font-semibold text-charcoal">
                      {c.id} · {c.shortName}
                      <span className="font-display font-extrabold text-olive-700 tabular">{metrics.criterionCoverage[c.id]}%</span>
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2" aria-label="Heatmap legend">
                <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Coverage</span>
                {[
                  { c: 'bg-[#52682F]', l: 'Strong 75%+' },
                  { c: 'bg-[#9DB07C]', l: 'Satisfactory 65–74%' },
                  { c: 'bg-[#EAD9B8]', l: 'Moderate gap 55–64%' },
                  { c: 'bg-[#B76B51]/35', l: 'Significant gap below 55%' },
                ].map((x) => (
                  <span key={x.l} className="inline-flex items-center gap-1.5 text-[10.5px] text-muted">
                    <span className={cn('h-2.5 w-2.5 rounded-[3px]', x.c)} aria-hidden="true" /> {x.l}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="card p-5 sm:p-6" aria-labelledby="cw-coverage-title">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Evidence coverage</p>
              <h2 id="cw-coverage-title" className="section-title mt-1">Coverage distribution</h2>
              <p className="mt-1 text-[12px] text-muted">Verified evidence coverage by criterion (%), weighted by reference marks.</p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-olive-50 text-olive-700"><Layers size={17} aria-hidden="true" /></span>
          </div>
          <ul className="mt-5 space-y-3">
            {state.criteria.map((c) => {
              const v = metrics.criterionCoverage[c.id];
              return (
                <li key={c.id} className="grid grid-cols-[30px_104px_minmax(0,1fr)_36px] items-center gap-2.5">
                  <span className="font-display text-[11px] font-extrabold text-olive-800">{c.id}</span>
                  <span className="truncate text-[11.5px] text-charcoal/80">{c.shortName}</span>
                  <span className="h-[7px] overflow-hidden rounded-full bg-linen">
                    <span className={cn('block h-full rounded-full', v >= 70 ? 'bg-olive-600' : v >= 60 ? 'bg-[#8A9D63]' : v >= 55 ? 'bg-gold' : 'bg-terracotta')} style={{ width: `${v}%` }} />
                  </span>
                  <span className="text-right font-display text-[12px] font-extrabold text-charcoal tabular">{v}%</span>
                </li>
              );
            })}
          </ul>
          <div className="mt-5 flex items-center justify-between rounded-[13px] border border-olive-100 bg-olive-50/70 px-3.5 py-3">
            <span className="flex items-center gap-2 text-[11.5px] font-semibold text-olive-900"><ShieldCheck size={15} aria-hidden="true" /> Weighted readiness</span>
            <span className="font-display text-[16px] font-extrabold text-olive-900 tabular">{metrics.readiness}%</span>
          </div>
          <p className="mt-2.5 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
            <FileCheck2 size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
            {metrics.verifiedDocs} of {metrics.totalDocs} current evidence records are verified. Coverage is illustrative and based on the demonstration checklist.
          </p>
        </section>
      </div>

      {/* small helper links */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-1 text-[11.5px] text-muted">
        <span className="inline-flex items-center gap-1.5"><BarChart3 size={13} aria-hidden="true" /> All figures update from one shared demonstration dataset.</span>
        <span className="inline-flex items-center gap-1.5"><CheckCircle2 size={13} className="text-forest" aria-hidden="true" /> Provisional framework indicator active</span>
      </div>
    </div>
  );
}
