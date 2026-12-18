import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  Copy,
  Files,
  GitCompareArrows,
  History,
  Info,
  Link2,
  ShieldCheck,
} from 'lucide-react';
import {
  Badge,
  Btn,
  Callout,
  ConfirmDialog,
  DocStatusBadge,
  EmptyState,
  FileTypeIcon,
  PageHead,
} from '../components/ui';
import { CRITERION_MAP } from '../data/seed';
import { useStore } from '../lib/store';
import { cn, fileTypeFromName, fmtDateTime, fmtFileSize } from '../lib/utils';
import type { ConflictGroup, EvidenceDoc } from '../types';

const TYPE_LABEL: Record<ConflictGroup['type'], string> = {
  duplicate: 'Duplicate file',
  version: 'Version conflict',
  metadata: 'Metadata conflict',
};

const TYPE_TONE: Record<ConflictGroup['type'], 'gold' | 'terra' | 'olive'> = {
  duplicate: 'gold',
  version: 'terra',
  metadata: 'olive',
};

function metaRows(doc: EvidenceDoc) {
  return [
    { key: 'fileName', label: 'File name', value: doc.fileName },
    { key: 'title', label: 'Document title', value: doc.title },
    { key: 'criterion', label: 'Criterion', value: `${doc.criterionId} · ${CRITERION_MAP[doc.criterionId].shortName}` },
    { key: 'subItem', label: 'Sub-item', value: doc.subItem },
    { key: 'category', label: 'Category', value: doc.category },
    { key: 'academicYear', label: 'Academic year', value: doc.academicYear.replace('-', '–') },
    { key: 'semester', label: 'Semester', value: doc.semester },
    { key: 'evidenceDate', label: 'Evidence date', value: doc.evidenceDate },
    { key: 'version', label: 'Version', value: `v${doc.version}` },
    { key: 'status', label: 'Review status', value: doc.status },
    { key: 'uploadedAt', label: 'Uploaded at', value: fmtDateTime(doc.uploadedAt) },
    { key: 'uploadedBy', label: 'Uploaded by', value: doc.uploadedBy },
    { key: 'size', label: 'File type & size', value: `${doc.fileType.toUpperCase()} · ${fmtFileSize(doc.sizeKb)} · ${doc.pages} pages` },
  ];
}

function recommendedKeep(group: ConflictGroup, docs: EvidenceDoc[]) {
  const ranked = [...docs].sort((a, b) => {
    const aArch = a.status === 'archived' ? 1 : 0;
    const bArch = b.status === 'archived' ? 1 : 0;
    if (aArch !== bArch) return aArch - bArch;
    const aVer = a.status === 'verified' ? 0 : 1;
    const bVer = b.status === 'verified' ? 0 : 1;
    if (aVer !== bVer) return aVer - bVer;
    return b.version - a.version;
  });
  return ranked[0]?.id ?? group.docIds[0];
}

