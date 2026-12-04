import { createContext } from 'react';

export type StoreIdentity = { owner_user_id: string; role: 'owner' | 'manager' };
export type StoreState = {
  ownerUserId: string | null;
  role: StoreIdentity['role'] | null;
  loading: boolean;
  error: string | null;
  refreshStore: () => Promise<StoreIdentity | null>;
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
