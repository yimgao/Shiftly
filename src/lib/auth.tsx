import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { AuthContext, type AuthState, type SignUpResult } from '@/lib/auth-context';
import { getSupabase } from '@/lib/supabase';
import { authRedirect, observeAuth, safeNext } from '@/lib/auth-session';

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
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) { setLoading(false); return; }
    return observeAuth(supabase.auth, (nextUser, recovery) => {
      setUser(nextUser);
      if (recovery !== undefined) setRecoveryMode(recovery);
      setSessionError(null);
      setLoading(false);
    }, () => {
      setSessionError('Your session could not be restored. Please sign in again.');
      setLoading(false);
    });
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await client().auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  }, []);

  const signUp = useCallback(async (email: string, password: string, next?: string): Promise<SignUpResult> => {
    const { data, error } = await client().auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: confirmationRedirect(next) } });
    if (error) throw error;
    return { needsEmailConfirmation: !data.session, userId: data.session ? data.user?.id ?? null : null, alreadyRegistered: !data.session && data.user?.identities?.length === 0 };
  }, []);

  const signOut = useCallback(async () => {
    const supabase = getSupabase();
    if (supabase) {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    }
    setUser(null);
    setRecoveryMode(false);
  }, []);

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

  const value = useMemo<AuthState>(() => ({
    loading, sessionError, recoveryMode, user: user ? { id: user.id, email: user.email ?? null } : null,
    supabaseReady: getSupabase() !== null, signIn, signUp, signOut,
    requestPasswordReset, resendConfirmation, updatePassword, finishRecovery,
  }), [loading, sessionError, recoveryMode, user, signIn, signUp, signOut, requestPasswordReset, resendConfirmation, updatePassword, finishRecovery]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
