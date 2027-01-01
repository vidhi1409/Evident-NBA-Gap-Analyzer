import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Info,
  Lock,
  RotateCcw,
  Settings as SettingsIcon,
  ShieldCheck,
  SlidersHorizontal,
  User as UserIcon,
} from 'lucide-react';
import {
  Avatar,
  Badge,
  Btn,
  Callout,
  ConfirmDialog,
  Field,
  PageHead,
  SelectInput,
  TextInput,
} from '../components/ui';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { cn, fmtDate, localDateIso, roleLabel } from '../lib/utils';
import type { AppSettings, Role } from '../types';

const ACADEMIC_YEARS = ['2025-26', '2024-25', '2023-24'];

const ROLE_SCOPE: Record<Role, string> = {
  coordinator: 'Full operational access: upload, classification review, gaps, conflicts, simulator, SAR drafts, reports, mock visit, progress and audit.',
  hod: 'Department-scoped access: upload evidence, monitor own-department gaps and attainment, review progress and milestones. Classification review, conflicts, simulator, SAR, reports, mock visit and admin pages are not available.',
  admin: 'Administrative access: users, departments, framework versions, backup & recovery, ERP integration, reports, audit trail, evidence library, gaps and progress. Operational review and gap-resolution actions are reserved for the coordinator.',
  faculty: 'Department-scoped access: view own-department evidence, work on tasks assigned to you, upload or link evidence for those tasks, track reminders and use Help & support. Classification review, conflicts, simulator and admin pages are not available.',
};

function ToggleRow({
  label,
  description,
  checked,
  onChange,
  disabled = false,
  lockedNote,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  lockedNote?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-stone/55 py-3.5 last:border-b-0">
      <div className="min-w-0">
        <p className="font-display text-[12.5px] font-bold leading-snug text-charcoal">{label}</p>
        <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{description}</p>
        {lockedNote && <p className="mt-1 flex items-center gap-1 text-[10.5px] font-semibold text-olive-700"><Lock size={11} aria-hidden="true" /> {lockedNote}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 disabled:cursor-not-allowed',
          checked ? 'bg-olive-600' : 'bg-stone',
          disabled && 'opacity-55',
        )}
      >
        <span className={cn('inline-block h-[18px] w-[18px] rounded-full bg-ivory shadow-sm transition-transform duration-200', checked ? 'translate-x-[23px]' : 'translate-x-[3px]')} aria-hidden="true" />
      </button>
    </div>
  );
}

interface OcrStatus {
  available: boolean; engine: string; engineVersion: string | null; languagesRequested: string[];
  languagesAvailable: string[]; languagesMissing: string[]; installedLanguages?: string[];
  maxPages?: number; pageTimeoutSeconds?: number; note?: string;
}

