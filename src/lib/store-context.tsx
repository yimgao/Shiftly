import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/useAuth';
import { getSupabase } from '@/lib/supabase';
import { StoreContext, parseStoreList, type StoreIdentity, type StoreSummary } from '@/lib/store-state';

type StoreStateShape = {
  key: string;
  store: StoreIdentity | null;
  stores: StoreSummary[];
  loading: boolean;
  error: string | null;
};

export function StoreProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading, signOut } = useAuth();
  const { pathname } = useLocation();
  const identityKey = user?.id ?? 'guest';
  const currentKey = useRef(identityKey);
  currentKey.current = identityKey;
  const request = useRef(0);
  const [state, setState] = useState<StoreStateShape>({ key: '', store: null, stores: [], loading: true, error: null });
  const [switching, setSwitching] = useState(false);

  const refreshStore = useCallback(async () => {
    const version = ++request.current;
    const key = user?.id ?? 'guest';
    setState({ key, store: null, stores: [], loading: true, error: null });
    try {
      let store: StoreIdentity | null = null;
      let stores: StoreSummary[] = [];
      if (user) {
        const client = getSupabase();
        if (!client) throw new Error('Store connection is unavailable. No changes can be saved.');
        // One account may belong to several stores. The list RPC returns the
        // caller's role in each of them, with the active store flagged, so it
        // is the source of truth for BOTH the tenant key and the role.
        //
        // The legacy get_my_store() RPC must not be used on its own: it
        // resolves "my store" as the caller's own personal store (auto-created
        // at signup), which is wrong for a manager who joined somebody else's
        // store -- it reported role=owner on the wrong tenant.
        const listResult = await client.rpc('get_my_stores');
        if (listResult.error) throw new Error(listResult.error.message);
        stores = parseStoreList(listResult.data);
        const active = stores.find((s) => s.is_active) ?? stores[0] ?? null;
        store = active
          ? { owner_user_id: active.owner_user_id, role: active.role }
          : null;
      }
      if (currentKey.current !== key || version !== request.current) return null;
      setState({ key, store, stores, loading: false, error: null });
      return store;
    } catch (err) {
      if (currentKey.current === key && version === request.current) {
        setState({ key, store: null, stores: [], loading: false, error: err instanceof Error ? err.message : 'Could not load your store.' });
      }
      return null;
    }
  }, [user]);

  useEffect(() => { if (!authLoading) void refreshStore(); }, [authLoading, refreshStore]);

  /**
   * Switch the active store. The pointer is written server-side so that RLS
   * scopes every subsequent query to the chosen store.
   */
  const switchStore = useCallback(async (ownerUserId: string) => {
    const client = getSupabase();
    if (!client) throw new Error('Store connection is unavailable.');
    setSwitching(true);
    try {
      const result = await client.rpc('set_active_store', { p_owner_user_id: ownerUserId });
      if (result.error) throw new Error(result.error.message);
    } finally {
      setSwitching(false);
    }
    // Reload so every query picks up the new tenant key.
    await refreshStore();
  }, [refreshStore]);

  const matches = state.key === identityKey;
  const loading = authLoading || !matches || state.loading;
  const store = !loading && matches ? state.store : null;
  const stores = !loading && matches ? state.stores : [];
  const activeStore = stores.find((s) => s.owner_user_id === store?.owner_user_id) ?? null;
  const error = matches ? state.error : null;
  const protectedRoute = pathname === '/store-settings' || pathname === '/app' || pathname.startsWith('/app/');
  const blocked = protectedRoute && user && (loading || !store);
  return <StoreContext.Provider value={{ ownerUserId: store?.owner_user_id ?? null, role: store?.role ?? null, stores, activeStore, loading, error, refreshStore, switchStore, switching }}>
    {blocked ? <main className="min-h-screen bg-bone dark:bg-[#171512] p-6 text-coal dark:text-[#F5F0E6]"><section className="mx-auto mt-20 max-w-lg rounded-2xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-card">
      <h1 className="font-display text-xl font-bold">{loading ? 'Loading your store…' : 'Store unavailable'}</h1>
      {!loading && <><p role="alert" className="mt-3 text-sm text-ember-deep dark:text-[#FFB37E]">{error || 'Your store membership could not be verified. Changes are blocked.'}</p><button className="mt-5 rounded-xl bg-indigo2-dark px-4 py-2 font-semibold text-white" onClick={() => void refreshStore()}>Retry</button><button className="ml-4 text-sm text-coal-soft dark:text-[#C9C0AE]" onClick={() => void signOut()}>Sign out</button></>}
    </section></main> : <div key={`${identityKey}:${protectedRoute ? store?.owner_user_id ?? 'unresolved' : 'public'}`} className="contents">{children}</div>}
  </StoreContext.Provider>;
}
