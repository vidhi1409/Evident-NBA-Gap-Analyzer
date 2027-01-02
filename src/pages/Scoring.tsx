import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, RefreshCw, Save, Scale, Sigma } from '../components/icons';
import { Badge, Btn, Callout, EmptyState, PageHead, ProgressBar } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useStore } from '../lib/store';

interface RuleResult {
  ruleId: string; type: string; title: string; scope: string; target: string; maxMarks: number;
  calculatedMarks: number; status: string; formula: string; method: string; explanation: string;
  missingInputs?: string[]; pendingVerification?: unknown[]; duplicatesExcluded?: number;
  evidenceRefs?: { id: string; fileName: string; status: string; academicYear: string; subCode: string }[];
  inputsRequired?: { key: string; label: string; unit?: string; required: boolean }[];
  inputsActual?: Record<string, { value: number | null; unit?: string; label?: string; source?: string }>;
  validationStatus?: string; qualitativeReview?: Record<string, unknown> | null;
}

interface BreakdownItem {
  criterionId: string; name: string; maxMarks: number; score: number; coverage: number;
  mode: string; applicableRuleMax?: number; duplicatesExcluded?: number; rules?: RuleResult[];
}

interface ScoringResult {
  mode: string; provisional: boolean; readiness: number; marks: number; maxMarks: number;
  evidenceCompleteness?: number; internalReadiness?: number; provisionalMarks?: number; validatedMarks?: number;
  officialDecision: null | string; frameworkId?: string; frameworkLabel?: string; cycleLabel?: string;
  readinessBand?: { label: string; basis: string; marksPercent: number; official: boolean; note: string };
  frameworkValidation?: { status: string; label: string; reason: string; official: boolean };
  breakdown: BreakdownItem[]; kind?: string; note?: string;
  eligibility?: {
    status: string; outcomeCode: string; expectedOutcome: string; label: string; reason: string;
    missingInputs: string[]; requiredInputs: { key: string; label: string; unit?: string }[];
    inputs: Record<string, number | null>; outcomes: { id: string; label: string; minScore: number | null; status: string; satisfied: boolean; conditions: { id: string; label: string; passed: boolean; detail: string }[] }[];
    source?: string; officialDecision: null | string; provisionalDisclaimer?: string;
  };
  expectedSimulatedOutcome?: { code: string; label: string; status: string; hypothetical: boolean; disclaimer?: string };
}

interface DeclaredInput { key: string; label: string; unit?: string; required: boolean; ruleId: string; criterionId: string; ruleType: string }
interface ProgrammeScore { programmeId: string; programmeName: string; marks: number; maxMarks: number; criterionScores: Record<string, number> }

interface ScoreReason {
  criterionId: string; name: string; maxMarks: number; estimatedMarks: number; validatedMarks: number | null;
  validatedNote: string | null; rule: string; explanation: string; missingRequirements: string[];
  inputs: { key: string; label: string; value: number | null; unit: string; source: string; ruleId: string }[];
  qualityLimitations: string[]; verificationLimitations: string; pendingVerificationCount: number;
  remainingPotential: number; remainingPotentialNote: string;
}
interface TraceDoc {
  documentId: string; fileName: string; title: string; academicYear: string; departmentId: string; version: number;
  status: string; reviewer: string; verifiedAt: string | null; extractedPassage: string | null;
  pageReferenceNote: string; versions: { version: number; fileName: string; replacedAt: string; replacedBy: string }[];
  route: string;
}
interface TraceRule {
  ruleId: string; title: string; type: string; target: string; maxMarks: number; scoreContribution: number;
  status: string; validationStatus: string; formula: string; explanation: string;
  requirements: { label: string; subCode: string; satisfied: boolean; documents: TraceDoc[] }[];
}
interface TraceResult {
  frameworkId: string; cycleLabel: string; scopeNote: string; chain: string[]; limitations: string[];
  criteria: { criterionId: string; name: string; maxMarks: number; estimatedMarks: number; rules: TraceRule[] }[];
}

