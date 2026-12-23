import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/useAuth';
import { EMAIL_NOTICE, emailActionError, safeNext } from '@/lib/auth-session';

export default function AuthRecovery() {
  const auth = useAuth();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const reset = pathname === '/reset-password';
  const resend = pathname === '/resend-confirmation';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [complete, setComplete] = useState(false);
  const busy = useRef(false);
  const recoveryValid = auth.recoveryMode && Boolean(auth.user);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy.current || auth.loading || !auth.supabaseReady || complete) return;
    setError(''); setMessage('');
    if (reset && (!recoveryValid || password.length < 6 || password !== confirm)) {
      setError(!recoveryValid ? 'Open a new password reset link first.' : password.length < 6 ? 'Password must be at least 6 characters.' : 'The passwords do not match.');
      return;
    }
    busy.current = true; setPending(true);
    try {
      if (reset) {
        await auth.updatePassword(password);
        setPassword(''); setConfirm(''); setComplete(true);
        setMessage('Your password has been updated. You can now continue to your dashboard.');
      } else {
        if (resend) await auth.resendConfirmation(email, safeNext(new URLSearchParams(search).get('next')));
        else await auth.requestPasswordReset(email);
        setMessage(EMAIL_NOTICE);
      }
    } catch (err) {
      if (!reset) setError(emailActionError(err));
      else {
        const code = (err as { code?: string })?.code;
        setError(code === 'same_password' ? 'Choose a password different from your current one.' : code === 'weak_password' ? 'Choose a stronger password and try again.' : 'Unable to update your password. Try again, or request a new reset link if this one has expired.');
      }
    } finally { busy.current = false; setPending(false); }
  }
  const inputClass = 'mt-2 w-full rounded-xl border min-h-[44px] border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-4 py-3 text-base text-coal dark:text-[#F5F0E6] placeholder-coal-faint dark:placeholder-[#9A917F] outline-none focus:border-indigo2 focus:ring-2 focus:ring-indigo2/25';
  const buttonClass = 'min-h-[48px] w-full rounded-full bg-indigo2-dark px-6 py-3 font-bold text-white shadow-soft transition hover:bg-indigo2 disabled:opacity-50';
  return <main className="flex min-h-screen items-center justify-center bg-bone dark:bg-[#171512] px-4 py-12 font-sans text-coal dark:text-[#F5F0E6]">
    <section className="w-full max-w-md rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft sm:p-7">
      <h1 className="font-display text-3xl font-bold">{reset ? 'Choose a new password' : resend ? 'Confirm your email' : 'Reset your password'}</h1>
      <p className="mt-3 text-sm text-coal-soft dark:text-[#C9C0AE]">{reset ? 'Use the secure link from your password reset email.' : resend ? 'Request another confirmation link to finish setting up your account.' : 'Enter your email to request a secure password reset link.'}</p>
      {!auth.supabaseReady && <p role="alert" className="mt-4 rounded-xl bg-pastel-invite dark:bg-[#3A2A1E] px-4 py-3 text-sm text-ember-deep dark:text-[#FFB37E]">Email authentication is not configured on this deployment.</p>}
      {auth.loading ? <p role="status" className="mt-6">Checking your session…</p> : reset && !recoveryValid && !complete ? <p role="alert" className="mt-6 text-ember-deep dark:text-[#FFB37E]">This reset link is missing, invalid or expired. <Link className="font-semibold text-indigo2-dark dark:text-[#9DB4FF] underline" to="/forgot-password">Request a new link</Link>.</p> : <form className="mt-6 space-y-4" onSubmit={submit}>
        {!complete && (reset ? <>
          <label className="block text-sm font-semibold" htmlFor="new-password">New password<input id="new-password" className={inputClass} type="password" autoComplete="new-password" required minLength={6} value={password} onChange={e => setPassword(e.target.value)} disabled={pending} /></label>
          <label className="block text-sm font-semibold" htmlFor="confirm-password">Confirm password<input id="confirm-password" className={inputClass} type="password" autoComplete="new-password" required minLength={6} value={confirm} onChange={e => setConfirm(e.target.value)} disabled={pending} /></label>
          <p className="text-xs text-coal-soft dark:text-[#C9C0AE]">At least 6 characters. Use a unique password.</p>
        </> : <label className="block text-sm font-semibold" htmlFor="email">Email<input id="email" className={inputClass} type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} disabled={pending} /></label>)}
        {error && <p role="alert" className="text-sm text-ember-deep dark:text-[#FFB37E]">{error}</p>}
        {message && <p role="status" className="rounded-xl bg-pastel-info dark:bg-[#232A44] px-4 py-3 text-sm font-medium text-coal dark:text-[#F5F0E6]">{message}</p>}
        {complete ? <button type="button" className={buttonClass} onClick={() => { auth.finishRecovery(); navigate('/app/schedule', { replace: true }); }}>Continue to dashboard</button> : <button className={buttonClass} disabled={pending || !auth.supabaseReady} type="submit">{pending ? 'Please wait…' : reset ? 'Update password' : resend ? 'Resend confirmation' : 'Send reset link'}</button>}
      </form>}
      <Link className="mt-6 inline-flex min-h-[44px] items-center text-sm font-semibold text-indigo2-dark dark:text-[#9DB4FF] underline underline-offset-4" to={'/login' + search}>Back to sign in</Link>
    </section>
  </main>;
}
