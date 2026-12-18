import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  FileText,
  Flag,
  Info,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';
import { Badge, Btn, Callout, EmptyState, PageHead, PriorityBadge, Segmented } from '../components/ui';
import { CRITERION_MAP } from '../data/seed';
import { answerQuestion, SUGGESTED_QUESTIONS, type AnswerRef, type AssistantAnswer } from '../lib/assistant';
import { useStore } from '../lib/store';
import { cn, fmtDate, PRIORITY_ORDER, priorityLabel } from '../lib/utils';
import type { GapCategory, Priority } from '../types';

const GROUPS: { priority: Priority; title: string; desc: string; bar: string; soft: string }[] = [
  { priority: 'critical', title: 'Critical', desc: 'Act now — these gaps block credible evidence and carry the largest near-term impact.', bar: 'bg-burgundy', soft: 'bg-burgundy/[0.055]' },
  { priority: 'high', title: 'High', desc: 'Complete before the final review checkpoint; unresolved items will limit readiness.', bar: 'bg-terracotta', soft: 'bg-terracotta/[0.055]' },
  { priority: 'medium', title: 'Medium', desc: 'Strengthen the evidence base in the current cycle where capacity allows.', bar: 'bg-gold', soft: 'bg-gold-light/20' },
  { priority: 'low', title: 'Low', desc: 'Small improvements that tidy up traceability and completeness.', bar: 'bg-olive-300', soft: 'bg-olive-50/60' },
];

const CAUSE: Record<GapCategory, string> = {
  missing: 'The required record was not collected or uploaded during the preparation cycle.',
  outdated: 'The evidence was not refreshed after a later change in equipment, records or process.',
  inconsistent: 'The calculation method used in the workbook differs from the configured approved method.',
  incomplete: 'A document was uploaded, but required sections or supporting details are absent.',
  duplicate: 'The same evidence was uploaded more than once under a different scan or file name.',
  conflict: 'Two records describe the same evidence but differ in version or metadata.',
  unverified: 'The claim or record lacks verified supporting proof in the evidence library.',
  format: 'The file format or structure does not let a reviewer inspect the required evidence reliably.',
};

type ChatMessage = { id: string; role: 'user' | 'assistant'; text?: string; answer?: AssistantAnswer };

let chatId = 0;
function nextChatId() {
  chatId += 1;
  return `m-${chatId}`;
}

function initialMessage(): ChatMessage {
  return {
    id: 'hello',
    role: 'assistant',
    answer: {
      title: 'Ask the evidence-linked assistant',
      text: 'I answer only from the current Evident workspace — gaps, evidence records, criteria, readiness and the preparation cycle. No live language model is used; every response is a deterministic demonstration grounded in your data.',
      bullets: ['Choose a suggested question below, or ask about a criterion or department.', 'Each answer links to the records it used, so you can inspect the source.'],
      refs: [],
    },
  };
}

