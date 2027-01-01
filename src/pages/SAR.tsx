import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Info,
  ListChecks,
  PenLine,
  Save,
  Sparkles,
} from 'lucide-react';
import { Badge, Btn, Callout, PageHead, ProgressBar, SelectInput, TextArea } from '../components/ui';
import { useStore } from '../lib/store';
import { cn, downloadBlob, fmtDate, fmtDateTime, localDateIso, priorityLabel } from '../lib/utils';
import type { AppState, Criterion, DerivedMetrics, Gap, User } from '../types';

function buildSarDraft(state: AppState, metrics: DerivedMetrics, c: Criterion, user: User) {
  const verified = state.docs.filter((d) => d.criterionId === c.id && d.status === 'verified');
  const pending = state.docs.filter((d) => d.criterionId === c.id && d.status === 'review');
  const openGaps = state.gaps
    .filter((g) => g.criterionId === c.id && g.status !== 'resolved')
    .sort((a, b) => (a.priority === b.priority ? b.marksPotential - a.marksPotential : priorityLabel(a.priority).localeCompare(priorityLabel(b.priority))));
  const resolvedGaps = state.gaps.filter((g) => g.criterionId === c.id && g.status === 'resolved');
  const coverage = metrics.criterionCoverage[c.id];
  const estimate = metrics.criterionScores[c.id];
  const inReach = openGaps.reduce((a, g) => a + g.marksPotential, 0);
  const framework = state.frameworkVersions.find((f) => f.id === state.activeFrameworkId);
  const scopeNote = c.kind === 'institution' ? 'This is an institution-level criterion, shared across all programs and counted once in overall readiness.' : 'This is a program-level criterion. Coverage is an average across the five demonstration departments; department-level evidence is recorded separately in the coverage matrix.';

  const evidenceLines = verified.length
    ? verified.map((d) => `- ${d.title} (${d.id}) | ${d.fileName} | ${d.criterionId} - ${d.subItem} | verified by ${d.reviewer ?? d.uploadedBy} | evidence date ${d.evidenceDate}`).join('\n')
    : '- [No verified evidence is recorded for this criterion in the current workspace. Insert approved evidence references before use.]';

  const pendingLines = pending.length
    ? pending.map((d) => `- ${d.title} (${d.fileName}) - awaiting human classification review; not counted as verified.`).join('\n')
    : '- None at the reporting date.';

  const gapLines = openGaps.length
    ? openGaps
        .map(
          (g: Gap) =>
            `- ${g.id} - ${g.title} [${priorityLabel(g.priority)} priority | ${g.departmentId === 'INST' ? 'Institution-wide' : g.departmentId} | illustrative marks potential +${g.marksPotential} | due ${fmtDate(g.dueDate)} | owner: ${g.assignedTo ?? g.owner}]\n  Current condition: ${g.currentCondition}\n  Corrective action: ${g.recommendedAction}`,
        )
        .join('\n')
    : '- No open gaps are recorded for this criterion. Keep the evidence index current and re-check before submission.';

  const resolvedLine = resolvedGaps.length
    ? `Resolved gaps recorded for this criterion: ${resolvedGaps.map((g) => `${g.id} (${g.title})`).join('; ')}.`
    : 'No gaps have been resolved for this criterion in the demonstration history.';

  const co2Gap = state.gaps.find((g) => g.id === 'G-001');
  const co2Corrected = Boolean(state.docs.find((d) => d.supportsGapId === 'G-001' && d.status === 'verified')) || co2Gap?.status === 'resolved';
  let liveExample = '';
  if (c.id === 'C3') {
    liveExample = co2Corrected
      ? '\nFor the Semester 4 Data Structures attainment workbook, CO2 was recalculated at 82% using the approved weighted method, with a signed calculation note attached. The earlier discrepancy is corrected and the replacement evidence is linked to gap G-001.'
      : '\nFor the Semester 4 Data Structures attainment workbook, the reported CO2 value of 82% did not reconcile with the weighted recalculation of 68%. Gap G-001 remains open until a corrected workbook with a signed calculation note is uploaded, verified and linked as replacement evidence.';
  }
  if (c.id === 'C6') {
    const conflict = state.conflictGroups.find((g) => g.id === 'CG-002');
    liveExample = conflict?.status === 'resolved'
      ? '\nThe Computer laboratory inventory conflict has been resolved in the workspace: the 2025 revision (v2) is retained and verified against the fixed-asset register, while the 2024 sheet is archived with its history preserved.'
      : '\nA version conflict remains open between the 2024 and 2025 Computer laboratory inventories. The 2025 revision lists 14 additional desktops and 4 GPU workstations and matches the fixed-asset register; the recommended action is to retain and verify v2 and archive the older sheet without deleting history.';
  }
  if (c.id === 'C8') {
    const feedback = state.docs.find((d) => d.id === 'd-entc-feedback');
    liveExample = feedback && feedback.status !== 'verified'
      ? `\nThe E&TC student feedback file (${feedback.fileName}) remains in the review queue at ${feedback.confidence}% stored classification score. It is not counted as verified evidence, and action-taken records should be checked before the claim is strengthened.`
      : '\nStudent feedback records have been reviewed and verified in the current workspace; action-taken records should be sampled against the feedback themes.';
  }

  const narrative = [
    `Under Criterion ${c.id} - ${c.name}, ${state.settings.institutionName?.trim() || 'the institution'} currently reports ${coverage}% verified evidence coverage across the ${c.kind === 'institution' ? 'institution' : 'participating departments'}. The illustrative internal estimate for this criterion is ${estimate} out of ${c.maxMarks} marks. This estimate is an internal preparation aid and must not be presented as an official NBA score.`,
    `The verified evidence base for this criterion contains ${verified.length} record${verified.length === 1 ? '' : 's'}: ${verified.length ? verified.slice(0, 4).map((d) => d.title).join('; ') + (verified.length > 4 ? `; and ${verified.length - 4} further verified record${verified.length - 4 === 1 ? '' : 's'}` : '') : '[insert approved evidence references]'}.${liveExample}`,
    openGaps.length
      ? `${openGaps.length} gap${openGaps.length === 1 ? '' : 's'} remain open, with up to +${inReach} illustrative marks in reach if resolved within the criterion cap. The draft narrative therefore does not claim full compliance for this criterion. Priority actions: ${openGaps.slice(0, 3).map((g) => `${g.id} - ${g.title}`).join('; ')}.`
      : 'No open gaps are recorded for this criterion in the workspace. The narrative should still be checked against approved institutional data and current framework requirements.',
    'Where the evidence base is partial or still under review, insert an explicit improvement commitment with an owner and date rather than asserting that the requirement is fully met.',
  ].join('\n\n');

  const checklist = [
    ...c.checklist.map((item) => `- ${item.label} (${item.id})`),
    '- [ ] Confirm every figure against approved institutional records before submission.',
    '- [ ] Replace provisional framework wording with the currently applicable official SAR / evaluation framework once confirmed.',
    '- [ ] Confirm eligibility separately; illustrative marks do not establish eligibility.',
  ].join('\n');

  return [
    `SAR DRAFT - CRITERION ${c.id}: ${c.name.toUpperCase()}`,
    'AI-assisted draft - requires human verification before any use.',
    `Institution: ${state.settings.institutionName?.trim() || 'Institution'} | Academic year: ${state.selectedAcademicYear.replace('-', '-')} | Prepared by: ${user.name} (${user.title})`,
    `Framework: ${framework?.label ?? 'Not configured'} - status: ${framework?.status ?? 'not configured'} (provisional, not confirmed)`,
    '',
    '1. CRITERION REQUIREMENT',
    `${c.id} - ${c.name} (maximum ${c.maxMarks} marks, ${c.kind}-level criterion).`,
    `Reference under provisional framework: ${c.reference}.`,
    c.description,
    scopeNote,
    '',
    '2. CURRENT POSITION IN THE WORKSPACE',
    `- Verified evidence coverage: ${coverage}%`,
    `- Illustrative marks estimate: ${estimate} / ${c.maxMarks} (estimate only; not an official score)`,
    `- Verified evidence records: ${verified.length}`,
    `- Records awaiting human review (not counted): ${pending.length}`,
    `- Open gaps: ${openGaps.length} | Illustrative marks in reach within cap: +${inReach}`,
    `- Resolved gaps: ${resolvedGaps.length}`,
    '- Eligibility: not confirmed; it must be evaluated separately under the active framework.',
    '',
    '3. VERIFIED EVIDENCE REFERENCES',
    evidenceLines,
    '',
    'Records awaiting human review:',
    pendingLines,
    '',
    '4. GAPS, CAUSES AND CORRECTIVE ACTIONS',
    gapLines,
    '',
    resolvedLine,
    '',
    '5. SUGGESTED CRITERION NARRATIVE',
    narrative,
    '',
    '6. CRITERION CHECKLIST AND HUMAN REVIEW',
    checklist,
    '',
    '7. SOURCE RECORDS',
    `Workspace snapshot used: live values at preparation time (reporting date ${fmtDate(localDateIso())}).`,
    'Evidence Library and Classification Review hold the source records named above. Supporting department records are available in the coverage matrix.',
  ].join('\n');
}