const STATUS_TONE: Record<string, 'sage' | 'olive' | 'gold' | 'danger' | 'neutral'> = {
  calculated: 'sage', partial: 'gold', not_satisfied: 'danger', not_calculable: 'gold',
  pending_verification: 'gold', not_eligible: 'neutral', not_applicable: 'neutral',
};

export default function Scoring() {
  const { state, currentUser, toast } = useStore();
  const { t } = useI18n();
  const user = currentUser!;
  const canEdit = user.role === 'coordinator' || user.role === 'admin';
  const [programmeId, setProgrammeId] = useState(state.selectedProgramId || 'all');
  const visibleProgrammes = state.programs.filter((p) => canEdit || p.departmentId === user.departmentId);
  const selectedProgramme = visibleProgrammes.find((p) => p.id === programmeId);
  const scopeId = selectedProgramme?.id ?? (!canEdit ? visibleProgrammes[0]?.id : undefined) ?? 'all';
  const [programmeScores, setProgrammeScores] = useState<ProgrammeScore[]>([]);
  const loadSequence = useRef(0);
  const [scoring, setScoring] = useState<ScoringResult | null>(null);
  const [floatResult, setFloatResult] = useState<ScoringResult | null>(null);
  const [declared, setDeclared] = useState<DeclaredInput[]>([]);
  const [inputs, setInputs] = useState<{ key: string; value: number; unit: string; programmeId: string }[]>([]);
  const [inputForm, setInputForm] = useState({ key: '', value: '', unit: '', source: '' });
  const [qual, setQual] = useState({ criterionId: 'C3', subCode: '', score: '0', maxScore: '20', rationale: '' });
  const [whatIfIds, setWhatIfIds] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [explain, setExplain] = useState<Record<string, ScoreReason>>({});
  const [trace, setTrace] = useState<TraceResult | null>(null);
  const [traceId, setTraceId] = useState('');
  const [traceError, setTraceError] = useState('');

  const loadTrace = useCallback(async (criterionId: string) => {
    setTraceId(criterionId);
    setTraceError('');
    try {
      const q = scopeId !== 'all' ? `&programmeId=${encodeURIComponent(scopeId)}` : '';
      const res = await api<TraceResult>(`/api/scoring/traceability?criterionId=${encodeURIComponent(criterionId)}${q}`);
      setTrace(res);
    } catch (err) {
      setTrace(null);
      setTraceError(errorMessage(err));
    }
  }, [scopeId]);

  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setLoading(true);
    setError('');
    try {
      const q = `?programmeId=${encodeURIComponent(scopeId)}`;
      const res = await api<ScoringResult>(`/api/scoring/current${q}`);
      if (sequence !== loadSequence.current) return;
      setScoring(res);
      const [ex, programmeComparison] = await Promise.all([
        api<{ criteria: ScoreReason[] }>(`/api/scoring/explain${q}`).catch(() => ({ criteria: [] })),
        scopeId === 'all' ? api<{ items: ProgrammeScore[] }>('/api/scoring/programmes') : Promise.resolve({ items: [] }),
      ]);
      if (sequence !== loadSequence.current) return;
      setExplain(Object.fromEntries(ex.criteria.map((c) => [c.criterionId, c])));
      setProgrammeScores(programmeComparison.items);
      if (canEdit) {
        const inp = await api<{ items: { key: string; value: number; unit: string; programmeId: string }[]; declaredInputs: DeclaredInput[] }>(
          `/api/scoring/inputs?programmeId=${encodeURIComponent(scopeId === 'all' ? 'ALL' : scopeId)}`,
        ).catch(() => ({ items: [], declaredInputs: [] }));
        if (sequence !== loadSequence.current) return;
        setDeclared(inp.declaredInputs);
        setInputs(inp.items);
        if (inp.declaredInputs.length && !inputForm.key) {
          setInputForm((f) => ({ ...f, key: inp.declaredInputs[0].key, unit: inp.declaredInputs[0].unit ?? '' }));
        }
      }
    } catch (err) {
      if (sequence === loadSequence.current) setError(errorMessage(err));
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeId, canEdit]);

  useEffect(() => { void load(); }, [load]);

  async function saveInput() {
    if (!inputForm.key || inputForm.value === '') { toast('Choose an input and enter a numeric value.', 'error'); return; }
    setBusy('input');
    try {
      await api('/api/scoring/inputs', {
        method: 'PUT',
        body: {
          frameworkId: scoring?.frameworkId, cycleId: scoring?.cycleLabel, programmeId: scopeId === 'all' ? 'ALL' : scopeId,
          key: inputForm.key, value: Number(inputForm.value), unit: inputForm.unit, source: inputForm.source,
        },
      });
      toast('Scoring input recorded. Rules recalculated.');
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function saveQualitative() {
    setBusy('qual');
    try {
      await api('/api/scoring/qualitative', {
        method: 'POST',
        body: {
          frameworkId: scoring?.frameworkId, cycleId: scoring?.cycleLabel, programmeId: scopeId === 'all' ? 'ALL' : scopeId,
          criterionId: qual.criterionId, subCode: qual.subCode || undefined,
          score: Number(qual.score), maxScore: Number(qual.maxScore), rationale: qual.rationale,
        },
      });
      toast('Qualitative assessment recorded. Rules recalculated.');
      setQual({ ...qual, rationale: '' });
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function runWhatIf() {
    setBusy('whatif');
    try {
      const ids = whatIfIds.split(',').map((s) => s.trim()).filter(Boolean);
      const res = await api<ScoringResult>('/api/scoring/what-if', {
        method: 'POST',
        body: { resolveGapIds: ids, programmeId: scopeId === 'all' ? undefined : scopeId },
      });
      setFloatResult(res);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  const criteriaWithRules = useMemo(
    () => (scoring?.breakdown ?? []).filter((b) => b.rules && b.rules.length > 0),
    [scoring],
  );

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow={t('Accreditation intelligence')}
        title={t('Scoring & evidence readiness')}
        description={t('Rule-based provisional scoring from verified evidence and recorded inputs. Official accreditation decisions are never issued by Evident.')}
        actions={
          <div className="flex flex-wrap gap-2">
            <Badge tone="gold" className="bg-ivory/80">{t('Provisional · not an official NBA decision')}</Badge>
            <Btn variant="secondary" size="sm" icon={RefreshCw} onClick={() => void load()} disabled={loading}>{t('Refresh')}</Btn>
          </div>
        }
      />

      {error && <div role="alert" className="rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">{error}</div>}

      <div className="flex flex-wrap items-end gap-3">
          <label className="block min-w-0 max-w-full">
          <span className="field-label">{t('Programme scope')}</span>
            <select className="input h-9 w-auto max-w-full text-[12px]" value={scopeId} onChange={(e) => {
              setScoring(null);
              setExplain({});
              setTrace(null);
              setTraceId('');
              setFloatResult(null);
              setProgrammeId(e.target.value);
            }}>
            {(canEdit || !visibleProgrammes.length) && <option value="all">{t('All programmes')}</option>}
            {visibleProgrammes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </div>

      {scopeId === 'all' && programmeScores.length > 0 && (
        <section className="card overflow-x-auto" aria-label={t('Programme scores')}>
          <table className="w-full min-w-[48rem] text-left tabular-nums">
            <caption className="p-4 text-left font-semibold">{t('Programme scores')}</caption>
            <thead className="border-y border-border bg-ivory/70">
              <tr>
                <th scope="col" className="px-4 py-2">{t('Programme')}</th>
                {state.criteria.map((c) => <th scope="col" key={c.id} className="px-2 py-2 text-right">{c.id}</th>)}
                <th scope="col" className="px-4 py-2 text-right">{t('Total')}</th>
              </tr>
            </thead>
            <tbody>{programmeScores.map((row) => (
              <tr key={row.programmeId} className="border-b border-border last:border-b-0">
                <th scope="row" className="px-4 py-3 font-medium">
                  <button type="button" className="text-left underline-offset-4 hover:underline" onClick={() => {
                    setScoring(null);
                    setProgrammeId(row.programmeId);
                  }}>{row.programmeName}</button>
                </th>
                {state.criteria.map((c) => <td key={c.id} className="px-2 py-3 text-right">{row.criterionScores[c.id] ?? '—'}</td>)}
                <td className="whitespace-nowrap px-4 py-3 text-right font-semibold">{row.marks} / {row.maxMarks}</td>
              </tr>
            ))}</tbody>
          </table>
        </section>
      )}

      {loading && !scoring ? (
        <div className="card h-40 animate-pulse" />
      ) : !scoring ? null : (
        <>
          <Callout tone={scoring.mode === 'provisional_baseline' ? 'info' : 'warning'} title={t('Separate representations of progress')}>
            {scoring.mode === 'provisional_baseline'
              ? t('No typed rules are configured for this framework version. The demonstration baseline is shown and remains provisional.')
              : (scoring.frameworkValidation?.reason ?? t('This framework version is provisional. Results are internal readiness indicators only.'))}
            {' '}{t('Official accreditation decision')}: <strong>{t('not issued')}</strong>.
          </Callout>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {[
              { label: t('Evidence completeness'), value: `${scoring.evidenceCompleteness ?? 0}%` },
              { label: t('Internal readiness'), value: `${scoring.internalReadiness ?? scoring.readiness}%` },
              { label: t('Total estimated marks'), value: `${scoring.marks} / ${scoring.maxMarks}` },
              { label: t('Marks under validated rules'), value: `${scoring.validatedMarks ?? 0}` },
              { label: t('Official decision'), value: t('Not issued') },
            ].map((s) => (
              <div key={s.label} className="card p-3.5">
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">{s.label}</p>
                <p className="mt-1.5 font-display text-[21px] font-extrabold leading-none text-charcoal tabular">{s.value}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
            <Badge tone="neutral">{t('Mode')}: {scoring.mode}</Badge>
            <Badge tone="neutral">{t('Framework')}: {scoring.frameworkLabel ?? scoring.frameworkId ?? '—'}</Badge>
            <Badge tone="neutral">{t('Cycle')}: {scoring.cycleLabel ?? '—'}</Badge>
            <Badge tone={scoring.frameworkValidation?.official ? 'sage' : 'gold'}>{scoring.frameworkValidation?.label ?? t('Provisional')}</Badge>
            {scoring.readinessBand && <Badge tone="olive">{scoring.readinessBand.label} · {scoring.readinessBand.marksPercent}%</Badge>}
          </div>
          {scoring.readinessBand && <p className="text-[10.5px] leading-snug text-muted">{scoring.readinessBand.basis} {scoring.readinessBand.note}</p>}

          {scoring.eligibility && (
            <section className="card p-4 sm:p-5" aria-labelledby="sc-elig-title">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 id="sc-elig-title" className="section-title">{t('Eligibility and simulated outcome')}</h2>
                  <p className="mt-1 text-[11px] text-muted">{scoring.eligibility.reason}</p>
                </div>
                <Badge tone={scoring.eligibility.status === 'evaluated' ? (scoring.eligibility.outcomeCode === 'not_accredited' ? 'gold' : 'sage') : 'neutral'}>{scoring.eligibility.expectedOutcome}</Badge>
              </div>
              {scoring.eligibility.status !== 'not_configured' && (
                <>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {scoring.eligibility.requiredInputs.map((inp) => (
                      <Badge key={inp.key} tone={scoring.eligibility?.inputs?.[inp.key] === null || scoring.eligibility?.inputs?.[inp.key] === undefined ? 'gold' : 'olive'}>{inp.label}: {scoring.eligibility?.inputs?.[inp.key] === null || scoring.eligibility?.inputs?.[inp.key] === undefined ? t('missing') : `${scoring.eligibility?.inputs[inp.key]}${inp.unit ? ` ${inp.unit}` : ''}`}</Badge>
                    ))}
                  </div>
                  <div className="mt-3 grid gap-2 lg:grid-cols-2">
                    {scoring.eligibility.outcomes.map((o) => (
                      <div key={o.id} className="rounded-control border border-stone/65 bg-cream/35 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-display text-[12px] font-extrabold text-charcoal">{o.label}</span><Badge tone={o.satisfied ? 'sage' : 'neutral'}>{o.status.replace(/_/g, ' ')}</Badge></div>
                        <ul className="mt-1.5 space-y-1">
                          {o.conditions.map((c) => (
                            <li key={c.id} className="text-[11px] leading-snug text-charcoal/80"><span className={c.passed ? 'font-semibold text-forest' : 'font-semibold text-[#8a452f]'}>{c.passed ? '✓' : '✗'}</span> {c.label}<span className="block text-[10.5px] text-muted">{c.detail}</span></li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                  {scoring.eligibility.source && <p className="mt-2 text-[10px] text-muted">{t('Rule source')}: {scoring.eligibility.source}</p>}
                </>
              )}
              <p className="mt-2 text-[10.5px] text-muted">{t('Official decision')}: {t('not issued')}. {scoring.eligibility.provisionalDisclaimer ?? t('Simulated internal estimate only. A high score alone does not establish eligibility.')}</p>
            </section>
          )}

          {criteriaWithRules.length === 0 ? (
            <div className="card p-6">
              <EmptyState icon={Scale} title={t('No typed scoring rules configured')}
                description={t('This framework uses the demonstration baseline. An administrator can add typed rules in Accreditation framework > Criteria.')} />
            </div>
          ) : (
            <div className="space-y-4">
              {criteriaWithRules.map((crit) => (
                <section key={crit.criterionId} className="card p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="section-title"><span className="chip chip-olive mr-2">{crit.criterionId}</span>{crit.name}</h2>
                      <p className="mt-1 text-[11px] text-muted">
                        {t('Rule marks')}: {crit.score} / {crit.applicableRuleMax ?? crit.maxMarks} · {t('Criterion maximum')} {crit.maxMarks}
                        {(crit.duplicatesExcluded ?? 0) > 0 && <> · {crit.duplicatesExcluded} {t('duplicate evidence copy excluded')}</>}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-28"><ProgressBar value={crit.coverage} tone="olive" label={`${crit.criterionId} ${crit.coverage}%`} /></div>
                      {user.role !== 'faculty' && (
                        <Btn variant="secondary" size="sm" onClick={() => void loadTrace(crit.criterionId)}>{t('Trace evidence')}</Btn>
                      )}
                    </div>
                  </div>
                  {explain[crit.criterionId] && (
                    <details className="mt-3 rounded-control border border-olive-100 bg-olive-50/40 px-3 py-2.5">
                      <summary className="cursor-pointer font-display text-[11.5px] font-bold text-olive-900">{t('Why this score?')} · {t('Inputs, evidence and limitations')}</summary>
                      <div className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-charcoal/85">
                        <p>{explain[crit.criterionId].explanation}</p>
                        <p><strong className="font-semibold">{t('Rule')}:</strong> {explain[crit.criterionId].rule}</p>
                        <p><strong className="font-semibold">{t('Estimated marks')}:</strong> {explain[crit.criterionId].estimatedMarks} / {explain[crit.criterionId].maxMarks} · <strong className="font-semibold">{t('Validated marks')}:</strong> {explain[crit.criterionId].validatedMarks === null ? t('Not separable') : explain[crit.criterionId].validatedMarks}</p>
                        {explain[crit.criterionId].inputs.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {explain[crit.criterionId].inputs.map((inp) => (
                              <Badge key={`${inp.ruleId}-${inp.key}`} tone={inp.value === null ? 'gold' : 'olive'}>{inp.label}: {inp.value === null ? t('missing') : `${inp.value}${inp.unit}`}{inp.source ? ` · ${inp.source}` : ''}</Badge>
                            ))}
                          </div>
                        )}
                        {explain[crit.criterionId].missingRequirements.length > 0 && <p className="text-wine"><strong className="font-semibold">{t('Missing requirements')}:</strong> {explain[crit.criterionId].missingRequirements.join(', ')}</p>}
                        <p className="text-muted">{explain[crit.criterionId].verificationLimitations}</p>
                        {explain[crit.criterionId].qualityLimitations.map((q) => <p key={q} className="text-[#8a452f]">{q}</p>)}
                        <p className="text-muted">{explain[crit.criterionId].remainingPotentialNote}</p>
                      </div>
                    </details>
                  )}
                  {traceId === crit.criterionId && (
                    <div className="mt-3 rounded-control border border-gold/40 bg-gold-light/20 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-display text-[11.5px] font-extrabold text-charcoal">{t('Evidence-to-score traceability')} · {crit.criterionId}</p>
                        <Btn variant="ghost" size="sm" onClick={() => { setTraceId(''); setTrace(null); }}>{t('Close')}</Btn>
                      </div>
                      {traceError ? <p className="mt-1.5 text-[11px] text-wine">{traceError}</p> : !trace ? <p className="mt-1.5 text-[11px] text-muted">{t('Loading traceability…')}</p> : (
                        <div className="mt-2 space-y-2">
                          <p className="text-[10.5px] text-muted">{trace.chain.join(' → ')}</p>
                          {(trace.criteria.find((c) => c.criterionId === crit.criterionId)?.rules ?? []).map((rule) => (
                            <div key={rule.ruleId} className="rounded-control border border-stone/60 bg-ivory/80 p-2.5 text-[11px]">
                              <p className="font-semibold text-charcoal">{rule.ruleId} · {rule.title} — {rule.scoreContribution} / {rule.maxMarks}</p>
                              {rule.formula && <p className="mt-0.5 font-mono text-[10px] text-muted">{rule.formula}</p>}
                              {rule.requirements.length === 0 && <p className="mt-1 text-[10.5px] text-muted">{t('No evidence requirement is attached to this rule.')}</p>}
                              {rule.requirements.map((req, ri) => (
                                <div key={ri} className="mt-1.5">
                                  <p className="text-[10.5px] font-semibold text-charcoal">{req.satisfied ? '✓' : '✗'} {req.label || req.subCode}</p>
                                  {req.documents.map((doc) => (
                                    <div key={`${doc.documentId}-${doc.version}`} className="mt-1 rounded-[8px] bg-cream/45 px-2 py-1.5 text-[10.5px] leading-snug">
                                      <p className="font-semibold text-charcoal">{doc.title || doc.fileName} · v{doc.version} · {doc.status} · {doc.departmentId} · {doc.academicYear}</p>
                                      <p className="text-muted">{doc.fileName} · {t('Reviewer')}: {doc.reviewer || '—'} · {doc.verifiedAt ? doc.verifiedAt.slice(0, 16) : t('verification date not recorded')}</p>
                                      {doc.extractedPassage ? <p className="mt-0.5 text-charcoal/75">“{doc.extractedPassage}”</p> : <p className="mt-0.5 text-muted">{t('No extracted passage is stored.')}</p>}
                                      <p className="mt-0.5 text-[9.5px] text-muted">{doc.pageReferenceNote}</p>
                                      <a href={doc.route} className="link text-[10px]" onClick={(e) => { e.preventDefault(); window.location.assign(doc.route); }}>{t('Open evidence record')}</a>
                                    </div>
                                  ))}
                                </div>
                              ))}
                            </div>
                          ))}
                          {trace.limitations.map((l) => <p key={l} className="text-[10px] text-muted">{l}</p>)}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="mt-3 space-y-2.5">
                    {(crit.rules ?? []).map((rule) => (
                      <div key={rule.ruleId} className="rounded-control border border-stone/65 bg-cream/30 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] font-bold text-charcoal">{rule.ruleId}</span>
                            <Badge tone="neutral">{rule.type}</Badge>
                            <Badge tone={STATUS_TONE[rule.status] ?? 'neutral'}>{rule.status.replace(/_/g, ' ')}</Badge>
                            <Badge tone="neutral">{rule.scope === 'subcriterion' ? rule.target : t('criterion')}</Badge>
                          </div>
                          <span className="font-display text-[12px] font-extrabold text-charcoal tabular">{rule.calculatedMarks} / {rule.maxMarks}</span>
                        </div>
                        <p className="mt-1 text-[11.5px] font-semibold text-charcoal">{rule.title}</p>
                        {rule.explanation && <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{rule.explanation}</p>}
                        {rule.formula && <p className="mt-1 rounded-[8px] bg-ivory px-2 py-1 font-mono text-[10.5px] text-charcoal/80">{rule.formula}</p>}
                        {(rule.missingInputs ?? []).length > 0 && (
                          <p className="mt-1.5 text-[11px] text-wine">{t('Missing required inputs')}: {(rule.missingInputs ?? []).join(', ')} — {t('no score is assumed')}.</p>
                        )}
                        {rule.inputsActual && Object.keys(rule.inputsActual).length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {Object.entries(rule.inputsActual).map(([key, v]) => (
                              <Badge key={key} tone={v.value === null ? 'gold' : 'olive'}>
                                {v.label ?? key}: {v.value === null ? t('missing') : `${v.value}${v.unit ?? ''}`}
                              </Badge>
                            ))}
                          </div>
                        )}
                        {(rule.evidenceRefs ?? []).length > 0 && (
                          <p className="mt-1.5 text-[10.5px] text-muted">
                            {t('Verified evidence')}: {(rule.evidenceRefs ?? []).slice(0, 3).map((e) => `${e.fileName} (${e.subCode || '—'})`).join(' · ')}
                          </p>
                        )}
                        <p className="mt-1 text-[10px] text-muted">{t('Validation')}: {rule.validationStatus ?? 'provisional'}</p>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}

          {canEdit && (
            <div className="grid gap-5 lg:grid-cols-2">
              <section className="card p-4 sm:p-5">
                <div className="flex items-center gap-2"><Sigma size={15} className="text-olive-600" /><h2 className="section-title">{t('Record quantitative input')}</h2></div>
                <p className="mt-1 text-[11px] text-muted">{t('Inputs are stored per framework, cycle and programme. Missing inputs never produce a score.')}</p>
                {declared.length === 0 ? (
                  <p className="mt-3 text-[11.5px] text-muted">{t('This framework has no declared quantitative inputs.')}</p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {inputs.map((i) => <Badge key={`${i.programmeId}-${i.key}`} tone="olive">{i.programmeId} · {i.key} = {i.value}{i.unit}</Badge>)}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="block"><span className="field-label">{t('Input')}</span>
                        <select className="input h-9 text-[12px]" value={inputForm.key} onChange={(e) => {
                          const d = declared.find((x) => x.key === e.target.value);
                          setInputForm({ ...inputForm, key: e.target.value, unit: d?.unit ?? '' });
                        }}>
                          {declared.map((d) => <option key={`${d.ruleId}-${d.key}`} value={d.key}>{d.label} ({d.key}) · {d.criterionId}</option>)}
                        </select>
                      </label>
                      <label className="block"><span className="field-label">{t('Value')}</span>
                        <input type="text" inputMode="decimal" className="input h-9 text-[12px]" value={inputForm.value} onChange={(e) => setInputForm({ ...inputForm, value: e.target.value })} />
                      </label>
                      <label className="block"><span className="field-label">{t('Unit')}</span>
                        <input className="input h-9 text-[12px]" value={inputForm.unit} onChange={(e) => setInputForm({ ...inputForm, unit: e.target.value })} />
                      </label>
                      <label className="block"><span className="field-label">{t('Source reference')}</span>
                        <input className="input h-9 text-[12px]" value={inputForm.source} onChange={(e) => setInputForm({ ...inputForm, source: e.target.value })} placeholder={t('e.g. department register')} />
                      </label>
                    </div>
                    <Btn variant="primary" size="sm" icon={Save} onClick={() => void saveInput()} disabled={busy === 'input'}>{t('Save input')}</Btn>
                  </div>
                )}
              </section>

              <section className="card p-4 sm:p-5">
                <div className="flex items-center gap-2"><Calculator size={15} className="text-olive-600" /><h2 className="section-title">{t('Record qualitative assessment')}</h2></div>
                <p className="mt-1 text-[11px] text-muted">{t('Only reviewers allowed by the qualitative rule can record a score. A rationale is required.')}</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  <label className="block"><span className="field-label">{t('Criterion')}</span>
                    <select className="input h-9 text-[12px]" value={qual.criterionId} onChange={(e) => setQual({ ...qual, criterionId: e.target.value })}>
                      {state.criteria.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.shortName}</option>)}
                    </select>
                  </label>
                  <label className="block"><span className="field-label">{t('Sub-criterion (optional)')}</span>
                    <input className="input h-9 text-[12px]" value={qual.subCode} onChange={(e) => setQual({ ...qual, subCode: e.target.value })} placeholder="C3.1" />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block"><span className="field-label">{t('Score')}</span>
                      <input type="text" inputMode="decimal" className="input h-9 text-[12px]" value={qual.score} onChange={(e) => setQual({ ...qual, score: e.target.value })} />
                    </label>
                    <label className="block"><span className="field-label">{t('Max')}</span>
                      <input type="text" inputMode="decimal" className="input h-9 text-[12px]" value={qual.maxScore} onChange={(e) => setQual({ ...qual, maxScore: e.target.value })} />
                    </label>
                  </div>
                </div>
                <label className="mt-2.5 block"><span className="field-label">{t('Rationale')}</span>
                  <textarea className="input min-h-[64px] text-[12px]" value={qual.rationale} onChange={(e) => setQual({ ...qual, rationale: e.target.value })} />
                </label>
                <div className="mt-2.5"><Btn variant="primary" size="sm" icon={Save} onClick={() => void saveQualitative()} disabled={busy === 'qual'}>{t('Save assessment')}</Btn></div>
              </section>
            </div>
          )}

          <section className="card p-4 sm:p-5">
            <div className="flex items-center gap-2"><Scale size={15} className="text-olive-600" /><h2 className="section-title">{t('What-if scenario (hypothetical)')}</h2></div>
            <p className="mt-1 text-[11px] text-muted">{t('Enter gap IDs to preview a hypothetical scenario. It never changes current readiness. For rule-based frameworks only verified evidence can satisfy rules.')}</p>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <label className="block min-w-[240px] flex-1"><span className="field-label">{t('Gap IDs (comma-separated)')}</span>
                <input className="input h-9 text-[12px]" value={whatIfIds} onChange={(e) => setWhatIfIds(e.target.value)} placeholder="G-001, G-002" />
              </label>
              <Btn variant="secondary" size="sm" onClick={() => void runWhatIf()} disabled={busy === 'whatif'}>{t('Preview what-if')}</Btn>
            </div>
            {floatResult && (
              <div className="mt-3 rounded-control border border-stone/65 bg-cream/30 p-3 text-[11.5px]">
                <p className="font-semibold text-charcoal">{t('What-if preview')}: {floatResult.readiness}% · {floatResult.marks} / {floatResult.maxMarks} {t('marks')}</p>
                <p className="mt-0.5 text-[11px] text-muted">{floatResult.note}</p>
              </div>
            )}
          </section>

          <Callout tone="info" title={t('How scoring works')}>
            {t('Evidence rules count verified evidence only, and byte-identical copies are counted once. Quantitative rules need recorded inputs. Qualitative rules need an authorised human assessment. Untyped frameworks keep the demonstration baseline.')}
          </Callout>
        </>
      )}
    </div>
  );
}