export default function Settings() {
  const { state, currentUser, updateSettings, resetDemo, setAcademicYear, setProgram, toast } = useStore();
  const [ocrStatus, setOcrStatus] = useState<OcrStatus | null>(null);

  useEffect(() => {
    void api<OcrStatus>('/api/system/ocr').then(setOcrStatus).catch(() => undefined);
  }, []);
  const user = currentUser!;
  const navigate = useNavigate();
  const [resetOpen, setResetOpen] = useState(false);
  const [threshold, setThreshold] = useState(state.settings.lowConfidenceThreshold);
  const [instName, setInstName] = useState(state.settings.institutionName ?? '');

  useEffect(() => {
    setInstName(state.settings.institutionName ?? '');
  }, [state.settings.institutionName]);

  function saveInstitution() {
    const clean = instName.trim();
    if (clean.length < 2 || clean === (state.settings.institutionName ?? '')) return;
    updateSettings({ institutionName: clean });
    toast('Institution name saved.');
  }

  const belowThreshold = state.docs.filter((d) => d.status === 'review' && d.confidence < threshold).length;
  const departments = state.departments;

  function setPref<K extends keyof AppSettings>(key: K, value: AppSettings[K], label: string) {
    if (key === 'preserveSnapshots' && value === false) return;
    updateSettings({ [key]: value } as Partial<AppSettings>);
    toast(`${label} updated. The change is saved on the server and recorded in the audit trail.`);
  }

  function commitThreshold() {
    if (threshold === state.settings.lowConfidenceThreshold) return;
    updateSettings({ lowConfidenceThreshold: threshold });
    toast(`Review threshold set to ${threshold}%. Suggestions below it now need manual classification.`);
  }

  async function confirmReset() {
    setResetOpen(false);
    await resetDemo();
    toast('Demonstration data restored to seed values. You have been signed out.', 'info');
    navigate('/login');
  }

  return (
    <div className="space-y-5">
      <PageHead
        eyebrow="Administration"
        title="Application settings"
        description="Manage workspace context, review threshold and preparation deadline. Preferences are saved on the Evident server and recorded in the audit trail."
        actions={<Badge tone="olive" className="bg-ivory/80">Server-backed · audit logged</Badge>}
      />

      <Callout tone="info" title="Server-backed preferences">
        Preferences below are saved in the Evident database and recorded in the audit trail where relevant. Language can also be changed from the top bar. Some preferences such as the review threshold are workspace-wide. Official accreditation decisions are never issued by Evident.
      </Callout>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.75fr)]">
        <div className="space-y-5">
          {/* Workspace context */}
          <section className="card p-5 sm:p-6" aria-labelledby="set-context-title">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Workspace context</p>
                <h2 id="set-context-title" className="section-title mt-0.5">Academic year and program scope</h2>
                <p className="mt-1 text-[12px] leading-relaxed text-muted">These selectors set the default lens for the workspace. Reports have their own scope controls.</p>
              </div>
              <BookOpen size={18} className="mt-1 shrink-0 text-olive-600" aria-hidden="true" />
            </div>
            <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <Field label="Academic year" htmlFor="set-year" hint="Changing the year relabels scope; demonstration evidence remains the 2025–26 seed dataset.">
                <SelectInput id="set-year" value={state.selectedAcademicYear} onChange={(e) => { setAcademicYear(e.target.value); toast(`Academic year set to ${e.target.value.replace('-', '–')}.`); }}>
                  {Array.from(new Set([state.selectedAcademicYear, ...ACADEMIC_YEARS])).map((y) => <option key={y} value={y}>{y.replace('-', '–')}</option>)}
                </SelectInput>
              </Field>
              <Field label="Program scope" htmlFor="set-program" hint="Selecting a program narrows the workspace lens to its department where lists support program scope.">
                <SelectInput id="set-program" value={state.selectedProgramId} onChange={(e) => { setProgram(e.target.value); const p = state.programs.find((x) => x.id === e.target.value); toast(p ? `Program scope set to ${p.name}.` : 'Program scope set to all programs.'); }}>
                  <option value="all">All programs</option>
                  {state.programs.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.departmentId})</option>)}
                </SelectInput>
              </Field>
            </div>
            <div className="mt-4 rounded-[15px] border border-stone/70 bg-cream/40 px-4 py-3.5">
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[220px] flex-1">
                  <label className="field-label" htmlFor="set-institution">Institution name</label>
                  <input id="set-institution" className="input" value={instName} onChange={(e) => setInstName(e.target.value)} disabled={user.role !== 'admin'} placeholder="Name of your polytechnic" />
                </div>
                {user.role === 'admin' && (
                  <Btn variant="secondary" onClick={saveInstitution} disabled={instName.trim().length < 2 || instName.trim() === (state.settings.institutionName ?? '')}>Save</Btn>
                )}
              </div>
              {user.role !== 'admin' && <p className="mt-1.5 text-[10.5px] text-muted">Only an administrator can change the institution name.</p>}
            </div>
            <p className="mt-3 flex items-start gap-1.5 text-[10.5px] leading-snug text-muted">
              <Info size={12} className="mt-[1px] shrink-0" aria-hidden="true" />
              Each academic year keeps its own evidence scope. Selecting another year changes which evidence year the workspace and reports use; it does not create historical data for that year.
            </p>
          </section>

          {/* Preparation preferences */}
          <section className="card p-5 sm:p-6" aria-labelledby="set-prefs-title">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Preparation preferences</p>
                <h2 id="set-prefs-title" className="section-title mt-0.5">Review, processing and notification behaviour</h2>
                <p className="mt-1 text-[12px] leading-relaxed text-muted">Changes take effect immediately for new activity in this browser.</p>
              </div>
              <SlidersHorizontal size={18} className="mt-1 shrink-0 text-olive-600" aria-hidden="true" />
            </div>

            <div className="mt-4">
              <ToggleRow
                label="Notify when a gap is assigned"
                description="Adds a workspace notification when a coordinator assigns or reassigns a corrective action. Existing notifications remain in Notifications."
                checked={state.settings.notifyOnGap}
                onChange={(v) => setPref('notifyOnGap', v, 'Gap assignment notifications')}
              />
              <ToggleRow
                label="Simulate OCR text extraction during processing"
                description="When on, image-only uploads are sent to the server OCR adapter (Tesseract) when it is installed. When off, image files are flagged for manual review instead of OCR. If Tesseract is not installed, the pipeline reports a real processing error instead of a fake result."
                checked={state.settings.ocrEnabled}
                onChange={(v) => setPref('ocrEnabled', v, 'OCR simulation')}
              />
              <ToggleRow
                label="Compact data-table rows"
                description="Reduces vertical cell padding in workspace tables that support compact density. Useful on smaller laptop displays; display tables in reports are unaffected."
                checked={state.settings.compactTables}
                onChange={(v) => setPref('compactTables', v, 'Compact table density')}
              />
              <ToggleRow
                label="Preserve historical snapshots"
                description="Baseline, Month 1 and Month 2 snapshots are stored as immutable records. New uploads and gap resolutions update only the live Month 3 workspace."
                checked
                onChange={() => undefined}
                disabled
                lockedNote="Enforced in this prototype — snapshots cannot be switched off."
              />
            </div>

            {/* Threshold */}
            <div className="mt-5 rounded-[15px] border border-stone/70 bg-cream/40 px-4 py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <label htmlFor="set-threshold" className="font-display text-[12.5px] font-bold text-charcoal">Classification review threshold</label>
                  <p className="mt-1 max-w-xl text-[11.5px] leading-relaxed text-muted">Suggestions below this classification score cannot be accepted directly; a coordinator must choose the criterion manually. The threshold also marks low-confidence records in the Processing Queue and Evidence Library.</p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    min={40}
                    max={95}
                    value={threshold}
                    onChange={(e) => setThreshold(Math.max(40, Math.min(95, Number(e.target.value) || 70)))}
                    onBlur={commitThreshold}
                    aria-label="Review threshold percent value"
                    className="input h-9 w-[72px] px-2.5 text-center font-display text-[12.5px] font-bold"
                  />
                  <span className="font-display text-[12px] font-bold text-muted">%</span>
                </div>
              </div>
              <input
                id="set-threshold"
                type="range"
                min={40}
                max={95}
                step={1}
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
                onMouseUp={commitThreshold}
                onTouchEnd={commitThreshold}
                onKeyUp={commitThreshold}
                className="mt-3 w-full cursor-pointer"
                style={{ accentColor: '#556B2F' }}
                aria-valuemin={40}
                aria-valuemax={95}
                aria-valuenow={threshold}
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted">
                <span>40% — lower threshold for suggestions</span>
                <span>95% — strict manual review</span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-[11px] bg-ivory px-3 py-2 text-[11.5px] text-charcoal/85">
                <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden="true" />
                At <strong className="font-semibold text-charcoal">{state.settings.lowConfidenceThreshold}%</strong> saved threshold, <strong className="font-semibold text-charcoal">{state.docs.filter((d) => d.status === 'review' && d.confidence < state.settings.lowConfidenceThreshold).length}</strong> record(s) in review need manual classification.
                {threshold !== state.settings.lowConfidenceThreshold && (
                  <span className="font-semibold text-[#6d5324]">Unsaved selection: {threshold}% would place {belowThreshold} record(s) below threshold. Release the slider or press Enter to save.</span>
                )}
              </div>
            </div>

            {/* Deadline */}
            <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <Field label="Final preparation deadline" htmlFor="set-deadline" hint={`Used to calculate days remaining. Currently ${fmtDate(state.settings.deadline)}.`}>
                <TextInput
                  id="set-deadline"
                  type="date"
                  value={state.settings.deadline}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (!value) return;
                    updateSettings({ deadline: value });
                    toast(`Preparation deadline set to ${fmtDate(value)}.`);
                  }}
                />
              </Field>
              <div className="flex items-end">
                <div className="w-full rounded-[13px] border border-gold/25 bg-gold-light/25 px-3.5 py-2.5 text-[11px] leading-relaxed text-[#6d5324]">
                  {!state.settings.deadline ? (
                    <span>No deadline set</span>
                  ) : state.settings.deadline < localDateIso() ? (
                    <span><strong className="font-bold">The review deadline has passed.</strong> Days remaining will show 0. Milestone dates are not changed.</span>
                  ) : (
                    <span>Timeline milestones (Baseline, Month 1, Month 2, Month 3) are fixed and are not moved when the final deadline changes.</span>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Right column */}
        <div className="space-y-5">
          <section className="card p-5" aria-labelledby="set-ocr-title">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Server capability</p>
                <h2 id="set-ocr-title" className="section-title mt-0.5">OCR engine & languages</h2>
              </div>
              <Badge tone={ocrStatus?.available ? 'sage' : 'gold'}>{ocrStatus ? (ocrStatus.available ? 'Available' : 'Not available') : 'Checking…'}</Badge>
            </div>
            {ocrStatus && (
              <div className="mt-3 space-y-1.5 text-[11.5px]">
                <p className="text-muted">Engine: <span className="font-semibold text-charcoal">{ocrStatus.engine}{ocrStatus.engineVersion ? ` ${ocrStatus.engineVersion}` : ''}</span></p>
                <p className="text-muted">Requested languages: <span className="font-mono text-charcoal">{ocrStatus.languagesRequested.join(', ') || '—'}</span></p>
                <p className="text-muted">Available: <span className="font-mono text-charcoal">{ocrStatus.languagesAvailable.join(', ') || 'none'}</span></p>
                {ocrStatus.languagesMissing.length > 0 && <p className="text-wine">Missing language data: <span className="font-mono">{ocrStatus.languagesMissing.join(', ')}</span></p>}
                {ocrStatus.maxPages && <p className="text-muted">Page-wise OCR limit: {ocrStatus.maxPages} pages · {ocrStatus.pageTimeoutSeconds ?? 45}s per page</p>}
                <p className="text-[10.5px] leading-snug text-muted">{ocrStatus.note}</p>
              </div>
            )}
            <p className="mt-2 text-[10.5px] leading-snug text-muted">Values come from the real server engine check. OCR confidence is reported only when Tesseract returns it; it is never invented.</p>
          </section>

          <section className="card p-5" aria-labelledby="set-profile-title">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Your profile</p>
                <h2 id="set-profile-title" className="section-title mt-0.5">Signed-in account</h2>
              </div>
              <UserIcon size={18} className="mt-1 shrink-0 text-olive-600" aria-hidden="true" />
            </div>
            <div className="mt-4 flex items-center gap-3">
              <Avatar initials={user.initials} accent={user.accent} size={48} title={user.name} />
              <div className="min-w-0">
                <p className="font-display text-[15px] font-extrabold leading-tight text-charcoal">{user.name}</p>
                <p className="mt-0.5 truncate text-[11.5px] text-muted">{user.email}</p>
                <p className="mt-1 flex flex-wrap items-center gap-1.5"><Badge tone="olive">{roleLabel(user.role)}</Badge>{user.departmentId && <Badge tone="gold">{user.departmentId}</Badge>}</p>
              </div>
            </div>
            <p className="mt-3 text-[12px] font-medium text-charcoal/85">{user.title}</p>
            <p className="mt-2 text-[11.5px] leading-relaxed text-muted">{ROLE_SCOPE[user.role]}</p>
            <div className="mt-3 flex items-start gap-2 rounded-[12px] bg-cream/55 px-3 py-2.5 text-[10.5px] leading-snug text-muted">
              <ShieldCheck size={13} className="mt-[1px] shrink-0 text-olive-600" aria-hidden="true" />
              <span>To change account details or role, sign out and use an administrator account. You cannot edit your own profile here; profile editing is pending.</span>
            </div>
          </section>

          <section className="card p-5" aria-labelledby="set-workspace-title">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">This browser</p>
                <h2 id="set-workspace-title" className="section-title mt-0.5">Demonstration data</h2>
              </div>
              <SettingsIcon size={18} className="mt-1 shrink-0 text-olive-600" aria-hidden="true" />
            </div>
            <dl className="mt-3 space-y-2 text-[11.5px]">
              <div className="flex items-center justify-between gap-3 border-b border-stone/50 pb-2"><dt className="text-muted">Departments</dt><dd className="font-semibold text-charcoal tabular">{departments.length}</dd></div>
              <div className="flex items-center justify-between gap-3 border-b border-stone/50 pb-2"><dt className="text-muted">Evidence records</dt><dd className="font-semibold text-charcoal tabular">{state.docs.length}</dd></div>
              <div className="flex items-center justify-between gap-3 border-b border-stone/50 pb-2"><dt className="text-muted">Gaps</dt><dd className="font-semibold text-charcoal tabular">{state.gaps.length}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt className="text-muted">Audit events</dt><dd className="font-semibold text-charcoal tabular">{state.audit.length}</dd></div>
            </dl>
            <p className="mt-3 text-[11px] leading-relaxed text-muted">State is saved under the browser key <code className="rounded bg-cream px-1 py-0.5 text-[10px]">evident-demo-state-v1</code>. Clearing browser storage or resetting the demo restores the seed dataset.</p>
          </section>

          <section className="rounded-[20px] border border-burgundy/20 bg-[#FBF4EE] p-5 shadow-[var(--shadow-card)]" aria-labelledby="set-reset-title">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow !text-[#8a452f]">Danger zone</p>
                <h2 id="set-reset-title" className="section-title mt-0.5">Reset demonstration data</h2>
              </div>
              <RotateCcw size={18} className="mt-1 shrink-0 text-burgundy" aria-hidden="true" />
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-muted">Restores all seeded evidence, gaps, snapshots, notifications, users, departments, framework versions and audit history. Your uploads, resolutions, drafts, settings and account changes in this browser will be lost.</p>
            <Btn variant="danger" icon={RotateCcw} className="mt-4 w-full" onClick={() => setResetOpen(true)}>Reset demo data…</Btn>
            <p className="mt-2 text-center text-[10.5px] text-muted">You will be signed out after the reset.</p>
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={confirmReset}
        title="Reset all demonstration data?"
        description="This restores the original seed dataset and removes every change made in this browser, including uploads, reviewed classifications, gap resolutions, SAR drafts, new users, framework versions, settings and audit events. This cannot be undone."
        confirmLabel="Reset demo & sign out"
        tone="danger"
      />
    </div>
  );
}