export default function SAR() {
  const { state, metrics, currentUser, saveSarDraft, toast } = useStore();
  const user = currentUser!;
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useState<string>('C3');
  const criterion = state.criteria.find((c) => c.id === selectedId) ?? state.criteria[0];
  const selectedGapDefault = 'C3';

  const savedDraft = state.sarDrafts.find((d) => d.criterionId === criterion.id);
  const [texts, setTexts] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const d of state.sarDrafts) initial[d.criterionId] = d.text;
    return initial;
  });
  const text = texts[criterion.id] ?? savedDraft?.text ?? '';
  const savedText = savedDraft?.text ?? '';
  const dirty = text !== savedText;
  const words = useMemo(() => text.trim().split(/\s+/).filter(Boolean).length, [text]);

  const evidenceDocs = useMemo(
    () => state.docs.filter((d) => d.criterionId === criterion.id && d.status !== 'archived' && d.status !== 'rejected').sort((a, b) => (a.status === b.status ? b.uploadedAt.localeCompare(a.uploadedAt) : a.status === 'verified' ? -1 : 1)),
    [state.docs, criterion.id],
  );
  const openGaps = useMemo(
    () => state.gaps.filter((g) => g.criterionId === criterion.id && g.status !== 'resolved'),
    [state.gaps, criterion.id],
  );

  function pick(id: string) {
    setSelectedId(id);
  }

  function generate() {
    const draft = buildSarDraft(state, metrics, criterion, user);
    setTexts((prev) => ({ ...prev, [criterion.id]: draft }));
    toast(`Draft generated for ${criterion.id}. Review every line before saving or using it.`, 'info');
  }

  async function copyDraft() {
    if (!text.trim()) {
      toast('Generate or write a draft before copying.', 'info');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast('Draft copied to the clipboard.');
    } catch {
      toast('Clipboard access was unavailable. Select the text and copy it manually.', 'error');
    }
  }

  function downloadDraft() {
    if (!text.trim()) {
      toast('Generate or write a draft before downloading.', 'info');
      return;
    }
    downloadBlob(`Evident_SAR_Draft_${criterion.id}_${state.selectedAcademicYear}.txt`, text, 'text/plain;charset=utf-8');
    toast(`SAR draft for ${criterion.id} downloaded as a text file.`);
  }

  function save() {
    if (!text.trim()) return;
    saveSarDraft(criterion.id, text);
    setTexts((prev) => ({ ...prev, [criterion.id]: text }));
    toast(`Draft saved for ${criterion.id}. It remains marked as requiring human review.`);
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Progress & reporting"
        title="SAR draft assistant"
        description="Build a criterion-wise Self-Assessment Report narrative grounded in verified evidence, recorded gaps and current readiness. Every draft is an editable aid, not an approved submission."
        actions={<Badge tone="gold" dot className="bg-ivory/80">AI-assisted · human review required</Badge>}
      />

      <Callout tone="warning" title="Drafting aid only — not an approved SAR submission">
        Generated language comes from a deterministic draft builder that reads the current workspace. It does not call a live AI model. The framework is provisional, marks are illustrative, and eligibility is not confirmed. A human must verify every figure and claim against approved institutional records before any official use.
      </Callout>

      <div className="grid items-start gap-5 xl:grid-cols-[300px_minmax(0,1fr)]">
        {/* Criterion list */}
        <aside className="space-y-4 xl:sticky xl:top-24">
          <section className="card overflow-hidden" aria-labelledby="sar-criteria-title">
            <div className="border-b border-stone/60 bg-cream/45 px-4 py-3.5">
              <p className="eyebrow">Criterion drafts</p>
              <h2 id="sar-criteria-title" className="section-title mt-0.5">Choose a criterion</h2>
              <p className="mt-1 text-[11.5px] text-muted">Nine narratives · {state.sarDrafts.length} saved draft{state.sarDrafts.length === 1 ? '' : 's'}</p>
            </div>
            <ul className="max-h-[460px] space-y-1 overflow-y-auto p-2.5">
              {state.criteria.map((c) => {
                const active = c.id === criterion.id;
                const saved = state.sarDrafts.find((d) => d.criterionId === c.id);
                const workingDirty = (texts[c.id] ?? saved?.text ?? '') !== (saved?.text ?? '');
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => pick(c.id)}
                      aria-current={active ? 'true' : undefined}
                      className={cn(
                        'w-full rounded-control border px-3 py-2.5 text-left transition-all duration-200',
                        active ? 'border-olive-400 bg-olive-50 shadow-[0_8px_20px_-18px_rgba(65,79,43,0.9)] ring-1 ring-olive-500/15' : 'border-transparent hover:border-stone/70 hover:bg-cream/60',
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span className={cn('flex h-7 w-8 shrink-0 items-center justify-center rounded-control font-display text-[11px] font-extrabold', active ? 'bg-olive-600 text-ivory' : 'bg-linen text-olive-800')}>{c.id}</span>
                        <div className="min-w-0 flex-1">
                          <p className={cn('truncate font-display text-[12px] font-bold leading-tight', active ? 'text-olive-900' : 'text-charcoal')}>{c.shortName}</p>
                          <p className="mt-0.5 text-[10px] text-muted">{metrics.criterionCoverage[c.id]}% coverage · {c.maxMarks} marks</p>
                        </div>
                        {saved ? (
                          <span className={cn('h-2 w-2 shrink-0 rounded-full', workingDirty ? 'bg-gold' : 'bg-forest')} title={workingDirty ? 'Unsaved changes' : 'Draft saved'} aria-label={workingDirty ? 'Unsaved changes' : 'Draft saved'} />
                        ) : workingDirty ? (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-gold" title="Unsaved draft" aria-label="Unsaved draft" />
                        ) : null}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-stone/60 bg-cream/35 px-4 py-3 text-[10.5px] leading-relaxed text-muted">
              Saved drafts persist in the workspace. Green dot = saved; gold dot = unsaved changes.
            </div>
          </section>
        </aside>

        {/* Editor */}
        <div className="min-w-0 space-y-5">
          <section className="card overflow-hidden" aria-labelledby="sar-editor-title">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone/65 bg-cream/40 px-5 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="olive">{criterion.id}</Badge>
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted">{criterion.kind === 'institution' ? 'Institution-level criterion' : 'Program-level criterion'} · {criterion.maxMarks} marks</span>
                </div>
                <h2 id="sar-editor-title" className="mt-1.5 font-display text-[20px] font-extrabold leading-snug tracking-[-0.025em] text-charcoal">{criterion.name}</h2>
                <p className="mt-1 text-[11.5px] text-muted">{criterion.reference}</p>
              </div>
              <div className="w-full max-w-[190px] shrink-0 rounded-control border border-stone/65 bg-ivory px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px]"><span className="text-muted">Verified coverage</span><span className="font-display text-[14px] font-extrabold text-charcoal tabular">{metrics.criterionCoverage[criterion.id]}%</span></div>
                <ProgressBar value={metrics.criterionCoverage[criterion.id]} className="mt-2" height="h-1.5" label={`${criterion.id} verified coverage ${metrics.criterionCoverage[criterion.id]} percent`} />
                <p className="mt-1.5 text-[10px] text-muted">Illustrative estimate {metrics.criterionScores[criterion.id]} / {criterion.maxMarks}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b border-stone/60 px-5 py-3">
              <Btn variant="primary" size="sm" icon={Sparkles} onClick={generate}>{text.trim() ? 'Regenerate draft' : 'Generate draft from workspace'}</Btn>
              <Btn variant="secondary" size="sm" icon={Copy} onClick={copyDraft} disabled={!text.trim()}>Copy text</Btn>
              <Btn variant="secondary" size="sm" icon={Download} onClick={downloadDraft} disabled={!text.trim()}>Download .txt</Btn>
              <span className="ml-auto flex items-center gap-2 text-[11px]">
                {dirty ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-gold-light/45 px-2.5 py-1 font-semibold text-[#6d5324]"><span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" /> Unsaved changes</span>
                ) : savedDraft ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-sage/50 px-2.5 py-1 font-semibold text-forest"><CheckCircle2 size={12} aria-hidden="true" /> Saved draft</span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-linen px-2.5 py-1 font-semibold text-muted">No saved draft yet</span>
                )}
              </span>
            </div>

            <div className="p-4 sm:p-5">
              <label htmlFor="sar-editor" className="sr-only">SAR narrative draft for {criterion.id}</label>
              <TextArea
                id="sar-editor"
                value={text}
                onChange={(e) => setTexts((prev) => ({ ...prev, [criterion.id]: e.target.value }))}
                placeholder={`No draft for ${criterion.id} yet. Choose “Generate draft from workspace” to build a structured, evidence-grounded starting point — or write directly here. Every generated line must be verified by a human.`}
                className="min-h-[520px] resize-y bg-ivory font-body text-[13px] leading-[1.8] text-charcoal"
                spellCheck
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-[11px] text-muted">
                  <span className="font-semibold text-charcoal tabular">{words}</span> words · <span className="tabular">{text.length}</span> characters
                  {savedDraft && (
                    <span className="ml-2 inline-flex items-center gap-1"><CheckCircle2 size={11} className="text-forest" aria-hidden="true" /> Last saved {fmtDateTime(savedDraft.updatedAt)} by {savedDraft.updatedBy}</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Btn variant="ghost" size="sm" onClick={() => { setTexts((prev) => ({ ...prev, [criterion.id]: savedText })); toast(dirty ? 'Unsaved edits discarded. Loaded the last saved draft.' : 'No unsaved edits to discard.', 'info'); }} disabled={!dirty}>Discard changes</Btn>
                  <Btn variant="primary" icon={Save} onClick={save} disabled={!text.trim() || !dirty}>{dirty ? 'Save draft' : savedDraft ? 'Saved' : 'Save draft'}</Btn>
                </div>
              </div>
              <p className="mt-2 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
                <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
                Saving stores the narrative as a draft marked “requires human review” and records an audit event with the word count. It does not mark the criterion compliant or confirm eligibility.
              </p>
            </div>
          </section>

          {/* Supporting evidence and gaps */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card p-5" aria-labelledby="sar-evidence-title">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">Evidence references</p>
                  <h2 id="sar-evidence-title" className="section-title mt-0.5">Records for {criterion.id}</h2>
                  <p className="mt-1 text-[11.5px] text-muted">{evidenceDocs.filter((d) => d.status === 'verified').length} verified · {evidenceDocs.filter((d) => d.status === 'review').length} awaiting review</p>
                </div>
                <FileText size={18} className="mt-1 shrink-0 text-olive-600" aria-hidden="true" />
              </div>
              {evidenceDocs.length === 0 ? (
                <p className="mt-4 rounded-control border border-dashed border-stone bg-cream/40 px-3.5 py-4 text-[11.5px] text-muted">No current evidence records are mapped to {criterion.id}. The generated draft states this openly and uses a placeholder.</p>
              ) : (
                <ul className="mt-3 space-y-1.5">
                  {evidenceDocs.slice(0, 6).map((d) => (
                    <li key={d.id}>
                      <button type="button" onClick={() => navigate(`/evidence?doc=${d.id}`)} className="flex w-full items-start justify-between gap-3 rounded-control px-2.5 py-2 text-left transition-colors hover:bg-cream/65">
                        <span className="min-w-0">
                          <span className="block text-[12px] font-semibold leading-snug text-charcoal">{d.title}</span>
                          <span className="mt-0.5 block break-all text-[10.5px] text-muted">{d.fileName} · v{d.version}</span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <span className={cn('rounded-full px-2 py-0.5 text-[9.5px] font-bold', d.status === 'verified' ? 'bg-sage/55 text-forest' : 'bg-gold-light/55 text-[#6d5324]')}>{d.status === 'verified' ? 'Verified' : 'In review'}</span>
                          <ArrowUpRight size={12} className="text-muted/60" aria-hidden="true" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {evidenceDocs.length > 6 && <p className="mt-2 px-2 text-[10.5px] text-muted">Plus {evidenceDocs.length - 6} more record{evidenceDocs.length - 6 === 1 ? '' : 's'} in the Evidence Library.</p>}
            </section>

            <section className="card p-5" aria-labelledby="sar-gaps-title">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">Corrective actions</p>
                  <h2 id="sar-gaps-title" className="section-title mt-0.5">Open gaps for {criterion.id}</h2>
                  <p className="mt-1 text-[11.5px] text-muted">{openGaps.length} open · {openGaps.reduce((a, g) => a + g.marksPotential, 0)} illustrative marks in reach</p>
                </div>
                <AlertTriangle size={18} className="mt-1 shrink-0 text-terracotta" aria-hidden="true" />
              </div>
              {openGaps.length === 0 ? (
                <p className="mt-4 rounded-control border border-dashed border-stone bg-cream/40 px-3.5 py-4 text-[11.5px] text-muted">No open gaps are recorded for {criterion.id}. Confirm that evidence is still current before relying on this in the narrative.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {openGaps.slice(0, 4).map((g) => (
                    <li key={g.id}>
                      <button type="button" onClick={() => navigate(`/gaps?gap=${g.id}`)} className="w-full rounded-control border border-stone/65 bg-cream/35 px-3 py-2.5 text-left transition-colors hover:border-olive-200 hover:bg-olive-50/40">
                        <span className="flex items-start justify-between gap-2">
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-1.5"><span className="chip chip-neutral bg-ivory font-display">{g.id}</span><span className="chip chip-neutral bg-ivory">{g.departmentId === 'INST' ? 'Institution' : g.departmentId}</span><span className="text-[10px] font-semibold text-muted">Due {fmtDate(g.dueDate)}</span></span>
                            <span className="mt-1 block text-[12px] font-semibold leading-snug text-charcoal">{g.title}</span>
                          </span>
                          <span className="shrink-0 font-display text-[12px] font-extrabold text-olive-700 tabular">+{g.marksPotential}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="card p-5" aria-labelledby="sar-review-title">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-gold-light/45 text-gold-dark"><ListChecks size={17} aria-hidden="true" /></span>
              <div>
                <h2 id="sar-review-title" className="section-title">Before this draft is used</h2>
                <p className="mt-1 text-[12px] leading-relaxed text-muted">A coordinator or HOD should verify each item. Evident does not approve SAR narratives, score them or submit them anywhere.</p>
              </div>
            </div>
            <ul className="mt-4 grid gap-2 text-[12px] leading-relaxed text-charcoal/85 sm:grid-cols-2">
              {[
                'Confirm every number against approved institutional records; illustrative marks are not official scores.',
                'Attach or reference only verified evidence, and label records still under review as unverified.',
                'Replace provisional framework wording with the currently applicable official SAR framework once confirmed.',
                'Keep corrective commitments for open gaps explicit, with an owner and target date.',
                'Remove any placeholder or unsupported claim before sharing the narrative.',
                'Confirm eligibility separately; this draft does not evaluate eligibility.',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2 rounded-control bg-cream/45 px-3 py-2.5">
                  <PenLine size={13} className="mt-[3px] shrink-0 text-olive-600" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <span className="sr-only">{selectedGapDefault}</span>
    </div>
  );
}
