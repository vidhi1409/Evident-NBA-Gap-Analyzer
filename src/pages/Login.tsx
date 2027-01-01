import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Check,
  ClipboardCheck,
  Eye,
  EyeOff,
  FileCheck2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  Target,
  TriangleAlert,
  Users,
} from 'lucide-react';
import loginPoster from '../assets/login-background.jpg';
import loginVideo from '../assets/login-background.mp4';
import { BrandLockup, BrandMark } from '../components/Brand';
import { Btn } from '../components/ui';
import { ApiError, api, errorMessage } from '../lib/api';
import { useStore } from '../lib/store';
import { useI18n } from '../lib/i18n';
import { cn } from '../lib/utils';

const CAPABILITIES = [
  { icon: FileCheck2, title: 'Evidence library', text: 'Collect, extract, classify and verify institutional records in one reviewable place.' },
  { icon: Target, title: 'Gap detection', text: 'See missing, stale and inconsistent evidence against the active NBA framework.' },
  { icon: BarChart3, title: 'Readiness reports', text: 'Track provisional readiness, attainment and audit packs for your assessment cycle.' },
] as const;

const AUTHORIZED_ROLES = [
  { icon: ClipboardCheck, label: 'Accreditation Coordinator' },
  { icon: Users, label: 'Department Head' },
  { icon: ShieldCheck, label: 'Administrator' },
] as const;

function LoginBackground() {
  const [canPlay, setCanPlay] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 64rem) and (prefers-reduced-motion: no-preference)');
    const update = () => setCanPlay(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  const mediaClass = 'absolute inset-0 h-full w-full object-cover';

  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      {canPlay ? (
        <video className={mediaClass} src={loginVideo} poster={loginPoster} autoPlay muted loop playsInline />
      ) : (
        <img className={mediaClass} src={loginPoster} alt="" loading="lazy" />
      )}
      <div className="absolute inset-0 bg-linear-to-r from-olive-950/55 via-olive-950/30 to-olive-950/15" />
    </div>
  );
}

