import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  FileDown,
  FileText,
  Info,
  ListChecks,
  Loader2,
  Printer,
  RefreshCw,
  ShieldCheck,
} from '../components/icons';
import { BrandLockup } from '../components/Brand';
import {
  Badge,
  Btn,
  Callout,
  DocStatusBadge,
  Field,
  FileTypeIcon,
  PageHead,
  SelectInput,
  TextInput,
} from '../components/ui';
import { CRITERION_MAP } from '../data/seed';
import { API_BASE, api, errorMessage, getToken } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { generateReadinessPdf, type PdfSupplementary } from '../lib/pdf';
import {
  REPORT_SECTIONS,
  REPORT_TYPES,
  defaultReportConfig,
  reportTitle,
  sectionsForType,
  type ReportConfig,
  type ReportSectionKey,
  type ReportTypeId,
} from '../lib/report';
import { useStore } from '../lib/store';
import { cn, fmtDate, fmtDateTime, localDateIso, PRIORITY_ORDER, priorityLabel } from '../lib/utils';

const ACADEMIC_YEARS = ['2025-26', '2024-25', '2023-24'];

type AttFinding = { id: string; outcomeCode: string; category: string; severity: string; message: string; recommendation: string };
type AttDataset = {
  id: string; departmentId: string; programmeId: string; courseCode: string; courseName: string; semester: string;
  academicYear: string; methodName: string; internalWeight: number; endSemWeight: number; indirectWeight: number;
  target: number; sourceFileName: string; status: string; updatedAt: string;
  records: { id: string; code: string; kind: string; name: string; target: number | null; internalScore: number | null; endSemScore: number | null; indirectScore: number | null; reportedScore: number | null; calculatedScore: number | null }[];
  poOutcomes: { code: string; calculatedScore: number | null; reportedScore: number | null }[];
  psoOutcomes: { code: string; calculatedScore: number | null; reportedScore: number | null }[];
  findings: AttFinding[];
};
type AttOverview = { datasets: AttDataset[]; totals: { datasets: number; outcomes: number; findings: number; highSeverity: number; needsCorrection: number; consistent: number } };
type LiveScoring = {
  marks: number; maxMarks: number; readiness: number; mode: string; frameworkId: string; frameworkLabel: string; note?: string;
  projectedMax: number; criterionScores: Record<string, number>; criterionCoverage: Record<string, number>;
  eligibility?: { status: string; expectedOutcome: string; reason: string; missingInputs: string[]; outcomes: { id: string; label: string; status: string; satisfied: boolean; conditions: { id: string; label: string; passed: boolean; detail: string }[] }[]; source?: string; provisionalDisclaimer?: string };
};

function PreviewSection({ index, title, children }: { index: number; title: string; children: React.ReactNode }) {
  return (
    <section className="break-inside-avoid">
      <div className="flex items-center gap-2.5 border-b border-stone/65 pb-2.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-olive-600 font-display text-[10.5px] font-extrabold text-ivory">{index}</span>
        <h3 className="font-display text-[15px] font-extrabold tracking-[-0.02em] text-charcoal">{title}</h3>
      </div>
      <div className="mt-3.5">{children}</div>
    </section>
  );
}

function StatTile({ value, label, sub, dark = false, gold = false }: { value: string; label: string; sub?: string; dark?: boolean; gold?: boolean }) {
  return (
    <div className={cn('rounded-control border px-3 py-3', dark ? 'border-olive-700 bg-olive-700 text-ivory' : gold ? 'border-gold-light bg-gold-light/40 text-[#5f4720]' : 'border-stone/70 bg-cream/45 text-charcoal')}>
      <p className="font-display text-[21px] font-extrabold leading-none tracking-[-0.035em] tabular">{value}</p>
      <p className={cn('mt-1.5 text-[10px] font-semibold tracking-normal', dark ? 'text-ivory/65' : 'text-muted')}>{label}</p>
      {sub && <p className={cn('mt-0.5 text-[10px] leading-snug', dark ? 'text-ivory/55' : 'text-muted')}>{sub}</p>}
    </div>
  );
}

