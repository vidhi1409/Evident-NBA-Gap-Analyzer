import { useMemo, useState } from 'react';
import {
  BookOpen,
  Building2,
  FolderCog,
  Info,
  Layers,
  Plus,
  Users,
} from 'lucide-react';
import {
  Badge,
  Btn,
  Callout,
  Field,
  Modal,
  PageHead,
  ProgressBar,
  SelectInput,
  TextInput,
} from '../components/ui';
import { useStore } from '../lib/store';
import { cn, fmtDate } from '../lib/utils';

export default function AdminDepartments() {
  const { state, metrics, addDepartment, addProgram, toast } = useStore();
  const [deptOpen, setDeptOpen] = useState(false);
  const [progOpen, setProgOpen] = useState(false);

  const totalIntake = state.departments.reduce((a, d) => a + d.intake, 0);
  const avgReadiness = Math.round(state.departments.reduce((a, d) => a + (metrics.deptReadiness[d.id] ?? 0), 0) / Math.max(1, state.departments.length));

  const deptStats = useMemo(
    () =>
      state.departments.map((d) => ({
        dept: d,
        readiness: metrics.deptReadiness[d.id] ?? 0,
        marks: metrics.deptScores[d.id] ?? 0,
        verified: state.docs.filter((doc) => doc.departmentId === d.id && doc.status === 'verified').length,
        inReview: state.docs.filter((doc) => doc.departmentId === d.id && doc.status === 'review').length,
        openGaps: state.gaps.filter((g) => g.departmentId === d.id && g.status !== 'resolved').length,
        programs: state.programs.filter((p) => p.departmentId === d.id),
      })),
    [state.departments, state.docs, state.gaps, state.programs, metrics],
  );

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Administration"
        title="Department management"
        description="Review departments, sanctioned intake, programs and current readiness. Create new departments or programs; changes are recorded in the audit trail."
        actions={
          <>
            <Btn variant="secondary" icon={BookOpen} onClick={() => setProgOpen(true)}>Add program</Btn>
            <Btn variant="primary" icon={Plus} onClick={() => setDeptOpen(true)}>Add department</Btn>
          </>
        }
      />

      <Callout tone="warning" title="Creating records is supported; full editing is pending">
        New departments and programs can be added below. Editing an existing department’s name, HOD, intake or established year, merging duplicate departments and deleting records are not implemented in this prototype. A new department starts with an illustrative 50% coverage baseline across C1–C7 and must be supported with real evidence before its readiness is meaningful.
      </Callout>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Departments', value: state.departments.length, sub: 'Program-level criteria C1–C7', icon: Building2, cls: 'bg-olive-50/70 border-olive-100 text-olive-900' },
          { label: 'Programs', value: state.programs.length, sub: 'Mapped across departments', icon: BookOpen, cls: 'bg-ivory border-stone/70 text-charcoal' },
          { label: 'Total sanctioned intake', value: totalIntake, sub: 'First-year seats in demo data', icon: Users, cls: 'bg-gold-light/30 border-gold/25 text-[#6d5324]' },
          { label: 'Average department readiness', value: `${avgReadiness}%`, sub: 'Weighted verified coverage, C1–C7', icon: Layers, cls: 'bg-sage/35 border-olive-100 text-forest' },
        ].map((s) => (
          <div key={s.label} className={cn('rounded-panel border p-4 shadow-[var(--shadow-card)]', s.cls)}>
            <div className="flex items-start justify-between gap-2"><p className="text-[11px] font-semibold opacity-70">{s.label}</p><s.icon size={16} className="opacity-55" aria-hidden="true" /></div>
            <p className="mt-2 font-display text-[27px] font-extrabold leading-none tracking-[-0.04em] tabular">{s.value}</p>
            <p className="mt-1.5 text-[10.5px] opacity-60">{s.sub}</p>
          </div>
        ))}
      </div>

      {/* Department cards */}
      <section aria-labelledby="dept-list-title">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2 px-1">
          <div>
            <p className="eyebrow">Department register</p>
            <h2 id="dept-list-title" className="section-title mt-0.5">Departments and current position</h2>
          </div>
          <span className="text-[11px] text-muted">C8 and C9 are institution-level and shared across departments</span>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {deptStats.map(({ dept: d, readiness, marks, verified, inReview, openGaps, programs }) => (
            <article key={d.id} className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-11 w-12 shrink-0 items-center justify-center rounded-control bg-olive-600 font-display text-[12px] font-extrabold tracking-[0.02em] text-ivory">{d.id}</span>
                  <div className="min-w-0">
                    <h3 className="font-display text-[16px] font-extrabold leading-snug tracking-[-0.02em] text-charcoal">{d.name}</h3>
                    <p className="mt-0.5 text-[11.5px] text-muted">Established {d.established} · Intake {d.intake} · HOD {d.hod}</p>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-display text-[24px] font-extrabold leading-none tracking-[-0.04em] text-charcoal tabular">{readiness}%</p>
                  <p className="mt-1 text-[9.5px] font-semibold uppercase tracking-[0.09em] text-muted">Readiness</p>
                </div>
              </div>

              <div className="mt-4">
                <div className="mb-1.5 flex items-center justify-between text-[10.5px] text-muted">
                  <span>Verified coverage across C1–C7</span>
                  <span className="font-semibold text-charcoal tabular">{marks} / 875 illustrative marks</span>
                </div>
                <ProgressBar value={readiness} tone={readiness >= 70 ? 'olive' : readiness >= 60 ? 'gold' : 'terra'} label={`${d.name} readiness ${readiness} percent`} />
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2">
                {[
                  { label: 'Verified docs', value: verified },
                  { label: 'In review', value: inReview },
                  { label: 'Open gaps', value: openGaps },
                ].map((s) => (
                  <div key={s.label} className="rounded-control border border-stone/65 bg-cream/40 px-3 py-2.5">
                    <p className="font-display text-[17px] font-extrabold leading-none text-charcoal tabular">{s.value}</p>
                    <p className="mt-1 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-muted">{s.label}</p>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex flex-wrap gap-1.5">
                {(['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'] as const).map((cid) => {
                  const v = state.matrix[d.id]?.[cid] ?? 0;
                  return (
                    <span key={cid} className={cn('inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold tabular', v >= 70 ? 'border-olive-100 bg-olive-50 text-olive-900' : v >= 60 ? 'border-gold-light bg-gold-light/25 text-[#6d5324]' : 'border-terracotta/20 bg-[#F8EAE3] text-[#8a452f]')}>
                      {cid} <span className="opacity-70">{v}%</span>
                    </span>
                  );
                })}
              </div>

              <div className="mt-4 border-t border-stone/55 pt-3">
                <p className="text-[10px] font-bold uppercase tracking-[0.11em] text-muted">Programs</p>
                <ul className="mt-1.5 space-y-1">
                  {programs.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 text-[11.5px] text-charcoal/85">
                      <span className="min-w-0 truncate"><BookOpen size={12} className="mr-1.5 inline text-olive-600" aria-hidden="true" />{p.name}</span>
                      <span className="shrink-0 rounded-full bg-linen px-2 py-0.5 text-[9.5px] font-semibold text-muted">{p.level}</span>
                    </li>
                  ))}
                  {programs.length === 0 && <li className="text-[11.5px] text-muted">No program mapped yet.</li>}
                </ul>
              </div>
            </article>
          ))}
          {state.departments.length === 0 && (
            <div className="card p-8 text-center lg:col-span-2">
              <FolderCog size={24} className="mx-auto text-muted" aria-hidden="true" />
              <p className="mt-2 font-display text-[15px] font-extrabold text-charcoal">No departments yet</p>
              <p className="mt-1 text-[12px] text-muted">Add the first department to create its baseline matrix and program.</p>
            </div>
          )}
        </div>
      </section>

      {/* Programs table */}
      <section className="card overflow-hidden" aria-labelledby="programs-title">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone/60 bg-cream/45 px-5 py-4">
          <div>
            <p className="eyebrow">Program register</p>
            <h2 id="programs-title" className="section-title mt-0.5">Programs offered</h2>
          </div>
          <Btn variant="secondary" size="sm" icon={Plus} onClick={() => setProgOpen(true)}>Add program</Btn>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table min-w-[640px]">
            <thead>
              <tr>
                <th scope="col">Program</th>
                <th scope="col">Department</th>
                <th scope="col">Level</th>
                <th scope="col">Program ID</th>
                <th scope="col" className="text-right">Department readiness</th>
              </tr>
            </thead>
            <tbody>
              {state.programs.map((p) => {
                const d = state.departments.find((x) => x.id === p.departmentId);
                return (
                  <tr key={p.id}>
                    <td className="font-semibold text-charcoal">{p.name}</td>
                    <td>{d?.name ?? p.departmentId}</td>
                    <td><Badge tone="neutral">{p.level}</Badge></td>
                    <td className="font-mono text-[11px] text-muted">{p.id}</td>
                    <td className="text-right font-display font-extrabold tabular">{metrics.deptReadiness[p.departmentId] ?? 0}%</td>
                  </tr>
                );
              })}
              {state.programs.length === 0 && (
                <tr><td colSpan={5} className="!py-8 text-center text-[12px] text-muted">No programs are mapped yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <p className="flex items-start gap-2 px-1 text-[11px] leading-relaxed text-muted">
        <Info size={14} className="mt-[2px] shrink-0 text-olive-600" aria-hidden="true" />
        <span>Eligibility is not evaluated by this prototype and is not confirmed. New departments and programs are demonstration records only; approved AICTE/NBA program details must be configured before official use.</span>
      </p>

      <AddDepartmentModal open={deptOpen} onClose={() => setDeptOpen(false)} />
      <AddProgramModal open={progOpen} onClose={() => setProgOpen(false)} />
    </div>
  );
}

function AddDepartmentModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, addDepartment, toast } = useStore();
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [hod, setHod] = useState('');
  const [intake, setIntake] = useState('60');
  const [errors, setErrors] = useState<Record<string, string>>({});

  function reset() {
    setName('');
    setShortName('');
    setHod('');
    setIntake('60');
    setErrors({});
  }

  function close() {
    reset();
    onClose();
  }

  function submit() {
    const next: Record<string, string> = {};
    const cleanName = name.trim();
    const cleanShort = shortName.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    const seats = Number(intake);
    if (cleanName.length < 3) next.name = 'Enter a department name (at least 3 characters).';
    else if (state.departments.some((d) => d.name.toLowerCase() === cleanName.toLowerCase())) next.name = 'A department with this name already exists.';
    if (!cleanShort) next.shortName = 'Enter a short code, e.g. AUTO or AIML (letters and numbers, up to 6 characters).';
    else if (state.departments.some((d) => d.id === cleanShort)) next.shortName = `The code ${cleanShort} is already used by another department.`;
    if (!Number.isFinite(seats) || seats < 1 || seats > 500) next.intake = 'Enter a sanctioned intake between 1 and 500.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    addDepartment({ name: cleanName, shortName: cleanShort, hod: hod.trim() || 'To be assigned', intake: seats });
    toast(`${cleanName} (${cleanShort}) was created with a 50% illustrative baseline matrix and a matching diploma program.`);
    reset();
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Add a department"
      description="Create a department record with an illustrative baseline coverage matrix. Evidence must be configured before the readiness values are meaningful."
      size="md"
      footer={
        <>
          <Btn variant="ghost" onClick={close}>Cancel</Btn>
          <Btn variant="primary" icon={Plus} onClick={submit}>Create department</Btn>
        </>
      }
    >
      <div className="space-y-3.5">
        <Field label="Department name" htmlFor="nd-name" required error={errors.name}>
          <TextInput id="nd-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Robotics & Automation" autoComplete="off" />
        </Field>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Short code" htmlFor="nd-short" required error={errors.shortName} hint="Used as the department ID. Up to 6 letters or numbers.">
            <TextInput id="nd-short" value={shortName} onChange={(e) => setShortName(e.target.value.toUpperCase())} placeholder="e.g. ROBOT" maxLength={8} autoComplete="off" />
          </Field>
          <Field label="Sanctioned intake" htmlFor="nd-intake" required error={errors.intake}>
            <TextInput id="nd-intake" type="text" inputMode="numeric" value={intake} onChange={(e) => setIntake(e.target.value)} />
          </Field>
        </div>
        <Field label="Head of department" htmlFor="nd-hod" hint="Optional. Defaults to “To be assigned”.">
          <TextInput id="nd-hod" value={hod} onChange={(e) => setHod(e.target.value)} placeholder="e.g. Dr. A. Kulkarni" autoComplete="off" />
        </Field>
        <Callout tone="info" title="What gets created">
          A new department is added to the coverage matrix at 50% for C1–C7, a matching “Diploma in …” program is created, and the new department appears immediately in dashboards, filters and reports. No evidence is created automatically.
        </Callout>
      </div>
    </Modal>
  );
}

function AddProgramModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, addProgram, toast } = useStore();
  const [name, setName] = useState('');
  const [departmentId, setDepartmentId] = useState(state.departments[0]?.id ?? '');
  const [level, setLevel] = useState('Diploma');
  const [errors, setErrors] = useState<Record<string, string>>({});

  function reset() {
    setName('');
    setDepartmentId(state.departments[0]?.id ?? '');
    setLevel('Diploma');
    setErrors({});
  }

  function close() {
    reset();
    onClose();
  }

  function submit() {
    const next: Record<string, string> = {};
    const cleanName = name.trim();
    if (cleanName.length < 3) next.name = 'Enter a program name (at least 3 characters).';
    if (!departmentId) next.departmentId = 'Select the department that offers this program.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    addProgram({ name: cleanName, departmentId, level });
    toast(`${cleanName} was added under ${departmentId}.`);
    reset();
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Add a program"
      description="Map a program to an existing department. Programs appear in report scope, the workspace context selector and department cards."
      size="md"
      footer={
        <>
          <Btn variant="ghost" onClick={close}>Cancel</Btn>
          <Btn variant="primary" icon={Plus} onClick={submit} disabled={state.departments.length === 0}>Add program</Btn>
        </>
      }
    >
      {state.departments.length === 0 ? (
        <Callout tone="warning">Create a department first; every program must belong to a department.</Callout>
      ) : (
        <div className="space-y-3.5">
          <Field label="Program name" htmlFor="np-name" required error={errors.name}>
            <TextInput id="np-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Diploma in Artificial Intelligence & Machine Learning" autoComplete="off" />
          </Field>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Field label="Department" htmlFor="np-dept" required error={errors.departmentId}>
              <SelectInput id="np-dept" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                {state.departments.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.id})</option>)}
              </SelectInput>
            </Field>
            <Field label="Level" htmlFor="np-level" required>
              <SelectInput id="np-level" value={level} onChange={(e) => setLevel(e.target.value)}>
                <option value="Diploma">Diploma</option>
                <option value="Advanced Diploma">Advanced Diploma</option>
                <option value="Certificate">Certificate</option>
              </SelectInput>
            </Field>
          </div>
          <p className="text-[11px] leading-relaxed text-muted">Program-level evidence and accreditation status are not created automatically. Use the new program’s department scope in reports and evidence mapping.</p>
        </div>
      )}
    </Modal>
  );
}
