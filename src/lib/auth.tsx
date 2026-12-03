import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { AuthContext, type AuthState } from '@/lib/auth-context';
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
    if (error) throw new Error(error.message);
    try {
      localStorage.removeItem(DEMO_FLAG);
    } catch {
      // ignore
    }
    setDemoMode(false);
  }, []);

  const signUp = useCallback(async (email: string, password: string) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error('Supabase is not configured for this deployment.');
    const { error } = await supabase.auth.signUp({ email: email.trim(), password });
    if (error) throw new Error(error.message);
    try {
      localStorage.removeItem(DEMO_FLAG);
    } catch {
      // ignore
    }
    setDemoMode(false);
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