export default function Reports() {
  const { state, metrics: workspaceMetrics, currentUser, logReport, refresh, toast } = useStore();
  const { lang } = useI18n();
  const user = currentUser!;
  const [config, setConfig] = useState<ReportConfig>(() => ({
    ...defaultReportConfig(user.name),
    academicYear: state.selectedAcademicYear,
    frameworkId: state.activeFrameworkId || 'fw-2-4',
  }));
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<{ fileName: string; pages: number; at: string } | null>(null);
  const [packBusy, setPackBusy] = useState(false);
  const [packError, setPackError] = useState('');
  const [packOptions, setPackOptions] = useState({ includeEvidence: true, includeAudit: true, includeSar: true });
  const isLivePackScope = config.academicYear === state.selectedAcademicYear && config.frameworkId === state.activeFrameworkId;
  const [lastPack, setLastPack] = useState<{ fileName: string; files: number; at: string } | null>(null);
  const [attData, setAttData] = useState<AttOverview | null>(null);
  const [scoringResult, setScoringResult] = useState<{ scope: string; score: LiveScoring } | null>(null);
  const scoreQuery = config.programId !== 'all'
    ? `programmeId=${encodeURIComponent(config.programId)}`
    : `programmeId=all&departmentId=${encodeURIComponent(config.departmentId)}`;
  const scoreScope = `${config.frameworkId}:${config.academicYear}:${scoreQuery}`;
  const liveScoring = isLivePackScope && scoringResult?.scope === scoreScope ? scoringResult.score : null;
  const withScore = (score: LiveScoring | null) => score ? {
    ...workspaceMetrics, marks: score.marks, maxMarks: score.maxMarks, readiness: score.readiness,
    projectedMax: score.projectedMax, criterionScores: score.criterionScores, criterionCoverage: score.criterionCoverage,
  } : workspaceMetrics;
  const metrics = withScore(liveScoring);

  useEffect(() => {
    let alive = true;
    void api<AttOverview>('/api/attainment/overview').then((r) => { if (alive) setAttData(r); }).catch(() => { if (alive) setAttData(null); });
    return () => { alive = false; };
  }, [state.activeFrameworkId]);

  useEffect(() => {
    if (!isLivePackScope) return;
    let alive = true;
    void api<LiveScoring>(`/api/scoring/current?${scoreQuery}`).then((score) => {
      if (alive) setScoringResult({ scope: scoreScope, score });
    }).catch(() => { if (alive) setScoringResult(null); });
    return () => { alive = false; };
  }, [isLivePackScope, scoreQuery, scoreScope, state.gaps.length, state.docs.length]);

  const typeDef = REPORT_TYPES.find((t) => t.id === config.type) ?? REPORT_TYPES[0];
  const framework = state.frameworkVersions.find((f) => f.id === config.frameworkId) ?? state.frameworkVersions[0] ?? null;
  const selectedSections = REPORT_SECTIONS.filter((s) => config.sections.includes(s.key));

  const scopeDeptId = config.departmentId !== 'all' ? config.departmentId : config.programId !== 'all' ? state.programs.find((p) => p.id === config.programId)?.departmentId ?? 'all' : 'all';
  const scopeLabel = scopeDeptId === 'all' ? 'All departments · institution-wide readiness' : scopeDeptId === 'INST' ? 'Institution-wide criteria (C8–C9)' : `${state.departments.find((d) => d.id === scopeDeptId)?.name ?? scopeDeptId} (${scopeDeptId})`;
  const scopeDeptName = scopeDeptId === 'all' ? '' : scopeDeptId === 'INST' ? 'Institution-wide' : state.departments.find((d) => d.id === scopeDeptId)?.name ?? scopeDeptId;

  const openAll = useMemo(() => state.gaps.filter((g) => g.status !== 'resolved'), [state.gaps]);
  const scopeOpenGaps = useMemo(() => openAll.filter((g) => scopeDeptId === 'all' || g.departmentId === scopeDeptId), [openAll, scopeDeptId]);
  const scopeGapsSorted = useMemo(() => [...scopeOpenGaps].sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.marksPotential - a.marksPotential), [scopeOpenGaps]);
  const scopeDocs = useMemo(
    () => state.docs.filter((d) => d.academicYear === config.academicYear && d.status !== 'archived' && d.status !== 'rejected' && (scopeDeptId === 'all' || d.departmentId === scopeDeptId || (scopeDeptId !== 'INST' && d.departmentId === 'INST'))),
    [state.docs, scopeDeptId, config.academicYear],
  );
  const scopeVerified = useMemo(() => scopeDocs.filter((d) => d.status === 'verified'), [scopeDocs]);
  const pendingInScope = useMemo(() => scopeDocs.filter((d) => d.status === 'review'), [scopeDocs]);

  const accountingAtt = attData?.datasets ?? [];
  const attFindings = accountingAtt.reduce((n, d) => n + d.findings.length, 0);
  const supplementary: PdfSupplementary = { attainment: attData, scoring: liveScoring };

  function update<K extends keyof ReportConfig>(key: K, value: ReportConfig[K]) {
    setConfig((prev) => ({ ...prev, [key]: value }));
    setError(null);
  }

  function handleType(type: ReportTypeId) {
    setConfig((prev) => ({ ...prev, type, sections: sectionsForType(type) }));
    setError(null);
  }

  function handleDept(value: string) {
    setConfig((prev) => ({ ...prev, departmentId: value, programId: 'all' }));
    setError(null);
  }

  function handleProgram(value: string) {
    const prog = state.programs.find((p) => p.id === value);
    setConfig((prev) => ({ ...prev, programId: value, departmentId: prog ? prog.departmentId : prev.departmentId === 'INST' ? 'all' : prev.departmentId }));
    setError(null);
  }

  function toggleSection(key: ReportSectionKey) {
    setConfig((prev) => {
      const has = prev.sections.includes(key);
      const nextSet = new Set(prev.sections);
      if (has) nextSet.delete(key);
      else nextSet.add(key);
      return { ...prev, sections: REPORT_SECTIONS.map((s) => s.key).filter((k) => nextSet.has(k)) };
    });
    setError(null);
  }

  function selectAllSections() {
    setConfig((prev) => ({ ...prev, sections: REPORT_SECTIONS.map((s) => s.key) }));
    setError(null);
  }

  function resetSections() {
    setConfig((prev) => ({ ...prev, sections: sectionsForType(prev.type) }));
    setError(null);
  }

  const programsInScope = config.departmentId === 'all' || config.departmentId === 'INST' ? state.programs : state.programs.filter((p) => p.departmentId === config.departmentId);

  const scopeDepts = scopeDeptId === 'all' ? state.departments : scopeDeptId === 'INST' ? [] : state.departments.filter((d) => d.id === scopeDeptId);
  const auditEvents = state.audit.filter((a) => scopeDeptId === 'all' || a.departmentId === scopeDeptId || a.departmentId === undefined).slice(0, 12);
  const recentSnapshots = state.snapshots.filter((snapshot) => (
    (!snapshot.frameworkId || snapshot.frameworkId === config.frameworkId)
    && (!snapshot.cycleLabel || snapshot.cycleLabel === config.academicYear)
    && (snapshot.departmentId || 'all') === scopeDeptId
  ));

  async function downloadAuditPack() {
    if (packBusy || !isLivePackScope) return;
    setPackBusy(true);
    setPackError('');
    try {
      const token = getToken();
      const res = await fetch(`${API_BASE}/api/reports/audit-pack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          programmeId: config.programId !== 'all' ? config.programId : undefined,
          departmentId: config.departmentId !== 'all' ? config.departmentId : undefined,
          cycleLabel: config.academicYear,
          frameworkId: config.frameworkId,
          lang,
          ...packOptions,
        }),
      });
      if (!res.ok) {
        let msg = `Audit pack failed (HTTP ${res.status}).`;
        try { const j = await res.json(); if (j?.detail) msg = String(j.detail); } catch { /* ignore */ }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const m = /filename="([^"]+)"/.exec(cd);
      const fileName = m?.[1] || 'evident_audit_pack.zip';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const files = Number(res.headers.get('X-Evident-Pack-Files') || 0);
      setLastPack({ fileName, files, at: new Date().toISOString() });
      toast('Internal audit pack downloaded with manifest checksums.');
      void refresh();
    } catch (err) {
      setPackError(errorMessage(err));
      toast(errorMessage(err), 'error');
    } finally { setPackBusy(false); }
  }

  function handleGenerate() {
    if (config.sections.length === 0) {
      setError('Select at least one section before generating the report.');
      return;
    }
    setGenerating(true);
    setError(null);
    window.setTimeout(async () => {
      try {
        const score = isLivePackScope ? await api<LiveScoring>(`/api/scoring/current?${scoreQuery}`) : null;
        const result = generateReadinessPdf(state, withScore(score), config, user, { ...supplementary, scoring: score });
        const scopeText = scopeDeptId === 'all' ? 'All departments' : scopeLabel;
        logReport(reportTitle(config.type), `${config.sections.length} sections · scope: ${scopeText} · reporting date ${config.reportingDate} · ${result.pages} pages. Generated in browser from current workspace and server records; internal readiness assessment only.`);
        setLastExport({ ...result, at: new Date().toISOString() });
        toast(`${result.fileName} downloaded · ${result.pages} pages.`);
      } catch (err) {
        setError(err instanceof Error ? `Report generation failed: ${err.message}. Try again or reduce the selected sections.` : 'Report generation failed. Try again or reduce the selected sections.');
      } finally {
        setGenerating(false);
      }
    }, 450);
  }

  /* -------------------------------------------------------------- */
  /* Preview section renderers                                       */
  /* -------------------------------------------------------------- */

  function renderSummary() {
    const strongest = [...state.departments].sort((a, b) => (metrics.deptReadiness[b.id] ?? 0) - (metrics.deptReadiness[a.id] ?? 0))[0];
    const weakest = [...state.departments].sort((a, b) => (metrics.deptReadiness[a.id] ?? 0) - (metrics.deptReadiness[b.id] ?? 0))[0];
    return (
      <div className="space-y-3 text-[12.5px] leading-[1.75] text-charcoal/85">
        {scopeDeptId === 'all' ? (
          <>
            <p>
              {state.settings.institutionName?.trim() || 'The institution'} is at <strong className="font-semibold text-charcoal">{metrics.readiness}% evidence readiness</strong> for the three-month preparation cycle ending {fmtDate(state.settings.deadline)}. The illustrative estimate is <strong className="font-semibold text-charcoal">{metrics.marks} out of {metrics.maxMarks} marks</strong> across nine reference criteria. Evidence readiness measures verified coverage and is kept separate from the marks estimate.
            </p>
            <p>
              Strongest department: <strong className="font-semibold text-charcoal">{strongest?.name}</strong> at {metrics.deptReadiness[strongest?.id ?? ''] ?? 0}%. Departments needing most attention: <strong className="font-semibold text-charcoal">{weakest?.name}</strong> at {metrics.deptReadiness[weakest?.id ?? ''] ?? 0}%. {metrics.openGaps} gaps remain open, including {metrics.urgentGaps} critical or high-priority gaps, and {metrics.pendingReviews} evidence records still await human review.
            </p>
          </>
        ) : scopeDeptId === 'INST' ? (
          <>
            <p>
              This report focuses on institution-wide criteria C8 and C9 for {state.settings.institutionName?.trim() || 'the institution'}. Institution-level verified coverage is {metrics.criterionCoverage.C8}% for Student Support Systems and {metrics.criterionCoverage.C9}% for Governance, Institutional Support and Financial Resources. These criteria are shared across programs and counted once in overall readiness.
            </p>
            <p>
              The institution is at {metrics.readiness}% overall evidence readiness with an illustrative estimate of {metrics.marks} out of {metrics.maxMarks} marks. {metrics.openGaps} gaps are open, of which {metrics.urgentGaps} are critical or high priority, and {metrics.pendingReviews} evidence records await human classification review.
            </p>
          </>
        ) : (
          <>
            <p>
              This report focuses on <strong className="font-semibold text-charcoal">{scopeDeptName}</strong> at {state.settings.institutionName?.trim() || 'the institution'}. The department is at <strong className="font-semibold text-charcoal">{metrics.deptReadiness[scopeDeptId] ?? 0}% evidence readiness</strong> across program-level criteria C1 to C7, with an illustrative program-level estimate of {metrics.deptScores[scopeDeptId] ?? 0} out of {metrics.programMaxMarks} marks.
            </p>
            <p>
              {scopeOpenGaps.length} gaps are open for this department, of which {scopeOpenGaps.filter((g) => g.priority === 'critical' || g.priority === 'high').length} are critical or high priority. {pendingInScope.length} evidence records from this scope await human review. Institution-wide criteria C8 and C9 are shared and are not attributed to the department in this estimate.
            </p>
          </>
        )}
        {liveScoring && (
          <div className="rounded-control border border-stone/65 bg-cream/40 px-3.5 py-3">
            <p className="text-[10px] font-bold tracking-normal text-muted">Server scoring &amp; eligibility position</p>
            <p className="mt-1"><strong className="font-semibold text-charcoal">{liveScoring.marks}/{liveScoring.maxMarks} estimated marks</strong> · {liveScoring.readiness}% evidence readiness · framework {liveScoring.frameworkId} ({liveScoring.frameworkLabel}).</p>
            {liveScoring.eligibility ? (
              <p className="mt-1"><strong className="font-semibold text-charcoal">Expected simulated outcome:</strong> {liveScoring.eligibility.expectedOutcome}. {liveScoring.eligibility.reason}</p>
            ) : (
              <p className="mt-1">Eligibility was not available from the server. Simulated outcome: eligibility not confirmed.</p>
            )}
            <p className="mt-1 text-[10.5px] text-muted">Official decision: not issued. Simulation only — total marks alone never establish accreditation eligibility.</p>
          </div>
        )}
        <p className="text-[11.5px] leading-relaxed text-muted">
          This is an internal readiness assessment generated from current workspace and server records. It supports preparation and prioritisation; it is not an official NBA evaluation, score or eligibility decision.
        </p>
      </div>
    );
  }

  function renderIndicators() {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <StatTile value={`${metrics.readiness}%`} label="Evidence readiness" sub="Weighted verified coverage" />
          <StatTile value={`${metrics.marks}`} label="Illustrative marks" sub={`out of ${metrics.maxMarks} · estimate only`} gold />
          <StatTile value={`${metrics.totalDocs}`} label="Evidence records" sub={`${metrics.verifiedDocs} verified`} />
          <StatTile value={`${metrics.pendingReviews}`} label="Pending reviews" sub="Awaiting human decision" />
          <StatTile value={`${metrics.openGaps}`} label="Open gaps" sub={`${metrics.urgentGaps} critical or high`} />
          <StatTile value={`${metrics.resolvedGaps}`} label="Resolved gaps" sub="Closed with verified evidence" />
          <StatTile value={metrics.daysRemaining?.toString() ?? '—'} label="Days to deadline" sub={state.settings.deadline ? fmtDate(state.settings.deadline) : 'No deadline set'} dark />
          <StatTile value={`+${Math.max(0, metrics.projectedMax - metrics.marks)}`} label="Marks in reach" sub="If open gaps are resolved (estimate)" gold />
        </div>
        <p className="text-[11px] leading-relaxed text-muted">Scope: {scopeLabel}. Scope-specific records: {scopeDocs.length} current evidence records and {scopeOpenGaps.length} open gaps.</p>
      </div>
    );
  }

  function renderCriteria() {
    const scoped = scopeDeptId === 'all' ? openAll : scopeOpenGaps;
    const rows = state.criteria.map((c) => {
      const gaps = scoped.filter((g) => g.criterionId === c.id);
      return { c, gaps: gaps.length, inReach: gaps.reduce((a, g) => a + g.marksPotential, 0) };
    });
    const totalReach = scopeOpenGaps.reduce((a, g) => a + g.marksPotential, 0);
    return (
      <div className="space-y-3">
        <p className="text-[11.5px] leading-relaxed text-muted">Criterion-wise illustrative estimates against reference maximum marks. Coverage is weighted verified-evidence percentage. “In reach” is the illustrative marks potential of open gaps in scope.</p>
        <div className="overflow-x-auto rounded-control border border-stone/65">
          <table className="w-full min-w-[520px] text-left text-[11px]">
            <thead>
              <tr className="border-b border-stone/65 bg-linen/80 text-[9px] font-bold tracking-normal text-olive-800">
                <th scope="col" className="px-3 py-2.5">Criterion</th>
                <th scope="col" className="px-2 py-2.5 text-right">Max</th>
                <th scope="col" className="px-2 py-2.5 text-right">Estimate</th>
                <th scope="col" className="px-2 py-2.5 text-right">Coverage</th>
                <th scope="col" className="px-2 py-2.5 text-right">Gaps</th>
                <th scope="col" className="px-3 py-2.5 text-right">In reach</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ c, gaps, inReach }) => (
                <tr key={c.id} className="border-b border-stone/45 last:border-b-0">
                  <td className="px-3 py-2.5 align-top"><span className="font-display font-extrabold text-olive-800">{c.id}</span> <span className="text-charcoal/80">{c.shortName}</span></td>
                  <td className="px-2 py-2.5 text-right tabular text-muted">{c.maxMarks}</td>
                  <td className="px-2 py-2.5 text-right font-display font-bold tabular text-charcoal">{metrics.criterionScores[c.id]}</td>
                  <td className="px-2 py-2.5 text-right tabular text-charcoal">{metrics.criterionCoverage[c.id]}%</td>
                  <td className="px-2 py-2.5 text-right tabular text-charcoal">{gaps}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular text-olive-700">+{inReach}</td>
                </tr>
              ))}
              <tr className="border-t border-stone/70 bg-cream/50 font-semibold">
                <td className="px-3 py-2.5 text-charcoal">Total</td>
                <td className="px-2 py-2.5 text-right tabular">{metrics.maxMarks}</td>
                <td className="px-2 py-2.5 text-right font-display font-extrabold tabular">{metrics.marks}</td>
                <td className="px-2 py-2.5 text-right tabular">{metrics.readiness}%</td>
                <td className="px-2 py-2.5 text-right tabular">{scopeOpenGaps.length}</td>
                <td className="px-3 py-2.5 text-right tabular text-olive-700">+{totalReach}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-[10.5px] leading-relaxed text-muted">C1–C7 are program-level criteria; C8 and C9 are institution-level criteria under the provisional reference framework. Marks estimates are illustrative and must not be read as official NBA scores.</p>
      </div>
    );
  }

  function renderDepartments() {
    if (scopeDepts.length === 0) {
      return <p className="text-[12px] leading-relaxed text-muted">No department-level rows apply to scope “{scopeLabel}”. Institution-level criteria C8 and C9 are shared across programs.</p>;
    }
    return (
      <div className="space-y-3">
        <div className="overflow-x-auto rounded-control border border-stone/65">
          <table className="w-full min-w-[560px] text-left text-[11px]">
            <thead>
              <tr className="border-b border-stone/65 bg-linen/80 text-[9px] font-bold tracking-normal text-olive-800">
                <th scope="col" className="px-3 py-2.5">Department</th>
                {(['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'] as const).map((id) => <th key={id} scope="col" className="px-2 py-2.5 text-right">{id}</th>)}
                <th scope="col" className="px-3 py-2.5 text-right">Overall</th>
              </tr>
            </thead>
            <tbody>
              {scopeDepts.map((d) => (
                <tr key={d.id} className="border-b border-stone/45 last:border-b-0">
                  <td className="px-3 py-2.5 font-semibold text-charcoal">{d.name}</td>
                  {(['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'] as const).map((id) => <td key={id} className="px-2 py-2.5 text-right tabular text-charcoal/85">{state.matrix[d.id]?.[id] ?? 0}%</td>)}
                  <td className="px-3 py-2.5 text-right font-display font-extrabold tabular text-charcoal">{metrics.deptReadiness[d.id] ?? 0}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[10.5px] leading-relaxed text-muted">
          Shared institution-level criteria: C8 Student Support Systems {metrics.criterionCoverage.C8}%; C9 Governance, Institutional Support and Financial Resources {metrics.criterionCoverage.C9}%. These are not duplicated by department. Illustrative program-level marks: {scopeDepts.map((d) => `${d.id} ${metrics.deptScores[d.id] ?? 0}/${metrics.programMaxMarks}`).join(' · ')}.
        </p>
      </div>
    );
  }

  function renderGaps() {
    return (
      <div className="space-y-3">
        <p className="text-[11.5px] leading-relaxed text-muted">
          {scopeOpenGaps.length} open gaps in scope ({scopeOpenGaps.filter((g) => g.priority === 'critical').length} critical, {scopeOpenGaps.filter((g) => g.priority === 'high').length} high, {scopeOpenGaps.filter((g) => g.priority === 'medium').length} medium, {scopeOpenGaps.filter((g) => g.priority === 'low').length} low). Up to six highest-priority gaps are shown in this preview; the PDF lists up to eight.
        </p>
        {scopeGapsSorted.length === 0 ? (
          <p className="rounded-control border border-dashed border-stone bg-cream/40 px-4 py-5 text-center text-[12px] text-muted">No open gaps are recorded for the selected scope.</p>
        ) : (
          <ul className="space-y-2">
            {scopeGapsSorted.slice(0, 6).map((g) => {
              const bar = g.priority === 'critical' ? 'bg-burgundy' : g.priority === 'high' ? 'bg-terracotta' : g.priority === 'medium' ? 'bg-gold' : 'bg-olive-300';
              return (
                <li key={g.id} className="relative overflow-hidden rounded-control border border-stone/65 bg-cream/35 py-3 pl-4 pr-3.5">
                  <span className={cn('absolute inset-y-0 left-0 w-[3px]', bar)} aria-hidden="true" />
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="chip chip-neutral bg-ivory font-display">{g.id}</span>
                        <span className="chip chip-olive bg-ivory">{g.criterionId}</span>
                        <span className="chip chip-neutral bg-ivory">{g.departmentId === 'INST' ? 'Institution' : g.departmentId}</span>
                        <Badge tone={g.priority === 'critical' ? 'danger' : g.priority === 'high' ? 'terra' : g.priority === 'medium' ? 'gold' : 'neutral'}>{priorityLabel(g.priority)}</Badge>
                      </div>
                      <p className="mt-1.5 text-[12.5px] font-semibold leading-snug text-charcoal">{g.title}</p>
                      <p className="mt-1 text-[11px] text-muted">Owner: {g.assignedTo ?? g.owner} · Due {fmtDate(g.dueDate)} · {g.category.replace('_', ' ')}</p>
                    </div>
                    <div className="shrink-0 text-right"><p className="font-display text-[15px] font-extrabold leading-none text-olive-700 tabular">+{g.marksPotential}</p><p className="mt-1 text-[9.5px] uppercase tracking-[0.08em] text-muted">marks in reach</p></div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-[10.5px] leading-relaxed text-muted">Marks potential is an illustrative estimate of how the criterion estimate could move if the gap were fully resolved and the criterion remained below its maximum.</p>
      </div>
    );
  }

  function renderRecommendations() {
    if (scopeGapsSorted.length === 0) {
      return <p className="text-[12px] leading-relaxed text-muted">No corrective recommendations are open in the selected scope. Maintain the verified evidence base and refresh it at the next checkpoint.</p>;
    }
    return (
      <div className="space-y-2.5">
        <p className="text-[11.5px] leading-relaxed text-muted">Top priority corrective actions. Each action is linked to an open gap; assigning an action does not resolve the gap.</p>
        {scopeGapsSorted.slice(0, 4).map((g) => {
          const bar = g.priority === 'critical' ? 'bg-burgundy' : g.priority === 'high' ? 'bg-terracotta' : g.priority === 'medium' ? 'bg-gold' : 'bg-olive-300';
          return (
            <div key={g.id} className="relative overflow-hidden rounded-control border border-stone/65 bg-ivory py-3 pl-4 pr-3.5">
              <span className={cn('absolute inset-y-0 left-0 w-[3px]', bar)} aria-hidden="true" />
              <p className="font-display text-[12.5px] font-bold leading-snug text-charcoal">{g.id} · {g.title}</p>
              <p className="mt-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted">{priorityLabel(g.priority)} · {g.criterionId} · {g.departmentId === 'INST' ? 'Institution-wide' : state.departments.find((d) => d.id === g.departmentId)?.name ?? g.departmentId} · Owner: {g.assignedTo ?? g.owner} · Due {fmtDate(g.dueDate)} · +{g.marksPotential} marks potential</p>
              <p className="mt-2 text-[12px] leading-relaxed text-charcoal/85">{g.recommendedAction}</p>
            </div>
          );
        })}
        {scopeGapsSorted.length > 4 && <p className="text-[10.5px] text-muted">Plus {scopeGapsSorted.length - 4} further open gap recommendations in the workspace.</p>}
      </div>
    );
  }

  function renderEvidence() {
    const verifiedSorted = [...scopeVerified].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)).slice(0, 7);
    return (
      <div className="space-y-3">
        <p className="text-[11.5px] leading-relaxed text-muted">{scopeVerified.length} verified evidence records and {pendingInScope.length} records awaiting review are in scope. Up to seven verified records are shown below, newest first; the PDF lists up to nine.</p>
        {verifiedSorted.length === 0 ? (
          <p className="rounded-control border border-dashed border-stone bg-cream/40 px-4 py-5 text-center text-[12px] text-muted">No verified evidence records are available for this scope.</p>
        ) : (
          <ul className="divide-y divide-stone/55 overflow-hidden rounded-control border border-stone/65">
            {verifiedSorted.map((d) => (
              <li key={d.id} className="flex items-start gap-3 bg-ivory px-3.5 py-2.5">
                <FileTypeIcon type={d.fileType} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12px] font-semibold text-charcoal">{d.title}</p>
                  <p className="mt-0.5 truncate text-[10.5px] text-muted">{d.fileName}</p>
                  <p className="mt-0.5 text-[10px] text-muted">{d.criterionId} · {CRITERION_MAP[d.criterionId].shortName} · {d.departmentId === 'INST' ? 'Institution-wide' : d.departmentId} · v{d.version} · {d.evidenceDate}</p>
                </div>
                <div className="shrink-0 text-right">
                  <DocStatusBadge status={d.status} small />
                  <p className="mt-1 text-[10px] text-muted tabular">{d.confidence}% score</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {pendingInScope.length > 0 && (
          <Callout tone="gold" title="Awaiting human review">
            {pendingInScope.length} record{pendingInScope.length === 1 ? '' : 's'} not yet verified and not counted toward readiness: {pendingInScope.slice(0, 3).map((d) => d.fileName).join('; ')}{pendingInScope.length > 3 ? '; and others' : ''}.
          </Callout>
        )}
        <p className="text-[10.5px] leading-relaxed text-muted">Similarity values are deterministic demonstration scores, not calibrated probabilities. Review status is shown as recorded in the workspace at the reporting date.</p>
      </div>
    );
  }

  function renderAttainment() {
    const idToName = new Map(state.departments.map((d) => [d.id, d.name]));
    if (!attData) {
      return <p className="text-[11.5px] leading-relaxed text-muted">Attainment data could not be loaded from the server for this report. Open the Attainment validator and try again.</p>;
    }
    if (attData.datasets.length === 0) {
      return <p className="text-[11.5px] leading-relaxed text-muted">No attainment datasets are stored in the server for your scope. Import a CO–PO–PSO workbook in the Attainment validator to include findings in this report.</p>;
    }
    return (
      <div className="space-y-4">
        <p className="text-[11.5px] leading-relaxed text-charcoal/85">
          {attData.datasets.length} dataset{attData.datasets.length === 1 ? '' : 's'} calculated from stored attainment records · {attData.totals.outcomes} outcomes · {attFindings} validation finding{attFindings === 1 ? '' : 's'} ({attData.totals.highSeverity} high severity). Validated attainment records can feed the linked scoring rules where the framework defines them.
        </p>
        {attData.datasets.map((ds) => {
          const co = ds.records.filter((r) => r.kind === 'CO');
          const flagged = new Set(ds.findings.map((f) => f.outcomeCode));
          return (
            <div key={ds.id} className="space-y-2 rounded-control border border-stone/65 bg-cream/30 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-display text-[12px] font-extrabold text-charcoal">{ds.courseName || ds.courseCode || ds.id} · {idToName.get(ds.departmentId) ?? ds.departmentId}</p>
                  <p className="mt-0.5 text-[10.5px] text-muted">Semester {ds.semester || '—'} · AY {ds.academicYear} · {ds.sourceFileName || 'manual entry'} · method {ds.methodName} ({Math.round(ds.internalWeight * 100)}/{Math.round(ds.endSemWeight * 100)}{ds.indirectWeight ? `/${Math.round(ds.indirectWeight * 100)}` : ''}) · target {ds.target}%</p>
                </div>
                <Badge tone={ds.status === 'consistent' ? 'sage' : ds.status === 'needs_correction' ? 'gold' : 'neutral'}>{ds.status.replace(/_/g, ' ')}</Badge>
              </div>
              <div className="overflow-x-auto rounded-control border border-stone/60">
                <table className="w-full min-w-[420px] text-left text-[11px]">
                  <thead><tr className="border-b border-stone/60 bg-linen/80 text-[9px] font-bold tracking-normal text-olive-800"><th scope="col" className="px-3 py-2">Outcome</th><th scope="col" className="px-2 py-2 text-right">Internal</th><th scope="col" className="px-2 py-2 text-right">End sem</th><th scope="col" className="px-2 py-2 text-right">Reported</th><th scope="col" className="px-2 py-2 text-right">Calculated</th><th scope="col" className="px-3 py-2">Status</th></tr></thead>
                  <tbody>
                    {co.map((r) => {
                      const bad = flagged.has(r.code);
                      const diff = r.reportedScore !== null && r.calculatedScore !== null ? Math.round((r.reportedScore - r.calculatedScore) * 10) / 10 : null;
                      return (
                        <tr key={r.id} className={cn('border-b border-stone/45 last:border-b-0', bad && 'bg-gold-light/25')}>
                          <td className="px-3 py-2 font-display font-bold text-charcoal">{r.code}</td>
                          <td className="px-2 py-2 text-right tabular text-charcoal/75">{r.internalScore === null ? '—' : `${r.internalScore}%`}</td>
                          <td className="px-2 py-2 text-right tabular text-charcoal/75">{r.endSemScore === null ? '—' : `${r.endSemScore}%`}</td>
                          <td className="px-2 py-2 text-right tabular text-charcoal/80">{r.reportedScore === null ? '—' : `${r.reportedScore}%`}</td>
                          <td className="px-2 py-2 text-right font-semibold tabular text-charcoal">{r.calculatedScore === null ? '—' : `${r.calculatedScore}%`}</td>
                          <td className={cn('px-3 py-2 text-[10.5px]', bad ? 'font-semibold text-[#8a452f]' : 'text-muted')}>{bad ? 'Finding recorded' : 'Consistent'}{diff !== null && Math.abs(diff) >= 1 ? ` · reported ${diff > 0 ? '+' : ''}${diff} pts` : ''}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {ds.findings.length > 0 && (
                <ul className="space-y-1.5">
                  {ds.findings.map((f) => (
                    <li key={f.id} className="rounded-control border border-stone/60 bg-ivory px-2.5 py-2 text-[10.5px] leading-snug text-charcoal/85">
                      <span className="font-semibold text-[#8a452f]">{f.severity.toUpperCase()} · {f.outcomeCode || 'Dataset'} · {f.category.replace(/_/g, ' ')}:</span> {f.message} <span className="text-muted">Action: {f.recommendation}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  function renderProgress() {
    const rows = [
      ...recentSnapshots.map((s) => ({ name: s.label, date: s.date, readiness: s.readiness, marks: s.marks, evidence: s.evidenceCount, open: s.gapsOpen, resolved: s.gapsResolved })),
      { name: 'Live workspace', date: localDateIso(), readiness: metrics.readiness, marks: metrics.marks, evidence: metrics.totalDocs, open: metrics.openGaps, resolved: metrics.resolvedGaps },
    ];
    const first = recentSnapshots[0];
    return (
      <div className="space-y-3">
        <div className="overflow-x-auto rounded-control border border-stone/65">
          <table className="w-full min-w-[560px] text-left text-[11px]">
            <thead>
              <tr className="border-b border-stone/65 bg-linen/80 text-[9px] font-bold tracking-normal text-olive-800">
                <th scope="col" className="px-3 py-2.5">Checkpoint</th>
                <th scope="col" className="px-2 py-2.5">Date</th>
                <th scope="col" className="px-2 py-2.5 text-right">Readiness</th>
                <th scope="col" className="px-2 py-2.5 text-right">Marks</th>
                <th scope="col" className="px-2 py-2.5 text-right">Evidence</th>
                <th scope="col" className="px-2 py-2.5 text-right">Open</th>
                <th scope="col" className="px-3 py-2.5 text-right">Resolved</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.name} className={cn('border-b border-stone/45 last:border-b-0', i === rows.length - 1 && 'bg-gold-light/20')}>
                  <td className="px-3 py-2.5 font-semibold text-charcoal">{r.name}</td>
                  <td className="px-2 py-2.5 text-muted tabular">{fmtDate(r.date, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                  <td className="px-2 py-2.5 text-right font-display font-extrabold tabular">{r.readiness}%</td>
                  <td className="px-2 py-2.5 text-right tabular">{r.marks}</td>
                  <td className="px-2 py-2.5 text-right tabular">{r.evidence}</td>
                  <td className="px-2 py-2.5 text-right tabular text-[#8a452f]">{r.open}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular text-forest">{r.resolved}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] leading-relaxed text-muted">
          Movement from baseline to live workspace: readiness +{metrics.readiness - (first?.readiness ?? 0)} percentage points, illustrative marks +{metrics.marks - (first?.marks ?? 0)}, evidence records +{metrics.totalDocs - (first?.evidenceCount ?? metrics.totalDocs)}, open gaps {metrics.openGaps - (first?.gapsOpen ?? metrics.openGaps)}. Preserved snapshots are never overwritten by new uploads.
        </p>
      </div>
    );
  }

  function renderAudit() {
    return (
      <div className="space-y-3">
        <p className="text-[11.5px] leading-relaxed text-muted">Most recent {auditEvents.length} audit events in scope. The audit trail records human actions, deterministic system events and configuration changes. Historical audit records are not editable or deletable through ordinary user interfaces.</p>
        {auditEvents.length === 0 ? (
          <p className="rounded-control border border-dashed border-stone bg-cream/40 px-4 py-5 text-center text-[12px] text-muted">No audit events are recorded for this scope.</p>
        ) : (
          <div className="overflow-x-auto rounded-control border border-stone/65">
            <table className="w-full min-w-[580px] text-left text-[10.5px]">
              <thead>
                <tr className="border-b border-stone/65 bg-linen/80 text-[9px] font-bold tracking-normal text-olive-800">
                  <th scope="col" className="px-3 py-2.5">Timestamp</th>
                  <th scope="col" className="px-2 py-2.5">User</th>
                  <th scope="col" className="px-2 py-2.5">Action</th>
                  <th scope="col" className="px-2 py-2.5">Record</th>
                  <th scope="col" className="px-3 py-2.5">Department</th>
                </tr>
              </thead>
              <tbody>
                {auditEvents.map((a) => (
                  <tr key={a.id} className="border-b border-stone/45 align-top last:border-b-0">
                    <td className="whitespace-nowrap px-3 py-2 text-muted tabular">{fmtDateTime(a.at)}</td>
                    <td className="px-2 py-2 text-charcoal/85">{a.userName}</td>
                    <td className="px-2 py-2 font-semibold text-charcoal">{a.action}</td>
                    <td className="px-2 py-2 text-charcoal/80">{a.recordLabel}</td>
                    <td className="px-3 py-2 text-muted">{a.departmentId ? (a.departmentId === 'INST' ? 'Institution' : a.departmentId) : 'Institution'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  function renderLimitations() {
    const items = [
      ['Framework status', `Active framework version: ${liveScoring?.frameworkLabel ?? framework?.label ?? 'not configured'} (${liveScoring?.frameworkId ?? config.frameworkId}). The 2019 NBA Diploma Engineering framework uses the nine-criterion, 1000-mark structure with published subcriterion rules; the 2026 framework is preserved as a separate version. Neither is silently mixed with the other.`],
      ['Data basis', 'Institutional names, departments and seeded records are demonstration data. Uploaded evidence, classifications, gaps, attainment workbooks, tasks, snapshots and scores are stored in the server database. No real student data is required by the application.'],
      ['Estimated marks', 'The score out of 1000 is an internal provisional or rule-based estimate, not an official NBA score. Criterion scores are capped at configured maximum marks in scoring and scenario modelling.'],
      ['Readiness vs marks', 'Evidence readiness is weighted verified coverage and is kept separate from the marks estimate. Neither measure alone proves eligibility.'],
      ['Document processing', 'Text extraction, OCR (when Tesseract language data is installed), TF-IDF + Logistic Regression classification with human verification, quality checks and the evidence-linked assistant run on the server. No external LLM is required.'],
      ['Attainment validation', 'Attainment datasets are parsed from uploaded XLSX/CSV workbooks or edited manually, stored in the database, recalculated with the configured method and checked for inconsistencies. Demonstration method weights and data must be replaced with institution-approved rules before official use.'],
      ['Eligibility simulation', liveScoring?.eligibility ? `Expected simulated outcome: ${liveScoring.eligibility.expectedOutcome}. ${liveScoring.eligibility.reason}` : 'Eligibility rules are not configured for the active framework or inputs are missing; eligibility is not assumed.'],
      ['Audit and access', 'Documents, review decisions, metadata edits, tasks, scoring inputs, framework changes, report generation and snapshots are recorded in the server-side audit trail with user, action and time. Role and department permissions are enforced by the backend API.'],
    ];
    return (
      <div className="space-y-3">
        <Callout tone="gold" title={liveScoring?.eligibility?.status === 'evaluated' ? `Expected simulated outcome: ${liveScoring.eligibility.expectedOutcome}` : 'Eligibility not confirmed'}>
          {liveScoring?.eligibility?.status === 'evaluated'
            ? `${liveScoring.eligibility.reason} Official decision: not issued. This is an internal simulation, not an accreditation decision.`
            : liveScoring?.eligibility?.status === 'insufficient_information'
              ? `Insufficient information to estimate eligibility. Missing inputs: ${liveScoring.eligibility.missingInputs.join(', ')}. Missing inputs are never assumed satisfied.`
              : 'Total marks do not determine accreditation eligibility. Eligibility rules or required inputs are not available for the active framework, so eligibility is not evaluated.'}
        </Callout>
        <ul className="space-y-2">
          {items.map(([label, text]) => (
            <li key={label} className="flex items-start gap-2.5 text-[11.5px] leading-relaxed text-charcoal/85">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" />
              <span><strong className="font-semibold text-charcoal">{label}:</strong> {text}</span>
            </li>
          ))}
        </ul>
        <p className="text-[11.5px] font-semibold leading-relaxed text-charcoal">For any official submission, replace demonstration evidence, framework settings and calculation rules with approved institutional records and obtain human sign-off on the final Self-Assessment Report.</p>
      </div>
    );
  }

  function renderPreviewSection(key: ReportSectionKey) {
    switch (key) {
      case 'summary': return renderSummary();
      case 'indicators': return renderIndicators();
      case 'criteria': return renderCriteria();
      case 'departments': return renderDepartments();
      case 'gaps': return renderGaps();
      case 'recommendations': return renderRecommendations();
      case 'evidence': return renderEvidence();
      case 'attainment': return renderAttainment();
      case 'progress': return renderProgress();
      case 'audit': return renderAudit();
      case 'limitations': return renderLimitations();
      default: return null;
    }
  }

  const sectionLabelFor = (key: ReportSectionKey) => {
    if (key === 'limitations') return 'Scoring limitations & disclaimer';
    if (key === 'criteria') return 'Criterion-wise marks';
    if (key === 'departments') return 'Department readiness';
    if (key === 'gaps') return 'Outstanding gaps';
    if (key === 'recommendations') return 'Priority recommendations';
    if (key === 'evidence') return 'Evidence references';
    if (key === 'attainment') return 'Attainment validation';
    if (key === 'progress') return 'Progress snapshots';
    if (key === 'audit') return 'Audit activity extract';
    if (key === 'indicators') return 'Readiness indicators';
    return 'Executive summary';
  };

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Progress & reporting"
        title="Reports & exports"
        description="Configure an accreditation readiness report grounded in live server and workspace data, preview it, and export a multi-page PDF. Every report is an internal readiness assessment."
        actions={<Badge tone="gold" className="bg-ivory/80">Generated from current workspace data</Badge>}
      />

      <Callout tone="warning" title="Internal readiness document — not an official NBA submission">
        Reports use stored workspace and server records and an internal scoring engine. The expected simulated outcome is shown when eligibility rules and inputs are available; an official NBA decision is never issued. The downloadable PDF runs in your browser, and the localized print view uses the selected language.
      </Callout>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[340px_minmax(0,1fr)]">
        {/* Configuration */}
        <div className="space-y-4 xl:sticky xl:top-24 xl:max-h-[calc(100vh-7.5rem)] xl:overflow-y-auto xl:pr-1">
          <section className="card p-4 sm:p-5" aria-labelledby="rep-setup-title">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="eyebrow">Report setup</p>
                <h2 id="rep-setup-title" className="section-title mt-0.5">Build the document</h2>
              </div>
              <ListChecks size={18} className="text-olive-600" aria-hidden="true" />
            </div>

            <div className="mt-4 space-y-3.5">
              <Field label="Report type" htmlFor="rep-type">
                <SelectInput id="rep-type" value={config.type} onChange={(e) => handleType(e.target.value as ReportTypeId)}>
                  {REPORT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                </SelectInput>
                <p className="field-hint">{typeDef.description} Changing the report type resets the selected sections to its recommended set.</p>
              </Field>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                <Field label="Department scope" htmlFor="rep-dept">
                  <SelectInput id="rep-dept" value={config.departmentId} onChange={(e) => handleDept(e.target.value)}>
                    <option value="all">All departments</option>
                    {state.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    <option value="INST">Institution-level criteria (C8–C9)</option>
                  </SelectInput>
                </Field>
                <Field label="Program scope" htmlFor="rep-program">
                  <SelectInput id="rep-program" value={config.programId} onChange={(e) => handleProgram(e.target.value)} disabled={config.departmentId === 'INST'}>
                    <option value="all">All programs</option>
                    {programsInScope.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </SelectInput>
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Academic year" htmlFor="rep-year">
                  <SelectInput id="rep-year" value={config.academicYear} onChange={(e) => update('academicYear', e.target.value)}>
                    {Array.from(new Set([state.selectedAcademicYear, ...state.docs.map((d) => d.academicYear), ...ACADEMIC_YEARS])).filter(Boolean).map((y) => <option key={y} value={y}>{y.replace('-', '–')}</option>)}
                  </SelectInput>
                </Field>
                <Field label="Reporting date" htmlFor="rep-date">
                  <TextInput id="rep-date" type="date" value={config.reportingDate} onChange={(e) => update('reportingDate', e.target.value || localDateIso())} />
                </Field>
              </div>

              <Field label="Framework version" htmlFor="rep-framework" hint="Provisional reference framework. Criterion weights are not changed by this selection.">
                <SelectInput id="rep-framework" value={config.frameworkId} onChange={(e) => update('frameworkId', e.target.value)}>
                  {state.frameworkVersions.map((f) => <option key={f.id} value={f.id}>{f.label} · {f.status}</option>)}
                </SelectInput>
              </Field>

              <div className="flex items-center gap-2.5 rounded-control border border-stone/65 bg-cream/45 px-3 py-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-olive-600 font-display text-[11px] font-extrabold text-ivory">{user.initials}</span>
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-semibold text-charcoal">{user.name}</p>
                  <p className="truncate text-[10.5px] text-muted">Prepared by · {user.title}</p>
                </div>
              </div>
            </div>
          </section>

          <section className="card p-4 sm:p-5" aria-labelledby="rep-sections-title">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="eyebrow">Sections</p>
                <h2 id="rep-sections-title" className="section-title mt-0.5">{config.sections.length} of {REPORT_SECTIONS.length} selected</h2>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={resetSections} className="rounded-lg border border-stone/70 bg-ivory px-2 py-1 text-[10.5px] font-bold text-muted transition-colors hover:border-olive-200 hover:bg-olive-50">Default</button>
                <button type="button" onClick={selectAllSections} className={cn('rounded-lg border px-2 py-1 text-[10.5px] font-bold transition-colors', config.sections.length === REPORT_SECTIONS.length ? 'border-olive-500 bg-olive-600 text-ivory' : 'border-stone/70 bg-ivory text-muted hover:border-olive-200 hover:bg-olive-50')}>All</button>
              </div>
            </div>
            <ul className="mt-3 space-y-1">
              {REPORT_SECTIONS.map((s) => {
                const checked = config.sections.includes(s.key);
                return (
                  <li key={s.key}>
                    <label className={cn('flex cursor-pointer items-start gap-2.5 rounded-control border px-2.5 py-2 transition-colors', checked ? 'border-olive-200 bg-olive-50/60' : 'border-transparent hover:bg-cream/55')}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSection(s.key)}
                        className="mt-[2px] h-4 w-4 shrink-0 cursor-pointer rounded border-stone"
                        style={{ accentColor: '#556B2F' }}
                      />
                      <span className="min-w-0">
                        <span className={cn('block text-[12px] font-semibold leading-snug', checked ? 'text-charcoal' : 'text-muted')}>{s.label}</span>
                        {checked && <span className="mt-0.5 block text-[10.5px] leading-snug text-muted">{s.desc}</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="card p-4 sm:p-5">
            <div className="flex items-center gap-2 text-[11px] text-muted">
              <FileText size={14} className="text-olive-600" aria-hidden="true" />
              <span className="font-display font-bold tracking-normal text-olive-800">Export</span>
              <span className="ml-auto rounded-full bg-cream px-2 py-0.5 font-semibold text-charcoal tabular">A4 · PDF</span>
            </div>
            {error && (
              <div className="mt-3">
                <Callout tone="danger" title="Report generation failed"><span role="alert">{error}</span></Callout>
              </div>
            )}
            {config.sections.length === 0 && !error && (
              <div className="mt-3"><Callout tone="gold">Select at least one section to enable PDF generation.</Callout></div>
            )}
            <Btn variant="primary" size="lg" icon={generating ? Loader2 : FileDown} className="mt-3 w-full" onClick={handleGenerate} disabled={generating || config.sections.length === 0}>
              {generating ? 'Generating PDF…' : 'Generate & download PDF'}
            </Btn>
            <Btn
              variant="secondary"
              size="sm"
              icon={Printer}
              className="mt-2 w-full"
              onClick={() => window.print()}
              disabled={config.sections.length === 0}
            >
              Print localized PDF
            </Btn>
            <p className="mt-2.5 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
              <ShieldCheck size={12} className="mt-[1px] shrink-0 text-olive-600" aria-hidden="true" />
              The downloadable PDF is generated with jsPDF in your browser from current workspace and server data. The export is recorded in the audit trail. The print action uses the selected language and Devanagari-capable fonts and prints only the report preview.
            </p>
            <div className="mt-4 border-t border-stone/60 pt-3">
              <p className="font-display text-[11px] font-bold tracking-normal text-olive-800">Smart accreditation audit pack</p>
              <p className="mt-1 text-[10.5px] leading-snug text-muted">ZIP package with readiness data, evidence index, verified stored files in scope, attainment, gaps, snapshots and a SHA-256 manifest. Internal preparation export only.</p>
              <div className="mt-2 space-y-1.5">
                {([['includeEvidence', 'Include verified document files in scope'], ['includeAudit', 'Include audit history extract'], ['includeSar', 'Include SAR draft references']] as const).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 text-[11px] text-charcoal/85">
                    <input type="checkbox" checked={packOptions[key]} onChange={(e) => setPackOptions((p) => ({ ...p, [key]: e.target.checked }))} className="h-3.5 w-3.5 accent-[#556B2F]" />{label}
                  </label>
                ))}
              </div>
              {packError && <p role="alert" className="mt-1.5 text-[10.5px] text-wine">{packError}</p>}
              {!isLivePackScope && <p className="mt-1.5 text-[10.5px] text-muted">Select the current workspace cycle and active framework to generate an audit pack.</p>}
              <Btn variant="secondary" size="sm" icon={FileDown} className="mt-2 w-full" onClick={() => void downloadAuditPack()} disabled={packBusy || !isLivePackScope}>{packBusy ? 'Building audit pack…' : 'Generate audit pack (ZIP)'}</Btn>
              {lastPack && <p className="mt-1.5 text-[10px] leading-snug text-muted">Downloaded {lastPack.fileName} · {lastPack.files} manifest file(s) · {fmtDateTime(lastPack.at)}</p>}
            </div>
            {lastExport && (
              <div className="mt-3 rounded-control border border-forest/20 bg-sage/30 px-3.5 py-3">
                <p className="flex items-center gap-1.5 font-display text-[11.5px] font-bold text-forest"><CheckCircle2 size={13} aria-hidden="true" /> Last export downloaded</p>
                <p className="mt-1 break-all text-[10.5px] font-medium leading-snug text-charcoal/85">{lastExport.fileName}</p>
                <p className="mt-1 text-[10px] text-muted">{lastExport.pages} pages · {fmtDateTime(lastExport.at)}</p>
              </div>
            )}
          </section>
        </div>

        {/* Preview */}
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-stone/70 bg-ivory/85 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-olive-50 text-olive-700"><FileText size={16} aria-hidden="true" /></span>
              <div className="min-w-0">
                <p className="font-display text-[12.5px] font-extrabold text-charcoal">Live report preview</p>
                <p className="truncate text-[10.5px] text-muted">{typeDef.short} · {scopeLabel} · AY {config.academicYear.replace('-', '–')}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone="olive">A4 · multi-page PDF</Badge>
              <Badge tone="neutral">Internal · synthetic</Badge>
            </div>
          </div>

          <div className="rounded-panel border border-stone/70 bg-linen/80 p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] sm:p-5 lg:p-6">
            <article data-print-report className="mx-auto max-w-[860px] overflow-hidden rounded-panel bg-ivory ring-1 ring-charcoal/[0.06]" aria-label="Report preview">
              {/* Cover */}
              <header className="relative overflow-hidden bg-[linear-gradient(128deg,#2F3B20_0%,#3B4A27_38%,#556B2F_74%,#687E3F_100%)] px-5 pb-7 pt-6 text-ivory sm:px-9 sm:pb-9 sm:pt-8">
                <span className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full border border-ivory/10" aria-hidden="true" />
                <span className="pointer-events-none absolute -right-6 -top-10 h-44 w-44 rounded-full border border-ivory/10" aria-hidden="true" />
                <span className="pointer-events-none absolute -bottom-24 right-24 h-56 w-56 rounded-full border border-gold/15" aria-hidden="true" />
                <div className="relative flex flex-wrap items-center justify-between gap-2">
                  <BrandLockup theme="dark" size={34} />
                  <span className="rounded-full border border-gold/35 bg-olive-950/20 px-2.5 py-1 text-[9px] font-bold tracking-normal text-gold-light">Internal readiness assessment</span>
                </div>

                <p className="relative mt-7 text-[9.5px] font-bold tracking-normal text-gold-light sm:mt-9">Accreditation readiness report</p>
                <h2 className="relative mt-2 max-w-[600px] font-display text-[27px] font-extrabold leading-[1.06] tracking-[-0.04em] text-ivory sm:text-[37px]">{reportTitle(config.type)}</h2>
                <div className="relative mt-4 space-y-1 text-[11.5px] text-ivory/80 sm:text-[12.5px]">
                  <p><span className="font-semibold text-ivory">{state.settings.institutionName?.trim() || 'Institution'}</span> · Academic year {config.academicYear.replace('-', '–')}</p>
                  <p>Reporting date {fmtDate(config.reportingDate)} · {scopeLabel}</p>
                  <p className="text-[10.5px] text-ivory/60">Framework: {framework?.label ?? 'Not configured'} · Status: {framework?.status ?? 'not configured'}</p>
                </div>

                <div className="relative mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    [`${metrics.readiness}%`, 'Evidence readiness'],
                    [`${metrics.marks}/${metrics.maxMarks}`, 'Illustrative marks'],
                    [`${metrics.openGaps}`, 'Open gaps'],
                    [`${metrics.verifiedDocs}/${metrics.totalDocs}`, 'Verified evidence'],
                  ].map(([value, label]) => (
                    <div key={label} className="rounded-control border border-ivory/12 bg-ivory/[0.08] px-3 py-2.5 backdrop-blur-[2px]">
                      <p className="font-display text-[20px] font-extrabold leading-none tracking-[-0.035em] text-ivory tabular sm:text-[22px]">{value}</p>
                      <p className="mt-1.5 text-[9.5px] font-medium uppercase tracking-[0.08em] text-ivory/60">{label}</p>
                    </div>
                  ))}
                </div>
              </header>

              <div className="px-5 py-6 sm:px-9 sm:py-8">
                {selectedSections.length === 0 ? (
                  <div className="rounded-panel border border-dashed border-stone bg-cream/40 px-5 py-10 text-center">
                    <AlertTriangle size={22} className="mx-auto text-gold-dark" aria-hidden="true" />
                    <p className="mt-3 font-display text-[14px] font-extrabold text-charcoal">No sections selected</p>
                    <p className="mx-auto mt-1 max-w-sm text-[12px] leading-relaxed text-muted">Choose at least one section in the report setup panel to build the preview. The executive summary and disclaimer are recommended for every report.</p>
                  </div>
                ) : (
                  <div className="space-y-7">
                    {selectedSections.map((s, i) => (
                      <PreviewSection key={s.key} index={i + 1} title={sectionLabelFor(s.key)}>
                        {renderPreviewSection(s.key)}
                      </PreviewSection>
                    ))}
                  </div>
                )}

                <div className="mt-8 rounded-control border border-gold/30 bg-gold-light/30 px-4 py-3.5">
                  <p className="flex items-start gap-2 text-[11px] leading-relaxed text-[#6d5324]">
                    <Info size={13} className="mt-[2px] shrink-0" aria-hidden="true" />
                    <span><strong className="font-bold">Provisional assessment — not an official NBA submission.</strong> This document is an internal accreditation readiness assessment generated from stored workspace and server records. Simulated marks are estimates, an official decision is never issued, and this report must not be submitted as an official Self-Assessment Report or treated as an NBA decision.</span>
                  </p>
                </div>
              </div>

              <footer className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-stone/65 bg-cream/35 px-5 py-3.5 text-[10px] text-muted sm:px-9">
                <span>Evident — Accreditation Readiness Platform</span>
                <span className="flex items-center gap-1.5"><Clock size={11} aria-hidden="true" /> Preview reflects live data · {fmtDate(config.reportingDate)}</span>
              </footer>
            </article>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10.5px] text-muted">
            <span className="flex items-center gap-1.5"><RefreshCw size={12} aria-hidden="true" /> The preview updates as you change scope, sections and reporting date. Verified uploads and gap resolutions change it too.</span>
            <span className="flex items-center gap-1.5"><ArrowUpRight size={12} aria-hidden="true" /> PDF includes every selected section, with page numbers and a provisional disclaimer.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
