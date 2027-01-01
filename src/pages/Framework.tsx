import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Clock,
  FileText,
  GitCompareArrows,
  History,
  Plus,
  Rocket,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from '../components/icons';
import { Badge, Btn, Callout, EmptyState, PageHead, Segmented } from '../components/ui';
import { api, downloadFile, errorMessage, uploadForm } from '../lib/api';
import { useStore } from '../lib/store';
import { cn, fmtDate, fmtDateTime } from '../lib/utils';

interface Subcriterion { code: string; label: string; hint: string; requiredEvidence: boolean }
interface RuleDef { id: string; type: string; scope?: string; target?: string; maxMarks: number; title?: string; [key: string]: unknown }
interface CriterionDetail { code: string; name: string; shortName: string; maxMarks: number; kind: 'program' | 'institution'; description: string; reference: string; subcriteria: Subcriterion[]; rules?: RuleDef[]; sortOrder?: number }
interface FrameworkDetail {
  id: string; label: string; sarVersion: string; effectiveCycle: string; effectiveDate: string | null;
  status: 'provisional' | 'approved' | 'draft' | 'archived' | 'pending_approval'; rawStatus: string;
  createdAt: string; createdBy: string; approvedBy: string | null; approvedAt: string | null; notes: string;
  totalMarks: number; isDemoConfiguration: boolean; sourceReference: string; publicationInfo: string;
  documentName: string | null; criteria: CriterionDetail[]; criteriaCount: number; subcriteriaCount: number;
  isActive: boolean; linkedCycles: { id: string; label: string; status: string }[];
  rulesCount?: number; programmeScope?: string[];
  validation?: { status: string; label: string; reason: string; official: boolean; note?: string };
}

interface FrameworkList {
  items: FrameworkDetail[];
  activeFrameworkId: string;
  canManage: boolean;
  cycles: { id: string; label: string; frameworkId: string; status: string }[];
}

interface Impact {
  baseFrameworkId: string | null; baseLabel: string | null; totalMarksBase: number | null; totalMarksTarget: number;
  added: { code: string; name: string; maxMarks: number }[];
  removed: { code: string; name: string; maxMarks: number }[];
  changed: { code: string; name: string; changes: { field: string; from?: unknown; to?: unknown; items?: unknown }[] }[];
  affectedEvidence: { count: number; verified: number; items: { id: string; title: string; criterionId: string; status: string; departmentId: string }[] };
  affectedGaps: { count: number; items: { id: string; title: string; criterionId: string; departmentId: string; status: string }[] };
  currentEstimate: { readiness: number; marks: number; maxMarks: number; provisional: boolean } | null;
  proposedEstimate: { readiness: number; marks: number; maxMarks: number; unmappedCriteria: string[]; provisional: boolean };
  linkedCycles: { id: string; label: string; status: string }[];
  targetLabel?: string; targetStatus?: string; note: string;
}

interface ScoreHistoryRow {
  id: string; frameworkId: string; cycleLabel: string; createdAt: string; createdBy: string; kind: string;
  readiness: number; marks: number; maxMarks: number; provisional: boolean;
  breakdown: unknown;
}

const STATUS_TONE: Record<string, 'sage' | 'olive' | 'gold' | 'neutral'> = {
  approved: 'sage', provisional: 'olive', draft: 'gold', pending_approval: 'gold', archived: 'neutral',
};
const STATUS_LABEL: Record<string, string> = {
  approved: 'Approved', provisional: 'Published (demo configuration · provisional)', draft: 'Draft', pending_approval: 'Pending approval', archived: 'Archived',
};

function emptyCriterion(): CriterionDetail {
  return { code: '', name: '', shortName: '', maxMarks: 100, kind: 'program', description: '', reference: '', subcriteria: [], rules: [] };
}

function ruleTemplate(type: RuleDef['type'], c: CriterionDetail, index: number): RuleDef {
  const target = c.code.trim().toUpperCase() || 'C1';
  const base = { id: `R-${target}-${index}`, type, scope: 'criterion', target, title: '', maxMarks: Math.min(10, Number(c.maxMarks) || 10), sourceReference: '' };
  if (type === 'evidence_requirement') {
    return { ...base, title: 'Mandatory evidence', partialCredit: true,
      evidence: [{ type: c.subcriteria[0]?.label || 'Evidence type', subCode: c.subcriteria[0]?.code || '' }] };
  }
  if (type === 'quantitative') {
    return { ...base, title: 'Quantitative measure',
      inputs: [
        { key: 'achieved_percent', label: 'Achieved %', required: true, unit: '%' },
        { key: 'target_percent', label: 'Target %', required: true, unit: '%' },
      ],
      calculation: { method: 'ratio_scaled', numeratorInput: 'achieved_percent', denominatorInput: 'target_percent', cap: 1 } };
  }
  if (type === 'attainment') {
    return { ...base, title: 'Outcome attainment',
      inputs: [
        { key: 'achieved_percent', label: 'Achieved %', required: true, unit: '%' },
        { key: 'target_percent', label: 'Target %', required: true, unit: '%' },
      ],
      calculation: { method: 'ratio_scaled', numeratorInput: 'achieved_percent', denominatorInput: 'target_percent', cap: 1 } };
  }
  return { ...base, title: 'Reviewer evaluation', qualitativePrompt: 'Evaluate the quality of the evidence for this criterion.', reviewers: ['coordinator', 'admin'] };
}

