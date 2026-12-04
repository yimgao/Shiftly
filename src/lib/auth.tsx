import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { AuthContext, type AuthState, type SignUpResult } from '@/lib/auth-context';
import { getSupabase } from '@/lib/supabase';
import { authRedirect, observeAuth, safeNext } from '@/lib/auth-session';

const DEMO_FLAG = 'shiftly-demo-mode';
function readDemoFlag() {
  try { return localStorage.getItem(DEMO_FLAG) === '1'; } catch { return false; }
}
function client() {
  const value = getSupabase();
  if (!value) throw new Error('Supabase is not configured for this deployment.');
  return value;
}
function confirmationRedirect(next?: string) {
  const url = new URL(authRedirect('/login'));
  if (next) url.searchParams.set('next', safeNext(next));
  return url.href;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [demoMode, setDemoMode] = useState(readDemoFlag);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const leaveDemoMode = useCallback(() => {
    try { localStorage.removeItem(DEMO_FLAG); } catch { /* Storage may be blocked. */ }
    setDemoMode(false);
  }, []);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) { setLoading(false); return; }
    return observeAuth(supabase.auth, (nextUser, recovery) => {
      setUser(nextUser);
      if (nextUser) leaveDemoMode();
      if (recovery !== undefined) setRecoveryMode(recovery);
      setSessionError(null);
      setLoading(false);
    }, () => {
      setSessionError('Your session could not be restored. Please sign in again.');
      setLoading(false);
    });
  }, [leaveDemoMode]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await client().auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
    leaveDemoMode();
  }, [leaveDemoMode]);

  const signUp = useCallback(async (email: string, password: string, next?: string): Promise<SignUpResult> => {
    const { data, error } = await client().auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: confirmationRedirect(next) } });
    if (error) throw error;
    if (data.session) leaveDemoMode();
    return { needsEmailConfirmation: !data.session, userId: data.session ? data.user?.id ?? null : null, alreadyRegistered: !data.session && data.user?.identities?.length === 0 };
  }, [leaveDemoMode]);

  const signOut = useCallback(async () => {
    leaveDemoMode();
    const supabase = getSupabase();
    if (supabase) {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    }
    setUser(null);
    setRecoveryMode(false);
  }, [leaveDemoMode]);

  const requestPasswordReset = useCallback(async (email: string) => {
    const { error } = await client().auth.resetPasswordForEmail(email.trim(), { redirectTo: authRedirect('/reset-password') });
    if (error) throw error;
  }, []);
  const resendConfirmation = useCallback(async (email: string, next?: string) => {
    const { error } = await client().auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: confirmationRedirect(next) } });
    if (error) throw error;
  }, []);
  const updatePassword = useCallback(async (password: string) => {
    if (!recoveryMode || !user) throw new Error('Open a new password reset link first.');
    if (password.length < 6) throw new Error('Password must be at least 6 characters.');
    const { error } = await client().auth.updateUser({ password });
    if (error) throw error;
  }, [recoveryMode, user]);
  const finishRecovery = useCallback(() => setRecoveryMode(false), []);
  const enterDemoMode = useCallback(() => {
    try { localStorage.setItem(DEMO_FLAG, '1'); } catch { /* Storage may be blocked. */ }
    setDemoMode(true);
  }, []);

  const value = useMemo<AuthState>(() => ({
    loading, sessionError, recoveryMode, user: user ? { id: user.id, email: user.email ?? null } : null,
    demoMode, supabaseReady: getSupabase() !== null, signIn, signUp, signOut,
    requestPasswordReset, resendConfirmation, updatePassword, finishRecovery, enterDemoMode, leaveDemoMode,
  }), [loading, sessionError, recoveryMode, user, demoMode, signIn, signUp, signOut, requestPasswordReset, resendConfirmation, updatePassword, finishRecovery, enterDemoMode, leaveDemoMode]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
