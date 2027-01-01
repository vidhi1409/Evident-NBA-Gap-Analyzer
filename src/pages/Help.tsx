import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  ChevronDown,
  CircleHelp,
  LifeBuoy,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Send,
  X,
} from '../components/icons';
import { Badge, Btn, Callout, EmptyState, PageHead, Segmented } from '../components/ui';
import { api, downloadFile, errorMessage, uploadForm } from '../lib/api';
import { useStore } from '../lib/store';
import { cn, fmtDateTime } from '../lib/utils';

interface TicketRow {
  id: string; ticketNo: string; category: string; subject: string; description: string; status: 'open' | 'in_review' | 'resolved';
  priority: 'low' | 'medium' | 'high'; createdById: string; createdByName: string; createdByEmail: string; createdAt: string;
  updatedAt: string; resolvedAt: string | null; attachmentName: string | null; hasAttachment: boolean;
  messages?: { id: string; authorName: string; authorRole: string; body: string; createdAt: string }[];
}

const CATEGORY_LABEL: Record<string, string> = {
  bug: 'Bug / error', upload: 'Upload problem', document_quality: 'Document quality check', classification: 'Classification',
  scoring: 'Scoring / readiness', framework: 'Framework versions', access: 'Access / roles', other: 'Other',
};

const GUIDES: { id: string; title: string; body: string }[] = [
  { id: 'g1', title: 'Upload evidence in bulk', body: 'Open Upload evidence, choose the department and batch details, then drag in multiple files or use Browse. Press Upload to send the batch. Each file is validated separately: invalid files fail without cancelling valid ones. Duplicates are rejected unless you allow a new version. Track progress in Processing queue.' },
  { id: 'g2', title: 'Understand the processing pipeline', body: 'After upload a queued job extracts text (PDF, DOCX, XLSX, CSV) and runs page-wise OCR on scanned pages or images only when Tesseract is installed on the server. OCR uses installed language data (English, Hindi, Marathi when present), preprocesses images and reports real mean confidence only when the engine returns it. A document-type aware quality check lists concrete issues and missing content fields. Then a local TF-IDF + logistic regression model suggests a criterion with an uncalibrated probability, ranked candidates and supporting terms. Human review is always required.' },
  { id: 'g3', title: 'Review and verify a document', body: 'Open Classification review, inspect the suggestion, extracted text and quality findings, then Accept, Correct (choose the right criterion and sub-criterion), Request info, Escalate or Reject. Only accepted or corrected documents become verified evidence and count toward readiness.' },
  { id: 'g4', title: 'Assign work with tasks', body: 'Coordinators create tasks on Tasks & assignments, choosing a department, assignee, priority and deadline. Assignees move a task to In progress, attach or link evidence, then Submit for review. The coordinator approves or returns it. Approving a task with a linked gap resolves that gap only if an owner and verified replacement evidence already exist.' },
  { id: 'g5', title: 'Track deadlines with reminders', body: 'Reminders are generated automatically from real conditions: missing mandatory evidence per subcriterion, overdue tasks, gaps without owners, pending reviews, stale backups, expired or outdated documents and low-quality evidence. They close automatically when the condition is fixed. Coordinators and admins can regenerate them and tune the schedule, due-soon lead time and expiry lead time.' },
  { id: 'g6', title: 'Manage framework versions safely', body: 'Administrators clone the active framework into a draft, edit criteria, sub-criteria, maximum marks and typed scoring rules, attach the official document, preview the impact including rule changes on existing evidence and gaps, then submit for approval and publish. Rules are declarative validated data (evidence requirements, quantitative, qualitative, attainment) and can never be marked externally validated in the editor. Activating a version links it to the chosen cycle. Historical score calculations are never overwritten.' },
  { id: 'g7', title: 'Back up and restore', body: 'On Backup & recovery an administrator can create a real backup archive containing a database dump (pg_dump on PostgreSQL or a consistent SQLite copy) and stored files, with a SHA-256 checksum. Verify checks integrity. Restore requires typing RESTORE. A safety backup is taken before any restore. The backup file can be downloaded for off-server storage.' },
  { id: 'g8', title: 'Import ERP data', body: 'No ERP vendor has been finalised yet. The CSV/XLSX import workflow is fully functional: preview a file for students, faculty, courses, admissions or results, review the automatic column mapping and row errors, then commit or cancel. The generic read-only REST connector fetches JSON with pagination and incremental watermarks, blocks private internal network targets to prevent SSRF, creates a preview only and stores API keys encrypted on the server. It has been tested against synthetic test services, not a live vendor API.' },
  { id: 'g9', title: 'Switch language', body: 'Use the language selector in the top bar to switch between English, Hindi and Marathi. Navigation, scoring, reminders and other updated actions are translated. Official NBA terminology, criterion codes and uploaded document contents stay in English; some deep explanatory text on older pages is still English.' },
  { id: 'g10', title: 'Score with typed rules', body: 'Open Scoring & evidence readiness to see separate evidence completeness, internal readiness, provisional marks, validated marks and the always-empty official decision. Criteria with typed rules run rule-based scoring; criteria without rules keep the configured baseline. Quantitative rules need recorded inputs; qualitative rules need an authorised reviewer assessment. What-if scenarios are hypothetical and never change current readiness.' },
];

