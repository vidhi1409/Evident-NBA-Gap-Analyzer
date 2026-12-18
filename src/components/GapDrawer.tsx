import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Info,
  Link2,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  UserCheck,
} from 'lucide-react';
import { CRITERION_MAP } from '../data/seed';
import { gapCanResolve, useStore } from '../lib/store';
import { categoryLabel, fmtDate, fmtDateTime } from '../lib/utils';
import type { Gap } from '../types';
import {
  Badge,
  Btn,
  Callout,
  CheckItem,
  DocStatusBadge,
  Drawer,
  FileTypeIcon,
  InfoRow,
  PriorityBadge,
  SelectInput,
  Tooltip,
} from './ui';

function deptLabel(id: string) {
  return id === 'INST' ? 'Institution-wide' : id;
}

export default function GapDrawer({ gap, onClose }: { gap: Gap | null; onClose: () => void }) {
  const { state, currentUser, assignGap, linkReplacementDoc, resolveGap, toast } = useStore();
  const navigate = useNavigate();
  const user = currentUser!;
  const isHod = user.role === 'hod';
  const isCoord = user.role === 'coordinator';
  const [assignee, setAssignee] = useState('');
  const [dueDate, setDueDate] = useState('');

  const gid = gap?.id;
  const gAssigned = gap?.assignedTo;
  const gDue = gap?.dueDate;
  useEffect(() => {
    if (gap) {
      setAssignee(gap.assignedTo ?? '');
      setDueDate(gap.dueDate);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gid, gAssigned, gDue]);

  const check = gap ? gapCanResolve(state, gap) : null;
  const replacementDoc = check?.linkedDoc ?? null;
  const linkedVerifiedDoc = gap ? state.docs.find((d) => d.status === 'verified' && d.supportsGapId === gap.id) : null;

  const assigneeOptions = useMemo(() => {
    if (!gap) return [];
    const strip = (n: string) => n.replace(/^Prof\.\s*/, '');
    if (gap.departmentId === 'INST') {
      return state.users.filter((u) => u.status === 'active' && (u.role === 'admin' || u.role === 'coordinator')).map((u) => u.name);
    }
    const list = state.users.filter((u) => u.status === 'active' && u.departmentId === gap.departmentId && u.role === 'hod').map((u) => u.name);
    if (list.length === 0) list.push(strip(gap.owner));
    return Array.from(new Set([strip(gap.owner), ...list]));
  }, [gap, state.users]);

  function doAssign() {
    if (!gap || !assignee) return;
    assignGap(gap.id, assignee, dueDate || gap.dueDate);
    toast(`Corrective action ${gap.id} assigned to ${assignee}. The department can now submit replacement evidence.`);
  }

  function doResolve() {
    if (!gap) return;
    resolveGap(gap.id);
    toast(`${gap.id} resolved. Readiness and illustrative marks were recalculated.`);
  }

  return (
    <Drawer
      open={Boolean(gap)}
      onClose={onClose}
      eyebrow={gap ? `${gap.id} · Criterion ${gap.criterionId} · ${deptLabel(gap.departmentId)}` : ''}
      title={gap?.title ?? ''}
      width="max-w-2xl"
      footer={
        gap ? (
          <>
            <Btn variant="ghost" onClick={onClose}>Close</Btn>
            {isHod && gap.status !== 'resolved' && (
              <Btn variant="primary" icon={UploadCloud} onClick={() => navigate('/upload')}>Upload replacement evidence</Btn>
            )}
            {isCoord && gap.status !== 'resolved' && (
              <Tooltip text={check?.ok ? 'Resolve the gap and update readiness indicators.' : check?.reason ?? ''}>
                <Btn variant="primary" icon={ShieldCheck} disabled={!check?.ok} onClick={doResolve}>
                  Resolve gap &amp; update readiness
                </Btn>
              </Tooltip>
            )}
          </>
        ) : undefined
      }
    >
      {gap && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <PriorityBadge priority={gap.priority} />
            <Badge tone={gap.status === 'resolved' ? 'sage' : gap.status === 'in_progress' ? 'olive' : 'gold'} dot>
              {gap.status === 'resolved' ? 'Resolved' : gap.status === 'in_progress' ? 'In progress' : 'Open'}
            </Badge>
            <Badge tone="neutral">{categoryLabel(gap.category)}</Badge>
            {gap.status !== 'resolved' && <Badge tone="gold">+{gap.marksPotential} marks potential (illustrative)</Badge>}
          </div>

          {gap.status === 'resolved' && (
            <Callout tone="success" title={`Resolved ${gap.resolvedAt ? fmtDateTime(gap.resolvedAt) : ''}`}>
              The evidence requirements were satisfied and reviewed. This gap now contributes to readiness and stays in history for audit.
            </Callout>
          )}

          <section className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-[16px] border border-terracotta/20 bg-[#F8EAE3]/60 p-4">
              <p className="eyebrow text-[#8a452f]">What is wrong</p>
              <p className="mt-2 text-[12.5px] leading-relaxed text-charcoal/90">{gap.currentCondition}</p>
            </div>
            <div className="rounded-[16px] border border-stone/65 bg-cream/45 p-4">
              <p className="eyebrow">Why it matters</p>
              <p className="mt-2 text-[12.5px] leading-relaxed text-charcoal/90">{gap.whyMatters}</p>
            </div>
          </section>

          <section className="rounded-[16px] border border-olive-100 bg-olive-50/60 p-4">
            <p className="eyebrow text-olive-700">Checklist requirement · {CRITERION_MAP[gap.criterionId].name}</p>
            <p className="mt-2 text-[12.5px] leading-relaxed text-charcoal/90">{gap.requirement}</p>
            <button type="button" onClick={() => navigate(`/criteria?c=${gap.criterionId}`)} className="link mt-2 inline-flex items-center gap-1 text-[11.5px]">
              Open Criterion {gap.criterionId} checklist <ArrowRight size={12} aria-hidden="true" />
            </button>
            <p className="mt-2 text-[10.5px] text-muted">Checklist wording is an illustrative demonstration item for the provisional reference framework.</p>
          </section>

          <section className="rounded-[16px] border border-gold-light bg-gold-light/25 p-4">
            <p className="eyebrow flex items-center gap-1.5 text-[#6d5324]"><Sparkles size={12} aria-hidden="true" /> Recommended corrective action</p>
            <p className="mt-2 text-[13px] font-medium leading-relaxed text-charcoal">{gap.recommendedAction}</p>
          </section>

          {/* Existing evidence */}
          <section>
            <p className="eyebrow">Available evidence</p>
            <p className="mt-0.5 text-[11px] text-muted">Records already in the library that relate to this gap. They are not verified replacements.</p>
            {gap.evidenceDocIds.length === 0 ? (
              <div className="mt-2.5 rounded-[14px] border border-dashed border-stone bg-cream/35 px-4 py-4 text-[12px] text-muted">
                No existing evidence is linked. That is expected when the required document is missing or not yet identified.
              </div>
            ) : (
              <ul className="mt-2.5 space-y-2">
                {gap.evidenceDocIds.map((id) => {
                  const d = state.docs.find((x) => x.id === id);
                  if (!d) return null;
                  return (
                    <li key={id}>
                      <button type="button" onClick={() => navigate(`/evidence?doc=${d.id}`)} className="flex w-full items-start gap-3 rounded-[14px] border border-stone/65 bg-ivory px-3.5 py-3 text-left transition-colors hover:border-olive-200 hover:bg-olive-50/40">
                        <FileTypeIcon type={d.fileType} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[12.5px] font-semibold text-charcoal">{d.title}</span>
                          <span className="mt-0.5 block truncate text-[11px] text-muted">{d.fileName} · v{d.version} · {fmtDate(d.evidenceDate)}</span>
                        </span>
                        <DocStatusBadge status={d.status} small />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Ownership */}
          <section className="rounded-[16px] border border-stone/65 bg-ivory">
            <div className="border-b border-stone/55 px-4 py-3">
              <p className="eyebrow">Ownership &amp; deadline</p>
            </div>
            <div className="px-4 py-1.5">
              <InfoRow label="Responsible owner">{gap.owner}</InfoRow>
              <InfoRow label="Assigned to">{gap.assignedTo ?? <span className="italic text-muted">Not yet assigned</span>}</InfoRow>
              <InfoRow label="Target date">{fmtDate(gap.dueDate, { day: 'numeric', month: 'long', year: 'numeric' })}</InfoRow>
              <InfoRow label="Illustrative impact">+{gap.marksPotential} marks · +{gap.coverageDelta} pts evidence coverage</InfoRow>
            </div>
            {isCoord && gap.status !== 'resolved' && (
              <div className="border-t border-stone/55 bg-cream/40 px-4 py-4">
                <p className="field-label">Assign corrective action</p>
                <div className="grid gap-2.5 sm:grid-cols-[1fr_160px_auto]">
                  <div>
                    <label htmlFor="gap-assignee" className="sr-only">Responsible person</label>
                    <SelectInput id="gap-assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)} className="h-10 text-[12.5px]">
                      <option value="">Choose an owner…</option>
                      {assigneeOptions.map((n) => <option key={n} value={n}>{n}</option>)}
                    </SelectInput>
                  </div>
                  <div>
                    <label htmlFor="gap-due" className="sr-only">Due date</label>
                    <input id="gap-due" type="date" value={dueDate} min="2026-12-15" max="2027-01-31" onChange={(e) => setDueDate(e.target.value)} className="input h-10 text-[12.5px]" />
                  </div>
                  <Btn variant="primary" icon={UserCheck} disabled={!assignee} onClick={doAssign}>
                    {gap.assignedTo ? 'Reassign' : 'Assign action'}
                  </Btn>
                </div>
                <p className="mt-2 text-[11px] leading-snug text-muted">Assigning moves the gap to “In progress” and records an audit event. It does not resolve the gap.</p>
              </div>
            )}
            {gap.assignedTo && gap.status !== 'resolved' && (
              <div className="mx-4 mb-4 rounded-[12px] bg-[#EEF2E6] px-3 py-2.5 text-[11.5px] leading-snug text-olive-900 ring-1 ring-inset ring-olive-100">
                <span className="inline-flex items-start gap-1.5">
                  <CalendarDays size={13} className="mt-[2px] shrink-0" aria-hidden="true" />
                  <span>Action assigned to <strong className="font-bold">{gap.assignedTo}</strong>. {isHod ? 'Upload the corrected or replacement file, then the coordinator will verify it.' : 'The department uploads replacement evidence; a coordinator verifies it in Classification Review.'}</span>
                </span>
              </div>
            )}
          </section>

          {/* Requirements */}
          {gap.status !== 'resolved' && (
            <section className="rounded-[16px] border border-stone/65 bg-ivory p-4">
              <p className="eyebrow">Resolution requirements</p>
              <p className="mt-1 text-[11.5px] text-muted">A gap never closes just because someone presses a button. Both conditions must be met.</p>
              <div className="mt-3 space-y-2.5">
                <CheckItem checked={Boolean(gap.assignedTo)}>
                  <span className="font-semibold">Responsible owner assigned</span> — {gap.assignedTo ? `assigned to ${gap.assignedTo}` : 'use Assign corrective action above'}
                </CheckItem>
                <CheckItem checked={Boolean(replacementDoc)}>
                  <span className="font-semibold">Verified replacement evidence linked</span> — {replacementDoc ? `${replacementDoc.title} (verified)` : 'no verified replacement is linked yet'}
                </CheckItem>
              </div>

              {replacementDoc && (
                <div className="mt-3 flex items-start gap-2.5 rounded-[13px] border border-sage bg-sage/30 px-3.5 py-3">
                  <FileTypeIcon type={replacementDoc.fileType} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-semibold text-charcoal">{replacementDoc.title}</p>
                    <p className="mt-0.5 text-[11px] text-forest">Verified by {replacementDoc.reviewer} · linked replacement</p>
                  </div>
                  <CheckCircle2 size={17} className="shrink-0 text-forest" aria-hidden="true" />
                </div>
              )}

              {gap.assignedTo && !replacementDoc && linkedVerifiedDoc && isCoord && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[13px] border border-gold-light bg-gold-light/25 px-3.5 py-3">
                  <p className="text-[11.5px] leading-snug text-[#6d5324]">A verified replacement exists but is not linked yet: <strong>{linkedVerifiedDoc.fileName}</strong>.</p>
                  <Btn variant="secondary" size="sm" icon={Link2} onClick={() => { linkReplacementDoc(gap.id, linkedVerifiedDoc.id); toast('Verified replacement evidence linked to the gap.'); }}>Link evidence</Btn>
                </div>
              )}

              {!replacementDoc && (
                <div className="mt-3 rounded-[13px] border border-dashed border-stone bg-cream/40 px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">
                  {isHod
                    ? 'Upload a corrected or replacement file and select this gap in the upload form. After the coordinator verifies it, the gap can be resolved.'
                    : 'Ask the department to upload replacement evidence linked to this gap, then verify it in Classification Review. For a duplicate or version conflict, resolve the conflict first to verify and link the replacement.'}
                  {gap.id === 'G-003' && (
                    <button type="button" onClick={() => { onClose(); navigate('/conflicts'); }} className="link ml-1 inline-flex items-center gap-1">Open Duplicate &amp; Version Conflicts <ArrowRight size={11} /></button>
                  )}
                </div>
              )}
            </section>
          )}

          <section>
            <p className="eyebrow">Resolution history</p>
            {gap.resolutionHistory.length === 0 ? (
              <p className="mt-2 rounded-[13px] border border-dashed border-stone bg-cream/35 px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">
                No actions recorded yet for this gap. Created {fmtDateTime(gap.createdAt)}.
              </p>
            ) : (
              <ol className="mt-3 space-y-3.5">
                {[...gap.resolutionHistory].reverse().map((h, i) => (
                  <li key={i} className="flex gap-3">
                    <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ring-4 ${i === 0 ? 'bg-olive-600 ring-olive-100' : 'bg-olive-300 ring-olive-50'}`} aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-[12px] leading-relaxed text-charcoal">{h.note}</p>
                      <p className="mt-0.5 text-[10.5px] text-muted">{h.by} · {fmtDateTime(h.at)}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <p className="flex items-start gap-1.5 border-t border-stone/60 pt-3 text-[10.5px] leading-snug text-muted">
            <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
            Marks impact is an illustrative estimate. Resolving a gap updates the shared readiness matrix and illustrative score, and writes an audit event.
          </p>
        </div>
      )}
    </Drawer>
  );
}
