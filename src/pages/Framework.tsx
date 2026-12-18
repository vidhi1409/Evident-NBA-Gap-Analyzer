import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  History,
  Info,
  Layers,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Badge,
  Btn,
  Callout,
  ConfirmDialog,
  Field,
  Modal,
  PageHead,
  SelectInput,
  TextArea,
  TextInput,
} from '../components/ui';
import { useStore } from '../lib/store';
import { cn, fmtDate } from '../lib/utils';
import type { FrameworkVersion } from '../types';

const STATUS_TONE: Record<FrameworkVersion['status'], 'gold' | 'olive' | 'neutral'> = { provisional: 'gold', draft: 'neutral', approved: 'olive' };
const STATUS_LABEL: Record<FrameworkVersion['status'], string> = { provisional: 'Provisional', draft: 'Draft', approved: 'Approved' };

export default function Framework() {
  const { state, currentUser, activateFramework, toast } = useStore();
  const user = currentUser!;
  const [createOpen, setCreateOpen] = useState(false);
  const [activateTarget, setActivateTarget] = useState<FrameworkVersion | null>(null);

  const active = state.frameworkVersions.find((f) => f.id === state.activeFrameworkId) ?? state.frameworkVersions[0] ?? null;
  const sorted = useMemo(() => [...state.frameworkVersions].sort((a, b) => (a.id === state.activeFrameworkId ? -1 : b.id === state.activeFrameworkId ? 1 : b.createdAt.localeCompare(a.createdAt))), [state.frameworkVersions, state.activeFrameworkId]);
  const totalMarks = state.criteria.reduce((a, c) => a + c.maxMarks, 0);

  function confirmActivate() {
    if (!activateTarget) return;
    const target = activateTarget;
    activateFramework(target.id);
    toast(`${target.label} is now the working framework. Criterion weights were not changed.`);
    setActivateTarget(null);
  }

  const confirmationItems = [
    { label: 'Confirm the currently applicable NBA framework and SAR version for diploma engineering', done: false },
    { label: 'Map official criterion titles, sub-criteria and maximum marks to this workspace', done: false },
    { label: 'Configure mandatory eligibility conditions and approved evaluation rules', done: false },
    { label: 'Review and approve attainment calculation rules with the examination cell', done: false },
    { label: 'Set framework status to “Approved” after institutional sign-off', done: false },
  ];

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Administration"
        title="Accreditation framework"
        description="Inspect the working reference framework, its version history and criterion weights. Framework configuration is provisional and explicitly not confirmed as the currently applicable official framework."
        actions={<Btn variant="primary" icon={Plus} onClick={() => setCreateOpen(true)}>New framework configuration</Btn>}
      />

      <Callout tone="warning" title="Framework not confirmed — provisional configuration">
        The nine-criterion, {totalMarks}-mark structure below is a historical diploma engineering reference configuration used for this demonstration. It is <strong className="font-semibold">not confirmed</strong> as the currently applicable official SAR or evaluation framework. Eligibility is not confirmed and is not evaluated. Do not use this configuration for an official submission.
      </Callout>

      {/* Working framework hero */}
      {active ? (
        <section className="card relative overflow-hidden" aria-labelledby="fw-active-title">
          <div className="olive-mesh relative px-5 py-6 text-ivory sm:px-7 sm:py-7">
            <span className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full border border-ivory/10" aria-hidden="true" />
            <span className="pointer-events-none absolute -bottom-24 right-28 h-52 w-52 rounded-full border border-gold/15" aria-hidden="true" />
            <div className="relative flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="eyebrow !text-gold-light">Working framework</p>
                <h2 id="fw-active-title" className="mt-1.5 max-w-2xl font-display text-[24px] font-extrabold leading-tight tracking-[-0.035em] text-ivory sm:text-[29px]">{active.label}</h2>
                <p className="mt-2 text-[12px] text-ivory/70">{active.sarVersion} · Effective cycle {active.effectiveCycle} · Created {fmtDate(active.createdAt)}</p>
              </div>
              <div className="flex flex-col items-start gap-2 sm:items-end">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-olive-950/25 px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[0.11em] text-gold-light">
                  <AlertTriangle size={12} aria-hidden="true" /> {STATUS_LABEL[active.status]} · not confirmed
                </span>
                <span className="rounded-full bg-ivory/10 px-3 py-1.5 text-[10.5px] font-semibold text-ivory/75">Active for demonstration</span>
              </div>
            </div>

            <div className="relative mt-6 grid max-w-2xl grid-cols-3 gap-2.5">
              {[
                ['Criteria configured', String(state.criteria.length)],
                ['Total reference marks', String(totalMarks)],
                ['Eligibility status', 'Not confirmed'],
              ].map(([label, value]) => (
                <div key={label} className="rounded-[12px] border border-ivory/12 bg-ivory/[0.07] px-3.5 py-3">
                  <p className="font-display text-[19px] font-extrabold leading-none tracking-[-0.03em] text-ivory tabular">{value}</p>
                  <p className="mt-1.5 text-[9.5px] font-medium uppercase tracking-[0.08em] text-ivory/60">{label}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-7">
            <p className="max-w-3xl text-[12px] leading-relaxed text-charcoal/80">{active.notes}</p>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-cream px-2.5 py-1 text-[10.5px] font-semibold text-muted"><Clock size={12} aria-hidden="true" /> {fmtDate(active.createdAt)}</span>
          </div>
        </section>
      ) : (
        <Callout tone="danger" title="No framework configured">Add a framework configuration before generating reports.</Callout>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)]">
        {/* Version history */}
        <section className="card overflow-hidden" aria-labelledby="fw-versions-title">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone/60 bg-cream/45 px-5 py-4">
            <div>
              <p className="eyebrow">Configuration history</p>
              <h2 id="fw-versions-title" className="section-title mt-0.5">Framework versions</h2>
              <p className="mt-1 text-[11.5px] text-muted">Activating a version changes the working reference shown in reports and SAR drafts. It does not change criterion weights or make the framework official.</p>
            </div>
            <History size={18} className="mt-1 shrink-0 text-olive-600" aria-hidden="true" />
          </div>
          <ul className="divide-y divide-stone/60">
            {sorted.map((fw) => {
              const isActive = fw.id === state.activeFrameworkId;
              return (
                <li key={fw.id} className={cn('px-5 py-4', isActive && 'bg-olive-50/40')}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="font-display text-[14px] font-extrabold leading-snug text-charcoal">{fw.label}</h3>
                        {isActive && <Badge tone="olive" dot>Working framework</Badge>}
                        <Badge tone={STATUS_TONE[fw.status]}>{STATUS_LABEL[fw.status]}</Badge>
                      </div>
                      <p className="mt-1 text-[11.5px] text-muted">{fw.sarVersion} · Cycle {fw.effectiveCycle} · {fw.totalMarks} marks · Created {fmtDate(fw.createdAt)}</p>
                      <p className="mt-2 max-w-2xl text-[12px] leading-relaxed text-charcoal/80">{fw.notes}</p>
                    </div>
                    <div className="shrink-0">
                      {isActive ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-cream px-2.5 py-1.5 text-[10.5px] font-semibold text-muted"><CheckCircle2 size={12} className="text-forest" aria-hidden="true" /> In use</span>
                      ) : (
                        <Btn variant="secondary" size="sm" onClick={() => setActivateTarget(fw)}>Use as working framework</Btn>
                      )}
                    </div>
                  </div>
                  {fw.status === 'provisional' && (
                    <p className="mt-2.5 flex items-start gap-1.5 text-[10.5px] leading-snug text-[#6d5324]"><AlertTriangle size={12} className="mt-[1px] shrink-0" aria-hidden="true" /> Provisional status: not confirmed as an official framework and not approved for official submission.</p>
                  )}
                  {fw.status === 'draft' && (
                    <p className="mt-2.5 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted"><Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" /> Draft configuration. Using it as the working framework keeps draft status; it is not an approval.</p>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="border-t border-stone/60 bg-cream/35 px-5 py-3 text-[11px] leading-relaxed text-muted">
            Version records are retained so that reports can state which configuration was used. Older versions are never deleted from this list.
          </div>
        </section>

        <div className="space-y-5">
          {/* Confirmation checklist */}
          <section className="card p-5" aria-labelledby="fw-confirm-title">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Official confirmation</p>
                <h2 id="fw-confirm-title" className="section-title mt-0.5">What is still pending</h2>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted">The following steps require authorised institutional input outside this prototype. They cannot be completed by a toggle.</p>
              </div>
              <ShieldCheck size={18} className="mt-1 shrink-0 text-gold-dark" aria-hidden="true" />
            </div>
            <ul className="mt-4 space-y-2">
              {confirmationItems.map((item) => (
                <li key={item.label} className="flex items-start gap-2.5 rounded-[12px] border border-stone/65 bg-cream/35 px-3 py-2.5">
                  <span className="mt-[1px] flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-gold/50 bg-gold-light/40 text-gold-dark"><Clock size={11} aria-hidden="true" /></span>
                  <span className="text-[11.5px] leading-snug text-charcoal/80">{item.label}</span>
                </li>
              ))}
            </ul>
            <div className="mt-4 rounded-[13px] border border-gold/30 bg-gold-light/25 px-3.5 py-3">
              <p className="flex items-start gap-2 text-[11px] leading-relaxed text-[#6d5324]">
                <AlertTriangle size={13} className="mt-[2px] shrink-0" aria-hidden="true" />
                <span><strong className="font-bold">Eligibility is not confirmed.</strong> Mandatory eligibility conditions and approved evaluation rules are not configured, so eligibility is not evaluated anywhere in this prototype.</span>
              </p>
            </div>
          </section>

          <div className="flex items-start gap-2.5 rounded-[14px] border border-stone/65 bg-ivory/70 px-4 py-3 text-[11px] leading-relaxed text-muted">
            <Info size={14} className="mt-[2px] shrink-0 text-olive-600" aria-hidden="true" />
            <span>Signed in as <strong className="font-semibold text-charcoal">{user.name}</strong>. Creating a configuration or activating a version is recorded in the audit trail with your name and timestamp.</span>
          </div>
        </div>
      </div>

      {/* Criterion weights read-only */}
      <section className="card overflow-hidden" aria-labelledby="fw-weights-title">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone/60 bg-cream/45 px-5 py-4">
          <div>
            <p className="eyebrow">Reference structure</p>
            <h2 id="fw-weights-title" className="section-title mt-0.5">Criterion weights</h2>
            <p className="mt-1 text-[11.5px] text-muted">Read-only in this prototype. Criterion weights are taken from the provisional reference structure and are not editable.</p>
          </div>
          <Badge tone="neutral">Read-only</Badge>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table min-w-[720px]">
            <thead>
              <tr>
                <th scope="col">Criterion</th>
                <th scope="col">Level</th>
                <th scope="col" className="text-right">Maximum marks</th>
                <th scope="col" className="text-right">Share of total</th>
                <th scope="col">Reference note</th>
              </tr>
            </thead>
            <tbody>
              {state.criteria.map((c) => (
                <tr key={c.id}>
                  <td>
                    <span className="flex items-center gap-2">
                      <span className="flex h-7 w-8 items-center justify-center rounded-[8px] bg-olive-50 font-display text-[11px] font-extrabold text-olive-800">{c.id}</span>
                      <span className="font-semibold text-charcoal">{c.name}</span>
                    </span>
                  </td>
                  <td><Badge tone={c.kind === 'institution' ? 'sage' : 'neutral'}>{c.kind === 'institution' ? 'Institution' : 'Program'}</Badge></td>
                  <td className="text-right font-display font-extrabold tabular">{c.maxMarks}</td>
                  <td className="text-right tabular text-charcoal/80">{Math.round((c.maxMarks / totalMarks) * 100)}%</td>
                  <td className="text-[11.5px] text-muted">{c.reference}</td>
                </tr>
              ))}
              <tr className="bg-cream/50 font-semibold">
                <td>Total</td>
                <td className="text-[11.5px] text-muted">9 criteria</td>
                <td className="text-right font-display font-extrabold tabular">{totalMarks}</td>
                <td className="text-right tabular">100%</td>
                <td className="text-[11.5px] text-muted">Provisional reference structure — not an official score</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="flex items-start gap-2 border-t border-stone/60 bg-cream/35 px-5 py-3 text-[11px] leading-relaxed text-muted">
          <Layers size={13} className="mt-[2px] shrink-0" aria-hidden="true" />
          <span>Editing criterion weights, importing an official SAR framework, configuring eligibility rules and approving attainment methods are pending. Only framework metadata and the working version can be changed here.</span>
        </div>
      </section>

      <CreateFrameworkModal open={createOpen} onClose={() => setCreateOpen(false)} />
      <ConfirmDialog
        open={Boolean(activateTarget)}
        onClose={() => setActivateTarget(null)}
        onConfirm={confirmActivate}
        title="Use this version as the working framework?"
        description={activateTarget ? `“${activateTarget.label}” will become the working reference shown in reports and SAR drafts. Its status stays “${STATUS_LABEL[activateTarget.status]}”, criterion weights do not change, and the framework remains not confirmed as official.` : ''}
        confirmLabel="Use as working framework"
      />
    </div>
  );
}

function CreateFrameworkModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, addFrameworkVersion, toast } = useStore();
  const [label, setLabel] = useState('');
  const [sarVersion, setSarVersion] = useState('');
  const [effectiveCycle, setEffectiveCycle] = useState('2026–27');
  const [notes, setNotes] = useState('');
  const [activate, setActivate] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const totalMarks = state.criteria.reduce((a, c) => a + c.maxMarks, 0);

  function reset() {
    setLabel('');
    setSarVersion('');
    setEffectiveCycle('2026–27');
    setNotes('');
    setActivate(false);
    setErrors({});
  }

  function close() {
    reset();
    onClose();
  }

  function submit() {
    const next: Record<string, string> = {};
    if (label.trim().length < 4) next.label = 'Enter a configuration name (at least 4 characters).';
    else if (state.frameworkVersions.some((f) => f.label.toLowerCase() === label.trim().toLowerCase())) next.label = 'A configuration with this name already exists.';
    if (sarVersion.trim().length < 2) next.sarVersion = 'Enter the SAR reference version, e.g. “SAR 2023 — reference extract”.';
    if (effectiveCycle.trim().length < 4) next.effectiveCycle = 'Enter the effective academic cycle, e.g. 2026–27.';
    if (notes.trim().length < 10) next.notes = 'Add a short note explaining the source and intended use of this configuration.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    addFrameworkVersion({ label: label.trim(), sarVersion: sarVersion.trim(), effectiveCycle: effectiveCycle.trim(), notes: notes.trim(), activate });
    toast(`${label.trim()} was created as a ${activate ? 'provisional working' : 'draft'} configuration. It is not an approved framework.`);
    reset();
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="New framework configuration"
      description="Add a named reference configuration for demonstration. Criterion weights stay fixed at the current reference structure; this does not approve the framework or confirm eligibility."
      size="lg"
      footer={
        <>
          <Btn variant="ghost" onClick={close}>Cancel</Btn>
          <Btn variant="primary" icon={Plus} onClick={submit}>Create configuration</Btn>
        </>
      }
    >
      <div className="space-y-3.5">
        <Field label="Configuration name" htmlFor="fw-label" required error={errors.label}>
          <TextInput id="fw-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Reference Framework v2.5 (review draft)" autoComplete="off" />
        </Field>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="SAR reference version" htmlFor="fw-sar" required error={errors.sarVersion}>
            <TextInput id="fw-sar" value={sarVersion} onChange={(e) => setSarVersion(e.target.value)} placeholder="e.g. SAR 2023 — reference extract" autoComplete="off" />
          </Field>
          <Field label="Effective cycle" htmlFor="fw-cycle" required error={errors.effectiveCycle}>
            <TextInput id="fw-cycle" value={effectiveCycle} onChange={(e) => setEffectiveCycle(e.target.value)} placeholder="e.g. 2026–27" autoComplete="off" />
          </Field>
        </div>
        <Field label="Source and intended use" htmlFor="fw-notes" required error={errors.notes}>
          <TextArea id="fw-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="State where this configuration comes from and why it is provisional, draft or approved." className="min-h-[84px] text-[12.5px]" />
        </Field>
        <label className="flex cursor-pointer items-start gap-2.5 rounded-[13px] border border-stone/65 bg-cream/40 px-3.5 py-3">
          <input type="checkbox" checked={activate} onChange={(e) => setActivate(e.target.checked)} className="mt-[2px] h-4 w-4" style={{ accentColor: '#556B2F' }} />
          <span>
            <span className="block text-[12.5px] font-semibold text-charcoal">Use this configuration as the working framework now</span>
            <span className="mt-0.5 block text-[11px] leading-snug text-muted">If checked, the new configuration is created with provisional status and becomes active immediately. If unchecked, it is saved as a draft. Either way, it remains not confirmed as an official framework.</span>
          </span>
        </label>
        <Callout tone="info" title="What is fixed in this prototype">
          Criterion weights ({totalMarks} marks across {state.criteria.length} criteria), sub-item checklists and attainment rule wording are not editable here. To change those, an institutional framework configuration feature must be implemented in a later version.
        </Callout>
      </div>
    </Modal>
  );
}
