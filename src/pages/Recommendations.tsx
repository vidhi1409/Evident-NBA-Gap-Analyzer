import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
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
import { api, errorMessage } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useStore } from '../lib/store';
import { cn, fmtDate } from '../lib/utils';
import type { Priority } from '../types';

type Rec = {
  id: string; sourceType: 'gap' | 'document' | 'attainment' | 'eligibility' | 'task'; sourceId: string;
  title: string; problem: string; why: string; criterionId: string; criterionName: string;
  criterionWeight: number; criterionReadinessPercent: number | null; departmentId: string | null;
  evidenceMissing: string; weakEvidence: string[]; action: string; documentToCollect: string;
  urgency: string; priority: Priority; dueDate: string | null; daysUntilDue: number | null; status: string;
  estimatedMarksImpact: number | null; marksImpactNote: string; affectedSubcriterion: string;
  rankScore: number; factors: Record<string, unknown>;
  tasks: { id: string; title: string; status: string; assigneeName: string; dueDate: string | null }[];
  route: string; citations: { type: string; id: string; label: string; detail: string }[];
};
type RecResponse = {
  generatedAt: string; language: string; frameworkId: string | null; frameworkLabel: string | null;
  scores: { readiness: number; marks: number; maxMarks: number; provisional: boolean; expectedSimulatedOutcome?: { label: string; status: string } };
  recommendations: Rec[];
  counts: { total: number; highPriority: number; openGaps: number; unverifiedDocs: number; attainmentCorrections: number; bySource: Record<string, number> };
  rankingBasis: string; disclaimer: string;
};
type Citation = { type: string; id: string; label: string; detail: string };
type Answer = {
  intent: string; title: string; answer: string; facts: { label: string; value: string; source: string }[];
  citations: Citation[]; suggestedActions: { label: string; route: string }[]; grounded: boolean;
  disclaimer: string; language: string;
};
type PlannerItem = Rec & {
  category: string; tags: string[];
  effort: { level: 'low' | 'medium' | 'high' | null; note: string; updatedBy?: string; updatedAt?: string; unknown: boolean };
  effortLabel: string; simulatedGain: number | null; simulationNote: string | null; dependencyNote: string | null;
};
type PlannerResponse = {
  generatedAt: string; frameworkId: string | null; frameworkLabel: string | null; items: PlannerItem[];
  counts: { total: number; mandatoryEligibility: number; highImpactUrgent: number; lowEffort: number; blocked: number; effortUnknown: number };
  effortScaleNote: string; doubleCountingNote: string; disclaimer: string;
};
type ChatMessage = { id: string; role: 'user' | 'assistant'; text?: string; answer?: Answer };
let chatId = 0;
const nextChatId = () => `m-${++chatId}`;

function citationRoute(c: Citation): string {
  if (c.type === 'gap') return `/gaps?gap=${c.id}`;
  if (c.type === 'document') return `/evidence?doc=${c.id}`;
  if (c.type === 'task') return `/tasks?task=${c.id}`;
  if (c.type === 'department') return `/departments?dept=${c.id}`;
  if (c.type === 'attainment' || c.type === 'attainment_finding') return '/attainment';
  if (c.type === 'framework' || c.type === 'score') return '/scoring';
  return '/gaps';
}

const GROUPS: { priority: Priority; title: string; desc: string; bar: string; soft: string }[] = [
  { priority: 'critical', title: 'Critical', desc: 'Act now — these gaps block credible evidence and carry the largest near-term impact.', bar: 'bg-burgundy', soft: 'bg-burgundy/[0.055]' },
  { priority: 'high', title: 'High', desc: 'Complete before the final review checkpoint; unresolved items will limit readiness.', bar: 'bg-terracotta', soft: 'bg-terracotta/[0.055]' },
  { priority: 'medium', title: 'Medium', desc: 'Strengthen the evidence base in the current cycle where capacity allows.', bar: 'bg-gold', soft: 'bg-gold-light/20' },
  { priority: 'low', title: 'Low', desc: 'Small improvements that tidy up traceability and completeness.', bar: 'bg-olive-300', soft: 'bg-olive-50/60' },
];