export default function Recommendations() {
  const { state, metrics, currentUser } = useStore();
  const navigate = useNavigate();
  const user = currentUser!;
  const isHod = user.role === 'hod';
  const dept = isHod ? state.departments.find((d) => d.id === user.departmentId) : null;

  const scopedOpen = useMemo(
    () => state.gaps.filter((g) => g.status !== 'resolved' && (!isHod || g.departmentId === user.departmentId)),
    [state.gaps, isHod, user.departmentId],
  );

  const [filter, setFilter] = useState<'all' | Priority>('all');
  const [expanded, setExpanded] = useState<Set<Priority>>(new Set());
  const [messages, setMessages] = useState<ChatMessage[]>(() => [initialMessage()]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const chatBoxRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (chatBoxRef.current) chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight;
  }, [messages, thinking]);

  useEffect(() => () => { if (timerRef.current) window.clearTimeout(timerRef.current); }, []);

  const counts: Record<Priority, number> = {
    critical: scopedOpen.filter((g) => g.priority === 'critical').length,
    high: scopedOpen.filter((g) => g.priority === 'high').length,
    medium: scopedOpen.filter((g) => g.priority === 'medium').length,
    low: scopedOpen.filter((g) => g.priority === 'low').length,
  };
  const urgent = counts.critical + counts.high;
  const potential = scopedOpen.reduce((a, g) => a + g.marksPotential, 0);

  const visibleGroups = GROUPS.filter((g) => (filter === 'all' ? true : g.priority === filter));

  function toggleGroup(p: Priority) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  }

  function ask(question: string) {
    const q = question.trim();
    if (!q || thinking) return;
    setMessages((prev) => [...prev, { id: nextChatId(), role: 'user', text: q }]);
    setInput('');
    setThinking(true);
    timerRef.current = window.setTimeout(() => {
      const answer = answerQuestion(q, state, metrics, user);
      setMessages((prev) => [...prev, { id: nextChatId(), role: 'assistant', answer }]);
      setThinking(false);
    }, 520);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    ask(input);
  }

  function clearChat() {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setThinking(false);
    setInput('');
    setMessages([initialMessage()]);
  }

  function openRef(ref: AnswerRef) {
    navigate(ref.route);
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Accreditation intelligence"
        title="AI recommendations"
        description="Evidence-linked corrective actions and a grounded question-and-answer assistant. Every recommendation traces back to a criterion, a gap and accountable owner."
        actions={<Badge tone="gold" dot className="bg-ivory/80">Deterministic demo · grounded in workspace data</Badge>}
      />

      <Callout tone="info" title="How this engine works in the prototype">
        Recommendations are generated by deterministic rules from the shared demonstration dataset. No live language model is called and no official NBA requirement is invented. Answers quote only workspace records and clearly state when data is unavailable.
      </Callout>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {[
          { label: 'Open recommendations', value: scopedOpen.length, sub: isHod ? 'Scoped to your department' : 'One per open evidence gap', icon: Sparkles, cls: 'bg-[#EEF2E6] border-olive-100 text-olive-900' },
          { label: 'Urgent actions', value: urgent, sub: `${counts.critical} critical · ${counts.high} high`, icon: AlertTriangle, cls: 'bg-[#F8EAE3] border-terracotta/20 text-[#8a452f]' },
          { label: 'Illustrative marks in reach', value: `+${potential}`, sub: 'If all open gaps in scope were resolved', icon: Flag, cls: 'bg-[#F6EEDD] border-gold-light text-[#6d5324]' },
        ].map((s) => (
          <div key={s.label} className={cn('rounded-[18px] border p-4 shadow-[var(--shadow-card)]', s.cls)}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold opacity-75">{s.label}</p>
              <s.icon size={17} strokeWidth={1.9} aria-hidden="true" />
            </div>
            <p className="mt-2.5 font-display text-[27px] font-extrabold leading-none tracking-[-0.04em] tabular">{s.value}</p>
            <p className="mt-1.5 text-[11px] leading-snug opacity-65">{s.sub}</p>
          </div>
        ))}
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        {/* Recommendations */}
        <section className="min-w-0 space-y-4" aria-labelledby="rec-list-title">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="eyebrow">Priority action centre</p>
              <h2 id="rec-list-title" className="section-title mt-1">What to fix, why, and what to do next</h2>
            </div>
            <Segmented
              label="Filter recommendations by priority"
              size="sm"
              value={filter}
              onChange={(v) => setFilter(v)}
              options={[
                { value: 'all', label: 'All', count: scopedOpen.length },
                { value: 'critical', label: 'Critical', count: counts.critical },
                { value: 'high', label: 'High', count: counts.high },
                { value: 'medium', label: 'Medium', count: counts.medium },
                { value: 'low', label: 'Low', count: counts.low },
              ]}
            />
          </div>

          {scopedOpen.length === 0 ? (
            <div className="card">
              <EmptyState icon={CheckCircle2} title="No recommendations right now" description="Every open gap in your scope has been resolved. Recommendations will reappear automatically if new gaps are detected after evidence review." action={<Btn variant="secondary" icon={ArrowRight} onClick={() => navigate('/gaps')}>Open gap history</Btn>} />
            </div>
          ) : (
            visibleGroups.map((group) => {
              const items = scopedOpen
                .filter((g) => g.priority === group.priority)
                .sort((a, b) => b.marksPotential - a.marksPotential || a.dueDate.localeCompare(b.dueDate));
              if (items.length === 0) return null;
              const isExpanded = filter !== 'all' || expanded.has(group.priority);
              const shown = isExpanded ? items : items.slice(0, 2);
              return (
                <div key={group.priority} className="space-y-2.5">
                  <div className="flex items-start gap-3 px-1 pt-1">
                    <span className={cn('mt-1.5 h-3 w-1 rounded-full', group.bar)} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-[13.5px] font-extrabold uppercase tracking-[0.08em] text-charcoal">{group.title}</h3>
                        <span className="rounded-full bg-linen px-2 py-0.5 font-display text-[10.5px] font-extrabold text-charcoal/70 tabular">{items.length}</span>
                      </div>
                      <p className="mt-0.5 text-[11.5px] leading-snug text-muted">{group.desc}</p>
                    </div>
                  </div>

                  {shown.map((g) => (
                    <article key={g.id} className={cn('overflow-hidden rounded-[18px] border border-stone/70 bg-ivory shadow-[var(--shadow-card)]')}>
                      <div className={cn('border-b border-stone/55 px-4 py-4 sm:px-5', group.soft)}>
                        <div className="flex flex-wrap items-start justify-between gap-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <PriorityBadge priority={g.priority} />
                            <span className="chip chip-neutral font-display">{g.id}</span>
                            <span className="chip chip-olive">{g.criterionId} · {CRITERION_MAP[g.criterionId].shortName}</span>
                            <span className="chip chip-neutral">{g.departmentId === 'INST' ? 'Institution' : g.departmentId}</span>
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-full bg-olive-600 px-2.5 py-1 font-display text-[11px] font-extrabold text-ivory tabular">+{g.marksPotential} <span className="font-medium opacity-70">marks est.</span></span>
                        </div>
                        <h4 className="mt-2.5 font-display text-[16px] font-extrabold leading-snug tracking-[-0.02em] text-charcoal">{g.title}</h4>
                      </div>

                      <div className="space-y-3.5 px-4 py-4 sm:px-5">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">What is wrong</p>
                            <p className="mt-1 text-[12px] leading-relaxed text-charcoal/85">{g.currentCondition}</p>
                          </div>
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Why it happened</p>
                            <p className="mt-1 text-[12px] leading-relaxed text-charcoal/85">{CAUSE[g.category]} <span className="text-muted">{g.whyMatters}</span></p>
                          </div>
                        </div>

                        <div className="rounded-[13px] border border-stone/65 bg-cream/45 px-3.5 py-2.5">
                          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Missing or inadequate evidence</p>
                          <p className="mt-1 text-[12px] leading-relaxed text-charcoal/85">{g.requirement}</p>
                        </div>

                        <div className="rounded-[13px] border border-gold-light bg-gold-light/25 px-3.5 py-2.5">
                          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#6d5324]"><Sparkles size={11} aria-hidden="true" /> Corrective action</p>
                          <p className="mt-1 text-[12px] font-medium leading-relaxed text-charcoal">{g.recommendedAction}</p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-stone/55 pt-3">
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted">
                            <span><span className="font-semibold text-charcoal">{g.assignedTo ?? g.owner}</span> · {g.assignedTo ? 'assigned' : 'not yet assigned'}</span>
                            <span className="inline-flex items-center gap-1"><CalendarDays size={12} aria-hidden="true" /> Due {fmtDate(g.dueDate, { day: 'numeric', month: 'short' })}</span>
                          </div>
                          <Btn variant="primary" size="sm" iconRight={ArrowRight} onClick={() => navigate(`/gaps?gap=${g.id}`)}>Open gap workspace</Btn>
                        </div>
                      </div>
                    </article>
                  ))}

                  {items.length > 2 && filter === 'all' && (
                    <button type="button" onClick={() => toggleGroup(group.priority)} className="flex w-full items-center justify-center gap-1.5 rounded-[13px] border border-dashed border-stone bg-ivory/50 px-3 py-2.5 font-display text-[12px] font-bold text-olive-800 transition-colors hover:border-olive-200 hover:bg-olive-50/60">
                      {expanded.has(group.priority) ? `Show fewer ${group.title.toLowerCase()} recommendations` : `Show all ${items.length} ${group.title.toLowerCase()} recommendations`}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </section>

        {/* Evidence-linked assistant */}
        <section className="card flex min-w-0 flex-col overflow-hidden xl:sticky xl:top-[82px]" aria-labelledby="assistant-title">
          <div className="olive-mesh-soft relative overflow-hidden px-5 py-4 text-ivory">
            <div className="pointer-events-none absolute -right-10 -top-14 h-40 w-40 rounded-full border border-ivory/10" aria-hidden="true" />
            <div className="relative flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] border border-ivory/15 bg-white/[0.08] text-gold-light"><Sparkles size={19} aria-hidden="true" /></span>
                <div>
                  <h2 id="assistant-title" className="font-display text-[16px] font-extrabold tracking-[-0.02em] text-ivory">Evidence-linked assistant</h2>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-ivory/60">{isHod ? `Scoped to ${dept?.name ?? 'your department'} · answers cite workspace records` : 'Answers cite workspace records · no external AI call'}</p>
                </div>
              </div>
              <button type="button" onClick={clearChat} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[10.5px] font-semibold text-ivory/55 transition-colors hover:bg-white/10 hover:text-ivory" aria-label="Clear conversation">
                <RotateCcw size={12} aria-hidden="true" /> Clear
              </button>
            </div>
          </div>

          <div ref={chatBoxRef} className="max-h-[520px] min-h-[340px] flex-1 space-y-4 overflow-y-auto bg-cream/35 px-4 py-4 sm:px-5" aria-live="polite">
            {messages.map((m) =>
              m.role === 'user' ? (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[88%] rounded-[16px] rounded-br-[5px] bg-olive-600 px-3.5 py-2.5 text-[12.5px] font-medium leading-relaxed text-ivory shadow-[0_10px_20px_-16px_rgba(65,79,43,0.9)]">
                    {m.text}
                  </div>
                </div>
              ) : m.answer ? (
                <div key={m.id} className="animate-fade-up">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-gold-light/60 text-gold-dark"><Sparkles size={14} aria-hidden="true" /></span>
                    <div className="min-w-0 flex-1 rounded-[16px] rounded-tl-[5px] border border-stone/65 bg-ivory px-3.5 py-3 shadow-[0_10px_24px_-22px_rgba(48,56,44,0.5)]">
                      <p className="font-display text-[13px] font-extrabold leading-snug text-charcoal">{m.answer.title}</p>
                      <p className="mt-1.5 text-[12px] leading-relaxed text-charcoal/80">{m.answer.text}</p>
                      {m.answer.bullets.length > 0 && (
                        <ul className="mt-2.5 space-y-1.5">
                          {m.answer.bullets.map((b, i) => (
                            <li key={i} className="flex items-start gap-2 text-[12px] leading-relaxed text-charcoal/85">
                              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-olive-500" aria-hidden="true" />
                              <span>{b}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {m.answer.refs.length > 0 && (
                        <div className="mt-3 border-t border-stone/55 pt-2.5">
                          <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-muted">Records used in this answer</p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {m.answer.refs.map((ref) => (
                              <button key={ref.route + ref.label} type="button" onClick={() => openRef(ref)} className="inline-flex max-w-full items-center gap-1.5 rounded-[9px] border border-stone/70 bg-cream/45 px-2 py-1.5 text-left text-[11px] font-semibold text-olive-800 transition-colors hover:border-olive-300 hover:bg-olive-50">
                                {ref.kind === 'gap' ? <Flag size={11} className="shrink-0" aria-hidden="true" /> : ref.kind === 'evidence' ? <FileText size={11} className="shrink-0" aria-hidden="true" /> : ref.kind === 'criterion' ? <BookOpen size={11} className="shrink-0" aria-hidden="true" /> : <ArrowUpRight size={11} className="shrink-0" aria-hidden="true" />}
                                <span className="truncate">{ref.label}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {m.answer.action && (
                        <button type="button" onClick={() => navigate(m.answer!.action!.route)} className="mt-3 inline-flex items-center gap-1.5 rounded-[10px] bg-olive-600 px-3 py-2 font-display text-[11.5px] font-bold text-ivory transition-colors hover:bg-olive-800">
                          {m.answer.action.label} <ArrowRight size={12} aria-hidden="true" />
                        </button>
                      )}
                      <p className="mt-2.5 text-[9.5px] leading-snug text-muted/80">Deterministic demo response · grounded in the current workspace dataset · not a live AI model</p>
                    </div>
                  </div>
                </div>
              ) : null,
            )}
            {thinking && (
              <div className="flex items-start gap-2.5" role="status" aria-label="Preparing a grounded answer">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-gold-light/60 text-gold-dark"><Sparkles size={14} aria-hidden="true" /></span>
                <div className="inline-flex items-center gap-1.5 rounded-[16px] rounded-tl-[5px] border border-stone/65 bg-ivory px-4 py-3">
                  <span className="h-1.5 w-1.5 animate-soft-pulse rounded-full bg-olive-500" />
                  <span className="h-1.5 w-1.5 animate-soft-pulse rounded-full bg-olive-500" style={{ animationDelay: '150ms' }} />
                  <span className="h-1.5 w-1.5 animate-soft-pulse rounded-full bg-olive-500" style={{ animationDelay: '300ms' }} />
                  <span className="ml-1 text-[11px] text-muted">Reading workspace records…</span>
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-stone/60 bg-ivory px-4 py-3.5 sm:px-5">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Suggested questions</p>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={thinking}
                  onClick={() => ask(q)}
                  className="rounded-full border border-stone/70 bg-cream/45 px-2.5 py-1.5 text-left text-[11px] font-medium leading-snug text-charcoal/80 transition-colors hover:border-olive-300 hover:bg-olive-50 hover:text-olive-900 disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
            <form onSubmit={submit} className="mt-3 flex items-center gap-2">
              <label htmlFor="assistant-input" className="sr-only">Ask a question about this workspace</label>
              <input
                id="assistant-input"
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about a criterion, department or gap…"
                className="input h-10 flex-1 text-[12.5px]"
                disabled={thinking}
                autoComplete="off"
              />
              <Btn type="submit" variant="primary" icon={Send} disabled={thinking || !input.trim()} aria-label="Send question">
                Ask
              </Btn>
            </form>
            <p className="mt-2 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
              <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
              {isHod ? 'Answers use gaps and records in your department scope plus shared institution-level evidence. ' : ''}The assistant will not invent official requirements, achievements or evidence.
            </p>
          </div>
        </section>
      </div>

      <p className="flex items-start gap-1.5 px-1 text-[10.5px] leading-snug text-muted">
        <Clock size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
        Recommendations and answers update automatically from one shared dataset. Resolving a gap or verifying evidence changes what appears here.
      </p>
    </div>
  );
}
