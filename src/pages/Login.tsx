import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
} from 'lucide-react';
import { BrandLockup, BrandMark } from '../components/Brand';
import { ReadinessRing } from '../components/Charts';
import { Avatar, Btn } from '../components/ui';
import { useStore } from '../lib/store';
import { useI18n } from '../lib/i18n';
import { cn } from '../lib/utils';

const DEMO_ACCOUNTS = [
  { id: 'u-coord', name: 'Ananya Rao', email: 'ananya.rao@demo-polytechnic.edu.in', password: 'evident2026', role: 'coordinator', initials: 'AR', accent: '#BA9655' },
  { id: 'u-hod', name: 'Rohan Mehta', email: 'rohan.mehta@demo-polytechnic.edu.in', password: 'evident2026', role: 'hod', initials: 'RM', accent: '#556B2F' },
  { id: 'u-admin', name: 'Meera Iyer', email: 'meera.iyer@demo-polytechnic.edu.in', password: 'evident2026', role: 'admin', initials: 'MI', accent: '#414F2B' },
] as const;

export default function Login() {
  const { currentUser, authenticate, toast } = useStore();
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const [selectedId, setSelectedId] = useState('u-coord');
  const [email, setEmail] = useState('ananya.rao@demo-polytechnic.edu.in');
  const [password, setPassword] = useState('evident2026');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (currentUser) navigate('/', { replace: true });
  }, [currentUser, navigate]);

  const demoUsers = DEMO_ACCOUNTS;

  function selectDemo(userId: string) {
    const u = DEMO_ACCOUNTS.find((x) => x.id === userId);
    if (!u) return;
    setSelectedId(userId);
    setEmail(u.email);
    setPassword('evident2026');
    setError('');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!email.trim()) {
      setError('Enter your institutional email address.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address, for example name@demo-polytechnic.edu.in.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }
    setBusy(true);
    const result = await authenticate(email, password);
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? 'Sign-in failed. Check your details and try again.');
      return;
    }
    toast('Signed in to the workspace.');
    const from = (location.state as { from?: string } | null)?.from ?? '/';
    navigate(from, { replace: true });
  }

  return (
    <div className="min-h-screen bg-ivory lg:grid lg:grid-cols-[1.06fr_0.94fr]">
      {/* Brand stage (desktop) */}
      <section className="olive-mesh paper-grain relative hidden min-h-screen overflow-hidden p-10 text-ivory lg:flex lg:flex-col xl:p-14" aria-label="About Evident">
        <div className="relative z-10 flex items-center justify-between">
          <BrandLockup theme="dark" size={42} />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-ivory/15 bg-white/[0.06] px-3 py-1.5 font-display text-[10px] font-bold uppercase tracking-[0.15em] text-ivory/65">
            <Sparkles size={11} className="text-gold-light" /> Accreditation intelligence
          </span>
        </div>

        <div className="relative z-10 my-auto max-w-[590px] py-12">
          <p className="font-display text-[11px] font-bold uppercase tracking-[0.22em] text-gold-light/80">From evidence to accreditation readiness</p>
          <h1 className="mt-5 font-serif-display text-[52px] leading-[1.04] tracking-[-0.02em] text-ivory xl:text-[66px]">
            Every criterion.
            <br />
            Every department.
            <br />
            <span className="text-sage">One clear view.</span>
          </h1>
          <p className="mt-6 max-w-[470px] text-[14.5px] leading-relaxed text-ivory/65">
            Evident turns scattered academic records into a continuous, reviewable accreditation readiness workspace — so your team can see the gaps early and act on them calmly.
          </p>

          {/* Analytical illustration */}
          <div className="relative mt-10 h-[238px] max-w-[510px]" aria-hidden="true">
            <div className="absolute left-0 top-3 w-[330px] rotate-[-2.2deg] rounded-[22px] border border-ivory/12 bg-white/[0.055] p-5 shadow-[0_30px_60px_-30px_rgba(0,0,0,0.6)] backdrop-blur-sm">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-display text-[9.5px] font-bold uppercase tracking-[0.18em] text-ivory/40">Institution readiness</p>
                  <p className="mt-1 font-display text-[15px] font-extrabold tracking-[-0.02em] text-ivory">Demo Polytechnic</p>
                </div>
                <span className="rounded-full bg-sage/15 px-2.5 py-1 text-[10px] font-bold text-sage">Month 3 · Final review</span>
              </div>
              <div className="mt-5 flex items-end justify-between gap-4">
                <div>
                  <p className="font-display text-[46px] font-extrabold leading-none tracking-[-0.05em] text-ivory tabular">68<span className="ml-0.5 text-[24px] text-gold-light">%</span></p>
                  <p className="mt-1.5 text-[11px] text-ivory/45">Evidence readiness · up from 54% at baseline</p>
                </div>
                <div className="flex h-[54px] items-end gap-1.5 pb-1">
                  {[34, 44, 39, 56, 52, 68, 74, 88].map((h, i) => (
                    <span key={i} className={cn('w-[7px] rounded-full', i > 5 ? 'bg-gold' : 'bg-sage/70')} style={{ height: `${h}%` }} />
                  ))}
                </div>
              </div>
              <div className="mt-5 grid grid-cols-3 gap-2.5">
                {[
                  ['Illustrative marks', '640/1000'],
                  ['Verified evidence', '42'],
                  ['Open gaps', '18'],
                ].map(([l, v]) => (
                  <div key={l} className="rounded-[12px] border border-ivory/10 bg-ivory/[0.045] px-3 py-2.5">
                    <p className="text-[9.5px] text-ivory/40">{l}</p>
                    <p className="mt-0.5 font-display text-[15px] font-extrabold text-ivory tabular">{v}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="absolute right-0 top-[86px] w-[186px] rotate-[3.5deg] rounded-[20px] border border-ivory/14 bg-olive-900/85 p-4 shadow-[0_26px_50px_-24px_rgba(0,0,0,0.65)]">
              <div className="flex items-center justify-between">
                <span className="font-display text-[9px] font-bold uppercase tracking-[0.16em] text-ivory/40">Criterion 3</span>
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gold text-olive-950"><Check size={13} strokeWidth={3} /></span>
              </div>
              <p className="mt-2 font-display text-[12px] font-bold leading-snug text-ivory">CO–PO attainment reviewed</p>
              <div className="mt-3 space-y-1.5">
                <div className="flex justify-between text-[10px] text-ivory/55"><span>Reported CO2</span><span className="font-semibold text-gold-light tabular">82%</span></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full w-[82%] rounded-full bg-gold" /></div>
                <div className="flex justify-between text-[10px] text-ivory/55"><span>Recalculated</span><span className="font-semibold text-ivory tabular">68%</span></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full w-[68%] rounded-full bg-sage" /></div>
              </div>
            </div>

            <div className="absolute bottom-1 left-[262px] flex rotate-[-1deg] items-center gap-2 rounded-full border border-gold/30 bg-olive-950/80 px-3.5 py-2 shadow-lg backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-gold" />
              <span className="font-display text-[10.5px] font-bold text-ivory/80">18 gaps prioritized · next best action ready</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-ivory/10 pt-5 text-[10.5px] text-ivory/35">
          <span>XMEGA Internship Program · Team B</span>
          <span className="inline-flex items-center gap-1.5"><ShieldCheck size={12} /> Synthetic demonstration · Internal readiness only</span>
        </div>
      </section>

      {/* Form side */}
      <section className="relative flex min-h-screen flex-col overflow-hidden bg-ivory px-5 py-7 sm:px-10 lg:px-12 xl:px-20">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-olive-100/60 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-gold-light/30 blur-3xl" aria-hidden="true" />

        <div className="relative z-10 flex items-center justify-between lg:hidden">
          <div className="flex items-center gap-2.5">
            <BrandMark size={36} />
            <div>
              <p className="font-display text-[19px] font-extrabold leading-none tracking-[-0.04em] text-olive-900">Evident</p>
              <p className="mt-1 text-[8.5px] font-semibold uppercase tracking-[0.16em] text-muted">NBA Accreditation Intelligence</p>
            </div>
          </div>
          <span className="chip chip-olive">Demo</span>
        </div>

        <div className="relative z-10 mx-auto flex w-full max-w-[430px] flex-1 flex-col justify-center py-10 lg:py-6">
          <p className="eyebrow text-olive-700">Welcome back</p>
          <h2 className="mt-2 font-display text-[30px] font-extrabold leading-[1.12] tracking-[-0.035em] text-charcoal sm:text-[34px]">
            Sign in to your readiness workspace.
          </h2>
          <p className="mt-2.5 text-[13.5px] leading-relaxed text-muted">
            Use a demonstration account below. No real institutional credentials are needed. <span className="text-charcoal">{t('Sign in')} · {t('Language')}: हिन्दी / मराठी</span>
          </p>

          {/* Demo accounts */}
          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between">
              <p className="field-label mb-0">Demonstration accounts</p>
              <span className="text-[10.5px] font-medium text-muted">Synthetic access</span>
            </div>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Choose a demonstration account">
              {demoUsers.map((u) => {
                const active = selectedId === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectDemo(u.id)}
                    className={cn(
                      'group relative rounded-[15px] border px-2.5 pb-2.5 pt-3 text-left transition-all duration-200',
                      active
                        ? 'border-olive-500 bg-olive-50/80 shadow-[0_10px_24px_-18px_rgba(65,79,43,0.7)]'
                        : 'border-stone bg-cream/40 hover:border-olive-300 hover:bg-olive-50/40',
                    )}
                  >
                    <span className="flex items-start justify-between">
                      <Avatar initials={u.initials} accent={u.accent} size={30} />
                      <span className={cn('flex h-4 w-4 items-center justify-center rounded-full border transition-colors', active ? 'border-olive-600 bg-olive-600 text-ivory' : 'border-stone bg-ivory text-transparent')}>
                        <Check size={10} strokeWidth={3} />
                      </span>
                    </span>
                    <span className="mt-2 block font-display text-[11.5px] font-extrabold leading-tight text-charcoal">{u.name.split(' ')[0]}</span>
                    <span className="mt-0.5 block text-[10px] leading-tight text-muted">
                      {u.role === 'coordinator' ? 'Coordinator' : u.role === 'hod' ? 'Dept. Head' : 'Administrator'}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] leading-snug text-muted">
              {selectedId === 'u-coord' && 'Ananya Rao reviews evidence, resolves gaps, validates attainment and simulates scores.'}
              {selectedId === 'u-hod' && 'Rohan Mehta manages Computer Engineering evidence, uploads corrections and tracks departmental gaps.'}
              {selectedId === 'u-admin' && 'Meera Iyer manages accounts, departments, framework settings and the audit trail.'}
            </p>
          </div>

          <div className="my-5 flex items-center gap-3">
            <span className="h-px flex-1 bg-stone/70" />
            <span className="font-display text-[10px] font-bold uppercase tracking-[0.14em] text-muted/70">or continue with email</span>
            <span className="h-px flex-1 bg-stone/70" />
          </div>

          <form onSubmit={submit} noValidate className="space-y-4" aria-describedby={error ? 'login-error' : undefined}>
            <div>
              <label className="field-label" htmlFor="login-email">Institutional email</label>
              <div className="relative">
                <Mail size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setSelectedId(''); setError(''); }}
                  className={cn('input h-12 pl-10', error && 'border-burgundy/60 focus:border-burgundy focus:ring-burgundy/10')}
                  placeholder="name@demo-polytechnic.edu.in"
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'login-error' : undefined}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <label className="field-label" htmlFor="login-password">Password</label>
                <span className="text-[11px] font-medium text-muted">Demo password: <span className="font-mono text-[10.5px] text-charcoal">evident2026</span></span>
              </div>
              <div className="relative">
                <Lock size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
                <input
                  id="login-password"
                  type={showPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError(''); }}
                  className={cn('input h-12 pl-10 pr-11', error && 'border-burgundy/60 focus:border-burgundy focus:ring-burgundy/10')}
                  placeholder="Enter password"
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'login-error' : undefined}
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted transition-colors hover:bg-olive-50 hover:text-olive-900"
                >
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {error && (
              <div id="login-error" role="alert" className="flex items-start gap-2 rounded-[12px] border border-burgundy/20 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] font-medium leading-snug text-wine">
                <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <Btn type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
              {busy ? (
                <>
                  <span className="h-4 w-4 animate-spin-slow rounded-full border-2 border-ivory/40 border-t-ivory" aria-hidden="true" />
                  Preparing workspace…
                </>
              ) : (
                <>
                  Sign in as {demoUsers.find((u) => u.email === email.trim().toLowerCase())?.name.split(' ')[0] ?? 'demo user'}
                  <ArrowRight size={16} />
                </>
              )}
            </Btn>
          </form>

          <p className="mt-4 flex items-start gap-2 text-[11px] leading-relaxed text-muted">
            <ShieldCheck size={14} className="mt-[2px] shrink-0 text-olive-600" aria-hidden="true" />
            <span>
              All names, records and scores are synthetic demonstration data. Evident is an internal readiness assistant and does not replace official NBA evaluation.
            </span>
          </p>
        </div>

        <div className="relative z-10 mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-stone/60 pt-4 text-[10.5px] text-muted lg:pt-5">
          <span>XMEGA Internship Program · Team B</span>
          <span>Need access? <button type="button" onClick={() => selectDemo('u-coord')} className="link">Use the coordinator demo</button></span>
        </div>
      </section>
    </div>
  );
}