export default function Login() {
  const { currentUser, authenticate, toast } = useStore();
  const { t } = useI18n();
  const authorizedRoles = AUTHORIZED_ROLES.map((role) => ({
    icon: role.icon,
    label: role.label === 'Accreditation Coordinator'
      ? t('Accreditation Coordinator')
      : role.label === 'Department Head'
        ? t('Department Head')
        : t('Administrator'),
  }));
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const destination = from?.startsWith('/') && !from.startsWith('//') ? from : '/';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [setupKeyRequired, setSetupKeyRequired] = useState(false);
  const [setupKey, setSetupKey] = useState('');
  const [setup, setSetup] = useState({ institutionName: '', name: '', email: '', password: '', cycleLabel: '2026-27', departmentName: '', departmentShortName: '', programName: '' });
  const [panel, setPanel] = useState<'none' | 'forgot' | 'reset'>('none');
  const [recover, setRecover] = useState({ email: '', code: '', newPassword: '' });
  const [notice, setNotice] = useState('');
  const [recoverError, setRecoverError] = useState('');
  const [recoverBusy, setRecoverBusy] = useState(false);

  function openPanel(next: 'forgot' | 'reset') {
    setNotice('');
    setRecoverError('');
    setRecover({ email: email.trim(), code: '', newPassword: '' });
    setPanel(next);
  }

  async function requestReset() {
    setNotice('');
    setRecoverError('');
    const target = (recover.email || email).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
      setRecoverError('Enter your institutional email address first.');
      return;
    }
    setRecoverBusy(true);
    try {
      await api('/api/auth/forgot-password', { auth: false, body: { email: target } });
      setNotice('If the address belongs to an active account, recovery instructions have been sent.');
    } catch (err) {
      setRecoverError(err instanceof ApiError && err.status > 0
        ? 'Recovery could not be started. Try again shortly.'
        : 'Cannot reach the server. Check your connection and try again.');
    } finally {
      setRecoverBusy(false);
    }
  }

  async function submitReset(e: FormEvent) {
    e.preventDefault();
    setNotice('');
    setRecoverError('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recover.email.trim())) {
      setRecoverError('Enter your institutional email address.');
      return;
    }
    if (!recover.code.trim()) {
      setRecoverError('Enter the one-time recovery code.');
      return;
    }
    if (recover.newPassword.length < 8) {
      setRecoverError('Use a new password with at least 8 characters.');
      return;
    }
    setRecoverBusy(true);
    try {
      await api('/api/auth/reset-password', {
        auth: false,
        body: { email: recover.email.trim(), token: recover.code.trim(), newPassword: recover.newPassword },
      });
      setPanel('none');
      setEmail(recover.email.trim());
      setPassword('');
      setRecover({ email: '', code: '', newPassword: '' });
      setNotice('Password reset. Sign in with your new password.');
    } catch (err) {
      setRecoverError(errorMessage(err));
    } finally {
      setRecoverBusy(false);
    }
  }

  useEffect(() => {
    if (currentUser) navigate(destination, { replace: true });
  }, [currentUser, destination, navigate]);

  useEffect(() => {
    const controller = new AbortController();
    api<{ needsBootstrap: boolean; setupKeyRequired: boolean }>('/api/auth/bootstrap', { auth: false, signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setNeedsBootstrap(data.needsBootstrap);
          setSetupKeyRequired(data.setupKeyRequired);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  async function submitSetup(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (setup.password.length < 8) {
      setError('Use a password with at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      await api('/api/auth/bootstrap', { auth: false, body: { ...setup, setupKey } });
      setSetupKey('');
      const result = await authenticate(setup.email, setup.password);
      if (!result.ok) {
        setError(result.error ?? 'Administrator created. Sign in with your new account.');
        setEmail(setup.email);
        setNeedsBootstrap(false);
        return;
      }
      toast('Institution workspace created.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!email.trim()) {
      setError('Enter your institutional email address.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address, for example name@institution.ac.in.');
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
  }

  if (needsBootstrap) {
    return (
      <div className="min-h-screen bg-ivory px-5 py-10 sm:px-10">
        <div className="mx-auto w-full max-w-[620px]">
          <div className="flex items-center gap-2.5">
            <BrandMark size={38} />
            <div>
              <p className="font-display text-[20px] font-extrabold leading-none tracking-[-0.04em] text-olive-900">Evident</p>
              <p className="mt-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-muted">NBA Accreditation Intelligence</p>
            </div>
          </div>
          <div className="card mt-6 p-6 sm:p-8">
            <p className="eyebrow text-olive-700">First-time setup</p>
            <h1 className="mt-2 font-display text-[27px] font-extrabold tracking-[-0.03em] text-charcoal">Set up your institution workspace</h1>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted">Create the first administrator account. Use real institutional details. You can add departments, programmes, staff and accreditation cycles after you sign in.</p>
            <form onSubmit={submitSetup} className="mt-6 space-y-4" noValidate>
              <div className="grid gap-4 sm:grid-cols-2">
                <div><label className="field-label" htmlFor="setup-inst">Institution name</label><input id="setup-inst" className="input" required value={setup.institutionName} onChange={(e) => setSetup({ ...setup, institutionName: e.target.value })} placeholder="Name of your polytechnic" /></div>
                <div><label className="field-label" htmlFor="setup-cycle">Assessment cycle</label><input id="setup-cycle" className="input" required value={setup.cycleLabel} onChange={(e) => setSetup({ ...setup, cycleLabel: e.target.value })} placeholder="2026-27" /></div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div><label className="field-label" htmlFor="setup-name">Administrator name</label><input id="setup-name" className="input" required value={setup.name} onChange={(e) => setSetup({ ...setup, name: e.target.value })} placeholder="Full name" /></div>
                <div><label className="field-label" htmlFor="setup-email">Administrator email</label><input id="setup-email" type="email" className="input" required value={setup.email} onChange={(e) => setSetup({ ...setup, email: e.target.value })} placeholder="name@institution.ac.in" /></div>
              </div>
              <div><label className="field-label" htmlFor="setup-pw">Administrator password</label><input id="setup-pw" type="password" className="input" required minLength={8} value={setup.password} onChange={(e) => setSetup({ ...setup, password: e.target.value })} placeholder="At least 8 characters" /></div>
              {setupKeyRequired && <div><label className="field-label" htmlFor="setup-key">Hosting setup key</label><input id="setup-key" type="password" autoComplete="off" className="input" required value={setupKey} onChange={(e) => setSetupKey(e.target.value)} /></div>}
              <div className="rounded-[14px] border border-stone/70 bg-cream/40 p-4">
                <p className="font-display text-[12px] font-bold text-charcoal">First department and programme (optional)</p>
                <p className="mt-1 text-[11px] text-muted">You can add more departments and programmes later. The official NBA 2019 Diploma Engineering framework is selected by default.</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <input aria-label="Department name" className="input" value={setup.departmentName} onChange={(e) => setSetup({ ...setup, departmentName: e.target.value })} placeholder="Department name (for example Computer Engineering)" />
                  <input aria-label="Department short code" className="input" value={setup.departmentShortName} onChange={(e) => setSetup({ ...setup, departmentShortName: e.target.value })} placeholder="Short code (for example CSE)" />
                  <input aria-label="Programme name" className="input sm:col-span-2" value={setup.programName} onChange={(e) => setSetup({ ...setup, programName: e.target.value })} placeholder="Programme name (optional)" />
                </div>
              </div>
              {error && <div role="alert" className="rounded-[12px] border border-burgundy/25 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] text-wine">{error}</div>}
              <Btn type="submit" size="lg" className="w-full" disabled={busy}>{busy ? 'Creating workspace…' : <>Create workspace<ArrowRight size={16} /></>}</Btn>
            </form>
          </div>
          <p className="mt-4 text-center text-[10.5px] text-muted">Evident — Accreditation Readiness Platform</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-ivory lg:grid lg:grid-cols-[1.06fr_0.94fr]">
      {/* Brand stage (desktop) */}
      <section className="olive-mesh paper-grain relative isolate hidden min-h-screen overflow-hidden p-10 text-ivory lg:flex lg:flex-col xl:p-14" aria-label="About Evident">
        <LoginBackground />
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

          {/* Capability illustration (no institutional data) */}
          <div className="mt-10 grid max-w-[500px] gap-3" aria-hidden="true">
            {CAPABILITIES.map((item, i) => (
              <div
                key={item.title}
                className={cn(
                  'flex items-start gap-3.5 rounded-[18px] border border-ivory/12 bg-white/[0.055] p-4 shadow-[0_26px_50px_-34px_rgba(0,0,0,0.65)] backdrop-blur-sm',
                  i === 0 && 'mr-10 rotate-[-1.4deg]',
                  i === 1 && 'ml-6 rotate-[1.6deg]',
                  i === 2 && 'mr-4 rotate-[-0.8deg]',
                )}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-ivory/12 bg-olive-950/45 text-gold-light">
                  <item.icon size={18} strokeWidth={1.9} />
                </span>
                <span>
                  <span className="block font-display text-[13px] font-bold text-ivory">{item.title}</span>
                  <span className="mt-1 block text-[11.5px] leading-relaxed text-ivory/55">{item.text}</span>
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-ivory/10 pt-5 text-[10.5px] text-ivory/40">
          <span>Evident — Accreditation Readiness Platform</span>
          <span className="inline-flex items-center gap-1.5"><ShieldCheck size={12} /> Internal readiness workspace · Not an official NBA tool</span>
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
        </div>

        <div className="relative z-10 mx-auto flex w-full max-w-[430px] flex-1 flex-col justify-center py-10 lg:py-6">
          <p className="eyebrow text-olive-700">Welcome back</p>
          <h2 className="mt-2 font-display text-[30px] font-extrabold leading-[1.12] tracking-[-0.035em] text-charcoal sm:text-[34px]">
            Sign in to your readiness workspace.
          </h2>
          <p className="mt-2.5 text-[13.5px] leading-relaxed text-muted">
            Enter your institutional email address and password.
          </p>

          <section className="mt-5 rounded-[14px] border border-stone/70 bg-cream/40 p-3.5" aria-labelledby="authorized-roles-title">
            <p id="authorized-roles-title" className="font-display text-[10px] font-bold uppercase tracking-[0.16em] text-olive-800">{t('Authorized User Roles')}</p>
            <ul className="mt-2.5 grid grid-cols-3 gap-2">
              {authorizedRoles.map((role) => (
                <li key={role.label} className="flex flex-col items-center gap-1.5 rounded-[10px] border border-stone/60 bg-ivory/80 px-1.5 py-2.5 text-center">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-olive-50 text-olive-700" aria-hidden="true">
                    <role.icon size={14} strokeWidth={1.9} />
                  </span>
                  <span className="text-[10px] font-semibold leading-tight text-charcoal">{role.label}</span>
                </li>
              ))}
            </ul>
          </section>

          <form onSubmit={submit} noValidate className="mt-5 space-y-4" aria-describedby={error ? 'login-error' : undefined}>
            <div>
              <label className="field-label" htmlFor="login-email">Institutional email</label>
              <div className="relative">
                <Mail size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(''); }}
                  className={cn('input h-12 pl-10', error && 'border-burgundy/60 focus:border-burgundy focus:ring-burgundy/10')}
                  placeholder="Enter your institutional email"
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'login-error' : undefined}
                />
              </div>
            </div>
            <div>
              <label className="field-label" htmlFor="login-password">Password</label>
              <div className="relative">
                <Lock size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
                <input
                  id="login-password"
                  type={showPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError(''); }}
                  className={cn('input h-12 pl-10 pr-11', error && 'border-burgundy/60 focus:border-burgundy focus:ring-burgundy/10')}
                  placeholder="Enter your password"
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

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-semibold">
              {panel === 'none' ? (
                <>
                  <button type="button" onClick={() => openPanel('forgot')} className="text-olive-700 hover:text-olive-900 hover:underline">Forgot password?</button>
                  <button type="button" onClick={() => openPanel('reset')} className="text-olive-700 hover:text-olive-900 hover:underline">Use a recovery code</button>
                </>
              ) : (
                <button type="button" onClick={() => setPanel('none')} className="text-olive-700 hover:text-olive-900 hover:underline">Back to sign in</button>
              )}
            </div>

            {panel === 'forgot' && (
              <div className="space-y-2.5 rounded-[14px] border border-stone/70 bg-cream/40 p-3.5">
                <p className="font-display text-[12px] font-bold text-charcoal">Password recovery</p>
                <p className="text-[11.5px] leading-relaxed text-muted">Enter your institutional email above. If email delivery is configured, the server sends a one-time code. If email is not configured, ask an administrator for a recovery code.</p>
                <Btn type="button" variant="secondary" size="sm" onClick={requestReset} disabled={recoverBusy}>{recoverBusy ? 'Sending…' : 'Send recovery instructions'}</Btn>
              </div>
            )}

            {panel === 'reset' && (
              <div className="space-y-3 rounded-[14px] border border-stone/70 bg-cream/40 p-3.5">
                <p className="font-display text-[12px] font-bold text-charcoal">Reset with a recovery code</p>
                <div>
                  <label className="field-label" htmlFor="recover-email">Institutional email</label>
                  <input id="recover-email" type="email" autoComplete="username" className="input h-10" value={recover.email} onChange={(e) => setRecover({ ...recover, email: e.target.value })} />
                </div>
                <div>
                  <label className="field-label" htmlFor="recover-code">Recovery code</label>
                  <input id="recover-code" autoComplete="one-time-code" className="input h-10 font-mono text-[12px]" value={recover.code} onChange={(e) => setRecover({ ...recover, code: e.target.value })} />
                </div>
                <div>
                  <label className="field-label" htmlFor="recover-pw">New password</label>
                  <input id="recover-pw" type="password" autoComplete="new-password" className="input h-10" value={recover.newPassword} onChange={(e) => setRecover({ ...recover, newPassword: e.target.value })} placeholder="At least 8 characters" />
                </div>
                <Btn type="button" variant="primary" size="sm" onClick={submitReset} disabled={recoverBusy}>{recoverBusy ? 'Saving…' : 'Reset password'}</Btn>
              </div>
            )}

            {recoverError && (
              <div role="alert" className="flex items-start gap-2 rounded-[12px] border border-burgundy/20 bg-burgundy/[0.06] px-3 py-2.5 text-[12px] font-medium leading-snug text-wine">
                <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{recoverError}</span>
              </div>
            )}
            {notice && (
              <div role="status" className="flex items-start gap-2 rounded-[12px] border border-olive-200 bg-olive-50/70 px-3 py-2.5 text-[12px] font-medium leading-snug text-olive-900">
                <Check size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{notice}</span>
              </div>
            )}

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
                  Signing in…
                </>
              ) : (
                <>
                  Sign in
                  <ArrowRight size={16} />
                </>
              )}
            </Btn>
          </form>

          <p className="mt-5 flex items-start gap-2 text-[11px] leading-relaxed text-muted">
            <ShieldCheck size={14} className="mt-[2px] shrink-0 text-olive-600" aria-hidden="true" />
            <span>
              Evident is an internal accreditation readiness assistant. Estimated scores are provisional and do not replace official NBA evaluation.
            </span>
          </p>
        </div>

        <div className="relative z-10 mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-stone/60 pt-4 text-[10.5px] text-muted lg:pt-5">
          <span>Evident — Accreditation Readiness Platform</span>
          <span>Authorized institutional access only</span>
        </div>
      </section>
    </div>
  );
}