const FAQS: { q: string; a: string }[] = [
  { q: 'Why is an uploaded image document showing a failure?', a: 'OCR requires the Tesseract engine on the server. If it is not installed or language data is missing, image-only files cannot be read and are reported as a real processing failure or flagged for manual entry. Check Application settings > OCR engine & languages, install Tesseract or the missing language pack, then reprocess the document.' },
  { q: 'How accurate is the AI classification?', a: 'The classifier is a real local scikit-learn TF-IDF + logistic regression model trained on a small author-written synthetic corpus. Evaluation metrics on a disjoint synthetic held-out split are shown on the Classification review page. They do not estimate accuracy on real institutional or scanned multilingual documents. Probabilities are uncalibrated and every suggestion needs human review.' },
  { q: 'What is the difference between provisional and validated marks?', a: 'Provisional marks come from rules or frameworks that have not been externally validated. Validated marks would come only from rules recorded as externally validated, which administrators cannot set in the framework editor. Official accreditation decisions are never issued by Evident.' },
  { q: 'How does the ERP REST connector protect the server?', a: 'It sends GET requests only, follows no redirects, rejects URLs with embedded credentials and blocks private, loopback and link-local network addresses by default (SSRF protection). Syncs create a preview import and never write to the ERP or commit automatically.' },
  { q: 'Why is the score labelled provisional?', a: 'The official NBA Diploma Engineering SAR (January 2026, GAPC V4.0) is included as a separate published framework version, but the default workspace still uses a demo configuration with transparent scoring rules. Every calculation is labelled provisional, Evident never issues an official accreditation decision, and no historical result is overwritten.' },
  { q: 'Why can I not see another department’s evidence?', a: 'Department Heads and Faculty are restricted to their own department. Coordinators and Administrators see all departments. The restriction applies to the API, not only the interface.' },
  { q: 'Does a completed task award marks?', a: 'No. Completing a task never awards marks on its own. Marks change only when a gap is resolved, and a gap needs an assigned owner and verified replacement evidence.' },
  { q: 'What happens to old assessments when the framework changes?', a: 'They stay unchanged. Drafts can be edited and previewed, but existing cycles keep their framework version until an administrator explicitly activates a published version. Previous score calculations remain in history.' },
  { q: 'Are uploaded files public?', a: 'No. Files are stored outside the web root and served by the API only to authenticated users whose role can access that department.' },
  { q: 'How do I recover access to my account?', a: 'Use Forgot password on the sign-in page. If institutional email delivery is configured, the server sends a one-time code. Otherwise an administrator can issue a one-time recovery code in User management. Codes expire after 30 minutes and work once.' },
];

