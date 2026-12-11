import { createContext } from 'react';

export type StoreRole = 'owner' | 'manager';

export type StoreIdentity = { owner_user_id: string; role: StoreRole };

/** One store this account can open. */
export type StoreSummary = {
  owner_user_id: string;
  role: StoreRole;
  is_active: boolean;
  name: string;
};

export type StoreState = {
  ownerUserId: string | null;
  role: StoreRole | null;
  /** Every store this account can open (owner + manager memberships). */
  stores: StoreSummary[];
  /** The store currently being viewed. */
  activeStore: StoreSummary | null;
  loading: boolean;
  error: string | null;
  refreshStore: () => Promise<StoreIdentity | null>;
  /** Switch the active store. Persists server-side so RLS scopes correctly. */
  switchStore: (ownerUserId: string) => Promise<void>;
  switching: boolean;
};

export const StoreContext = createContext<StoreState | null>(null);

export function parseStoreIdentity(value: unknown): StoreIdentity {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row.owner_user_id !== 'string' || !row.owner_user_id ||
      (row.role !== 'owner' && row.role !== 'manager')) {
    throw new Error('Your store could not be resolved. Please retry or contact the owner.');
  }
  return { owner_user_id: row.owner_user_id, role: row.role };
}

/** Parse the `get_my_stores()` payload into a list of stores. */
export function parseStoreList(value: unknown): StoreSummary[] {
  if (!Array.isArray(value)) return [];
  const out: StoreSummary[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as Record<string, unknown>;
    const ownerUserId = row.owner_user_id;
    const role = row.role;
    if (typeof ownerUserId !== 'string' || !ownerUserId) continue;
    if (role !== 'owner' && role !== 'manager') continue;
    out.push({
      owner_user_id: ownerUserId,
      role,
      is_active: row.is_active === true,
      name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : 'My store',
    });
  }
  return out;
}

/** Human-friendly label for a store, used in the switcher. */
export function storeLabel(store: StoreSummary): string {
  if (store.role === 'owner') return store.name;
  return `${store.name} · manager`;
}
