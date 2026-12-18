import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Calculator,
  CheckCircle2,
  FileSpreadsheet,
  Flag,
  Info,
  ShieldCheck,
  SlidersHorizontal,
  UploadCloud,
} from 'lucide-react';
import {
  Badge,
  Btn,
  Callout,
  EmptyState,
  Field,
  PageHead,
  SelectInput,
} from '../components/ui';
import { CRITERION_MAP } from '../data/seed';
import { useStore } from '../lib/store';
import { cn, fileTypeFromName, fmtFileSize, simulateClassification } from '../lib/utils';

type Outcome = {
  code: string;
  name: string;
  reported: number;
  recalc: number;
  formula: string;
  cells: string;
  method: string;
  note: string;
  action: string;
};

const DEMO_DEPT = 'CSE';
const DEMO_SEM = 'Semester 4';
const DEMO_COURSE = 'Data Structures & Algorithms (22317)';
const TARGET = 65;

const MAPPING: Record<string, number[]> = {
  CO1: [3, 2, 1, 1, 1, 2, 1],
  CO2: [3, 3, 3, 2, 2, 3, 2],
  CO3: [2, 3, 3, 2, 2, 3, 3],
  CO4: [3, 3, 2, 2, 3, 3, 3],
};
const MAP_COLS = ['PO1', 'PO2', 'PO3', 'PO4', 'PO5', 'PSO1', 'PSO2'];

