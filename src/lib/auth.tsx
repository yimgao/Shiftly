import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { AuthContext, type AuthState, type SignUpResult } from '@/lib/auth-context';
import { getSupabase } from '@/lib/supabase';

const DEMO_FLAG = 'shiftly-demo-mode';

function readDemoFlag(): boolean {
  try {
    return localStorage.getItem(DEMO_FLAG) === '1';
  } catch {
    return false;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [demoMode, setDemoMode] = useState<boolean>(() => readDemoFlag());

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setUser(data.session?.user ?? null);
      setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setUser(nextSession?.user ?? null);
      setLoading(false);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error('Supabase is not configured for this deployment.');
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw error;
    try {
      localStorage.removeItem(DEMO_FLAG);
    } catch {
      // ignore
    }
    setDemoMode(false);
  }, []);

  const signUp = useCallback(async (email: string, password: string): Promise<SignUpResult> => {
    const supabase = getSupabase();
    if (!supabase) throw new Error('Supabase is not configured for this deployment.');
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
    if (error) throw error;

    const hasSession = Boolean(data.session);
    // With confirmations enabled Supabase deliberately returns a user with an
    // empty identity list for an address that already exists.
    const alreadyRegistered = !hasSession && data.user?.identities?.length === 0;

    if (hasSession) {
      try {
        localStorage.removeItem(DEMO_FLAG);
      } catch {
        // ignore
      }
      setDemoMode(false);
    }

    return {
      needsEmailConfirmation: !hasSession && !alreadyRegistered,
      userId: hasSession ? data.user?.id ?? null : null,
      alreadyRegistered,
    };
  }, []);

  const signOut = useCallback(async () => {
    const supabase = getSupabase();
    if (supabase) await supabase.auth.signOut();
    setUser(null);
  }, []);

  const enterDemoMode = useCallback(() => {
    try {
      localStorage.setItem(DEMO_FLAG, '1');
    } catch {
      // ignore
    }
    setDemoMode(true);
  }, []);

  const leaveDemoMode = useCallback(() => {
    try {
      localStorage.removeItem(DEMO_FLAG);
    } catch {
      // ignore
    }
    setDemoMode(false);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      loading,
      user: user ? { id: user.id, email: user.email ?? null } : null,
      demoMode,
      supabaseReady: getSupabase() !== null,
      signIn,
      signUp,
      signOut,
      enterDemoMode,
      leaveDemoMode,
    }),
    [loading, user, demoMode, signIn, signUp, signOut, enterDemoMode, leaveDemoMode],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
