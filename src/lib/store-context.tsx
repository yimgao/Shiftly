import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/useAuth';
import { getSupabase } from '@/lib/supabase';
import { StoreContext, parseStoreIdentity, type StoreIdentity } from '@/lib/store-state';

export function StoreProvider({ children }: { children: ReactNode }) {
  const { user, demoMode, loading: authLoading, signOut } = useAuth();
  const { pathname } = useLocation();
  const identityKey = demoMode ? 'demo' : user?.id ?? 'guest';
  const currentKey = useRef(identityKey);
  currentKey.current = identityKey;
  const request = useRef(0);
  const [state, setState] = useState<{ key: string; store: StoreIdentity | null; loading: boolean; error: string | null }>({ key: '', store: null, loading: true, error: null });
  const refreshStore = useCallback(async () => {
    const version = ++request.current;
    const key = demoMode ? 'demo' : user?.id ?? 'guest';
    setState({ key, store: null, loading: true, error: null });
    try {
      let store: StoreIdentity | null = null;
      if (demoMode) store = { owner_user_id: 'demo', role: 'owner' };
      else if (user) {
        const client = getSupabase();
        if (!client) throw new Error('Store connection is unavailable. No changes can be saved.');
        const result = await client.rpc('get_my_store');
        if (result.error) throw new Error(result.error.message);
        store = parseStoreIdentity(result.data);
      }
      if (currentKey.current !== key || version !== request.current) return null;
      setState({ key, store, loading: false, error: null });
      return store;
    } catch (err) {
      if (currentKey.current === key && version === request.current) {
        setState({ key, store: null, loading: false, error: err instanceof Error ? err.message : 'Could not load your store.' });
      }
      return null;
    }
  }, [demoMode, user]);
  useEffect(() => { if (!authLoading) void refreshStore(); }, [authLoading, refreshStore]);
  const matches = state.key === identityKey;
  const loading = authLoading || !matches || state.loading;
  const store = !loading && matches ? state.store : null;
  const error = matches ? state.error : null;
  const protectedRoute = pathname === '/store-settings' || pathname === '/app' || pathname.startsWith('/app/');
  const blocked = protectedRoute && (user || demoMode) && (loading || !store);
  return <StoreContext.Provider value={{ ownerUserId: store?.owner_user_id ?? null, role: store?.role ?? null, loading, error, refreshStore }}>
    {blocked ? <main className="min-h-screen bg-ink-50 p-6 text-ink-800"><section className="mx-auto mt-20 max-w-lg rounded-2xl border border-ink-100 bg-white p-6 shadow-card">
      <h1 className="font-display text-xl font-bold">{loading ? 'Loading your store…' : 'Store unavailable'}</h1>
      {!loading && <><p role="alert" className="mt-3 text-sm text-coral-700">{error || 'Your store membership could not be verified. Changes are blocked.'}</p><button className="mt-5 rounded-xl bg-brand-600 px-4 py-2 font-semibold text-white" onClick={() => void refreshStore()}>Retry</button><button className="ml-4 text-sm text-ink-600" onClick={() => void signOut()}>Sign out</button></>}
    </section></main> : <div key={`${identityKey}:${protectedRoute ? store?.owner_user_id ?? 'unresolved' : 'public'}`} className="contents">{children}</div>}
  </StoreContext.Provider>;
}