export default function Framework() {
  const { refresh, toast } = useStore();
  const [list, setList] = useState<FrameworkList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<'overview' | 'criteria' | 'impact' | 'timeline'>('overview');
  const [busy, setBusy] = useState('');
  const [impact, setImpact] = useState<Impact | null>(null);
  const [history, setHistory] = useState<ScoreHistoryRow[]>([]);

  // Draft metadata + criteria editor
  const [meta, setMeta] = useState({ label: '', sarVersion: '', effectiveCycle: '', effectiveDate: '', sourceReference: '', publicationInfo: '', notes: '', isDemoConfiguration: true });
  const [criteria, setCriteria] = useState<CriterionDetail[]>([]);
  const [criteriaDirty, setCriteriaDirty] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [rulesText, setRulesText] = useState<Record<number, string>>({});
  const [rulesError, setRulesError] = useState<Record<number, string>>({});

  // Create draft modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ label: '', sarVersion: 'SAR 2.4', effectiveCycle: '2026-27', sourceReference: '', publicationInfo: '', notes: '', isDemoConfiguration: true, cloneFromId: '' });
  const [createError, setCreateError] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);

  const load = useCallback(async (keepSelection = true) => {
    setLoading(true);
    setError('');
    try {
      const res = await api<FrameworkList>('/api/frameworks');
      setList(res);
      setSelectedId((prev) => (keepSelection && prev && res.items.some((f) => f.id === prev) ? prev : res.activeFrameworkId || res.items[0]?.id || null));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const selected = useMemo(() => list?.items.find((f) => f.id === selectedId) ?? null, [list, selectedId]);

  // Sync editor when selection or server data changes (unless user has unsaved criteria edits)
  useEffect(() => {
    if (!selected) return;
    setMeta({
      label: selected.label, sarVersion: selected.sarVersion, effectiveCycle: selected.effectiveCycle,
      effectiveDate: selected.effectiveDate ?? '', sourceReference: selected.sourceReference ?? '',
      publicationInfo: selected.publicationInfo ?? '', notes: selected.notes ?? '', isDemoConfiguration: Boolean(selected.isDemoConfiguration),
    });
    if (!criteriaDirty) {
      setCriteria(selected.criteria.map((c) => ({ ...c, subcriteria: c.subcriteria.map((s) => ({ ...s })), rules: (c.rules ?? []).map((r) => ({ ...r })) })));
      setRulesText({});
      setRulesError({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, selected?.rawStatus, selected?.documentName]);

  useEffect(() => {
    setImpact(null);
    setCriteriaDirty(false);
    setSaveError('');
    if (tab === 'timeline') {
      void api<{ items: ScoreHistoryRow[] }>('/api/scoring/history?limit=30')
        .then((r) => setHistory(r.items))
        .catch((err) => toast(errorMessage(err), 'error'));
    }
  }, [selectedId, tab, toast]);

  const totalMarks = criteria.reduce((a, c) => a + (Number(c.maxMarks) || 0), 0);
  const isDraft = selected?.rawStatus === 'draft';
  const canManage = Boolean(list?.canManage);

  async function act(key: string, fn: () => Promise<unknown>, success: string) {
    setBusy(key);
    try {
      await fn();
      toast(success);
      await refresh();
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function saveDraft(includeCriteria: boolean) {
    if (!selected) return;
    setSaveError('');
    if (includeCriteria) {
      if (Object.values(rulesError).some(Boolean)) { setSaveError('Fix invalid scoring rules JSON before saving.'); return; }
      if (!criteria.length) { setSaveError('A framework needs at least one criterion.'); return; }
      for (const c of criteria) {
        if (!c.code.trim() || !c.name.trim()) { setSaveError('Every criterion needs a code and a name.'); return; }
        if (!(Number(c.maxMarks) > 0)) { setSaveError(`Criterion ${c.code || '(new)'} needs maximum marks greater than 0.`); return; }
        for (const s of c.subcriteria) {
          if (!s.code.trim() || !s.label.trim()) { setSaveError(`Sub-criteria of ${c.code} need a code and a label.`); return; }
        }
      }
    }
    setBusy(includeCriteria ? 'save-criteria' : 'save-meta');
    try {
      const body: Record<string, unknown> = {
        label: meta.label.trim(), sarVersion: meta.sarVersion.trim(), effectiveCycle: meta.effectiveCycle.trim(),
        effectiveDate: meta.effectiveDate || null, sourceReference: meta.sourceReference.trim(),
        publicationInfo: meta.publicationInfo.trim(), notes: meta.notes.trim(), isDemoConfiguration: meta.isDemoConfiguration,
      };
      if (includeCriteria) {
        body.criteria = criteria.map((c) => ({
          code: c.code.trim().toUpperCase(), name: c.name.trim(), shortName: c.shortName.trim() || c.name.trim(),
          maxMarks: Number(c.maxMarks), kind: c.kind, description: c.description.trim(), reference: c.reference.trim(),
          subcriteria: c.subcriteria.map((s) => ({ code: s.code.trim().toUpperCase(), label: s.label.trim(), hint: s.hint?.trim() ?? '', requiredEvidence: s.requiredEvidence })),
          rules: c.rules ?? [],
        }));
      }
      await api(`/api/frameworks/${selected.id}`, { method: 'PUT', body });
      toast(includeCriteria ? 'Draft criteria and metadata saved.' : 'Draft details saved.');
      if (includeCriteria) setCriteriaDirty(false);
      await load();
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setBusy('');
    }
  }

  async function loadImpact() {
    if (!selected) return;
    setBusy('impact');
    try {
      const res = await api<Impact>(`/api/frameworks/${selected.id}/impact`);
      setImpact(res);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function uploadDocument() {
    if (!selected || !docFile) return;
    setBusy('doc');
    const fd = new FormData();
    fd.append('file', docFile, docFile.name);
    try {
      await uploadForm(`/api/frameworks/${selected.id}/document`, fd);
      toast('Supporting framework document attached.');
      setDocFile(null);
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function createDraft() {
    if (!createForm.label.trim()) { setCreateError('Enter a framework label.'); return; }
    setBusy('create');
    setCreateError('');
    try {
      const res = await api<{ framework: FrameworkDetail }>('/api/frameworks', {
        method: 'POST',
        body: {
          label: createForm.label.trim(), sarVersion: createForm.sarVersion.trim(), effectiveCycle: createForm.effectiveCycle.trim(),
          sourceReference: createForm.sourceReference.trim(), publicationInfo: createForm.publicationInfo.trim(),
          notes: createForm.notes.trim(), isDemoConfiguration: createForm.isDemoConfiguration,
          cloneFromId: createForm.cloneFromId || list?.activeFrameworkId || null,
        },
      });
      toast('Draft framework created by cloning the selected version. The active framework is unchanged.');
      setCreateOpen(false);
      await load(false);
      setSelectedId(res.framework.id);
      setTab('criteria');
      setCriteriaDirty(false);
    } catch (err) {
      setCreateError(errorMessage(err));
    } finally {
      setBusy('');
    }
  }

  function updateCriterion(idx: number, patch: Partial<CriterionDetail>) {
    setCriteriaDirty(true);
    setCriteria((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  }

  function removeCriterion(idx: number) {
    setCriteriaDirty(true);
    setCriteria((prev) => prev.filter((_, i) => i !== idx));
  }

  function addSub(idx: number) {
    setCriteriaDirty(true);
    setCriteria((prev) => prev.map((c, i) => (i === idx ? { ...c, subcriteria: [...c.subcriteria, { code: '', label: '', hint: '', requiredEvidence: true }] } : c)));
  }

  function setCriterionRules(ci: number, rules: RuleDef[], rawText?: string) {
    setCriteriaDirty(true);
    setCriteria((prev) => prev.map((c, i) => (i === ci ? { ...c, rules } : c)));
    setRulesText((prev) => ({ ...prev, [ci]: rawText ?? JSON.stringify(rules, null, 2) }));
  }

  function onRulesText(ci: number, text: string) {
    setRulesText((prev) => ({ ...prev, [ci]: text }));
    try {
      const parsed = JSON.parse(text || '[]');
      if (!Array.isArray(parsed)) throw new Error('Rules must be a JSON array.');
      setRulesError((prev) => ({ ...prev, [ci]: '' }));
      setCriteriaDirty(true);
      setCriteria((prev) => prev.map((c, i) => (i === ci ? { ...c, rules: parsed } : c)));
    } catch (err) {
      setRulesError((prev) => ({ ...prev, [ci]: err instanceof Error ? err.message : 'Invalid JSON' }));
    }
  }

  function addRule(ci: number, type: RuleDef['type']) {
    const c = criteria[ci];
    const current = c.rules ?? [];
    const next = [...current, ruleTemplate(type, c, current.length + 1)];
    setCriterionRules(ci, next);
  }

  function updateSub(ci: number, si: number, patch: Partial<Subcriterion>) {
    setCriteriaDirty(true);
    setCriteria((prev) => prev.map((c, i) => (i === ci ? { ...c, subcriteria: c.subcriteria.map((s, j) => (j === si ? { ...s, ...patch } : s)) } : c)));
  }

  function removeSub(ci: number, si: number) {
    setCriteriaDirty(true);
    setCriteria((prev) => prev.map((c, i) => (i === ci ? { ...c, subcriteria: c.subcriteria.filter((_, j) => j !== si) } : c)));
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Administration"
        title="Accreditation framework"
        description="Manage versioned NBA framework configurations: clone into a draft, edit criteria and sub-criteria, attach the official document, preview impact, approve, publish, activate per cycle and archive."
        actions={
          <div className="flex flex-wrap gap-2">
            <Badge tone="gold" className="bg-ivory/80">Official NBA 2026 framework included · demo framework active by default</Badge>
            {canManage && <Btn variant="primary" size="sm" icon={Plus} onClick={() => { setCreateError(''); setCreateForm({ label: '', sarVersion: 'SAR 2.4', effectiveCycle: '2026-27', sourceReference: '', publicationInfo: '', notes: '', isDemoConfiguration: true, cloneFromId: list?.activeFrameworkId ?? '' }); setCreateOpen(true); }}>New draft version</Btn>}
          </div>
        }
      />

      <Callout tone="warning" title="No historical assessment is overwritten">
        The official NBA Diploma Engineering SAR (January 2026, GAPC V4.0) is included as a separate published framework version built from the official source document. The default framework is still a demonstration configuration and stays active until an administrator explicitly activates another published version. Evident never issues an official accreditation decision. Draft changes never alter existing cycles or history, and previous score calculations are kept unchanged in history.
      </Callout>

      {error && <div role="alert" className="rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">{error}</div>}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(270px,0.68fr)_minmax(0,1.32fr)]">
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[13px] font-extrabold text-charcoal">Framework versions ({list?.items.length ?? 0})</h2>
            <button type="button" className="link text-[11.5px]" onClick={() => void load()}>Refresh</button>
          </div>
          {loading && !list ? (
            Array.from({ length: 3 }).map((_, i) => <div key={i} className="card h-24 animate-pulse" />)
          ) : (
            list?.items.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedId(f.id)}
                className={cn('card w-full p-3.5 text-left transition-shadow hover:shadow-[var(--shadow-float)]', selectedId === f.id && 'ring-2 ring-olive-500/50')}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={STATUS_TONE[f.rawStatus] ?? 'neutral'}>{STATUS_LABEL[f.rawStatus] ?? f.status}</Badge>
                  {f.isActive && <Badge tone="sage">Active · {f.effectiveCycle || 'current cycle'}</Badge>}
                </div>
                <p className="mt-1.5 font-display text-[12.5px] font-extrabold text-charcoal">{f.label}</p>
                <p className="mt-0.5 text-[10.5px] text-muted">{f.criteriaCount} criteria · {f.subcriteriaCount} sub-criteria · {f.totalMarks} marks</p>
                <p className="mt-0.5 text-[10.5px] text-muted">Created {fmtDate(f.createdAt)} by {f.createdBy}{f.effectiveCycle ? ` · applies to ${f.effectiveCycle}` : ''}</p>
              </button>
            ))
          )}
        </section>

        <section className="card p-5">
          {!selected ? (
            <EmptyState icon={FileText} title="Select a framework version" description="Choose a version on the left to inspect, edit (drafts only) or compare it." />
          ) : (
            <div>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={STATUS_TONE[selected.rawStatus] ?? 'neutral'}>{STATUS_LABEL[selected.rawStatus] ?? selected.status}</Badge>
                    {selected.isActive && <Badge tone="sage">Active</Badge>}
                    {selected.isDemoConfiguration && <Badge tone="gold">Demonstration configuration</Badge>}
                    {selected.validation && <Badge tone={selected.validation.official ? 'sage' : 'gold'}>{selected.validation.label}</Badge>}
                  </div>
                  <h2 className="mt-1.5 font-display text-[17px] font-extrabold text-charcoal">{selected.label}</h2>
                  <p className="mt-0.5 text-[11px] text-muted">{selected.id} · SAR {selected.sarVersion || '—'} · {selected.criteriaCount} criteria · {selected.subcriteriaCount} sub-criteria · {selected.totalMarks} marks</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {canManage && selected.rawStatus === 'draft' && (
                    <Btn variant="secondary" size="sm" icon={Send} onClick={() => void act('submit', () => api(`/api/frameworks/${selected.id}/submit`, { method: 'POST' }), 'Draft submitted for administrative approval.')} disabled={busy === 'submit'}>Submit for approval</Btn>
                  )}
                  {canManage && selected.rawStatus === 'pending_approval' && (
                    <Btn variant="primary" size="sm" icon={CheckCircle2} onClick={() => void act('publish', () => api(`/api/frameworks/${selected.id}/publish`, { method: 'POST' }), 'Framework approved and published. It is not active for any cycle until activated.')} disabled={busy === 'publish'}>Approve & publish</Btn>
                  )}
                  {canManage && selected.rawStatus === 'published' && !selected.isActive && (
                    <Btn variant="primary" size="sm" icon={Rocket} onClick={() => void act('activate', () => api(`/api/frameworks/${selected.id}/activate`, { method: 'POST', body: {} }), 'Framework activated for the current cycle. Previous score calculations remain in history.')} disabled={busy === 'activate'}>Activate for current cycle</Btn>
                  )}
                  {canManage && selected.rawStatus !== 'archived' && !selected.isActive && (
                    <Btn variant="ghost" size="sm" icon={Archive} onClick={() => void act('archive', () => api(`/api/frameworks/${selected.id}/archive`, { method: 'POST' }), 'Framework archived. Linked cycles and history are preserved.')} disabled={busy === 'archive'}>Archive</Btn>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Segmented
                  label="Framework section"
                  value={tab}
                  onChange={(v) => setTab(v)}
                  options={[
                    { value: 'overview', label: 'Overview' },
                    { value: 'criteria', label: `Criteria (${selected.criteriaCount})` },
                    { value: 'impact', label: 'Impact preview' },
                    { value: 'timeline', label: 'Timeline & history' },
                  ]}
                />
              </div>

              {tab === 'overview' && (
                <div className="mt-4 space-y-4">
                  <dl className="grid gap-2 sm:grid-cols-2">
                    {[
                      ['Status', selected.rawStatus.replace('_', ' ')],
                      ['Active for cycle', selected.isActive ? (selected.effectiveCycle || 'Current cycle') : 'No (inactive)'],
                      ['SAR version', selected.sarVersion || '—'],
                      ['Effective cycle', selected.effectiveCycle || '—'],
                      ['Effective date', selected.effectiveDate || '—'],
                      ['Created', `${fmtDateTime(selected.createdAt)} by ${selected.createdBy}`],
                      ['Approved', selected.approvedBy && selected.approvedAt ? `${fmtDateTime(selected.approvedAt)} by ${selected.approvedBy}` : 'Not approved'],
                      ['Configuration type', selected.isDemoConfiguration ? 'Demonstration / provisional (not the official framework)' : 'Configuration with declared source (not independently validated)'],
                      ['Validation status', selected.validation ? `${selected.validation.label}${selected.validation.official ? '' : ' · provisional'}` : 'Provisional'],
                      ['Typed scoring rules', `${selected.rulesCount ?? selected.criteria.reduce((a, c) => a + (c.rules?.length ?? 0), 0)} rule(s)`],
                      ['Source reference', selected.sourceReference || '—'],
                      ['Publication info', selected.publicationInfo || '—'],
                    ].map(([l, v]) => (
                      <div key={l} className="rounded-control border border-stone/60 bg-cream/40 px-3 py-2">
                        <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">{l}</dt>
                        <dd className="mt-0.5 text-[11.5px] font-semibold text-charcoal">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  {selected.validation && (
                    <div className="rounded-control border border-gold-light bg-gold-light/25 px-3 py-2 text-[11.5px] leading-relaxed text-[#6d5324]">
                      <strong className="text-charcoal">Validation:</strong> {selected.validation.reason} {selected.validation.note}
                    </div>
                  )}
                  {selected.notes && <div className="rounded-control border border-stone/60 bg-cream/40 px-3 py-2 text-[11.5px] leading-relaxed text-muted"><strong className="text-charcoal">Notes:</strong> {selected.notes}</div>}
                  {selected.linkedCycles.length > 0 && (
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Linked cycles</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">{selected.linkedCycles.map((c) => <Badge key={c.id} tone="olive">{c.label} · {c.status}</Badge>)}</div>
                    </div>
                  )}

                  {isDraft && canManage && (
                    <div className="rounded-control border border-stone/70 bg-cream/30 p-3.5">
                      <h3 className="font-display text-[12px] font-bold text-charcoal">Draft details</h3>
                      <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                        <label className="block sm:col-span-2"><span className="field-label">Label</span><input className="input h-9 text-[12px]" value={meta.label} onChange={(e) => setMeta({ ...meta, label: e.target.value })} /></label>
                        <label className="block"><span className="field-label">SAR version</span><input className="input h-9 text-[12px]" value={meta.sarVersion} onChange={(e) => setMeta({ ...meta, sarVersion: e.target.value })} /></label>
                        <label className="block"><span className="field-label">Effective cycle</span><input className="input h-9 text-[12px]" value={meta.effectiveCycle} onChange={(e) => setMeta({ ...meta, effectiveCycle: e.target.value })} placeholder="e.g. 2026-27" /></label>
                        <label className="block"><span className="field-label">Effective date</span><input type="date" className="input h-9 text-[12px]" value={meta.effectiveDate} onChange={(e) => setMeta({ ...meta, effectiveDate: e.target.value })} /></label>
                        <label className="block"><span className="field-label">Source reference {meta.isDemoConfiguration ? '(optional for demo)' : '(required for official)'}</span><input className="input h-9 text-[12px]" value={meta.sourceReference} onChange={(e) => setMeta({ ...meta, sourceReference: e.target.value })} placeholder="NBA circular / document reference" /></label>
                        <label className="block sm:col-span-2"><span className="field-label">Publication info</span><input className="input h-9 text-[12px]" value={meta.publicationInfo} onChange={(e) => setMeta({ ...meta, publicationInfo: e.target.value })} /></label>
                        <label className="block sm:col-span-2"><span className="field-label">Notes</span><textarea className="input min-h-[60px] text-[12px]" value={meta.notes} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} /></label>
                      </div>
                      <label className="mt-2.5 flex items-start gap-2 text-[11.5px] text-charcoal">
                        <input type="checkbox" className="mt-0.5" checked={meta.isDemoConfiguration} onChange={(e) => setMeta({ ...meta, isDemoConfiguration: e.target.checked })} />
                        <span>Mark as demonstration configuration. Uncheck only if you have the official NBA framework document and enter its source reference; otherwise publishing is blocked.</span>
                      </label>
                      <div className="mt-3"><Btn variant="primary" size="sm" icon={Save} onClick={() => void saveDraft(false)} disabled={busy === 'save-meta'}>{busy === 'save-meta' ? 'Saving…' : 'Save draft details'}</Btn></div>
                    </div>
                  )}

                  <div className="rounded-control border border-stone/70 bg-cream/30 p-3.5">
                    <h3 className="font-display text-[12px] font-bold text-charcoal">Official framework document</h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted">Attach the official framework PDF or spreadsheet for this version. It is stored in protected storage and only used as a reference; it is not parsed automatically.</p>
                    {selected.documentName && (
                      <p className="mt-2 flex flex-wrap items-center gap-2 text-[11.5px]">
                        <Badge tone="sage">Attached</Badge>
                        <span className="font-semibold text-charcoal">{selected.documentName}</span>
                        <button type="button" className="link" onClick={() => downloadFile(`/api/frameworks/${selected.id}/document`, selected.documentName ?? 'framework').catch((err) => toast(errorMessage(err), 'error'))}>Download</button>
                      </p>
                    )}
                    {canManage && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <input type="file" accept=".pdf,.docx,.xlsx,.csv,.png,.jpg,.jpeg" aria-label="Framework supporting document" onChange={(e) => setDocFile(e.target.files?.[0] ?? null)} className="text-[11.5px]" />
                        <Btn variant="secondary" size="sm" icon={Upload} onClick={() => void uploadDocument()} disabled={!docFile || busy === 'doc'}>{busy === 'doc' ? 'Uploading…' : 'Upload document'}</Btn>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'criteria' && (
                <div className="mt-4 space-y-3">
                  {!isDraft && (
                    <div className="rounded-control border border-stone/60 bg-cream/40 px-3 py-2 text-[11.5px] text-muted">
                      This version is {selected.rawStatus.replace('_', ' ')} and is read-only. Create a new draft (clone) to change criteria, sub-criteria or marks. Existing cycles stay linked to this version.
                    </div>
                  )}
                  {selected.rawStatus === 'draft' ? (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11.5px] text-muted">{criteria.length} criteria · {criteria.reduce((a, c) => a + c.subcriteria.length, 0)} sub-criteria · total <strong className="text-charcoal">{totalMarks}</strong> marks {criteriaDirty && <span className="font-semibold text-[#8a6420]">· unsaved changes</span>}</p>
                        <div className="flex flex-wrap gap-1.5">
                          <Btn variant="ghost" size="sm" icon={Plus} onClick={() => { setCriteriaDirty(true); setCriteria((p) => [...p, emptyCriterion()]); }}>Add criterion</Btn>
                          <Btn variant="primary" size="sm" icon={Save} onClick={() => void saveDraft(true)} disabled={busy === 'save-criteria'}>{busy === 'save-criteria' ? 'Saving…' : 'Save criteria'}</Btn>
                        </div>
                      </div>
                      {saveError && <p role="alert" className="rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2 text-[12px] text-wine">{saveError}</p>}
                      {criteria.map((c, ci) => (
                        <div key={ci} className="rounded-control border border-stone/70 bg-cream/25 p-3">
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-display text-[11px] font-bold uppercase tracking-wide text-muted">Criterion {ci + 1}</span>
                            <button type="button" aria-label={`Remove criterion ${c.code || ci + 1}`} className="icon-btn h-7 w-7 text-burgundy" onClick={() => removeCriterion(ci)}><Trash2 size={13} /></button>
                          </div>
                          <div className="mt-1.5 grid gap-2 sm:grid-cols-[80px_1fr_95px_130px]">
                            <label className="block"><span className="field-label">Code</span><input className="input h-8 text-[12px]" value={c.code} onChange={(e) => updateCriterion(ci, { code: e.target.value })} placeholder="C1" /></label>
                            <label className="block"><span className="field-label">Name</span><input className="input h-8 text-[12px]" value={c.name} onChange={(e) => updateCriterion(ci, { name: e.target.value })} /></label>
                            <label className="block"><span className="field-label">Max marks</span><input type="text" inputMode="numeric" className="input h-8 text-[12px]" value={c.maxMarks} onChange={(e) => updateCriterion(ci, { maxMarks: Number(e.target.value) || 0 })} /></label>
                            <label className="block"><span className="field-label">Kind</span>
                              <select className="input h-8 text-[12px]" value={c.kind} onChange={(e) => updateCriterion(ci, { kind: e.target.value as 'program' | 'institution' })}>
                                <option value="program">Program</option><option value="institution">Institution</option>
                              </select>
                            </label>
                          </div>
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            <label className="block"><span className="field-label">Short name</span><input className="input h-8 text-[12px]" value={c.shortName} onChange={(e) => updateCriterion(ci, { shortName: e.target.value })} /></label>
                            <label className="block"><span className="field-label">Reference</span><input className="input h-8 text-[12px]" value={c.reference} onChange={(e) => updateCriterion(ci, { reference: e.target.value })} /></label>
                          </div>
                          <div className="mt-2">
                            <div className="flex items-center justify-between">
                              <span className="field-label mb-0">Sub-criteria ({c.subcriteria.length})</span>
                              <button type="button" className="link inline-flex items-center gap-1 text-[11px]" onClick={() => addSub(ci)}><Plus size={11} /> Add sub-criterion</button>
                            </div>
                            {c.subcriteria.length === 0 ? <p className="mt-1 text-[10.5px] text-muted">No sub-criteria. Optional.</p> : (
                              <ul className="mt-1.5 space-y-1.5">
                                {c.subcriteria.map((s, si) => (
                                  <li key={si} className="grid gap-1.5 sm:grid-cols-[74px_1fr_1fr_auto_auto] sm:items-center">
                                    <input aria-label="Sub-criterion code" className="input h-8 text-[11.5px]" value={s.code} onChange={(e) => updateSub(ci, si, { code: e.target.value })} placeholder="Code" />
                                    <input aria-label="Sub-criterion label" className="input h-8 text-[11.5px]" value={s.label} onChange={(e) => updateSub(ci, si, { label: e.target.value })} placeholder="Label" />
                                    <input aria-label="Sub-criterion hint" className="input h-8 text-[11.5px]" value={s.hint} onChange={(e) => updateSub(ci, si, { hint: e.target.value })} placeholder="Hint (optional)" />
                                    <label className="flex items-center gap-1 text-[10.5px] text-charcoal"><input type="checkbox" checked={s.requiredEvidence} onChange={(e) => updateSub(ci, si, { requiredEvidence: e.target.checked })} /> Evidence required</label>
                                    <button type="button" aria-label="Remove sub-criterion" className="icon-btn h-7 w-7 text-burgundy" onClick={() => removeSub(ci, si)}><Trash2 size={12} /></button>
                                  </li>
                                )                            )}
                              </ul>
                            )}
                          </div>
                          <div className="mt-3 rounded-control border border-stone/60 bg-ivory/70 p-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="field-label mb-0">Typed scoring rules ({(c.rules ?? []).length})</span>
                              <div className="flex flex-wrap gap-1.5">
                                {(['evidence_requirement', 'quantitative', 'qualitative', 'attainment'] as const).map((tp) => (
                                  <button key={tp} type="button" className="link text-[10.5px]" onClick={() => addRule(ci, tp)}>+ {tp.replace('_', ' ')}</button>
                                ))}
                              </div>
                            </div>
                            <p className="mt-1 text-[10.5px] text-muted">Rules are declarative data validated by the server. They cannot contain code or be marked externally validated here.</p>
                            {rulesError[ci] && <p role="alert" className="mt-1 text-[11px] text-wine">{rulesError[ci]}</p>}
                            <textarea
                              aria-label={`Scoring rules JSON for ${c.code || 'criterion'}`}
                              className="input mt-1.5 min-h-[130px] font-mono text-[10.5px]"
                              value={rulesText[ci] ?? JSON.stringify(c.rules ?? [], null, 2)}
                              onChange={(e) => onRulesText(ci, e.target.value)}
                              spellCheck={false}
                            />
                          </div>
                        </div>
                      ))}
                    </>
                  ) : (
                    <ul className="space-y-2">
                      {selected.criteria.map((c) => (
                        <li key={c.code} className="rounded-control border border-stone/70 bg-cream/25 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-display text-[12.5px] font-extrabold text-charcoal"><span className="chip chip-olive mr-2">{c.code}</span>{c.name}</p>
                            <span className="text-[11.5px] font-bold text-charcoal">{c.maxMarks} marks · {c.kind}</span>
                          </div>
                          {c.description && <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{c.description}</p>}
                          {c.subcriteria.length > 0 && (
                            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                              {c.subcriteria.map((s) => (
                                <li key={s.code} className="rounded-control border border-stone/50 bg-ivory px-2.5 py-1.5 text-[11px]">
                                  <span className="font-mono font-bold text-charcoal">{s.code}</span> · {s.label} {s.requiredEvidence && <span className="text-[10px] text-olive-700">(evidence required)</span>}
                                </li>
                              ))}
                            </ul>
                          )}
                          {(c.rules ?? []).length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {(c.rules ?? []).map((r) => <Badge key={r.id} tone="olive">{r.id} · {r.type.replace('_', ' ')} · {r.maxMarks} marks</Badge>)}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {tab === 'impact' && (
                <div className="mt-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11.5px] text-muted">Compare this version against the currently active framework. The preview is advisory and read-only.</p>
                    <Btn variant="secondary" size="sm" icon={GitCompareArrows} onClick={() => void loadImpact()} disabled={busy === 'impact'}>{busy === 'impact' ? 'Calculating…' : 'Preview impact'}</Btn>
                  </div>
                  {!impact ? (
                    <EmptyState icon={GitCompareArrows} title="No impact preview yet" description="Press Preview impact to compare against the active framework, see affected evidence and gaps and view a provisional score estimate." />
                  ) : impact.baseFrameworkId === selected.id ? (
                    <p className="rounded-control border border-stone/60 bg-cream/40 px-3 py-2 text-[11.5px] text-muted">This is the active framework. Select another version to compare it against the active framework.</p>
                  ) : (
                    <>
                      <div className="rounded-control border border-stone/70 bg-cream/30 p-3">
                        <p className="text-[12px] font-bold text-charcoal">Compared with: {impact.baseLabel ?? 'none'} ({impact.totalMarksBase ?? 0} marks) → {impact.targetLabel ?? selected.label} ({impact.totalMarksTarget} marks)</p>
                        <p className="mt-1 text-[11px] leading-relaxed text-muted">{impact.note}</p>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="rounded-control border border-stone/70 bg-cream/25 p-3">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Criteria differences</p>
                          {impact.added.length === 0 && impact.removed.length === 0 && impact.changed.length === 0 ? <p className="mt-1 text-[11.5px] text-muted">No criteria differences.</p> : (
                            <ul className="mt-1.5 space-y-1 text-[11.5px]">
                              {impact.added.map((a) => <li key={`a-${a.code}`} className="text-olive-800">＋ Added {a.code} — {a.name} ({a.maxMarks} marks)</li>)}
                              {impact.removed.map((r) => <li key={`r-${r.code}`} className="text-wine">－ Removed {r.code} — {r.name} ({r.maxMarks} marks)</li>)}
                              {impact.changed.map((c) => (
                                <li key={`c-${c.code}`} className="text-charcoal">
                                  ✎ <strong>{c.code}</strong>: {c.changes.map((ch) => ch.field === 'maxMarks' ? `marks ${ch.from} → ${ch.to}` : ch.field === 'name' ? `name “${ch.from}” → “${ch.to}”` : ch.field === 'kind' ? `kind ${ch.from} → ${ch.to}` : ch.field === 'subcriteriaAdded' ? `sub-criteria added: ${(ch.items as string[]).join(', ')}` : ch.field === 'subcriteriaRemoved' ? `sub-criteria removed: ${(ch.items as string[]).join(', ')}` : ch.field === 'requiredEvidenceChanged' ? 'required-evidence rules changed' : ch.field === 'rulesAdded' ? `rules added: ${(ch.items as string[]).join(', ')}` : ch.field === 'rulesRemoved' ? `rules removed: ${(ch.items as string[]).join(', ')}` : ch.field === 'rulesChanged' ? `rules changed: ${(ch.items as { ruleId: string; fields: string[] }[]).map((r) => `${r.ruleId} (${r.fields.join(', ')})`).join('; ')}` : ch.field).join('; ')}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div className="rounded-control border border-stone/70 bg-cream/25 p-3">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Provisional estimate (advisory only)</p>
                          <div className="mt-1.5 grid grid-cols-2 gap-2 text-[11.5px]">
                            <div><p className="text-muted">Current readiness</p><p className="font-display text-[16px] font-extrabold text-charcoal">{impact.currentEstimate ? `${impact.currentEstimate.readiness}%` : '—'}</p></div>
                            <div><p className="text-muted">Proposed readiness</p><p className="font-display text-[16px] font-extrabold text-charcoal">{impact.proposedEstimate.readiness}%</p></div>
                            <div><p className="text-muted">Current marks</p><p className="font-display text-[16px] font-extrabold text-charcoal">{impact.currentEstimate ? `${impact.currentEstimate.marks} / ${impact.currentEstimate.maxMarks}` : '—'}</p></div>
                            <div><p className="text-muted">Proposed marks</p><p className="font-display text-[16px] font-extrabold text-charcoal">{impact.proposedEstimate.marks} / {impact.proposedEstimate.maxMarks}</p></div>
                          </div>
                          {impact.proposedEstimate.unmappedCriteria.length > 0 && <p className="mt-1.5 text-[10.5px] text-[#8a6420]">Unmapped in new framework (estimated as 0 until data exists): {impact.proposedEstimate.unmappedCriteria.join(', ')}</p>}
                          <p className="mt-1.5 text-[10.5px] text-muted">Estimate only. Stored assessment history and previous cycles are not changed by a framework change.</p>
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="rounded-control border border-stone/70 bg-cream/25 p-3">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Affected evidence ({impact.affectedEvidence.count}, {impact.affectedEvidence.verified} verified)</p>
                          {impact.affectedEvidence.items.length === 0 ? <p className="mt-1 text-[11.5px] text-muted">No evidence records reference changed or removed criteria.</p> : (
                            <ul className="mt-1.5 space-y-1 text-[11px]">
                              {impact.affectedEvidence.items.slice(0, 8).map((d) => <li key={d.id} className="truncate text-charcoal">{d.criterionId} · {d.title} <span className="text-muted">({d.departmentId}, {d.status})</span></li>)}
                            </ul>
                          )}
                        </div>
                        <div className="rounded-control border border-stone/70 bg-cream/25 p-3">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Affected open gaps ({impact.affectedGaps.count})</p>
                          {impact.affectedGaps.items.length === 0 ? <p className="mt-1 text-[11.5px] text-muted">No open gaps reference changed or removed criteria.</p> : (
                            <ul className="mt-1.5 space-y-1 text-[11px]">
                              {impact.affectedGaps.items.slice(0, 8).map((g) => <li key={g.id} className="truncate text-charcoal">{g.id} · {g.criterionId} · {g.title} <span className="text-muted">({g.departmentId})</span></li>)}
                            </ul>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {tab === 'timeline' && (
                <div className="mt-4 space-y-4">
                  <div className="rounded-control border border-stone/70 bg-cream/25 p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Version timeline</p>
                    <ol className="mt-2 space-y-1.5">
                      {[...(list?.items ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((f) => (
                        <li key={f.id} className="flex flex-wrap items-center gap-2 text-[11.5px]">
                          <span className={cn('h-2 w-2 shrink-0 rounded-full', f.isActive ? 'bg-olive-600' : f.rawStatus === 'archived' ? 'bg-stone' : 'bg-gold')} aria-hidden="true" />
                          <span className="font-semibold text-charcoal">{f.label}</span>
                          <Badge tone={STATUS_TONE[f.rawStatus] ?? 'neutral'}>{f.rawStatus.replace('_', ' ')}</Badge>
                          {f.isActive && <Badge tone="sage">active</Badge>}
                          <span className="text-muted">created {fmtDate(f.createdAt)} · effective {f.effectiveDate || '—'}{f.approvedBy ? ` · approved by ${f.approvedBy}` : ''}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                  <div className="rounded-control border border-stone/70 bg-cream/25 p-3">
                    <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted"><History size={12} /> Recorded score calculations (history preserved, never overwritten)</p>
                    {history.length === 0 ? <p className="mt-1 text-[11.5px] text-muted">No score calculations recorded yet.</p> : (
                      <div className="mt-2 overflow-x-auto">
                        <table className="min-w-full text-left text-[11px]">
                          <thead className="text-[10px] uppercase tracking-wide text-muted"><tr><th className="py-1 pr-3 font-semibold">When</th><th className="py-1 pr-3 font-semibold">Kind</th><th className="py-1 pr-3 font-semibold">Framework</th><th className="py-1 pr-3 font-semibold">Readiness</th><th className="py-1 pr-3 font-semibold">Marks</th><th className="py-1 pr-3 font-semibold">By</th></tr></thead>
                          <tbody className="divide-y divide-stone/50">
                            {history.map((h) => (
                              <tr key={h.id}>
                                <td className="py-1.5 pr-3 text-muted">{fmtDateTime(h.createdAt)}</td>
                                <td className="py-1.5 pr-3"><Badge tone={h.kind === 'what_if' ? 'gold' : 'olive'}>{h.kind.replace('_', ' ')}{h.provisional ? ' · provisional' : ''}</Badge></td>
                                <td className="py-1.5 pr-3 font-mono text-charcoal">{list?.items.find((f) => f.id === h.frameworkId)?.label ?? h.frameworkId}</td>
                                <td className="py-1.5 pr-3 font-semibold text-charcoal">{h.readiness}%</td>
                                <td className="py-1.5 pr-3 font-semibold text-charcoal">{h.marks} / {h.maxMarks}</td>
                                <td className="py-1.5 pr-3 text-muted">{h.createdBy}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                  <p className="flex items-start gap-1.5 text-[10.5px] leading-snug text-muted"><ShieldCheck size={12} className="mt-[1px] shrink-0" /> Activating a framework records a new score calculation and leaves all earlier calculations intact.</p>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-charcoal/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="New framework draft">
          <div className="mt-8 w-full max-w-[580px] rounded-panel border border-stone/70 bg-ivory p-5 shadow-[var(--shadow-float)]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-[16px] font-extrabold text-charcoal">New framework draft</h2>
                <p className="mt-0.5 text-[11.5px] text-muted">The selected version is cloned into a draft. The active framework and all assessments stay unchanged.</p>
              </div>
              <button type="button" className="icon-btn h-8 w-8" aria-label="Close" onClick={() => setCreateOpen(false)}><X size={16} /></button>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block sm:col-span-2"><span className="field-label">Label</span><input className="input" value={createForm.label} onChange={(e) => setCreateForm({ ...createForm, label: e.target.value })} placeholder="e.g. NBA Framework 2026 — draft" /></label>
              <label className="block"><span className="field-label">SAR version</span><input className="input" value={createForm.sarVersion} onChange={(e) => setCreateForm({ ...createForm, sarVersion: e.target.value })} /></label>
              <label className="block"><span className="field-label">Effective cycle</span><input className="input" value={createForm.effectiveCycle} onChange={(e) => setCreateForm({ ...createForm, effectiveCycle: e.target.value })} placeholder="e.g. 2026-27" /></label>
              <label className="block sm:col-span-2"><span className="field-label">Clone criteria from</span>
                <select className="input" value={createForm.cloneFromId || list?.activeFrameworkId || ''} onChange={(e) => setCreateForm({ ...createForm, cloneFromId: e.target.value })}>
                  {(list?.items ?? []).map((f) => <option key={f.id} value={f.id}>{f.label} ({f.rawStatus})</option>)}
                </select>
              </label>
              <label className="block sm:col-span-2"><span className="field-label">Source reference {createForm.isDemoConfiguration ? '(optional for demo)' : '(required for official)'}</span><input className="input" value={createForm.sourceReference} onChange={(e) => setCreateForm({ ...createForm, sourceReference: e.target.value })} placeholder="NBA circular or framework document reference" /></label>
              <label className="block sm:col-span-2"><span className="field-label">Publication info</span><input className="input" value={createForm.publicationInfo} onChange={(e) => setCreateForm({ ...createForm, publicationInfo: e.target.value })} /></label>
              <label className="block sm:col-span-2"><span className="field-label">Notes</span><textarea className="input min-h-[60px]" value={createForm.notes} onChange={(e) => setCreateForm({ ...createForm, notes: e.target.value })} /></label>
            </div>
            <label className="mt-3 flex items-start gap-2 text-[11.5px] text-charcoal">
              <input type="checkbox" className="mt-0.5" checked={createForm.isDemoConfiguration} onChange={(e) => setCreateForm({ ...createForm, isDemoConfiguration: e.target.checked })} />
              <span>Demonstration configuration (not the official published framework). Keep this checked unless you are entering an official published framework and its source reference.</span>
            </label>
            {createError && <p role="alert" className="mt-2 rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2 text-[12px] text-wine">{createError}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <Btn variant="ghost" onClick={() => setCreateOpen(false)}>Cancel</Btn>
              <Btn variant="primary" icon={Plus} onClick={() => void createDraft()} disabled={busy === 'create'}>{busy === 'create' ? 'Creating…' : 'Create draft'}</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