export default function Recommendations() {
  const { currentUser, toast } = useStore();
  const { lang } = useI18n();
  const navigate = useNavigate();
  const user = currentUser!;
  const isHod = user.role === 'hod';
  const [data, setData] = useState<RecResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'all' | Priority>('all');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [planner, setPlanner] = useState<PlannerResponse | null>(null);
  const [effortBusy, setEffortBusy] = useState('');
  const [plannerFilter, setPlannerFilter] = useState<'all' | 'mandatory_eligibility' | 'high_impact_urgent' | 'low_effort' | 'blocked_by_dependency'>('all');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const chatBoxRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api<RecResponse>(`/api/recommendations?lang=${lang}`);
      setData(res);
      const s = await api<{ suggestions: string[] }>(`/api/assistant/suggestions?lang=${lang}`).catch(() => ({ suggestions: [] }));
      setSuggestions(s.suggestions);
      const pl = await api<PlannerResponse>(`/api/planner?lang=${lang}`).catch(() => null);
      setPlanner(pl);
    } catch (err) {
      setError(errorMessage(err));
    } finally { setLoading(false); }
  }, [lang]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (chatBoxRef.current) chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight;
  }, [messages, thinking]);

  const recs = data?.recommendations ?? [];
  const counts: Record<Priority, number> = useMemo(() => ({
    critical: recs.filter((r) => r.priority === 'critical').length,
    high: recs.filter((r) => r.priority === 'high').length,
    medium: recs.filter((r) => r.priority === 'medium').length,
    low: recs.filter((r) => r.priority === 'low').length,
  }), [recs]);
  const potential = recs.reduce((a, r) => a + (r.estimatedMarksImpact ?? 0), 0);
  const visibleGroups = GROUPS.filter((g) => (filter === 'all' ? true : g.priority === filter));

  async function ask(question: string) {
    const q = question.trim();
    if (!q || thinking) return;
    setMessages((prev) => [...prev, { id: nextChatId(), role: 'user', text: q }]);
    setInput('');
    setThinking(true);
    try {
      const answer = await api<Answer>('/api/assistant/ask', { method: 'POST', body: { question: q, language: lang } });
      setMessages((prev) => [...prev, { id: nextChatId(), role: 'assistant', answer }]);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally { setThinking(false); }
  }

  function submit(e: FormEvent) { e.preventDefault(); void ask(input); }
  function clearChat() { setThinking(false); setInput(''); setMessages([]); }

  async function setEffort(recId: string, level: string) {
    setEffortBusy(recId);
    try {
      await api('/api/planner/effort', { method: 'POST', body: { recommendationId: recId, level: level || null } });
      const pl = await api<PlannerResponse>(`/api/planner?lang=${lang}`);
      setPlanner(pl);
      toast('Effort updated in the action planner.');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally { setEffortBusy(''); }
  }
  const plannerItems = (planner?.items ?? []).filter((i) => plannerFilter === 'all' || i.tags.includes(plannerFilter));

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Accreditation intelligence"
        title="AI recommendations"
        description="Evidence-linked corrective actions and a grounded question-and-answer assistant. Every recommendation is computed from stored gaps, evidence, scoring rules, attainment findings, tasks and deadlines."
        actions={<Badge tone="gold" dot className="bg-ivory/80">Grounded in database records</Badge>}
      />

      <Callout tone="info" title="How this engine works">
        {data?.rankingBasis ?? 'Recommendations are generated from recorded gap priority, criterion weightage, recorded marks potential, eligibility conditions, deadline proximity, readiness and task state.'} No institutional fact is invented. Answers quote only stored records and state when data is unavailable.
      </Callout>

      {error && <div role="alert" className="rounded-control border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">{error}</div>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Recommendations', value: String(recs.length), sub: isHod ? 'Scoped to your department' : 'Ranked from live stored records', icon: Sparkles, cls: 'bg-[#EEF2E6] border-olive-100 text-olive-900' },
          { label: 'Urgent actions', value: String(data?.counts.highPriority ?? 0), sub: `${counts.critical} critical · ${counts.high} high`, icon: AlertTriangle, cls: 'bg-[#F8EAE3] border-terracotta/20 text-[#8a452f]' },
          { label: 'Recorded marks potential', value: `+${potential}`, sub: 'Planning estimates on gap records', icon: Flag, cls: 'bg-[#F6EEDD] border-gold-light text-[#6d5324]' },
          { label: 'Live position', value: `${data?.scores.marks ?? '—'} / ${data?.scores.maxMarks ?? '—'}`, sub: `${data?.scores.readiness ?? '—'}% readiness · ${data?.scores.expectedSimulatedOutcome?.label ?? 'eligibility not evaluated'}`, icon: BookOpen, cls: 'bg-ivory border-stone/70 text-charcoal' },
        ].map((s) => (
          <div key={s.label} className={cn('rounded-panel border p-4 shadow-[var(--shadow-card)]', s.cls)}>
            <div className="flex items-center justify-between gap-2"><p className="text-[11px] font-semibold opacity-75">{s.label}</p><s.icon size={17} aria-hidden="true" /></div>
            <p className="mt-2.5 font-display text-[25px] font-extrabold leading-none tracking-[-0.04em] tabular">{s.value}</p>
            <p className="mt-1.5 text-[11px] leading-snug opacity-65">{s.sub}</p>
          </div>
        ))}
      </div>

      {planner && (
        <section className="card overflow-hidden" aria-labelledby="planner-title">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone/60 bg-cream/40 px-4 py-3.5 sm:px-5">
            <div>
              <p className="eyebrow">Intelligent action planner</p>
              <h2 id="planner-title" className="section-title mt-0.5">Which actions come first, and why</h2>
              <p className="mt-1 text-[11.5px] text-muted">Uses the active framework weightage, live gaps, eligibility gate, task dependencies and deadlines. Effort is coordinator-supplied; unknown effort is never invented.</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Badge tone="gold">{planner.counts.mandatoryEligibility} mandatory eligibility</Badge>
              <Badge tone="neutral">{planner.counts.highImpactUrgent} urgent</Badge>
              <Badge tone="sage">{planner.counts.lowEffort} low effort</Badge>
              <Badge tone="neutral">{planner.counts.effortUnknown} effort unknown</Badge>
            </div>
          </div>
          <div className="px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                ['all', 'All actions'], ['mandatory_eligibility', 'Mandatory eligibility'], ['high_impact_urgent', 'High impact urgent'],
                ['low_effort', 'Low effort'], ['blocked_by_dependency', 'Blocked by dependency'],
              ] as const).map(([val, label]) => (
                <button key={val} type="button" onClick={() => setPlannerFilter(val)} className={cn('rounded-full border px-2.5 py-1 text-[10.5px] font-bold transition-colors', plannerFilter === val ? 'border-olive-500 bg-olive-600 text-ivory' : 'border-stone/70 bg-ivory text-muted hover:border-olive-200 hover:bg-olive-50')}>{label}</button>
              ))}
            </div>
            {plannerFilter === 'low_effort' && plannerItems.length === 0 && <p className="mt-2 text-[11px] text-muted">No action is marked low effort yet. Set effort on any action below.</p>}
            <ul className="mt-2.5 space-y-2">
              {plannerItems.slice(0, 8).map((item, idx) => (
                <li key={item.id} className="rounded-control border border-stone/65 bg-cream/30 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-olive-600 font-display text-[9.5px] font-extrabold text-ivory">{idx + 1}</span>
                        <PriorityBadge priority={item.priority} />
                        {item.tags.map((tag) => <span key={tag} className="chip chip-olive bg-ivory px-2 py-0 text-[9px]">{tag.replace(/_/g, ' ')}</span>)}
                        {item.criterionId && <span className="chip chip-neutral bg-ivory px-2 py-0 text-[9px]">{item.criterionId}</span>}
                      </div>
                      <p className="mt-1 text-[12px] font-semibold leading-snug text-charcoal">{item.title}</p>
                      <p className="mt-0.5 text-[10.5px] leading-snug text-muted">Why: {item.why} <span className="block">Collect: {item.documentToCollect}</span></p>
                      {item.dependencyNote && <p className="mt-0.5 text-[10.5px] font-semibold text-[#8a452f]">{item.dependencyNote}</p>}
                      {item.simulatedGain !== null && <p className="mt-0.5 text-[10.5px] text-olive-800">Single-action scenario gain: +{item.simulatedGain} marks. {item.simulationNote}</p>}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <label className="flex items-center gap-1 text-[10px] font-semibold text-muted">
                        Effort
                        <select aria-label={`Effort for ${item.title}`} value={item.effort.level ?? ''} disabled={effortBusy === item.id} onChange={(e) => void setEffort(item.id, e.target.value)} className="input h-8 w-[92px] text-[11px]">
                          <option value="">Unknown</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
                        </select>
                      </label>
                      <Btn variant="secondary" size="sm" iconRight={ArrowRight} onClick={() => navigate(item.route)}>Open</Btn>
                    </div>
                  </div>
                </li>
              ))}
              {plannerItems.length === 0 && <li className="rounded-control border border-dashed border-stone px-3 py-4 text-center text-[11px] text-muted">No actions in this planner category.</li>}
            </ul>
            <p className="mt-2.5 text-[10px] leading-snug text-muted">{planner.doubleCountingNote} {planner.effortScaleNote}</p>
          </div>
        </section>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        {/* Recommendations */}
        <section className="min-w-0 space-y-4" aria-labelledby="rec-list-title">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="eyebrow">Priority action centre</p>
              <h2 id="rec-list-title" className="section-title mt-1">What to fix, why, and what to do next</h2>
            </div>
            <div className="flex items-center gap-2">
              <Segmented label="Filter recommendations by priority" size="sm" value={filter} onChange={(v) => setFilter(v)}
                options={[
                  { value: 'all', label: 'All', count: recs.length }, { value: 'critical', label: 'Critical', count: counts.critical },
                  { value: 'high', label: 'High', count: counts.high }, { value: 'medium', label: 'Medium', count: counts.medium },
                  { value: 'low', label: 'Low', count: counts.low },
                ]} />
              <Btn variant="ghost" size="sm" icon={RotateCcw} onClick={() => void load()} disabled={loading}>Refresh</Btn>
            </div>
          </div>

          {loading && !data ? <div className="card h-52 animate-pulse" /> : recs.length === 0 ? (
            <div className="card"><EmptyState icon={CheckCircle2} title="No open recommendations" description="No open gaps, unverified documents or high-severity attainment findings are stored in your scope. Recommendations reappear automatically when a record changes." action={<Btn variant="secondary" icon={ArrowRight} onClick={() => navigate('/gaps')}>Open gap history</Btn>} /></div>
          ) : (
            visibleGroups.map((group) => {
              const items = recs.filter((r) => r.priority === group.priority);
              if (items.length === 0) return null;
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
                  {items.map((r) => (
                    <article key={r.id} className="overflow-hidden rounded-panel border border-stone/70 bg-ivory shadow-[var(--shadow-card)]">
                      <div className={cn('border-b border-stone/55 px-4 py-4 sm:px-5', group.soft)}>
                        <div className="flex flex-wrap items-start justify-between gap-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <PriorityBadge priority={r.priority} />
                            <Badge tone="neutral">{r.sourceType}</Badge>
                            {r.criterionId && <span className="chip chip-olive">{r.criterionId} · {r.criterionName}</span>}
                            {r.departmentId && <span className="chip chip-neutral">{r.departmentId === 'INST' ? 'Institution' : r.departmentId}</span>}
                            <span className="chip chip-neutral">{r.urgency}</span>
                          </div>
                          {r.estimatedMarksImpact !== null && <span className="inline-flex items-center gap-1 rounded-full bg-olive-600 px-2.5 py-1 font-display text-[11px] font-extrabold text-ivory tabular">+{r.estimatedMarksImpact} <span className="font-medium opacity-70">marks est.</span></span>}
                        </div>
                        <h4 className="mt-2.5 font-display text-[16px] font-extrabold leading-snug tracking-[-0.02em] text-charcoal">{r.title}</h4>
                      </div>
                      <div className="space-y-3.5 px-4 py-4 sm:px-5">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">What is wrong</p>
                            <p className="mt-1 text-[12px] leading-relaxed text-charcoal/85">{r.problem}</p>
                          </div>
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Why it happened</p>
                            <p className="mt-1 text-[12px] leading-relaxed text-charcoal/85">{r.why}</p>
                          </div>
                        </div>
                        <div className="rounded-control border border-stone/65 bg-cream/45 px-3.5 py-2.5">
                          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Missing or inadequate evidence</p>
                          <p className="mt-1 text-[12px] leading-relaxed text-charcoal/85">{r.evidenceMissing}</p>
                          {r.weakEvidence.length > 0 && <p className="mt-1 text-[11px] text-[#8a452f]">Weak / unverified: {r.weakEvidence.join('; ')}</p>}
                        </div>
                        <div className="rounded-control border border-gold-light bg-gold-light/25 px-3.5 py-2.5">
                          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#6d5324]"><Sparkles size={11} aria-hidden="true" /> Corrective action</p>
                          <p className="mt-1 text-[12px] font-medium leading-relaxed text-charcoal">{r.action}</p>
                          <p className="mt-1.5 text-[11px] leading-relaxed text-charcoal/75"><span className="font-semibold">Collect:</span> {r.documentToCollect}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted">
                          {r.criterionWeight > 0 && <span>Criterion max {r.criterionWeight}{r.criterionReadinessPercent !== null ? ` · readiness ${r.criterionReadinessPercent}%` : ''}</span>}
                          {r.dueDate && <span className="inline-flex items-center gap-1"><CalendarDays size={12} aria-hidden="true" /> Due {fmtDate(r.dueDate, { day: 'numeric', month: 'short' })}{r.daysUntilDue !== null ? ` (${r.daysUntilDue < 0 ? `${Math.abs(r.daysUntilDue)} days overdue` : `${r.daysUntilDue} days left`})` : ''}</span>}
                          <span>Rank score {r.rankScore}</span>
                          {r.tasks.length > 0 && <span>{r.tasks.length} linked open task(s)</span>}
                        </div>
                        {r.marksImpactNote && <p className="text-[10.5px] leading-snug text-muted">{r.marksImpactNote}</p>}
                        {r.citations.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 border-t border-stone/55 pt-2.5">
                            {r.citations.slice(0, 4).map((c) => (
                              <button key={`${c.type}-${c.id}`} type="button" onClick={() => navigate(citationRoute(c))} className="inline-flex max-w-full items-center gap-1.5 rounded-control border border-stone/70 bg-cream/45 px-2 py-1.5 text-left text-[10.5px] font-semibold text-olive-800 transition-colors hover:border-olive-300 hover:bg-olive-50">
                                {c.type === 'gap' ? <Flag size={11} aria-hidden="true" /> : c.type === 'document' ? <FileText size={11} aria-hidden="true" /> : <ArrowUpRight size={11} aria-hidden="true" />}
                                <span className="truncate">{c.label}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="flex justify-end border-t border-stone/55 pt-3">
                          <Btn variant="primary" size="sm" iconRight={ArrowRight} onClick={() => navigate(r.route)}>Open workspace</Btn>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              );
            })
          )}
          {data?.disclaimer && <p className="px-1 text-[10.5px] text-muted">{data.disclaimer}</p>}
        </section>

        {/* Assistant */}
        <section className="card flex min-w-0 flex-col overflow-hidden xl:sticky xl:top-[82px]" aria-labelledby="assistant-title">
          <div className="olive-mesh-soft relative overflow-hidden px-5 py-4 text-ivory">
            <div className="relative flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-ivory/15 bg-white/[0.08] text-gold-light"><Sparkles size={19} aria-hidden="true" /></span>
                <div>
                  <h2 id="assistant-title" className="font-display text-[16px] font-extrabold tracking-[-0.02em] text-ivory">Evidence-linked assistant</h2>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-ivory/60">{isHod ? 'Scoped to your department · answers cite stored records' : 'Answers cite stored records · no external AI call required'}</p>
                </div>
              </div>
              <button type="button" onClick={clearChat} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[10.5px] font-semibold text-ivory/55 transition-colors hover:bg-white/10 hover:text-ivory" aria-label="Clear conversation">
                <RotateCcw size={12} aria-hidden="true" /> Clear
              </button>
            </div>
          </div>

          <div ref={chatBoxRef} className="max-h-[560px] min-h-[340px] flex-1 space-y-4 overflow-y-auto bg-cream/35 px-4 py-4 sm:px-5" aria-live="polite">
            {messages.length === 0 && (
              <div className="rounded-panel border border-stone/65 bg-ivory px-4 py-3.5 text-[12px] leading-relaxed text-charcoal/80">
                <p className="font-display text-[13px] font-extrabold text-charcoal">Ask about the current workspace</p>
                <p className="mt-1.5">The assistant uses stored gaps, evidence records, framework rules, attainment findings, tasks and scores. Every answer lists the records it used.</p>
              </div>
            )}
            {messages.map((m) => m.role === 'user' ? (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[88%] rounded-panel rounded-br-[5px] bg-olive-600 px-3.5 py-2.5 text-[12.5px] font-medium leading-relaxed text-ivory shadow-[0_10px_20px_-16px_rgba(65,79,43,0.9)]">{m.text}</div>
              </div>
            ) : m.answer ? (
              <div key={m.id} className="animate-fade-up flex items-start gap-2.5">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-gold-light/60 text-gold-dark"><Sparkles size={14} aria-hidden="true" /></span>
                <div className="min-w-0 flex-1 rounded-panel rounded-tl-[5px] border border-stone/65 bg-ivory px-3.5 py-3 shadow-[0_10px_24px_-22px_rgba(48,56,44,0.5)]">
                  <p className="font-display text-[13px] font-extrabold leading-snug text-charcoal">{m.answer.title}</p>
                  <p className="mt-1.5 whitespace-pre-line text-[12px] leading-relaxed text-charcoal/80">{m.answer.answer}</p>
                  {m.answer.facts.length > 0 && (
                    <dl className="mt-2.5 space-y-1 rounded-control border border-stone/60 bg-cream/40 px-2.5 py-2">
                      {m.answer.facts.slice(0, 6).map((f, i) => (
                        <div key={i} className="flex flex-wrap gap-x-2 text-[11px] leading-snug">
                          <dt className="font-semibold text-charcoal/75">{f.label}:</dt>
                          <dd className="min-w-0 flex-1 text-charcoal/80">{f.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {m.answer.citations.length > 0 && (
                    <div className="mt-3 border-t border-stone/55 pt-2.5">
                      <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-muted">Records used in this answer</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {m.answer.citations.slice(0, 8).map((c, i) => (
                          <button key={`${c.type}-${c.id}-${i}`} type="button" title={c.detail} onClick={() => navigate(citationRoute(c))} className="inline-flex max-w-full items-center gap-1.5 rounded-control border border-stone/70 bg-cream/45 px-2 py-1.5 text-left text-[11px] font-semibold text-olive-800 transition-colors hover:border-olive-300 hover:bg-olive-50">
                            {c.type === 'gap' ? <Flag size={11} className="shrink-0" aria-hidden="true" /> : c.type === 'document' ? <FileText size={11} className="shrink-0" aria-hidden="true" /> : c.type === 'task' ? <CheckCircle2 size={11} className="shrink-0" aria-hidden="true" /> : c.type === 'score' || c.type === 'framework' ? <BookOpen size={11} className="shrink-0" aria-hidden="true" /> : <ArrowUpRight size={11} className="shrink-0" aria-hidden="true" />}
                            <span className="truncate">{c.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {m.answer.suggestedActions.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {m.answer.suggestedActions.map((a) => (
                        <button key={a.route + a.label} type="button" onClick={() => navigate(a.route)} className="inline-flex items-center gap-1.5 rounded-control bg-olive-600 px-3 py-2 font-display text-[11.5px] font-bold text-ivory transition-colors hover:bg-olive-800">{a.label} <ArrowRight size={12} aria-hidden="true" /></button>
                      ))}
                    </div>
                  )}
                  <p className="mt-2.5 text-[9.5px] leading-snug text-muted/80">{m.answer.disclaimer}</p>
                </div>
              </div>
            ) : null)}
            {thinking && (
              <div className="flex items-start gap-2.5" role="status" aria-label="Preparing a grounded answer">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-gold-light/60 text-gold-dark"><Sparkles size={14} aria-hidden="true" /></span>
                <div className="inline-flex items-center gap-1.5 rounded-panel rounded-tl-[5px] border border-stone/65 bg-ivory px-4 py-3">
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
              {suggestions.map((q) => (
                <button key={q} type="button" disabled={thinking} onClick={() => void ask(q)} className="rounded-full border border-stone/70 bg-cream/45 px-2.5 py-1.5 text-left text-[11px] font-medium leading-snug text-charcoal/80 transition-colors hover:border-olive-300 hover:bg-olive-50 hover:text-olive-900 disabled:opacity-50">{q}</button>
              ))}
            </div>
            <form onSubmit={submit} className="mt-3 flex items-center gap-2">
              <label htmlFor="assistant-input" className="sr-only">Ask a question about this workspace</label>
              <input id="assistant-input" type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about a criterion, department or gap…" className="input h-10 flex-1 text-[12.5px]" disabled={thinking} autoComplete="off" />
              <Btn type="submit" variant="primary" icon={Send} disabled={thinking || !input.trim()} aria-label="Send question">Ask</Btn>
            </form>
            <p className="mt-2 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
              <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
              {isHod ? 'Answers use records in your department scope. ' : ''}The assistant answers from stored data only and will not invent official requirements, achievements or evidence.
            </p>
          </div>
        </section>
      </div>

      <p className="flex items-start gap-1.5 px-1 text-[10.5px] leading-snug text-muted">
        <Clock size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
        Recommendations and answers are recomputed from live records on every request. Resolving a gap, verifying evidence, correcting attainment or recording input changes what appears here.
      </p>
    </div>
  );
}