export default function Conflicts() {
  const { state, currentUser, resolveConflict, toast } = useStore();
  const user = currentUser!;
  const [searchParams, setSearchParams] = useSearchParams();
  const groups = state.conflictGroups;
  const openCount = groups.filter((g) => g.status === 'open').length;

  const urlGroup = searchParams.get('group');
  const [selectedId, setSelectedId] = useState(urlGroup ?? groups.find((g) => g.status === 'open')?.id ?? groups[0]?.id ?? null);

  useEffect(() => {
    if (urlGroup && groups.some((g) => g.id === urlGroup)) setSelectedId(urlGroup);
  }, [urlGroup, groups]);

  const selected = groups.find((g) => g.id === selectedId) ?? groups[0] ?? null;
  const docs = useMemo(
    () => (selected ? selected.docIds.map((id) => state.docs.find((d) => d.id === id)).filter(Boolean) as EvidenceDoc[] : []),
    [selected, state.docs],
  );
  const rowsByDoc = docs.map((d) => metaRows(d));
  const differingKeys = new Set<string>();
  if (docs.length > 1) {
    rowsByDoc[0].forEach((r, i) => {
      const values = new Set(rowsByDoc.map((rows) => rows[i].value));
      if (values.size > 1) differingKeys.add(r.key);
    });
  }
  const keepId = selected ? recommendedKeep(selected, docs) : null;

  const [keepTarget, setKeepTarget] = useState<EvidenceDoc | null>(null);
  const [note, setNote] = useState('');

  function pick(id: string) {
    setSelectedId(id);
    setNote('');
    const next = new URLSearchParams(searchParams);
    next.set('group', id);
    setSearchParams(next, { replace: true });
  }

  function confirmKeep() {
    if (!selected || !keepTarget) return;
    resolveConflict(selected.id, keepTarget.id, note.trim() || undefined);
    toast(`${keepTarget.fileName} retained and verified. The other version is archived with its history preserved.`);
    setNote('');
  }

  const linkedGap = selected ? state.gaps.find((g) => g.id === (selected.id === 'CG-002' ? 'G-003' : '') || (g.linkedReplacementDocId && selected.docIds.includes(g.linkedReplacementDocId))) ?? null : null;

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Evidence management"
        title="Duplicate & version conflicts"
        description="Compare files that describe the same evidence, choose the version to retain, and preserve every historical record."
        actions={<Badge tone={openCount > 0 ? 'gold' : 'sage'} dot className="bg-ivory/80">{openCount} open · {groups.length - openCount} resolved</Badge>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Open conflicts', value: openCount, sub: 'Awaiting coordinator decision', icon: GitCompareArrows, cls: 'bg-[#F8EAE3] border-terracotta/20 text-[#7c3a26]' },
          { label: 'Duplicate files', value: groups.filter((g) => g.type === 'duplicate' && g.status === 'open').length, sub: 'Same content, different scan', icon: Copy, cls: 'bg-[#F6EEDD] border-gold-light text-[#6d5324]' },
          { label: 'Version conflicts', value: groups.filter((g) => g.type === 'version' && g.status === 'open').length, sub: 'Older and newer records coexist', icon: Files, cls: 'bg-[#EEF2E6] border-olive-100 text-olive-900' },
          { label: 'Resolved & archived', value: groups.filter((g) => g.status === 'resolved').length, sub: 'Nothing was deleted', icon: CheckCircle2, cls: 'bg-[#E8EEDD] border-olive-100 text-forest' },
        ].map((s) => (
          <div key={s.label} className={cn('rounded-[18px] border p-4 shadow-[var(--shadow-card)]', s.cls)}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold opacity-75">{s.label}</p>
              <s.icon size={17} strokeWidth={1.9} aria-hidden="true" />
            </div>
            <p className="mt-2.5 font-display text-[27px] font-extrabold leading-none tracking-[-0.04em] tabular">{s.value}</p>
            <p className="mt-1.5 text-[11px] opacity-65">{s.sub}</p>
          </div>
        ))}
      </div>

      {groups.length === 0 ? (
        <div className="card">
          <EmptyState icon={CheckCircle2} title="No conflicts detected" description="When two uploads look like duplicates or conflicting versions, they appear here for a side-by-side review." />
        </div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[310px_minmax(0,1fr)]">
          {/* Group list */}
          <section className="card h-fit overflow-hidden" aria-label="Conflict groups">
            <div className="border-b border-stone/60 bg-cream/45 px-4 py-3.5">
              <p className="eyebrow">Conflict groups</p>
              <p className="mt-0.5 text-[11.5px] text-muted">{groups.length} groups across the evidence library</p>
            </div>
            <ul className="space-y-1.5 p-2.5">
              {groups.map((g) => {
                const active = g.id === selected?.id;
                return (
                  <li key={g.id}>
                    <button
                      type="button"
                      onClick={() => pick(g.id)}
                      aria-current={active ? 'true' : undefined}
                      className={cn(
                        'w-full rounded-[14px] border px-3.5 py-3 text-left transition-all duration-200',
                        active ? 'border-olive-400 bg-olive-50 shadow-[0_8px_20px_-18px_rgba(65,79,43,0.9)] ring-1 ring-olive-500/15' : 'border-transparent hover:border-stone/70 hover:bg-cream/60',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5">
                          <span className="font-display text-[10px] font-extrabold uppercase tracking-[0.1em] text-muted">{g.id}</span>
                          <Badge tone={TYPE_TONE[g.type]}>{TYPE_LABEL[g.type]}</Badge>
                        </span>
                        {g.status === 'resolved' ? <CheckCircle2 size={15} className="shrink-0 text-forest" aria-label="Resolved" /> : <span className="h-2 w-2 shrink-0 rounded-full bg-terracotta" aria-label="Open" />}
                      </div>
                      <p className="mt-2 font-display text-[13px] font-bold leading-snug text-charcoal">{g.title}</p>
                      <p className="mt-1.5 text-[11px] text-muted">{g.departmentId === 'INST' ? 'Institution-wide' : g.departmentId} · {g.criterionId} · {g.docIds.length} files</p>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-stone/60 bg-cream/35 px-4 py-3">
              <p className="flex items-start gap-2 text-[11px] leading-relaxed text-muted">
                <ShieldCheck size={13} className="mt-[2px] shrink-0 text-olive-600" aria-hidden="true" />
                Resolving a conflict verifies the retained file and archives the others. Nothing is erased, so decisions remain traceable.
              </p>
            </div>
          </section>

          {/* Comparison */}
          {selected && (
            <section className="min-w-0 space-y-4" aria-labelledby="conflict-title">
              <div className="card overflow-hidden">
                <div className="border-b border-stone/60 bg-cream/45 px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={TYPE_TONE[selected.type]}>{TYPE_LABEL[selected.type]}</Badge>
                        <Badge tone={selected.status === 'resolved' ? 'sage' : 'gold'} dot>{selected.status === 'resolved' ? 'Resolved' : 'Needs decision'}</Badge>
                        <span className="text-[11px] font-semibold text-muted">{selected.id}</span>
                      </div>
                      <h2 id="conflict-title" className="mt-2 font-display text-[20px] font-extrabold leading-snug tracking-[-0.025em] text-charcoal">{selected.title}</h2>
                      <p className="mt-1 text-[12px] text-muted">Affected criterion <strong className="font-semibold text-charcoal">{selected.criterionId} · {CRITERION_MAP[selected.criterionId].shortName}</strong> · Department <strong className="font-semibold text-charcoal">{selected.departmentId === 'INST' ? 'Institution-wide' : selected.departmentId}</strong></p>
                    </div>
                    {linkedGap && selected.status === 'open' && (
                      <Link to={`/gaps?gap=${linkedGap.id}`} className="inline-flex items-center gap-1.5 rounded-xl border border-gold-light bg-gold-light/30 px-3 py-2 font-display text-[11.5px] font-bold text-[#6d5324] transition-colors hover:bg-gold-light/50">
                        <Link2 size={13} aria-hidden="true" /> Linked gap {linkedGap.id}
                      </Link>
                    )}
                  </div>
                  <p className="mt-3 max-w-3xl text-[12.5px] leading-relaxed text-charcoal/80">{selected.summary}</p>
                </div>

                {selected.status === 'resolved' ? (
                  <div className="px-5 pt-4">
                    <Callout tone="success" title="Conflict resolved">
                      {selected.resolvedNote ?? 'The retained version was verified and other versions were archived.'} Nothing was deleted. <Link to="/evidence" className="link">Open the Evidence Library</Link> to inspect archived records.
                    </Callout>
                  </div>
                ) : (
                  <div className="px-5 pt-4">
                    <Callout tone="gold" title="Recommended review action">
                      {selected.recommendedAction}
                    </Callout>
                  </div>
                )}

                {/* Side-by-side cards */}
                <div className={cn('grid gap-4 p-4 sm:p-5', docs.length > 2 ? 'xl:grid-cols-3' : 'lg:grid-cols-2')}>
                  {docs.map((doc) => {
                    const rows = metaRows(doc);
                    const isRecommended = doc.id === keepId && selected.status === 'open';
                    const isRetained = selected.status === 'resolved' && doc.status === 'verified';
                    return (
                      <article
                        key={doc.id}
                        className={cn(
                          'flex min-w-0 flex-col overflow-hidden rounded-[18px] border bg-ivory',
                          isRetained ? 'border-forest/40 ring-2 ring-forest/10' : isRecommended ? 'border-olive-400 ring-2 ring-olive-500/10' : 'border-stone/70',
                        )}
                      >
                        <div className={cn('border-b border-stone/60 px-4 py-3.5', isRetained ? 'bg-sage/35' : isRecommended ? 'bg-olive-50/80' : 'bg-cream/45')}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-start gap-2.5">
                              <FileTypeIcon type={doc.fileType} size="md" />
                              <div className="min-w-0">
                                <p className="font-display text-[13px] font-extrabold leading-snug text-charcoal">{doc.title}</p>
                                <p className="mt-0.5 break-all text-[10.5px] text-muted">{doc.fileName}</p>
                              </div>
                            </div>
                            <span className="shrink-0"><DocStatusBadge status={doc.status} small /></span>
                          </div>
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            {isRecommended && <Badge tone="olive" dot>Recommended to keep</Badge>}
                            {isRetained && <Badge tone="sage" dot>Retained version</Badge>}
                            {doc.status === 'archived' && <Badge tone="neutral"><Archive size={10} aria-hidden="true" /> Archived</Badge>}
                            <Badge tone="neutral">Version {doc.version}</Badge>
                            {doc.flagged && <Badge tone="terra">Flagged · {doc.flagged}</Badge>}
                          </div>
                        </div>

                        <div className="flex-1 px-4 py-3">
                          <dl>
                            {rows.map((r) => (
                              <div key={r.key} className={cn('grid grid-cols-[104px_minmax(0,1fr)] gap-2 rounded-[8px] px-1.5 py-[7px] text-[11.5px]', differingKeys.has(r.key) && 'bg-gold-light/25')}>
                                <dt className="flex items-start gap-1 leading-snug text-muted">
                                  {r.label}
                                </dt>
                                <dd className="flex min-w-0 items-start justify-between gap-2 font-medium leading-snug text-charcoal">
                                  <span className="min-w-0 break-words capitalize">{r.value}</span>
                                  {differingKeys.has(r.key) && <span className="mt-[1px] shrink-0 rounded-full bg-gold-light px-1.5 py-0.5 text-[8.5px] font-bold uppercase tracking-[0.08em] text-[#6d5324]">Differs</span>}
                                </dd>
                              </div>
                            ))}
                          </dl>

                          <div className="mt-3 rounded-[12px] border border-stone/60 bg-cream/40 px-3 py-2.5">
                            <p className="eyebrow">Preview excerpt · synthetic</p>
                            <p className="mt-1.5 line-clamp-4 whitespace-pre-line text-[11.5px] leading-relaxed text-charcoal/80">{doc.excerpt}</p>
                          </div>
                        </div>

                        {selected.status === 'open' && (
                          <div className="border-t border-stone/60 bg-cream/35 px-4 py-3.5">
                            <Btn
                              variant={isRecommended ? 'primary' : 'secondary'}
                              className="w-full"
                              icon={Archive}
                              onClick={() => { setKeepTarget(doc); setNote(''); }}
                              disabled={user.role !== 'coordinator'}
                            >
                              {isRecommended ? 'Keep & verify this version' : 'Keep this version instead'}
                            </Btn>
                            {isRecommended && <p className="mt-1.5 text-center text-[10.5px] leading-snug text-muted">The other file is archived, not deleted.</p>}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>

                {/* Upload timeline */}
                <div className="border-t border-stone/60 bg-cream/35 px-5 py-4">
                  <p className="eyebrow flex items-center gap-1.5"><History size={12} aria-hidden="true" /> Upload history</p>
                  <ol className="mt-3 grid gap-3 sm:grid-cols-2">
                    {[...docs].sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt)).map((d) => (
                      <li key={d.id} className="flex gap-3">
                        <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-olive-400 ring-4 ring-olive-100/70" aria-hidden="true" />
                        <div className="min-w-0">
                          <p className="text-[12px] font-semibold text-charcoal">v{d.version} · {d.fileName}</p>
                          <p className="mt-0.5 text-[11px] text-muted">Uploaded by {d.uploadedBy} · {fmtDateTime(d.uploadedAt)}</p>
                          <p className="mt-0.5 text-[10.5px] text-muted">File type detected from extension: {fileTypeFromName(d.fileName)?.toUpperCase() ?? 'unknown'}.</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>

              <p className="flex items-start gap-1.5 px-1 text-[10.5px] leading-snug text-muted">
                <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
                Highlighted rows differ between the compared files. Resolving a conflict verifies the retained document and archives other versions, which stay available in the Evidence Library with the archive filter.
              </p>
            </section>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(keepTarget)}
        onClose={() => { setKeepTarget(null); setNote(''); }}
        onConfirm={confirmKeep}
        title="Retain this version and resolve the conflict?"
        description={keepTarget && selected ? `“${keepTarget.title}” will be verified and kept as the current evidence for ${selected.criterionId}. The other version will be archived with its upload history preserved.` : ''}
        confirmLabel="Keep version & resolve"
      >
        {selected && keepTarget && (
          <div className="space-y-3">
            <div className="flex items-start gap-3 rounded-[14px] border border-olive-100 bg-olive-50/70 px-3.5 py-3">
              <FileTypeIcon type={keepTarget.fileType} size="sm" />
              <div className="min-w-0">
                <p className="text-[12.5px] font-semibold text-charcoal">{keepTarget.fileName}</p>
                <p className="mt-0.5 text-[11px] text-muted">Will be marked verified under {selected.criterionId}. {keepTarget.supportsGapId ? `Linked replacement evidence for ${keepTarget.supportsGapId} will be available to resolve that gap.` : ''}</p>
              </div>
            </div>
            <div>
              <label htmlFor="conflict-note" className="field-label">Decision note (optional)</label>
              <textarea id="conflict-note" value={note} onChange={(e) => setNote(e.target.value)} className="textarea min-h-[76px] text-[12.5px]" placeholder="e.g. v2 matches the fixed-asset register dated 12 December 2026. Archive the 2024 sheet." />
              <p className="field-hint">Stored on the conflict record and in the audit event.</p>
            </div>
            <p className="flex items-start gap-1.5 text-[11px] leading-snug text-muted">
              <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" /> Nothing is deleted. Archived records remain in the Evidence Library and can be restored to review by a coordinator if needed.
            </p>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
