import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CalendarClock, Loader2, LogIn, Sparkles, UserPlus } from 'lucide-react';
import { useAuth } from '@/lib/useAuth';

type Mode = 'signin' | 'signup';

export default function Login() {
  const { signIn, signUp, enterDemoMode, user, demoMode, supabaseReady } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<'idle' | 'submitting' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [notice, setNotice] = useState('');

  // Already signed in (or in Demo Mode) — go straight to the dashboard.
  useEffect(() => {
    if (user || demoMode) navigate('/app/schedule', { replace: true });
  }, [user, demoMode, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setStatus('error');
      setErrorMsg('Enter your email and password.');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setStatus('error');
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }

    setStatus('submitting');
    setErrorMsg('');
    setNotice('');

    try {
      if (mode === 'signin') {
        await signIn(email, password);
        navigate('/app/schedule', { replace: true });
      } else {
        await signUp(email, password);
        setNotice('Account created! If email confirmation is enabled, check your inbox, then sign in.');
        setMode('signin');
      }
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    }
  };

  const handleDemo = () => {
    enterDemoMode();
    navigate('/app/schedule', { replace: true });
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-ink-950 font-sans text-white antialiased">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-32 left-1/2 h-[30rem] w-[38rem] -translate-x-1/2 rounded-full bg-grape-600/30 blur-3xl" />
        <div className="absolute -bottom-40 right-0 h-80 w-80 rounded-full bg-coral-500/20 blur-3xl" />
        <div
          className="absolute inset-0 opacity-[0.12]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(255,255,255,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.07) 1px, transparent 1px)',
            backgroundSize: '56px 56px',
          }}
        />
      </div>

      <div className="relative mx-auto flex min-h-screen max-w-md flex-col px-4 py-8 sm:px-6">
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-2 text-sm font-semibold text-ink-300 transition hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to site
        </Link>

        <div className="flex flex-1 flex-col justify-center py-10">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-grape-600/20 ring-1 ring-grape-500/30">
            <CalendarClock className="h-6 w-6 text-grape-400" />
          </div>

          <h1 className="mt-6 text-center font-display text-3xl font-bold tracking-tight">
            {mode === 'signin' ? 'Welcome back' : 'Create your store'}
          </h1>
          <p className="mt-2 text-center text-sm text-ink-300">
            {mode === 'signin'
              ? 'Sign in to manage your team, schedule and checklists.'
              : 'Start scheduling your team in under a minute.'}
          </p>

          <div className="mt-8 rounded-3xl border border-white/10 bg-white/[0.06] p-6 shadow-2xl backdrop-blur-xl sm:p-7">
            <div className="grid grid-cols-2 gap-1 rounded-full bg-ink-900/60 p-1">
              {(['signin', 'signup'] as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMode(m);
                    setStatus('idle');
                    setErrorMsg('');
                    setNotice('');
                  }}
                  className={`rounded-full py-2 text-sm font-bold transition ${
                    mode === m
                      ? 'bg-grape-600 text-white shadow-lg shadow-grape-600/25'
                      : 'text-ink-300 hover:text-white'
                  }`}
                >
                  {m === 'signin' ? 'Sign in' : 'Sign up'}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="email" className="mb-1.5 block text-sm font-semibold text-ink-200">
                  Work email
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@business.com"
                  className="w-full rounded-xl border border-white/10 bg-ink-900/60 px-4 py-3 text-sm text-white placeholder-ink-400 outline-none transition focus:border-grape-500 focus:ring-2 focus:ring-grape-500/25"
                />
              </div>

              <div>
                <label htmlFor="password" className="mb-1.5 block text-sm font-semibold text-ink-200">
                  Password
                </label>
                <input
                  id="password"
                  type="password"
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-white/10 bg-ink-900/60 px-4 py-3 text-sm text-white placeholder-ink-400 outline-none transition focus:border-grape-500 focus:ring-2 focus:ring-grape-500/25"
                />
                {mode === 'signup' && (
                  <p className="mt-1.5 text-xs text-ink-400">At least 6 characters.</p>
                )}
              </div>

              {status === 'error' && (
                <p className="rounded-xl bg-coral-500/15 px-4 py-3 text-sm font-medium text-coral-300">
                  {errorMsg}
                </p>
              )}
              {notice && (
                <p className="rounded-xl bg-grape-500/15 px-4 py-3 text-sm font-medium text-grape-300">
                  {notice}
                </p>
              )}

              <button
                type="submit"
                disabled={status === 'submitting' || !supabaseReady}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-grape-600 px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-grape-600/25 transition hover:bg-grape-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {status === 'submitting' ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Working…
                  </>
                ) : mode === 'signin' ? (
                  <>
                    <LogIn className="h-4 w-4" /> Sign in
                  </>
                ) : (
                  <>
                    <UserPlus className="h-4 w-4" /> Create account
                  </>
                )}
              </button>

              {!supabaseReady && (
                <p className="rounded-xl bg-amber2-500/15 px-4 py-3 text-sm font-medium text-amber2-300">
                  Email sign-in is not configured on this deployment. Use Demo Mode to explore
                  Shiftly.
                </p>
              )}
            </form>

            <div className="my-6 flex items-center gap-3">
              <span className="h-px flex-1 bg-white/10" />
              <span className="text-xs font-semibold uppercase tracking-wider text-ink-400">or</span>
              <span className="h-px flex-1 bg-white/10" />
            </div>

            <button
              type="button"
              onClick={handleDemo}
              className="flex w-full items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-6 py-3.5 text-sm font-bold text-white transition hover:border-grape-400 hover:bg-white/10"
            >
              <Sparkles className="h-4 w-4 text-grape-400" />
              Continue in Demo Mode
            </button>
            <p className="mt-3 text-center text-xs text-ink-400">
              Demo data stays on this device — no account needed.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
