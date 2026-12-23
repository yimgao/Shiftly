import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Loader2,
  LogIn,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '@/lib/useAuth';
import { ALREADY_REGISTERED, EMAIL_NOTICE, safeNext } from '@/lib/auth-session';

type Mode = 'signin' | 'signup';

type AuthLikeError = { code?: string; message?: string; status?: number };

/** Turns Supabase auth errors into messages a store owner can act on. */
function friendlyAuthError(error: unknown, mode: Mode): string {
  const err = (error ?? {}) as AuthLikeError;
  const code = (err.code ?? '').toLowerCase();
  const message = err.message ?? '';
  const lower = message.toLowerCase();

  if (code === 'invalid_credentials' || lower.includes('invalid login credentials')) {
    return 'Incorrect email or password. Please try again.';
  }
  if (code === 'email_not_confirmed' || lower.includes('email not confirmed')) {
    return 'Please confirm your email address before signing in. Check your inbox for the confirmation link.';
  }
  if (code === 'user_already_exists' || code === 'email_exists' || lower.includes('already registered') || lower.includes('already been registered')) {
    return ALREADY_REGISTERED;
  }
  if (code === 'weak_password' || lower.includes('password should be at least') || lower.includes('password is too short')) {
    return 'Password must be at least 6 characters.';
  }
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || err.status === 429) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (code === 'email_address_invalid' || code === 'invalid_email' || lower.includes('invalid email')) {
    return 'Enter a valid email address.';
  }
  if (code === 'signup_disabled' || lower.includes('signups not allowed')) {
    return 'New sign ups are currently disabled for this project.';
  }
  if (code === 'same_password' || lower.includes('should be different')) {
    return 'Choose a password different from your current one.';
  }
  if (lower.includes('supabase is not configured')) {
    return 'Email sign in is not configured on this deployment. Please contact your administrator.';
  }
  return message || (mode === 'signin'
    ? 'Could not sign you in. Please try again.'
    : 'Could not create your account. Please try again.');
}

