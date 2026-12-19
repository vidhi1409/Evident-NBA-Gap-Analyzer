import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calculator, RefreshCw, Save, Scale, Sigma } from 'lucide-react';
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
  frameworkValidation?: { status: string; label: string; reason: string; official: boolean };
  breakdown: BreakdownItem[]; kind?: string; note?: string;
}

interface DeclaredInput { key: string; label: string; unit?: string; required: boolean; ruleId: string; criterionId: string; ruleType: string }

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

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const q = programmeId && programmeId !== 'all' ? `?programmeId=${encodeURIComponent(programmeId)}` : '';
      const res = await api<ScoringResult>(`/api/scoring/current${q}`);
      setScoring(res);
      if (canEdit) {
        const inp = await api<{ items: { key: string; value: number; unit: string; programmeId: string }[]; declaredInputs: DeclaredInput[] }>(
          `/api/scoring/inputs?programmeId=${encodeURIComponent(programmeId === 'all' ? 'ALL' : programmeId)}`,
        ).catch(() => ({ items: [], declaredInputs: [] }));
        setDeclared(inp.declaredInputs);
        setInputs(inp.items);
        if (inp.declaredInputs.length && !inputForm.key) {
          setInputForm((f) => ({ ...f, key: inp.declaredInputs[0].key, unit: inp.declaredInputs[0].unit ?? '' }));
        }
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [programmeId, canEdit]);

  useEffect(() => { void load(); }, [load]);

  async function saveInput() {
    if (!inputForm.key || inputForm.value === '') { toast('Choose an input and enter a numeric value.', 'error'); return; }
    setBusy('input');
    try {
      await api('/api/scoring/inputs', {
        method: 'PUT',
        body: {
          frameworkId: scoring?.frameworkId, cycleId: scoring?.cycleLabel, programmeId: programmeId === 'all' ? 'ALL' : programmeId,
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
          frameworkId: scoring?.frameworkId, cycleId: scoring?.cycleLabel, programmeId: programmeId === 'all' ? 'ALL' : programmeId,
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
        body: { resolveGapIds: ids, programmeId: programmeId === 'all' ? undefined : programmeId },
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

      {error && <div role="alert" className="rounded-[12px] border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">{error}</div>}

      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="field-label">{t('Programme scope')}</span>
          <select className="input h-9 w-auto text-[12px]" value={programmeId} onChange={(e) => setProgrammeId(e.target.value)}>
            <option value="all">{t('All programmes')}</option>
            {state.programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </div>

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
              { label: t('Provisional marks'), value: `${scoring.provisionalMarks ?? scoring.marks} / ${scoring.maxMarks}` },
              { label: t('Validated marks'), value: `${scoring.validatedMarks ?? 0}` },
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
          </div>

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
                    <div className="w-32"><ProgressBar value={crit.coverage} tone="olive" label={`${crit.criterionId} ${crit.coverage}%`} /></div>
                  </div>
                  <div className="mt-3 space-y-2.5">
                    {(crit.rules ?? []).map((rule) => (
                      <div key={rule.ruleId} className="rounded-[12px] border border-stone/65 bg-cream/30 p-3">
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
                        <input type="number" className="input h-9 text-[12px]" value={inputForm.value} onChange={(e) => setInputForm({ ...inputForm, value: e.target.value })} />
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
                      <input type="number" className="input h-9 text-[12px]" value={qual.score} onChange={(e) => setQual({ ...qual, score: e.target.value })} />
                    </label>
                    <label className="block"><span className="field-label">{t('Max')}</span>
                      <input type="number" className="input h-9 text-[12px]" value={qual.maxScore} onChange={(e) => setQual({ ...qual, maxScore: e.target.value })} />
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
              <div className="mt-3 rounded-[12px] border border-stone/65 bg-cream/30 p-3 text-[11.5px]">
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
