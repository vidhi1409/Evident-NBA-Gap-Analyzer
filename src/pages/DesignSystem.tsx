import {
  AlertTriangle,
  Archive,
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  CalendarRange,
  CheckCircle2,
  Download,
  FileText,
  Flag,
  Gauge,
  GitCompareArrows,
  Info,
  Library,
  PenLine,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Users,
} from 'lucide-react';
import { BrandLockup, BrandMark } from '../components/Brand';
import {
  Avatar,
  Badge,
  Btn,
  Callout,
  DocStatusBadge,
  Field,
  FileTypeIcon,
  PriorityBadge,
  ProgressBar,
  SelectInput,
  TextArea,
  TextInput,
} from '../components/ui';
import { PageHead } from '../components/ui';
import { cn } from '../lib/utils';

const PALETTE = [
  { name: 'Olive', hex: '#556B2F', role: 'Primary actions, active navigation, focus', dark: true, border: false },
  { name: 'Deep olive', hex: '#414F2B', role: 'Hero panels, brand surfaces', dark: true, border: false },
  { name: 'Soft olive', hex: '#788B50', role: 'Charts, secondary accents', dark: true, border: false },
  { name: 'Cream', hex: '#F5F1E7', role: 'App canvas, warm page background', dark: false, border: true },
  { name: 'Linen', hex: '#E9E3D3', role: 'Table headers, wells, inactive controls', dark: false, border: true },
  { name: 'Ivory', hex: '#FDFBF5', role: 'Cards, dialogs, report paper', dark: false, border: true },
  { name: 'Sage', hex: '#D6DFC6', role: 'Success, positive deltas, verified states', dark: false, border: true },
  { name: 'Gold', hex: '#BA9655', role: 'Attention, milestones, illustrative marks', dark: false, border: false },
  { name: 'Terracotta', hex: '#B76B51', role: 'High priority, warnings, warm emphasis', dark: true, border: false },
  { name: 'Forest', hex: '#356449', role: 'Verified, resolved, positive outcomes', dark: true, border: false },
  { name: 'Charcoal', hex: '#30382C', role: 'Primary text, headings', dark: true, border: false },
  { name: 'Muted', hex: '#6D7465', role: 'Secondary text, captions, metadata', dark: true, border: false },
  { name: 'Stone', hex: '#DADCCD', role: 'Borders, dividers, disabled tracks', dark: false, border: true },
  { name: 'Burgundy', hex: '#A34B4B', role: 'Critical gaps, destructive actions, errors', dark: true, border: false },
];

const ICONS = [
  { icon: AlertTriangle, label: 'AlertTriangle' },
  { icon: Archive, label: 'Archive' },
  { icon: ArrowRight, label: 'ArrowRight' },
  { icon: BarChart3, label: 'BarChart3' },
  { icon: Bell, label: 'Bell' },
  { icon: BookOpen, label: 'BookOpen' },
  { icon: Building2, label: 'Building2' },
  { icon: CalendarRange, label: 'CalendarRange' },
  { icon: CheckCircle2, label: 'CheckCircle2' },
  { icon: FileText, label: 'FileText' },
  { icon: Flag, label: 'Flag' },
  { icon: Gauge, label: 'Gauge' },
  { icon: GitCompareArrows, label: 'GitCompareArrows' },
  { icon: Library, label: 'Library' },
  { icon: PenLine, label: 'PenLine' },
  { icon: ShieldCheck, label: 'ShieldCheck' },
  { icon: Sparkles, label: 'Sparkles' },
  { icon: UploadCloud, label: 'UploadCloud' },
  { icon: Users, label: 'Users' },
  { icon: Search, label: 'Search' },
];

const HEATMAP = [58, 63, 66, 71, 75, 80, 84];