export default function Attainment() {
  const { state, currentUser, metrics, toast } = useStore();
  const navigate = useNavigate();
  const user = currentUser!;
  const isHod = user.role === 'hod';
  const fileRef = useRef<HTMLInputElement>(null);

  const [dept, setDept] = useState(isHod ? user.departmentId ?? DEMO_DEPT : DEMO_DEPT);
  const [semester, setSemester] = useState(DEMO_SEM);
  const [course, setCourse] = useState(DEMO_COURSE);
  const [selectedOutcome, setSelectedOutcome] = useState('CO2');
  const [uploadedName, setUploadedName] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [uploadedCriteria, setUploadedCriteria] = useState<{ criterionId: string; confidence: number } | null>(null);

  const program = state.programs.find((p) => p.departmentId === dept);
  const isDemoSelection = dept === DEMO_DEPT && semester === DEMO_SEM && course === DEMO_COURSE;

  const gap = state.gaps.find((g) => g.id === 'G-001');
  const correctedDoc = state.docs.find((d) => d.supportsGapId === 'G-001' && d.status === 'verified');
  const correctedVerified = Boolean(correctedDoc);
  const resolved = gap?.status === 'resolved';
  const corrected = correctedVerified || resolved;

  useEffect(() => {
    setSelectedOutcome('CO2');
    setUploadedName('');
    setUploadError('');
    setUploadedCriteria(null);
  }, [dept, semester, course]);

  const outcomes: Outcome[] = useMemo(() => {
    const co2Recalc = corrected ? 82 : 68;
    return [
      {
        code: 'CO1',
        name: 'Describe linear data structures and their operations',
        reported: 78,
        recalc: 78,
        formula: '0.30 × 80 + 0.70 × 77 = 77.9 → 78%',
        cells: 'CO_Attainment!C11:G11 · Summary!D11',
        method: 'Weighted 30% internal + 70% end-semester',
        note: 'Internal component 80%, end-semester component 77%. Weighted result 77.9% rounds to 78%, matching the reported value.',
        action: 'No corrective action is required for this outcome.',
      },
      {
        code: 'CO2',
        name: 'Apply stacks and queues to solve computational problems',
        reported: 82,
        recalc: co2Recalc,
        formula: corrected ? '0.30 × 80 + 0.70 × 83 = 82.1 → 82%' : '0.30 × 80 + 0.70 × 63 = 68.1 → 68%',
        cells: 'Summary!D14 (reported) · CO_Attainment!D18:G22 (recalculated)',
        method: corrected ? 'Weighted 30% internal + 70% end-semester (corrected submission)' : 'Reported: best of two attempts · Configured: weighted 30% internal + 70% end-semester',
        note: corrected
          ? 'The corrected worksheet uses the configured weighted method. Internal 80% and end-semester 83% combine to 82.1%, which rounds to 82%. The reported value now matches the recalculated value.'
          : 'Summary cell D14 reports 82% using the best of two attempts. The configured weighted method, applied to the question-wise marks in CO_Attainment!, gives 68.1%, which rounds to 68%. The reported value is overstated by 14 percentage points.',
        action: corrected ? 'No further calculation correction is needed. Verify the linked gap resolution if it has not already been closed.' : 'Recompute CO2 using the approved weighted method, add a signed calculation note, and upload the corrected workbook linked to gap G-001. Verify it in Classification Review before resolving the gap.',
      },
      {
        code: 'CO3',
        name: 'Implement searching and sorting techniques',
        reported: 74,
        recalc: 74,
        formula: '0.30 × 74 + 0.70 × 74 = 74.0 → 74%',
        cells: 'CO_Attainment!C25:G25 · Summary!D17',
        method: 'Weighted 30% internal + 70% end-semester',
        note: 'Both components are 74%, giving 74.0%. The reported value matches the configured calculation.',
        action: 'No corrective action is required for this outcome.',
      },
      {
        code: 'CO4',
        name: 'Select an appropriate data structure for a given problem',
        reported: 69,
        recalc: 69,
        formula: '0.30 × 72 + 0.70 × 68 = 69.2 → 69%',
        cells: 'CO_Attainment!C32:G32 · Summary!D20',
        method: 'Weighted 30% internal + 70% end-semester',
        note: 'Internal 72% and end-semester 68% combine to 69.2%, which rounds to 69%. The reported value matches.',
        action: 'No corrective action is required for this outcome.',
      },
    ];
  }, [corrected]);

  const consistentCount = outcomes.filter((o) => o.reported === o.recalc).length;
  const discrepancyCount = outcomes.length - consistentCount;
  const maxDiff = Math.max(...outcomes.map((o) => Math.abs(o.reported - o.recalc)));
  const meanReported = outcomes.reduce((a, o) => a + o.reported, 0) / outcomes.length;
  const meanRecalc = outcomes.reduce((a, o) => a + o.recalc, 0) / outcomes.length;
  const active = outcomes.find((o) => o.code === selectedOutcome) ?? outcomes[0];
  const activeDiscrepancy = active.reported !== active.recalc;
  const delta = active.recalc - active.reported;

  function onFile(file: File | undefined) {
    if (!file) return;
    setUploadError('');
    setUploadedCriteria(null);
    if (!isDemoSelection) {
      setUploadError('No approved course mapping exists for this selection. Choose Computer Engineering · Semester 4 · Data Structures & Algorithms to load the demonstration workbook.');
      return;
    }
    const ext = fileTypeFromName(file.name);
    if (ext !== 'xlsx' && ext !== 'csv') {
      setUploadError('Unsupported workbook format. Upload an .xlsx, .xls or .csv spreadsheet exported from the attainment template.');
      return;
    }
    if (file.size === 0 || /corrupt/i.test(file.name)) {
      setUploadError('The demonstration parser could not read this workbook. Check that the file is a valid, non-empty spreadsheet and try again.');
      return;
    }
    const sim = simulateClassification(file.name, 'Attainment sheet', 'CO–PO attainment');
    setUploadedName(file.name);
    setUploadedCriteria({ criterionId: sim.criterionId, confidence: sim.confidence });
    toast(`Workbook “${file.name}” loaded into the demonstration validator.`, 'info');
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Accreditation intelligence"
        title="Attainment validator"
        description="Recalculate CO attainment from question-wise marks with a configured rule set and surface every difference that needs review."
        actions={<Badge tone="gold" dot className="bg-ivory/80">Demonstration rule set · provisional</Badge>}
      />

      <Callout tone="info" title="Configured demonstration method — confirm before production use">
        This workspace uses the illustrative rule <strong className="font-semibold">DEMO-WEIGHTED-30-70 v1</strong>: CO attainment = 30% internal weighted average + 70% end-semester weighted average, rounded to the nearest whole percent. Target: 65%. Actual institutional attainment rules and spreadsheet parsing are not implemented; values are deterministic synthetic records. If no approved rule is available, the validator must show a “configuration required” state instead of results.
      </Callout>

      {/* Selection */}
      <section className="card p-4 sm:p-5" aria-label="Attainment dataset selection">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[1fr_1.1fr_0.8fr_1.3fr_auto] xl:items-end">
          <Field label="Department" htmlFor="at-dept" className="[&_.field-label]:text-[11.5px]">
            <SelectInput id="at-dept" value={dept} onChange={(e) => { setDept(e.target.value); setSemester('Semester 4'); setCourse(e.target.value === DEMO_DEPT ? DEMO_COURSE : ''); }} disabled={isHod} className="h-10 text-[12.5px]">
              {state.departments.filter((d) => !isHod || d.id === user.departmentId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </SelectInput>
          </Field>
          <Field label="Academic program" htmlFor="at-program" className="[&_.field-label]:text-[11.5px]">
            <SelectInput id="at-program" value={program?.id ?? ''} disabled className="h-10 text-[12.5px]">
              <option value={program?.id}>{program?.name ?? 'No program mapped'}</option>
            </SelectInput>
          </Field>
          <Field label="Semester" htmlFor="at-sem" className="[&_.field-label]:text-[11.5px]">
            <SelectInput id="at-sem" value={semester} onChange={(e) => { setSemester(e.target.value); setCourse(e.target.value === DEMO_SEM && dept === DEMO_DEPT ? DEMO_COURSE : ''); }} className="h-10 text-[12.5px]">
              {['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6'].map((s) => <option key={s}>{s}</option>)}
            </SelectInput>
          </Field>
          <Field label="Course" htmlFor="at-course" className="[&_.field-label]:text-[11.5px]">
            <SelectInput id="at-course" value={course} onChange={(e) => setCourse(e.target.value)} className="h-10 text-[12.5px]">
              {dept === DEMO_DEPT && semester === DEMO_SEM ? (
                <option value={DEMO_COURSE}>{DEMO_COURSE}</option>
              ) : (
                <option value="">No mapped course for this selection</option>
              )}
            </SelectInput>
          </Field>
          <div>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="sr-only"
              onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }}
            />
            <Btn variant="secondary" icon={UploadCloud} onClick={() => fileRef.current?.click()} disabled={user.role === 'admin'} className="h-10 w-full xl:w-auto">
              Upload workbook
            </Btn>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-stone/55 pt-3 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1.5"><FileSpreadsheet size={13} className="text-forest" aria-hidden="true" /> Source workbook: <span className="font-semibold text-charcoal">{correctedDoc?.fileName ?? 'CO_PO_Attainment_Semester_4.xlsx'}</span></span>
          <span className="inline-flex items-center gap-1.5"><SlidersHorizontal size={13} aria-hidden="true" /> Rule set: DEMO-WEIGHTED-30-70 v1</span>
          {uploadedName && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-gold-light/40 px-2.5 py-1 font-medium text-[#6d5324]">
              <FileSpreadsheet size={12} aria-hidden="true" /> Demonstration workbook loaded: {uploadedName}
              {uploadedCriteria && <span>· would suggest {uploadedCriteria.criterionId} ({uploadedCriteria.confidence}%)</span>}
            </span>
          )}
          {uploadedName && <span className="text-[10.5px] text-muted">Parsing is simulated; displayed values still come from the demonstration dataset.</span>}
        </div>
        {uploadError && (
          <div role="alert" className="mt-3 flex items-start gap-2 rounded-[12px] border border-burgundy/25 bg-burgundy/[0.06] px-3.5 py-2.5 text-[12px] font-medium leading-snug text-wine">
            <AlertTriangle size={15} className="mt-[1px] shrink-0" aria-hidden="true" />
            <span className="flex-1">{uploadError}</span>
            <button type="button" className="text-[11px] font-semibold underline" onClick={() => setUploadError('')}>Dismiss</button>
          </div>
        )}
        {uploadedName && !uploadError && (
          <p className="mt-3 flex items-start gap-2 rounded-[12px] border border-stone/60 bg-cream/45 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-muted">
            <Info size={13} className="mt-[2px] shrink-0" aria-hidden="true" />
            The real prototype does not read your workbook. It verifies the container format, then uses the selected demonstration course dataset. The uploaded file is not stored by the validator.
          </p>
        )}
      </section>

      {!isDemoSelection ? (
        <div className="card">
          <EmptyState
            icon={Calculator}
            tone="gold"
            title="Configuration required for this selection"
            description="No approved course mapping, attainment workbook or confirmed calculation rule is loaded for this department, semester and course. Upload a valid workbook or choose a mapped demonstration course. The validator will not invent attainment values."
            action={
              <>
                <Btn variant="secondary" icon={UploadCloud} onClick={() => fileRef.current?.click()} disabled={user.role === 'admin'}>Upload workbook</Btn>
                <Btn variant="primary" icon={ArrowRight} onClick={() => { setDept(DEMO_DEPT); setSemester(DEMO_SEM); setCourse(DEMO_COURSE); }}>Open the CSE Semester 4 demonstration</Btn>
              </>
            }
          />
        </div>
      ) : (
        <>
          {/* Stats */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: 'Outcomes checked', value: String(outcomes.length), sub: `${DEMO_COURSE.split(' (')[0]} · Semester 4`, icon: Calculator, cls: 'bg-ivory border-stone/70 text-charcoal' },
              { label: 'Consistent results', value: `${consistentCount} of ${outcomes.length}`, sub: 'Reported matches recalculated', icon: CheckCircle2, cls: 'bg-[#E8EEDD] border-olive-100 text-forest' },
              { label: 'Review required', value: String(discrepancyCount), sub: discrepancyCount ? 'Difference above rounding tolerance' : 'No open discrepancy', icon: AlertTriangle, cls: discrepancyCount ? 'bg-[#F8EAE3] border-terracotta/20 text-[#8a452f]' : 'bg-[#E8EEDD] border-olive-100 text-forest' },
              { label: 'Largest difference', value: `${maxDiff} pts`, sub: maxDiff === 0 ? 'Workbook reconciles' : 'CO2 reported above recalculated value', icon: Flag, cls: maxDiff === 0 ? 'bg-[#EEF2E6] border-olive-100 text-olive-900' : 'bg-[#F6EEDD] border-gold-light text-[#6d5324]' },
            ].map((s) => (
              <div key={s.label} className={cn('rounded-[18px] border p-4 shadow-[var(--shadow-card)]', s.cls)}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold opacity-75">{s.label}</p>
                  <s.icon size={17} strokeWidth={1.9} aria-hidden="true" />
                </div>
                <p className="mt-2.5 font-display text-[26px] font-extrabold leading-none tracking-[-0.04em] tabular">{s.value}</p>
                <p className="mt-1.5 text-[11px] leading-snug opacity-65">{s.sub}</p>
              </div>
            ))}
          </div>

          {/* Status banner */}
          {corrected ? (
            <Callout tone="success" title={resolved ? 'Corrected and closed' : 'Corrected workbook verified'}>
              {resolved
                ? 'CO2 now recalculates to 82% using the configured weighted method. Gap G-001 is resolved and its illustrative +20 marks have been applied to the current score.'
                : 'CO2 now recalculates to 82% using the configured weighted method, matching the reported value. The linked gap G-001 is ready to resolve from Gap analysis.'}
              {gap && (
                <button type="button" onClick={() => navigate(`/gaps?gap=${gap.id}`)} className="link ml-1 inline-flex items-center gap-1">
                  {resolved ? 'View closed gap G-001' : 'Review and resolve G-001'} <ArrowRight size={12} aria-hidden="true" />
                </button>
              )}
            </Callout>
          ) : (
            <Callout tone="warning" title="1 outcome requires review — CO2 is overstated by 14 percentage points">
              The reported value uses best-of-two attempts; the configured method gives 68%. This discrepancy is linked to gap <strong className="font-semibold">G-001</strong>. The reported values are not altered automatically. <button type="button" onClick={() => navigate('/gaps?gap=G-001')} className="link ml-1 inline-flex items-center gap-1">Open linked gap G-001 <ArrowRight size={12} aria-hidden="true" /></button>
            </Callout>
          )}

          {/* Main comparison + detail */}
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.13fr)_minmax(0,0.87fr)]">
            <section className="card min-w-0 p-5 sm:p-6" aria-labelledby="at-compare-title">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">Course outcome analysis</p>
                  <h2 id="at-compare-title" className="section-title mt-1">Reported vs recalculated attainment</h2>
                  <p className="mt-1 text-[12px] text-muted">Select an outcome to inspect its calculation trail. Dashed marker shows the 65% target.</p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 text-muted"><span className="h-2 w-4 rounded-full bg-olive-600" aria-hidden="true" /> Reported</span>
                  <span className="inline-flex items-center gap-1.5 text-muted"><span className="h-2 w-4 rounded-full bg-gold" aria-hidden="true" /> Recalculated</span>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 rounded-[14px] bg-cream/70 px-3.5 py-3">
                <span className="text-[11.5px] text-muted">Cohort mean</span>
                <span className="font-display text-[13px] font-extrabold text-charcoal tabular">Reported {meanReported.toFixed(1)}%</span>
                <ArrowRight size={13} className="text-muted" aria-hidden="true" />
                <span className={cn('font-display text-[13px] font-extrabold tabular', corrected ? 'text-forest' : 'text-terracotta')}>Recalculated {meanRecalc.toFixed(1)}%</span>
                <span className={cn('ml-auto rounded-full px-2.5 py-1 text-[10.5px] font-bold', corrected ? 'bg-sage/60 text-forest' : 'bg-terracotta/15 text-[#8a452f]')}>
                  {corrected ? 'Reconciled' : `Mean gap −${(meanReported - meanRecalc).toFixed(1)} pts`}
                </span>
              </div>

              <ul className="mt-4 space-y-2.5">
                {outcomes.map((o) => {
                  const isActive = o.code === active.code;
                  const diff = o.recalc - o.reported;
                  const bad = diff !== 0;
                  return (
                    <li key={o.code}>
                      <button
                        type="button"
                        onClick={() => setSelectedOutcome(o.code)}
                        aria-pressed={isActive}
                        className={cn(
                          'w-full rounded-[16px] border p-3.5 text-left transition-all duration-200 sm:p-4',
                          isActive
                            ? bad ? 'border-terracotta/40 bg-[#FBF3EE] shadow-[0_10px_26px_-20px_rgba(183,107,81,0.7)]' : 'border-olive-300 bg-olive-50/55 shadow-[0_10px_26px_-20px_rgba(65,79,43,0.6)]'
                            : 'border-stone/65 bg-ivory hover:border-olive-200 hover:bg-cream/40',
                        )}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex min-w-0 items-start gap-2.5">
                            <span className={cn('flex h-8 w-10 shrink-0 items-center justify-center rounded-[10px] font-display text-[11px] font-extrabold', isActive ? (bad ? 'bg-terracotta text-ivory' : 'bg-olive-600 text-ivory') : 'bg-linen text-olive-800')}>{o.code}</span>
                            <div className="min-w-0">
                              <p className="text-[12.5px] font-semibold leading-snug text-charcoal">{o.name}</p>
                              <p className="mt-0.5 text-[10.5px] text-muted">{o.method}</p>
                            </div>
                          </div>
                          <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-bold', bad ? 'bg-burgundy/10 text-burgundy' : 'bg-sage/60 text-forest')}>
                            {bad ? <AlertTriangle size={11} aria-hidden="true" /> : <CheckCircle2 size={11} aria-hidden="true" />}
                            {bad ? `Review required${isActive ? '' : ` · ${diff} pts`}` : 'Consistent'}
                          </span>
                        </div>

                        <div className="mt-3.5 grid grid-cols-[54px_minmax(0,1fr)_46px] items-center gap-x-2.5 gap-y-1.5">
                          <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted">Reported</span>
                          <span className="relative h-[9px] rounded-full bg-linen/90">
                            <span className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-700', bad ? 'bg-gold' : 'bg-olive-600')} style={{ width: `${o.reported}%` }} />
                            <span className="absolute -top-[3px] bottom-[-3px] w-[2px] rounded-full bg-charcoal/35" style={{ left: `${TARGET}%` }} aria-hidden="true" />
                          </span>
                          <span className="text-right font-display text-[12.5px] font-extrabold text-charcoal tabular">{o.reported}%</span>

                          <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-muted">Recalculated</span>
                          <span className="relative h-[9px] rounded-full bg-linen/90">
                            <span className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-700', bad ? 'bg-terracotta' : 'bg-[#8A9D63]')} style={{ width: `${o.recalc}%` }} />
                            <span className="absolute -top-[3px] bottom-[-3px] w-[2px] rounded-full bg-charcoal/35" style={{ left: `${TARGET}%` }} aria-hidden="true" />
                          </span>
                          <span className={cn('text-right font-display text-[12.5px] font-extrabold tabular', bad ? 'text-burgundy' : 'text-olive-800')}>{o.recalc}%</span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-4 flex items-center gap-2 text-[10.5px] text-muted">
                <span className="inline-flex items-center gap-1.5"><span className="inline-block h-3 w-[2px] rounded-full bg-charcoal/40" aria-hidden="true" /> Target {TARGET}%</span>
                <span>·</span>
                <span>Rounding tolerance: ±0.5 percentage points</span>
              </div>
              <p className="mt-3 flex items-start gap-1.5 border-t border-stone/55 pt-3 text-[10.5px] leading-snug text-muted">
                <ShieldCheck size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
                This analytical view is a rendered summary, not a spreadsheet. Source cells and formulas are shown beside it for review.
              </p>
            </section>

            {/* Discrepancy detail */}
            <section className={cn('card min-w-0 overflow-hidden transition-colors')} aria-labelledby="at-detail-title">
              <div className={cn('border-b px-5 py-4', activeDiscrepancy ? 'border-terracotta/20 bg-[#FBF1EB]' : 'border-sage bg-sage/25')}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="eyebrow">{activeDiscrepancy ? 'Discrepancy detail' : 'Verified calculation'}</p>
                    <h2 id="at-detail-title" className="section-title mt-1">{active.code} · {activeDiscrepancy ? 'Review required' : 'Consistent'}</h2>
                  </div>
                  <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', activeDiscrepancy ? 'bg-terracotta/15 text-terracotta' : 'bg-forest/10 text-forest')}>
                    {activeDiscrepancy ? <AlertTriangle size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
                  </span>
                </div>
                <p className="mt-1.5 text-[12px] leading-snug text-muted">{active.name}</p>
              </div>

              <div className="space-y-4 p-5">
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-[16px] border border-stone/65 bg-cream/45 p-3.5">
                  <div className="text-center">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Reported</p>
                    <p className="mt-1 font-display text-[30px] font-extrabold leading-none tracking-[-0.04em] text-charcoal tabular">{active.reported}<span className="text-[15px] text-muted">%</span></p>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <ArrowRight size={16} className="text-muted" aria-hidden="true" />
                    <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-extrabold tabular', delta === 0 ? 'bg-sage text-forest' : 'bg-burgundy/10 text-burgundy')}>
                      {delta === 0 ? '0 pts' : `${delta > 0 ? '+' : '−'}${Math.abs(delta)} pts`}
                    </span>
                  </div>
                  <div className="text-center">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">Recalculated</p>
                    <p className={cn('mt-1 font-display text-[30px] font-extrabold leading-none tracking-[-0.04em] tabular', activeDiscrepancy ? 'text-burgundy' : 'text-forest')}>{active.recalc}<span className="text-[15px] opacity-60">%</span></p>
                  </div>
                </div>

                {!activeDiscrepancy ? (
                  <Callout tone="success" title="No discrepancy detected">
                    The reported value matches the recalculated value within the rounding tolerance. This outcome follows the configured demonstration method.
                  </Callout>
                ) : (
                  <div className="rounded-[14px] border border-burgundy/20 bg-burgundy/[0.055] px-3.5 py-3">
                    <p className="font-display text-[12px] font-extrabold text-wine">Why the values differ</p>
                    <p className="mt-1 text-[12px] leading-relaxed text-wine/90">{active.note}</p>
                  </div>
                )}

                <dl className="rounded-[15px] border border-stone/65 bg-ivory px-3.5 py-1">
                  <div className="border-b border-stone/50 py-2.5">
                    <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">Configured calculation method</dt>
                    <dd className="mt-1 text-[12px] leading-relaxed text-charcoal">{active.formula} <span className="text-muted">· 30% internal + 70% end-semester, rounded</span></dd>
                  </div>
                  <div className="border-b border-stone/50 py-2.5">
                    <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">Worksheet &amp; cell references</dt>
                    <dd className="mt-1 break-words font-mono text-[11px] leading-relaxed text-charcoal">{active.cells}</dd>
                  </div>
                  <div className="py-2.5">
                    <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">Original note in workbook</dt>
                    <dd className="mt-1 text-[12px] leading-relaxed text-charcoal">{active.note}</dd>
                  </div>
                </dl>

                <div className={cn('rounded-[14px] px-3.5 py-3', activeDiscrepancy ? 'border border-gold-light bg-gold-light/30' : 'border border-olive-100 bg-olive-50/65')}>
                  <p className={cn('font-display text-[12px] font-extrabold', activeDiscrepancy ? 'text-[#6d5324]' : 'text-olive-900')}>Suggested corrective action</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-charcoal/85">{active.action}</p>
                  {activeDiscrepancy && !corrected && (
                    <button type="button" onClick={() => navigate('/gaps?gap=G-001')} className="link mt-2 inline-flex items-center gap-1 text-[11.5px]">
                      Open gap G-001 <ArrowUpRight size={12} aria-hidden="true" />
                    </button>
                  )}
                  {active.code === 'CO2' && corrected && gap && (
                    <button type="button" onClick={() => navigate(`/gaps?gap=G-001`)} className="link mt-2 inline-flex items-center gap-1 text-[11.5px]">
                      {resolved ? 'View resolved gap G-001' : 'Open gap G-001 to resolve'} <ArrowUpRight size={12} aria-hidden="true" />
                    </button>
                  )}
                </div>

                {active.code === 'CO2' && !corrected && (
                  <div className="flex items-start gap-2.5 rounded-[14px] border border-stone/65 bg-cream/45 px-3.5 py-3">
                    <FileSpreadsheet size={16} className="mt-0.5 shrink-0 text-forest" aria-hidden="true" />
                    <div className="min-w-0 flex-1 text-[11.5px] leading-snug text-muted">
                      <p className="font-semibold text-charcoal">Source evidence: CO_PO_Attainment_Semester_4.xlsx</p>
                      <p className="mt-0.5">Uploaded by Rohan Mehta · v2 · awaiting classification review.</p>
                      <button type="button" onClick={() => navigate('/evidence?doc=d-cse-attain-4')} className="link mt-1 inline-flex items-center gap-1">Open evidence record <ArrowUpRight size={11} aria-hidden="true" /></button>
                    </div>
                  </div>
                )}
                {active.code === 'CO2' && corrected && correctedDoc && (
                  <div className="flex items-start gap-2.5 rounded-[14px] border border-sage bg-sage/25 px-3.5 py-3">
                    <FileSpreadsheet size={16} className="mt-0.5 shrink-0 text-forest" aria-hidden="true" />
                    <div className="min-w-0 flex-1 text-[11.5px] leading-snug text-forest">
                      <p className="font-semibold">Verified corrected workbook: {correctedDoc.title}</p>
                      <p className="mt-0.5">Uploaded by {correctedDoc.uploadedBy} · verified by {correctedDoc.reviewer}.</p>
                      <button type="button" onClick={() => navigate(`/evidence?doc=${correctedDoc.id}`)} className="link mt-1 inline-flex items-center gap-1 !text-forest">Open verified evidence <ArrowUpRight size={11} aria-hidden="true" /></button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Mapping matrix + method */}
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
            <section className="card min-w-0 p-5 sm:p-6" aria-labelledby="at-map-title">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">CO–PO–PSO mapping</p>
                  <h2 id="at-map-title" className="section-title mt-1">Outcome mapping matrix</h2>
                  <p className="mt-1 text-[12px] text-muted">Approved correlation levels: 3 = strong, 2 = moderate, 1 = slight.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-muted">
                  <span className="inline-flex items-center gap-1"><span className="flex h-5 w-5 items-center justify-center rounded-md bg-olive-600 text-[9px] font-bold text-ivory">3</span> Strong</span>
                  <span className="inline-flex items-center gap-1"><span className="flex h-5 w-5 items-center justify-center rounded-md bg-sage text-[9px] font-bold text-olive-900">2</span> Moderate</span>
                  <span className="inline-flex items-center gap-1"><span className="flex h-5 w-5 items-center justify-center rounded-md bg-linen text-[9px] font-bold text-muted">1</span> Slight</span>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto pb-1">
                <table className="w-full min-w-[560px] border-separate border-spacing-1.5">
                  <caption className="sr-only">CO to PO and PSO mapping matrix for Data Structures and Algorithms, Semester 4.</caption>
                  <thead>
                    <tr>
                      <th scope="col" className="w-[230px] px-2 pb-1 text-left font-display text-[10px] font-bold uppercase tracking-[0.1em] text-muted">Course outcome</th>
                      {MAP_COLS.map((c) => (
                        <th key={c} scope="col" className="px-1 pb-1 text-center font-display text-[11px] font-extrabold text-charcoal/80">{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {outcomes.map((o) => {
                      const isSel = o.code === active.code;
                      return (
                        <tr key={o.code}>
                          <th scope="row" className="px-2 py-1 text-left align-middle">
                            <button type="button" onClick={() => setSelectedOutcome(o.code)} className={cn('flex w-full items-center gap-2 rounded-[9px] px-1.5 py-1 text-left transition-colors hover:bg-cream/70', isSel && 'bg-olive-50')}>
                              <span className={cn('flex h-6 w-9 shrink-0 items-center justify-center rounded-[7px] font-display text-[10px] font-extrabold', isSel ? 'bg-olive-600 text-ivory' : 'bg-linen text-olive-800')}>{o.code}</span>
                              <span className="line-clamp-2 text-[11px] font-medium leading-snug text-charcoal/85">{o.name}</span>
                            </button>
                          </th>
                          {MAPPING[o.code].map((level, i) => (
                            <td key={i} className="p-0 text-center">
                              <span
                                title={`${o.code} → ${MAP_COLS[i]}: correlation ${level}`}
                                className={cn(
                                  'mx-auto flex h-8 w-8 items-center justify-center rounded-[9px] font-display text-[12px] font-extrabold tabular',
                                  level === 3 ? 'bg-olive-600 text-ivory' : level === 2 ? 'bg-sage text-olive-900' : 'bg-linen text-muted',
                                  isSel && 'ring-2 ring-gold/50 ring-offset-1 ring-offset-ivory',
                                )}
                              >
                                {level}
                              </span>
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
                <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
                Mapping is an illustrative synthetic matrix from the demonstration workbook. The highlighted row follows the outcome selected above.
              </p>
            </section>

            <section className="card p-5 sm:p-6" aria-labelledby="at-method-title">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">Validation configuration</p>
                  <h2 id="at-method-title" className="section-title mt-1">Configured method &amp; limits</h2>
                  <p className="mt-1 text-[12px] text-muted">Explicit demonstration formula used for this recalculation.</p>
                </div>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold-light/50 text-gold-dark"><SlidersHorizontal size={17} aria-hidden="true" /></span>
              </div>

              <div className="mt-4 rounded-[16px] border border-stone/65 bg-cream/45 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-display text-[12px] font-extrabold text-charcoal">DEMO-WEIGHTED-30-70 v1</span>
                  <Badge tone="gold" dot>Provisional · demonstration only</Badge>
                </div>
                <div className="mt-3 rounded-[12px] bg-ivory px-3.5 py-3 font-mono text-[11.5px] leading-relaxed text-charcoal ring-1 ring-inset ring-stone/65">
                  CO_attainment = round(0.30 × internal_weighted_avg + 0.70 × end_semester_weighted_avg)
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {[
                    ['Internal weight', '30%'],
                    ['End-semester weight', '70%'],
                    ['Target', '65%'],
                  ].map(([l, v]) => (
                    <div key={l} className="rounded-[11px] border border-stone/60 bg-ivory px-2.5 py-2.5 text-center">
                      <p className="font-display text-[16px] font-extrabold text-olive-800 tabular">{v}</p>
                      <p className="mt-0.5 text-[9.5px] leading-tight text-muted">{l}</p>
                    </div>
                  ))}
                </div>
              </div>

              <ul className="mt-4 space-y-2.5 text-[12px] leading-relaxed text-muted">
                <li className="flex items-start gap-2.5"><span className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" /><span><strong className="font-semibold text-charcoal">Demonstration formula:</strong> the weights, rounding and target are illustrative and must be confirmed against the institution’s approved calculation policy.</span></li>
                <li className="flex items-start gap-2.5"><span className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" /><span><strong className="font-semibold text-charcoal">No spreadsheet engine:</strong> the prototype compares deterministic synthetic values. It does not evaluate Excel formulas or read uploaded workbooks.</span></li>
                <li className="flex items-start gap-2.5"><span className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" /><span><strong className="font-semibold text-charcoal">Configuration-required state:</strong> if no rule set is approved for a selection, results are withheld and the validator asks for configuration.</span></li>
              </ul>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone/60 pt-3.5">
                <button type="button" onClick={() => navigate('/criteria?c=C3')} className="link inline-flex items-center gap-1.5 text-[11.5px]">
                  <BookOpen size={13} aria-hidden="true" /> Criterion {CRITERION_MAP.C3.shortName} guidance
                </button>
                <button type="button" onClick={() => navigate('/gaps?gap=G-001')} className="link inline-flex items-center gap-1.5 text-[11.5px]">
                  <Flag size={13} aria-hidden="true" /> Linked gap G-001
                </button>
              </div>
            </section>
          </div>

          <p className="flex items-start gap-1.5 px-1 text-[10.5px] leading-snug text-muted">
            <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
            Current illustrative program estimate: {metrics.deptScores[DEMO_DEPT] ?? '—'} / 875 for Computer Engineering. Resolving gap G-001 applies +20 illustrative marks and +5 coverage points to C3 in the shared dataset.
          </p>
        </>
      )}
    </div>
  );
}
