import { getSupabase } from '@/lib/supabase';

/**
 * Store announcements.
 *
 * Two audiences share one data model:
 *
 *   - Managers (owner / manager of the active store) read and write through
 *     the authenticated RPCs. They see drafts and expired announcements too,
 *     so they can clean up.
 *   - Staff read through their employee access_token, the same bearer
 *     capability the staff portal already uses. They only ever see published,
 *     unexpired announcements for their own store.
 *
 * Every RPC is store-scoped server-side: a caller can never reach another
 * store's announcements, no matter what the client sends.
 */

export type AnnouncementStatus = 'draft' | 'published';

/** A manager-facing announcement, including rows staff cannot see. */
export type StoreAnnouncement = {
  id: string;
  title: string;
  body: string;
  status: AnnouncementStatus;
  /** ISO timestamp, or null when the announcement never expires. */
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** True when `expiresAt` is set and already in the past. */
  isExpired: boolean;
  /** How many employees have read it. */
  readCount: number;
};

/** A staff-facing announcement. */
export type StaffAnnouncement = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  expiresAt: string | null;
  /** True when THIS employee has already read it. */
  isRead: boolean;
};

export class AnnouncementError extends Error {}

type JsonRow = Record<string, unknown>;

const str = (value: unknown, fallback = ''): string =>
  value === null || value === undefined ? fallback : String(value);

const asArray = (value: unknown): JsonRow[] =>
  Array.isArray(value) ? (value as JsonRow[]) : [];

function requireSupabase() {
  const supabase = getSupabase();
  if (!supabase) throw new AnnouncementError('Supabase is not configured for this deployment.');
  return supabase;
}

/** Converts an ISO instant into the value a `datetime-local` input expects. */
export function toLocalInputValue(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

/** Converts a `datetime-local` input value into an ISO instant. */
export function fromLocalInputValue(value: string): string | null {
  if (!value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function toStoreAnnouncement(row: JsonRow): StoreAnnouncement {
  return {
    id: str(row.id),
    title: str(row.title),
    body: str(row.body),
    status: (str(row.status, 'published') === 'draft' ? 'draft' : 'published') as AnnouncementStatus,
    expiresAt: row.expires_at ? str(row.expires_at) : null,
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
    isExpired: row.is_expired === true || row.is_expired === 'true',
    readCount: Number(row.read_count ?? 0),
  };
}

/** Lists every announcement for the active store. Managers only. */
export async function listStoreAnnouncements(): Promise<StoreAnnouncement[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc('list_store_announcements');
  if (error) throw new AnnouncementError(error.message);
  return asArray(data).map(toStoreAnnouncement);
}

export type NewAnnouncement = {
  title: string;
  body: string;
  status: AnnouncementStatus;
  /** ISO instant, or null for an announcement that never expires. */
  expiresAt: string | null;
};

/** Publishes a new announcement for the active store. */
export async function createStoreAnnouncement(input: NewAnnouncement): Promise<string> {
  const title = input.title.trim();
  if (!title) throw new AnnouncementError('A title is required.');
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc('create_store_announcement', {
    p_title: title,
    p_body: input.body.trim(),
    p_status: input.status,
    p_expires_at: input.expiresAt,
  });
  if (error) throw new AnnouncementError(error.message);
  return str((data as JsonRow | null)?.id);
}

export type AnnouncementEdit = {
  title: string;
  body: string;
  status: AnnouncementStatus;
  expiresAt: string | null;
};

/** Edits an existing announcement. */
export async function updateStoreAnnouncement(
  id: string,
  input: AnnouncementEdit,
): Promise<void> {
  const title = input.title.trim();
  if (!title) throw new AnnouncementError('A title is required.');
  const supabase = requireSupabase();
  const { error } = await supabase.rpc('update_store_announcement', {
    p_id: id,
    p_title: title,
    p_body: input.body.trim(),
    p_status: input.status,
    p_expires_at: input.expiresAt,
    // The server treats a NULL expiry as "leave unchanged", so clearing an
    // existing expiry needs its own flag.
    p_clear_expiry: input.expiresAt === null,
  });
  if (error) throw new AnnouncementError(error.message);
}

/** Deletes an announcement and its read receipts. */
export async function deleteStoreAnnouncement(id: string): Promise<void> {
  const supabase = requireSupabase();
  const { error } = await supabase.rpc('delete_store_announcement', { p_id: id });
  if (error) throw new AnnouncementError(error.message);
}

/** Lists the published announcements a staff member can see. */
export async function listStaffAnnouncements(token: string): Promise<StaffAnnouncement[]> {
  if (!token) throw new AnnouncementError('This staff link is missing its access token.');
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc('get_staff_announcements', { p_token: token });
  if (error) throw new AnnouncementError(error.message);
  return asArray(data).map((row) => ({
    id: str(row.id),
    title: str(row.title),
    body: str(row.body),
    createdAt: str(row.created_at),
    expiresAt: row.expires_at ? str(row.expires_at) : null,
    isRead: row.is_read === true || row.is_read === 'true',
  }));
}

/** Marks an announcement as read for the staff member holding the token. */
export async function markAnnouncementRead(token: string, id: string): Promise<void> {
  if (!token) throw new AnnouncementError('This staff link is missing its access token.');
  const supabase = requireSupabase();
  const { error } = await supabase.rpc('mark_announcement_read', {
    p_token: token,
    p_announcement_id: id,
  });
  if (error) throw new AnnouncementError(error.message);
}