export default function Login() {
  const { signIn, signUp, user, supabaseReady, recoveryMode, loading, sessionError } = useAuth();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const next = safeNext(new URLSearchParams(search).get('next'));
  const busy = useRef(false);

  const mode: Mode = pathname === '/signup' ? 'signup' : 'signin';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [notice, setNotice] = useState('');
  /** Offers a one-click way to switch to sign in after an "already registered" notice. */
  const [showSignInAction, setShowSignInAction] = useState(false);

  // A signed-in manager goes straight to the dashboard.
  useEffect(() => {
    if (!loading && user) navigate(recoveryMode ? '/reset-password' : next, { replace: true });
  }, [user, loading, recoveryMode, next, navigate]);

  const switchMode = (next: Mode) => {
    if (next === mode) return;
    setErrorMsg('');
    setNotice('');
    setShowSignInAction(false);
    navigate((next === 'signup' ? '/signup' : '/login') + search);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy.current || loading || recoveryMode) return;
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setErrorMsg('Enter your email and password.');
      setNotice('');
      return;
    }
    if (mode === 'signup') {
      if (password.length < 6) {
        setErrorMsg('Password must be at least 6 characters.');
        setNotice('');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('The passwords do not match.');
        setNotice('');
        return;
      }
    }

    busy.current = true;
    setSubmitting(true);
    setErrorMsg('');
    setNotice('');
    setShowSignInAction(false);

    try {
      if (mode === 'signin') {
        await signIn(cleanEmail, password);
        navigate(next, { replace: true });
        return;
      }

      const result = await signUp(cleanEmail, password, next);

      if (result.alreadyRegistered) {
        setPassword('');
        setConfirmPassword('');
        setNotice(ALREADY_REGISTERED);
        setShowSignInAction(true);
        return;
      }

      if (result.needsEmailConfirmation) {
        setPassword('');
        setConfirmPassword('');
        setNotice(EMAIL_NOTICE);
        return;
      }

      navigate(next, { replace: true });
    } catch (error) {
      const message = friendlyAuthError(error, mode);
      // "Already registered" is actionable, so it belongs in the notice with a sign in shortcut.
      if (mode === 'signup' && message === ALREADY_REGISTERED) {
        setPassword('');
        setConfirmPassword('');
        setNotice(ALREADY_REGISTERED);
        setShowSignInAction(true);
      } else {
        setErrorMsg(message);
      }
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-bone dark:bg-[#171512] font-sans text-coal dark:text-[#F5F0E6] antialiased">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-32 left-1/2 h-[30rem] w-[38rem] -translate-x-1/2 rounded-full bg-pastel-info dark:bg-[#232A44] blur-3xl" />
        <div className="absolute -bottom-40 right-0 h-80 w-80 rounded-full bg-ember-soft dark:bg-[#3A2A1E] blur-3xl" />
        <div
          className="absolute inset-0 opacity-[0.12]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(28,26,23,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(28,26,23,0.05) 1px, transparent 1px)',
            backgroundSize: '56px 56px',
          }}
        />
      </div>

      <div className="relative mx-auto flex min-h-screen max-w-md flex-col px-4 py-8 sm:px-6">
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-2 min-h-[44px] text-sm font-semibold text-coal-soft dark:text-[#C9C0AE] transition hover:text-indigo2-dark dark:hover:text-[#9DB4FF]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to site
        </Link>

        <div className="flex flex-1 flex-col justify-center py-10">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-pastel-info dark:bg-[#232A44] ring-1 ring-bone-line dark:ring-[#35302A]">
            <CalendarClock className="h-6 w-6 text-indigo2-dark dark:text-[#9DB4FF]" />
          </div>

          <h1 className="mt-6 text-center font-display text-3xl font-bold tracking-tight">
            {mode === 'signin' ? 'Welcome back' : 'Create your store'}
          </h1>
          <p className="mt-2 text-center text-sm text-coal-soft dark:text-[#C9C0AE]">
            {mode === 'signin'
              ? 'Sign in to manage your team, schedule and checklists.'
              : 'Start scheduling your team in under a minute.'}
          </p>

          <div className="mt-8 rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft sm:p-7">
            {!supabaseReady && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-xl border border-bone-line dark:border-[#35302A] bg-pastel-invite dark:bg-[#3A2A1E] px-4 py-3 text-sm text-ember-deep dark:text-[#FFB37E]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-ember-deep dark:text-[#FFB37E]" />
                <span>
                  Email sign in and sign up are not configured on this deployment.
                  Add <code className="font-semibold">VITE_SUPABASE_URL</code> and{' '}
                  <code className="font-semibold">VITE_SUPABASE_ANON_KEY</code>, then rebuild.
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1 rounded-full bg-bone-deep dark:bg-[#26221D] p-1" role="tablist" aria-label="Authentication mode">
              {(['signin', 'signup'] as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  disabled={submitting}
                  onClick={() => switchMode(m)}
                  className={`min-h-[44px] rounded-full py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    mode === m
                      ? 'bg-indigo2-dark text-white shadow-soft'
                      : 'text-coal-soft dark:text-[#C9C0AE] hover:text-coal dark:hover:text-[#F5F0E6]'
                  }`}
                >
                  {m === 'signin' ? 'Sign In' : 'Sign Up'}
                </button>
              ))}
            </div>

            {sessionError && <p role="alert" className="mt-4 rounded-xl bg-ember-soft dark:bg-[#3A2A1E] px-4 py-3 text-sm font-medium text-ember-deep dark:text-[#FFB37E]">{sessionError}</p>}
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="email" className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  required
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setShowSignInAction(false); }}
                  placeholder="you@business.com"
                  className="w-full rounded-xl border min-h-[44px] border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-4 py-3 text-base text-coal dark:text-[#F5F0E6] placeholder-coal-faint dark:placeholder-[#9A917F] outline-none transition focus:border-indigo2 focus:ring-2 focus:ring-indigo2/25"
                />
              </div>

              <div>
                <label htmlFor="password" className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                  Password
                </label>
                <input
                  id="password"
                  type="password"
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  required
                  minLength={mode === 'signup' ? 6 : undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border min-h-[44px] border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-4 py-3 text-base text-coal dark:text-[#F5F0E6] placeholder-coal-faint dark:placeholder-[#9A917F] outline-none transition focus:border-indigo2 focus:ring-2 focus:ring-indigo2/25"
                />
                {mode === 'signup' && (
                  <p className="mt-1.5 text-xs text-coal-soft dark:text-[#C9C0AE]">At least 6 characters.</p>
                )}
              </div>

              {mode === 'signup' && (
                <div>
                  <label htmlFor="confirm-password" className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                    Confirm password
                  </label>
                  <input
                    id="confirm-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border min-h-[44px] border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-4 py-3 text-base text-coal dark:text-[#F5F0E6] placeholder-coal-faint dark:placeholder-[#9A917F] outline-none transition focus:border-indigo2 focus:ring-2 focus:ring-indigo2/25"
                  />
                </div>
              )}

              {errorMsg && (
                <p role="alert" aria-live="polite" className="rounded-xl bg-ember-soft dark:bg-[#3A2A1E] px-4 py-3 text-sm font-medium text-ember-deep dark:text-[#FFB37E]">
                  {errorMsg}
                </p>
              )}
              {notice && (
                <div role="status" aria-live="polite" className="rounded-xl bg-pastel-info dark:bg-[#232A44] px-4 py-3 text-sm font-medium text-coal dark:text-[#F5F0E6]">
                  <p>{notice}</p>
                  {showSignInAction && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => switchMode('signin')}
                        className="inline-flex items-center gap-1.5 min-h-[44px] rounded-full bg-indigo2-dark px-4 py-1.5 text-sm font-bold text-white transition hover:bg-indigo2 disabled:opacity-60"
                      >
                        <LogIn className="h-3.5 w-3.5" /> Sign in instead
                      </button>
                      <Link
                        to={'/forgot-password' + search}
                        className="text-sm font-semibold text-indigo2-dark dark:text-[#9DB4FF] underline underline-offset-4"
                      >
                        Forgot password?
                      </Link>
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || loading || recoveryMode || !supabaseReady}
                title={!supabaseReady ? 'Supabase environment variables are missing.' : undefined}
                className="flex w-full items-center justify-center gap-2 min-h-[48px] rounded-full bg-indigo2-dark px-6 py-3.5 text-sm font-bold text-white shadow-soft transition hover:bg-indigo2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {mode === 'signin' ? 'Signing in…' : 'Creating account…'}
                  </>
                ) : mode === 'signin' ? (
                  <>
                    <LogIn className="h-4 w-4" /> Sign In
                  </>
                ) : (
                  <>
                    <UserPlus className="h-4 w-4" /> Create Account
                  </>
                )}
              </button>

              <p className="text-center text-xs text-coal-soft dark:text-[#C9C0AE]">
                {mode === 'signin' ? (
                  <>
                    New to Shiftly?{' '}
                    <button type="button" disabled={submitting} onClick={() => switchMode('signup')} className="font-semibold text-indigo2-dark dark:text-[#9DB4FF] underline-offset-4 hover:underline">
                      Create an account
                    </button>
                  </>
                ) : (
                  <>
                    Already have an account?{' '}
                    <button type="button" disabled={submitting} onClick={() => switchMode('signin')} className="font-semibold text-indigo2-dark dark:text-[#9DB4FF] underline-offset-4 hover:underline">
                      Sign in
                    </button>
                  </>
                )}
              </p>
            </form>
            <div className="mt-4 flex flex-wrap justify-center gap-4 text-sm font-semibold text-indigo2-dark dark:text-[#9DB4FF]">
              <Link className="inline-flex min-h-[44px] items-center" to={'/forgot-password' + search}>Forgot password?</Link>
              <Link className="inline-flex min-h-[44px] items-center" to={'/resend-confirmation' + search}>Resend confirmation</Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