const STATUS_TONE: Record<string, 'olive' | 'gold' | 'sage'> = { open: 'olive', in_review: 'gold', resolved: 'sage' };
const STATUS_LABEL: Record<string, string> = { open: 'Open', in_review: 'In review', resolved: 'Resolved' };

export default function Help() {
  const { currentUser, toast } = useStore();
  const user = currentUser!;
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<'guides' | 'tickets'>(searchParams.get('tab') === 'tickets' ? 'tickets' : 'guides');
  const [search, setSearch] = useState('');
  const [openGuide, setOpenGuide] = useState<string | null>('g1');
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [categories, setCategories] = useState<string[]>(['bug', 'upload', 'document_quality', 'classification', 'scoring', 'framework', 'access', 'other']);
  const [ticketsError, setTicketsError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('ticket'));
  const [detail, setDetail] = useState<TicketRow | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ category: 'upload', subject: '', description: '', priority: 'medium' });
  const [attachment, setAttachment] = useState<File | null>(null);
  const [formError, setFormError] = useState('');

  const loadTickets = useCallback(async () => {
    try {
      const res = await api<{ items: TicketRow[]; isAdmin: boolean; categories: string[] }>('/api/support/tickets');
      setTickets(res.items);
      setIsAdmin(res.isAdmin);
      if (res.categories?.length) setCategories(res.categories);
      setTicketsError('');
    } catch (err) {
      setTicketsError(errorMessage(err));
    }
  }, []);

  useEffect(() => { void loadTickets(); }, [loadTickets]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailBusy(true);
    try {
      setDetail(await api<TicketRow>(`/api/support/tickets/${id}`));
    } catch (err) {
      toast(errorMessage(err), 'error');
      setDetail(null);
    } finally {
      setDetailBusy(false);
    }
  }, [toast]);

  useEffect(() => { if (selectedId) void loadDetail(selectedId); else setDetail(null); }, [selectedId, loadDetail]);

  function changeTab(next: 'guides' | 'tickets') {
    setTab(next);
    const p = new URLSearchParams(searchParams);
    if (next === 'tickets') p.set('tab', 'tickets');
    else p.delete('tab');
    setSearchParams(p, { replace: true });
  }

  function openTicket(id: string | null) {
    setSelectedId(id);
    setReply('');
    const p = new URLSearchParams(searchParams);
    p.set('tab', 'tickets');
    if (id) p.set('ticket', id);
    else p.delete('ticket');
    setSearchParams(p, { replace: true });
  }

  const q = search.trim().toLowerCase();
  const filteredGuides = useMemo(() => GUIDES.filter((g) => !q || g.title.toLowerCase().includes(q) || g.body.toLowerCase().includes(q)), [q]);
  const filteredFaqs = useMemo(() => FAQS.filter((f) => !q || f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q)), [q]);
  const filteredTickets = useMemo(() => tickets.filter((t) => !q || t.subject.toLowerCase().includes(q) || t.ticketNo.toLowerCase().includes(q) || t.description.toLowerCase().includes(q)), [tickets, q]);

  async function createTicket() {
    if (form.subject.trim().length < 4) { setFormError('Enter a subject of at least 4 characters.'); return; }
    if (form.description.trim().length < 10) { setFormError('Describe the problem in at least 10 characters.'); return; }
    setBusy('create');
    setFormError('');
    try {
      const fd = new FormData();
      fd.append('category', form.category);
      fd.append('subject', form.subject.trim());
      fd.append('description', form.description.trim());
      fd.append('priority', form.priority);
      if (attachment) fd.append('attachment', attachment, attachment.name);
      const res = await uploadForm<{ ticket: TicketRow }>('/api/support/tickets', fd);
      toast(`Support ticket ${res.ticket.ticketNo} created.`);
      setCreateOpen(false);
      setForm({ category: 'upload', subject: '', description: '', priority: 'medium' });
      setAttachment(null);
      await loadTickets();
      openTicket(res.ticket.id);
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy('');
    }
  }

  async function sendReply() {
    if (!detail || !reply.trim()) return;
    setBusy('reply');
    try {
      const res = await api<{ ticket: TicketRow }>(`/api/support/tickets/${detail.id}/messages`, { method: 'POST', body: { body: reply.trim() } });
      setDetail(res.ticket);
      setReply('');
      toast('Reply added.');
      await loadTickets();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  async function patchTicket(status?: string, priority?: string) {
    if (!detail) return;
    setBusy('patch');
    try {
      const res = await api<{ ticket: TicketRow }>(`/api/support/tickets/${detail.id}`, { method: 'PATCH', body: { status, priority } });
      setDetail(res.ticket);
      toast('Ticket updated.');
      await loadTickets();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy('');
    }
  }

  function downloadAttachment(t: TicketRow) {
    downloadFile(`/api/support/tickets/${t.id}/attachment`, t.attachmentName ?? 'attachment')
      .then((n) => toast(`Downloaded ${n}.`))
      .catch((err) => toast(errorMessage(err), 'error'));
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Administration"
        title="Help & support"
        description="Step-by-step guides, answers to common questions and a support ticket channel for reporting problems with uploads, quality checks, classification, scoring and access."
        actions={
          <div className="flex flex-wrap gap-2">
            <Badge tone="olive" className="bg-ivory/80">Guides · FAQ · Support tickets</Badge>
            <Btn variant="primary" size="sm" icon={Plus} onClick={() => { setFormError(''); setCreateOpen(true); }}>New support ticket</Btn>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label="Help section"
          value={tab}
          onChange={(v) => changeTab(v)}
          options={[
            { value: 'guides', label: 'Guides & FAQ' },
            { value: 'tickets', label: `Support tickets (${tickets.length})` },
          ]}
        />
        <div className="relative min-w-[220px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tab === 'guides' ? 'Search guides and FAQ…' : 'Search your tickets…'} aria-label="Search help" className="input h-9 pl-9 text-[12px]" />
        </div>
      </div>

      {tab === 'guides' && (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(300px,0.8fr)]">
          <section className="space-y-2.5">
            <h2 className="flex items-center gap-1.5 font-display text-[13px] font-extrabold text-charcoal"><BookOpen size={15} className="text-olive-600" /> Guides ({filteredGuides.length})</h2>
            {filteredGuides.length === 0 ? <div className="card p-5"><EmptyState icon={Search} title="No guide matches your search" description="Try another keyword or open a support ticket." /></div> : (
              filteredGuides.map((g) => {
                const open = openGuide === g.id;
                return (
                  <div key={g.id} className="card overflow-hidden">
                    <button type="button" onClick={() => setOpenGuide(open ? null : g.id)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left" aria-expanded={open}>
                      <span className="font-display text-[12.5px] font-extrabold text-charcoal">{g.title}</span>
                      <ChevronDown size={15} className={cn('shrink-0 text-muted transition-transform', open && 'rotate-180')} aria-hidden="true" />
                    </button>
                    {open && <p className="border-t border-stone/60 px-4 py-3 text-[12px] leading-relaxed text-muted">{g.body}</p>}
                  </div>
                );
              })
            )}
          </section>
          <section className="space-y-2.5">
            <h2 className="flex items-center gap-1.5 font-display text-[13px] font-extrabold text-charcoal"><CircleHelp size={15} className="text-olive-600" /> Frequently asked questions ({filteredFaqs.length})</h2>
            {filteredFaqs.map((f, i) => (
              <details key={i} className="card px-4 py-3">
                <summary className="cursor-pointer font-display text-[12px] font-bold text-charcoal">{f.q}</summary>
                <p className="mt-2 text-[11.5px] leading-relaxed text-muted">{f.a}</p>
              </details>
            ))}
            <Callout tone="info" title="Still stuck?">
              Open a support ticket with the exact page, what you expected and what happened. Attach a screenshot or the affected file (PNG, JPG, PDF, DOCX, XLSX, CSV, TXT or LOG up to 10 MB). Your ticket history stays private to you; administrators can reply and resolve it.
            </Callout>
          </section>
        </div>
      )}

      {tab === 'tickets' && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(380px,1.1fr)]">
          <section className="space-y-2.5">
            {ticketsError && <div role="alert" className="rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">{ticketsError}</div>}
            {filteredTickets.length === 0 ? (
              <div className="card p-6"><EmptyState icon={LifeBuoy} title="No support tickets yet" description="When something does not work as expected, create a ticket and track the conversation here." /></div>
            ) : (
              filteredTickets.map((t) => (
                <button key={t.id} type="button" onClick={() => openTicket(t.id)} className={cn('card w-full p-4 text-left transition-shadow hover:shadow-[var(--shadow-float)]', selectedId === t.id && 'ring-2 ring-olive-500/50')}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10.5px] text-muted">{t.ticketNo}</span>
                    <Badge tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Badge>
                    <Badge tone={t.priority === 'high' ? 'danger' : t.priority === 'medium' ? 'gold' : 'neutral'}>{t.priority}</Badge>
                    <Badge tone="neutral">{CATEGORY_LABEL[t.category] ?? t.category}</Badge>
                  </div>
                  <p className="mt-1.5 font-display text-[12.5px] font-extrabold text-charcoal">{t.subject}</p>
                  <p className="mt-0.5 text-[10.5px] text-muted">{isAdmin ? `${t.createdByName} · ` : ''}{fmtDateTime(t.createdAt)}</p>
                </button>
              ))
            )}
          </section>

          <section className="card p-5">
            {!selectedId ? (
              <div className="space-y-3">
                <EmptyState icon={MessageSquare} title="Select a ticket" description="Choose a ticket to see the conversation and reply." />
                <div className="flex justify-center"><Btn variant="primary" size="sm" icon={Plus} onClick={() => { setFormError(''); setCreateOpen(true); }}>New support ticket</Btn></div>
              </div>
            ) : detailBusy && !detail ? (
              <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-9 animate-pulse rounded-control bg-stone/40" />)}</div>
            ) : detail ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-[10.5px] text-muted">{detail.ticketNo} · {detail.createdByName}{isAdmin ? ` (${detail.createdByEmail})` : ''}</p>
                    <h2 className="mt-1 font-display text-[15px] font-extrabold text-charcoal">{detail.subject}</h2>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge tone={STATUS_TONE[detail.status]}>{STATUS_LABEL[detail.status]}</Badge>
                      <Badge tone={detail.priority === 'high' ? 'danger' : detail.priority === 'medium' ? 'gold' : 'neutral'}>{detail.priority}</Badge>
                      <Badge tone="neutral">{CATEGORY_LABEL[detail.category] ?? detail.category}</Badge>
                    </div>
                  </div>
                  <button type="button" className="icon-btn h-7 w-7 shrink-0" aria-label="Close ticket details" onClick={() => openTicket(null)}><X size={14} /></button>
                </div>

                {isAdmin && detail.status !== 'resolved' && (
                  <div className="flex flex-wrap items-center gap-2 rounded-control border border-stone/60 bg-cream/30 px-3 py-2">
                    <span className="text-[11px] font-semibold text-charcoal">Admin actions:</span>
                    {detail.status === 'open' && <Btn variant="secondary" size="sm" disabled={busy === 'patch'} onClick={() => void patchTicket('in_review')}>Mark in review</Btn>}
                    <Btn variant="primary" size="sm" disabled={busy === 'patch'} onClick={() => void patchTicket('resolved')}>Mark resolved</Btn>
                    <select aria-label="Ticket priority" className="input h-8 w-auto text-[11.5px]" value={detail.priority} onChange={(e) => void patchTicket(undefined, e.target.value)} disabled={busy === 'patch'}>
                      {['low', 'medium', 'high'].map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </div>
                )}
                {isAdmin && detail.status === 'resolved' && (
                  <Btn variant="secondary" size="sm" disabled={busy === 'patch'} onClick={() => void patchTicket('open')}>Reopen ticket</Btn>
                )}

                {detail.hasAttachment && detail.attachmentName && (
                  <button type="button" className="flex items-center gap-1.5 text-[11.5px] font-semibold text-olive-800 hover:underline" onClick={() => downloadAttachment(detail)}>
                    <Paperclip size={13} /> Download attachment: {detail.attachmentName}
                  </button>
                )}

                <ul className="space-y-2">
                  {(detail.messages ?? []).map((m) => (
                    <li key={m.id} className={cn('rounded-control border px-3 py-2.5', m.authorRole === 'admin' ? 'border-olive-300/60 bg-olive-50/50' : 'border-stone/60 bg-cream/30')}>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted">
                        <span className="font-bold text-charcoal">{m.authorName}{m.authorRole === 'admin' ? ' · Support' : ''}</span>
                        <span>{fmtDateTime(m.createdAt)}</span>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-[12px] leading-relaxed text-charcoal">{m.body}</p>
                    </li>
                  ))}
                </ul>

                {detail.status === 'resolved' && !isAdmin ? (
                  <p className="rounded-control border border-stone/60 bg-cream/30 px-3 py-2 text-[11.5px] text-muted">This ticket is resolved. Open a new ticket if the problem returns.</p>
                ) : (
                  <div>
                    <textarea className="input min-h-[70px] text-[12px]" value={reply} onChange={(e) => setReply(e.target.value)} placeholder={isAdmin ? 'Write a support reply…' : 'Add more information or reply to support…'} />
                    <div className="mt-2 flex justify-end">
                      <Btn variant="primary" size="sm" icon={Send} disabled={!reply.trim() || busy === 'reply'} onClick={() => void sendReply()}>{busy === 'reply' ? 'Sending…' : 'Send reply'}</Btn>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </section>
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-charcoal/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Create support ticket">
          <div className="mt-6 w-full max-w-[560px] rounded-panel border border-stone/70 bg-ivory p-5 shadow-[var(--shadow-float)]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-[16px] font-extrabold text-charcoal">New support ticket</h2>
                <p className="mt-0.5 text-[11.5px] text-muted">Describe the problem. Attach a file if it helps.</p>
              </div>
              <button type="button" className="icon-btn h-8 w-8" aria-label="Close" onClick={() => setCreateOpen(false)}><X size={16} /></button>
            </div>
            <div className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block"><span className="field-label">Category</span>
                  <select className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                    {categories.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c] ?? c}</option>)}
                  </select>
                </label>
                <label className="block"><span className="field-label">Priority</span>
                  <select className="input" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                    <option value="low">low</option><option value="medium">medium</option><option value="high">high</option>
                  </select>
                </label>
              </div>
              <label className="block"><span className="field-label">Subject</span><input className="input" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Short summary of the problem" /></label>
              <label className="block"><span className="field-label">Description</span><textarea className="input min-h-[110px]" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What did you do, what did you expect, and what happened?" /></label>
              <label className="block"><span className="field-label">Attachment (optional, max 10 MB)</span><input type="file" accept=".png,.jpg,.jpeg,.pdf,.docx,.xlsx,.csv,.txt,.log" onChange={(e) => setAttachment(e.target.files?.[0] ?? null)} className="text-[11.5px]" /></label>
              {formError && <p role="alert" className="rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2 text-[12px] text-wine">{formError}</p>}
              <div className="flex justify-end gap-2">
                <Btn variant="ghost" onClick={() => setCreateOpen(false)}>Cancel</Btn>
                <Btn variant="primary" icon={Plus} onClick={() => void createTicket()} disabled={busy === 'create'}>{busy === 'create' ? 'Creating…' : 'Create ticket'}</Btn>
              </div>
            </div>
          </div>
        </div>
      )}
      <input type="hidden" value={user.role} />
    </div>
  );
}