function Section({ number, title, description, children }: { number: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="card p-5 sm:p-6" aria-labelledby={`ds-${number}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <p className="eyebrow">{number}</p>
          <h2 id={`ds-${number}`} className="section-title mt-0.5">{title}</h2>
          <p className="mt-1 text-[12px] leading-relaxed text-muted">{description}</p>
        </div>
        <span className="sr-only">Design system section {number}</span>
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

export default function DesignSystem() {
  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Foundations"
        title="Design system"
        description="The visual language behind Evident: an olive-and-warm-neutral palette, Manrope and Inter typography with DM Serif Display for editorial moments, Lucide icons and calm, evidence-first surfaces."
        actions={<Badge tone="olive" className="bg-ivory/80">Evident visual language · v1.0</Badge>}
      />

      {/* Hero */}
      <section className="olive-mesh paper-grain relative overflow-hidden rounded-[24px] px-5 py-7 text-ivory shadow-[var(--shadow-float)] sm:px-8 sm:py-9">
        <span className="pointer-events-none absolute -right-20 -top-28 h-80 w-80 rounded-full border border-ivory/10" aria-hidden="true" />
        <span className="pointer-events-none absolute -bottom-32 right-24 h-72 w-72 rounded-full border border-gold/20" aria-hidden="true" />
        <div className="relative grid items-center gap-7 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
          <div>
            <BrandLockup theme="dark" size={40} />
            <p className="mt-6 max-w-xl font-serif-display text-[34px] leading-[1.08] tracking-[-0.015em] text-ivory sm:text-[44px]">
              Evidence, made legible.
            </p>
            <p className="mt-4 max-w-xl text-[13px] leading-relaxed text-ivory/70">
              Evident is designed for accreditation coordinators, department heads and administrators working through long, high-stakes preparation cycles. The interface should feel like a considered institutional document — warm, precise and calm — never like a generic admin template.
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              {['Olive + warm neutrals', 'Manrope · Inter · DM Serif Display', 'Lucide icons only', '8px spacing rhythm', '16–24px radii'].map((tag) => (
                <span key={tag} className="rounded-full border border-ivory/15 bg-ivory/[0.07] px-3 py-1.5 text-[10.5px] font-semibold text-ivory/80">{tag}</span>
              ))}
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-[320px] rounded-[22px] border border-ivory/12 bg-olive-950/25 p-4 backdrop-blur-[2px]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2"><BrandMark size={26} /><span className="font-display text-[12px] font-extrabold tracking-[-0.02em]">Evident</span></div>
              <span className="rounded-full bg-gold/25 px-2 py-1 text-[9px] font-bold uppercase tracking-[0.12em] text-gold-light">Palette study</span>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {[
                ['bg-[#556B2F]', 'Olive'],
                ['bg-[#414F2B]', 'Deep'],
                ['bg-[#788B50]', 'Soft'],
                ['bg-[#F5F1E7]', 'Cream'],
                ['bg-[#E9E3D3]', 'Linen'],
                ['bg-[#FDFBF5]', 'Ivory'],
                ['bg-[#D6DFC6]', 'Sage'],
                ['bg-[#BA9655]', 'Gold'],
                ['bg-[#A34B4B]', 'Burgundy'],
              ].map(([cls, label]) => (
                <div key={label} className="overflow-hidden rounded-[10px] border border-ivory/10">
                  <div className={cn('h-10', cls)} />
                  <p className="bg-olive-950/30 px-2 py-1.5 text-[9px] font-semibold text-ivory/70">{label}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[10.5px] leading-relaxed text-ivory/55">A restrained olive core with cream and linen paper tones, sage for verified evidence and gold for attention — never neon, never heavy dark mode.</p>
          </div>
        </div>
      </section>

      <Section number="01" title="Colour palette" description="Olive anchors identity and primary action; cream, linen and ivory carry the paper-like surfaces; semantic accents stay muted and purposeful.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7">
          {PALETTE.map((c) => (
            <div key={c.hex} className="overflow-hidden rounded-[15px] border border-stone/70 bg-ivory shadow-[0_8px_22px_-20px_rgba(48,56,44,0.45)]">
              <div className={cn('flex h-[84px] items-end justify-between gap-2 p-3', c.border && 'border-b border-stone/60')} style={{ backgroundColor: c.hex }}>
                <span className={cn('font-display text-[11px] font-extrabold tracking-[-0.01em]', c.dark ? 'text-ivory' : 'text-charcoal/80')}>{c.name}</span>
                <span className={cn('rounded-full px-2 py-0.5 text-[9.5px] font-bold tabular', c.dark ? 'bg-black/15 text-ivory/85' : 'bg-white/45 text-charcoal/75')}>{c.hex}</span>
              </div>
              <p className="px-3 py-2.5 text-[10.5px] leading-snug text-muted">{c.role}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {[
            ['Olive 600 / 800', 'Primary buttons, active nav, links'],
            ['Cream / Linen / Ivory', 'Canvas, section wells, cards, report paper'],
            ['Gold / Sage / Burgundy', 'Attention, verified success, critical risk'],
          ].map(([t, d]) => (
            <div key={t} className="rounded-[12px] border border-stone/65 bg-cream/40 px-3.5 py-2.5">
              <p className="font-display text-[11.5px] font-bold text-charcoal">{t}</p>
              <p className="mt-0.5 text-[10.5px] text-muted">{d}</p>
            </div>
          ))}
        </div>
      </Section>

      <div className="grid gap-5 xl:grid-cols-2">
        <Section number="02" title="Typography" description="Manrope for display and headings with tight tracking; Inter for body and dense data; DM Serif Display reserved for one editorial statement at a time.">
          <div className="rounded-[16px] border border-stone/65 bg-cream/40 px-5 py-5">
            <p className="eyebrow">DM Serif Display · editorial accent</p>
            <p className="mt-2 font-serif-display text-[28px] leading-[1.12] text-olive-900 sm:text-[34px]">“Readiness is a record of evidence, not a promise.”</p>
            <p className="mt-2 text-[10.5px] text-muted">Use sparingly: one hero statement, report covers or a key insight. Never for interface controls or dense data.</p>
          </div>
          <div className="mt-4 space-y-3">
            {[
              { label: 'Display / Manrope 800 · 30px · -0.03em', cls: 'font-display text-[30px] font-extrabold leading-tight tracking-[-0.03em] text-charcoal', sample: 'Preparation overview' },
              { label: 'Section / Manrope 700 · 17px · -0.02em', cls: 'font-display text-[17px] font-bold tracking-[-0.02em] text-charcoal', sample: 'Evidence readiness by criterion' },
              { label: 'Body / Inter 400 · 13px · 1.6 line-height', cls: 'text-[13px] leading-relaxed text-charcoal/85', sample: 'Verified coverage is kept separate from the illustrative marks estimate. Neither measure confirms eligibility.' },
              { label: 'Caption / Inter 400 · 11.5px', cls: 'text-[11.5px] text-muted', sample: 'Snapshots are preserved at each checkpoint and never overwritten by new uploads.' },
              { label: 'Eyebrow / Manrope 700 · 10.5px · 0.16em · uppercase', cls: 'font-display text-[10.5px] font-bold uppercase tracking-[0.16em] text-muted', sample: 'Accreditation intelligence' },
            ].map((t) => (
              <div key={t.label} className="rounded-[12px] border border-stone/60 px-3.5 py-3">
                <p className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-muted">{t.label}</p>
                <p className={cn('mt-1.5', t.cls)}>{t.sample}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section number="03" title="Buttons and actions" description="A clear hierarchy: one primary olive action per surface, secondary ivory actions for support, gold for attention, and burgundy only for destructive or critical choices.">
          <div className="space-y-5">
            <div>
              <p className="eyebrow mb-2">Variants</p>
              <div className="flex flex-wrap items-center gap-2.5">
                <Btn variant="primary" icon={Plus}>Primary</Btn>
                <Btn variant="secondary" icon={Download}>Secondary</Btn>
                <Btn variant="ghost">Ghost</Btn>
                <Btn variant="gold" icon={Sparkles}>Attention</Btn>
                <Btn variant="danger" icon={Archive}>Danger</Btn>
                <Btn variant="dark">Dark</Btn>
              </div>
            </div>
            <div>
              <p className="eyebrow mb-2">Sizes and icon direction</p>
              <div className="flex flex-wrap items-center gap-2.5">
                <Btn variant="primary" size="sm" icon={CheckCircle2}>Small button</Btn>
                <Btn variant="primary" iconRight={ArrowRight}>Default with icon right</Btn>
                <Btn variant="secondary" size="lg" icon={UploadCloud}>Large button</Btn>
                <Btn variant="primary" disabled icon={Plus}>Disabled</Btn>
                <button type="button" className="icon-btn border border-stone/70 bg-ivory" aria-label="Icon-only action example"><Search size={16} /></button>
              </div>
              <p className="mt-2 text-[10.5px] text-muted">Buttons use Manrope 700, rounded-xl (12px) corners and a soft olive shadow only on primary and gold variants. Tap targets stay at least 36px high.</p>
            </div>
            <div>
              <p className="eyebrow mb-2">Badges &amp; states</p>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="neutral">Neutral</Badge>
                <Badge tone="olive" dot>Olive</Badge>
                <Badge tone="sage" dot>Verified</Badge>
                <Badge tone="gold" dot>Provisional</Badge>
                <Badge tone="terra" dot>High</Badge>
                <Badge tone="danger" dot>Critical</Badge>
                <Badge tone="forest" dot>Resolved</Badge>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <DocStatusBadge status="verified" />
                <DocStatusBadge status="review" />
                <DocStatusBadge status="processing" />
                <DocStatusBadge status="rejected" />
                <DocStatusBadge status="archived" />
                <PriorityBadge priority="critical" />
                <PriorityBadge priority="medium" />
              </div>
            </div>
          </div>
        </Section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Section number="04" title="Form controls" description="Fields use visible labels, warm ivory surfaces, 44px control height and olive focus rings. Errors pair a burgundy message with a clear recovery path.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Default text input" htmlFor="ds-input" hint="Hints stay short and explain what good looks like.">
              <TextInput id="ds-input" defaultValue="Corrected CO–PO workbook — Semester 4" />
            </Field>
            <Field label="Select input" htmlFor="ds-select">
              <SelectInput id="ds-select" defaultValue="C3">
                <option value="C3">C3 · Course Outcomes and Program Outcomes</option>
                <option value="C6">C6 · Facilities and Technical Infrastructure</option>
                <option value="C8">C8 · Student Support Systems</option>
              </SelectInput>
            </Field>
            <Field label="Error state" htmlFor="ds-error" error="Enter a reporting date before generating the PDF.">
              <TextInput id="ds-error" defaultValue="" aria-invalid="true" placeholder="dd-mm-yyyy" />
            </Field>
            <Field label="Disabled state" htmlFor="ds-disabled" hint="Used for locked values such as framework weights.">
              <TextInput id="ds-disabled" defaultValue="1000 total reference marks" disabled />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Textarea" htmlFor="ds-textarea" hint="Generous line height for narratives and preparation notes.">
                <TextArea id="ds-textarea" defaultValue="Summarise the verified evidence position without overstating compliance. Open gaps stay explicit with an owner and due date." className="min-h-[84px] text-[12.5px]" />
              </Field>
            </div>
          </div>
        </Section>

        <Section number="05" title="Feedback and callouts" description="Callouts carry status meaning through tone, icon and words — never colour alone.">
          <div className="space-y-3">
            <Callout tone="info" title="Information">Snapshots are preserved and never overwritten by new uploads.</Callout>
            <Callout tone="success" title="Verified and resolved">CO2 now reconciles at 82% and gap G-001 is resolved with linked replacement evidence.</Callout>
            <Callout tone="warning" title="Attention needed">This framework configuration is provisional and not confirmed as the official framework.</Callout>
            <Callout tone="gold" title="Illustrative estimate">640 / 1000 marks is an internal scenario estimate, not an official NBA score.</Callout>
            <Callout tone="danger" title="Critical guardrail">Eligibility is not confirmed. Mandatory eligibility conditions are not configured in this prototype.</Callout>
          </div>
        </Section>
      </div>

      <Section number="06" title="Data display" description="Numbers use tabular lining figures. Readiness and marks are always visually distinct, and table density stays comfortable.">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2.5">
              {[
                { value: '68%', label: 'Readiness', sub: 'Verified coverage', cls: 'bg-[#EEF2E6] border-olive-100 text-olive-900' },
                { value: '640', label: 'Illustrative marks', sub: 'out of 1000 · estimate', cls: 'bg-gold-light/40 border-gold/25 text-[#5f4720]' },
                { value: '18', label: 'Open gaps', sub: '5 critical or high', cls: 'bg-[#F8EAE3] border-terracotta/20 text-[#8a452f]' },
              ].map((s) => (
                <div key={s.label} className={cn('rounded-[15px] border px-3.5 py-3.5', s.cls)}>
                  <p className="font-display text-[24px] font-extrabold leading-none tracking-[-0.04em] tabular">{s.value}</p>
                  <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] opacity-70">{s.label}</p>
                  <p className="mt-0.5 text-[10px] opacity-60">{s.sub}</p>
                </div>
              ))}
            </div>
            <div className="rounded-[15px] border border-stone/65 bg-cream/35 p-4">
              <p className="eyebrow">Progress tones</p>
              <div className="mt-3 space-y-3">
                {[
                  { v: 74, tone: 'olive' as const, label: 'Above institution average · 74%' },
                  { v: 65, tone: 'gold' as const, label: 'Within reach of the average · 65%' },
                  { v: 58, tone: 'terra' as const, label: 'Needs attention · 58%' },
                  { v: 46, tone: 'danger' as const, label: 'Highest risk · 46%' },
                ].map((p) => (
                  <div key={p.label}>
                    <div className="mb-1.5 flex items-center justify-between text-[11px]"><span className="text-muted">{p.label}</span><span className="font-display font-bold text-charcoal tabular">{p.v}%</span></div>
                    <ProgressBar value={p.v} tone={p.tone} height="h-2" label={p.label} />
                  </div>
                ))}
              </div>
            </div>
            <div>
              <p className="eyebrow mb-2">Heat-map steps (verified coverage)</p>
              <div className="grid grid-cols-7 gap-1.5">
                {HEATMAP.map((v, i) => (
                  <div key={i} className={cn('rounded-[10px] px-1 py-3 text-center font-display text-[12px] font-extrabold tabular', v >= 80 ? 'bg-[#4F6334] text-ivory' : v >= 70 ? 'bg-[#71874A] text-ivory' : v >= 62 ? 'bg-[#C7B27A] text-olive-950' : 'bg-[#E5D2A9] text-olive-950')} title={`C${i + 1} · ${v}%`}>
                    <span className="block text-[9px] font-semibold opacity-70">C{i + 1}</span>
                    {v}%
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[10.5px] text-muted">Heat-map cells never rely on colour alone: every cell prints its value and criterion label.</p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="overflow-hidden rounded-[15px] border border-stone/70">
              <table className="data-table">
                <thead>
                  <tr><th scope="col">Evidence record</th><th scope="col">Criterion</th><th scope="col" className="text-right">Coverage</th></tr>
                </thead>
                <tbody>
                  {[
                    ['CO–PO Attainment — Semester 4', 'C3', '58%'],
                    ['Computer Labs Inventory 2025', 'C6', '56%'],
                    ['Student Feedback Analysis — ENTC', 'C8', '72%'],
                  ].map(([a, b, c]) => (
                    <tr key={a}><td className="font-medium">{a}</td><td><Badge tone="neutral">{b}</Badge></td><td className="text-right font-display font-extrabold tabular">{c}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-4 rounded-[15px] border border-stone/65 bg-cream/35 px-4 py-4">
              <div className="flex items-center gap-2"><FileTypeIcon type="pdf" size="sm" /><span className="text-[11px] text-muted">PDF</span></div>
              <div className="flex items-center gap-2"><FileTypeIcon type="xlsx" size="sm" /><span className="text-[11px] text-muted">Spreadsheet</span></div>
              <div className="flex items-center gap-2"><FileTypeIcon type="docx" size="sm" /><span className="text-[11px] text-muted">Document</span></div>
              <div className="flex items-center gap-2"><FileTypeIcon type="image" size="sm" /><span className="text-[11px] text-muted">Image</span></div>
              <div className="flex items-center gap-2"><FileTypeIcon type="csv" size="sm" /><span className="text-[11px] text-muted">CSV</span></div>
            </div>
            <div className="flex flex-wrap items-center gap-3 rounded-[15px] border border-stone/65 bg-cream/35 px-4 py-4">
              <Avatar initials="AR" accent="#556B2F" size={36} title="Ananya Rao" />
              <Avatar initials="RM" accent="#94733C" size={36} title="Rohan Mehta" />
              <Avatar initials="MI" accent="#356449" size={36} title="Meera Iyer" />
              <Avatar initials="KD" accent="#B76B51" size={36} title="Kavita Deshmukh" />
              <span className="text-[11px] text-muted">Initial avatars use seeded institutional accents — no stock portraits.</span>
            </div>
          </div>
        </div>
      </Section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <Section number="07" title="Iconography" description="Lucide icons at 1.9–2.2 stroke, paired with labels. No emojis anywhere in the product; icons clarify, they do not replace meaning.">
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-5 lg:grid-cols-5 2xl:grid-cols-10">
            {ICONS.map(({ icon: Icon, label }) => (
              <div key={label} className="flex flex-col items-center gap-1.5 rounded-[12px] border border-stone/60 bg-cream/30 px-1.5 py-3 text-center">
                <Icon size={18} strokeWidth={1.9} className="text-olive-700" aria-hidden="true" />
                <span className="max-w-full truncate text-[9px] font-medium text-muted">{label}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[10.5px] leading-relaxed text-muted">Icon size tokens: 12–13px inline metadata · 14–16px buttons and toolbar · 18–20px card headers · 24px empty states. Stroke 1.9 for decorative, 2.1 for controls.</p>
        </Section>

        <Section number="08" title="Voice and guardrails" description="The product must stay honest about what is implemented, simulated and pending. Visual polish never outranks evidence integrity.">
          <ul className="space-y-2.5">
            {[
              { title: 'Separate readiness from marks', body: '68% verified coverage and 640/1000 illustrative marks always appear as different measures, never merged into a single “score”.' },
              { title: 'Name simulated things plainly', body: '“Simulated”, “deterministic demonstration” and “illustrative estimate” appear where AI, OCR or scoring is implied.' },
              { title: 'Eligibility is never implied', body: 'No total marks, badge or colour is allowed to suggest that accreditation eligibility is confirmed.' },
              { title: 'One primary action per surface', body: 'Olive primary buttons mark the next useful step. Rarely more than one primary button appears beside a heading.' },
              { title: 'Warm, literary restraint', body: 'DM Serif Display appears only in hero or report moments; body copy stays Inter at 13px with generous line height.' },
            ].map((rule) => (
              <li key={rule.title} className="flex items-start gap-3 rounded-[13px] border border-stone/60 bg-cream/30 px-3.5 py-3">
                <span className="mt-[1px] flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-olive-50 text-olive-700"><CheckCircle2 size={13} aria-hidden="true" /></span>
                <span>
                  <span className="block font-display text-[12.5px] font-bold leading-snug text-charcoal">{rule.title}</span>
                  <span className="mt-0.5 block text-[11.5px] leading-relaxed text-muted">{rule.body}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex items-start gap-2 rounded-[13px] border border-olive-100 bg-olive-50/60 px-3.5 py-3 text-[11px] leading-relaxed text-olive-900">
            <Info size={13} className="mt-[2px] shrink-0" aria-hidden="true" />
            <span>Design tokens live in <code className="rounded bg-ivory/80 px-1 py-0.5 text-[10px]">src/index.css</code> under the Tailwind v4 <code className="rounded bg-ivory/80 px-1 py-0.5 text-[10px]">@theme</code> block. Reusable primitives live in <code className="rounded bg-ivory/80 px-1 py-0.5 text-[10px]">src/components/ui.tsx</code>.</span>
          </div>
        </Section>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[16px] border border-stone/65 bg-ivory/70 px-5 py-4 text-[11px] text-muted">
        <span className="flex items-center gap-2"><BrandMark size={22} /> Evident design system · Demo Polytechnic · XMEGA Internship Program — Team B</span>
        <span className="flex items-center gap-1.5"><ShieldCheck size={13} className="text-olive-600" aria-hidden="true" /> Internal readiness prototype · eligibility not confirmed</span>
      </footer>
    </div>
  );
}
