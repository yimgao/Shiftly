import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/**
 * Supabase's dashboard shows the project URL both as a bare origin
 * (`https://xyz.supabase.co`) and as the REST path (`https://xyz.supabase.co/rest/v1/`).
 * `createClient` appends `/rest/v1` itself, so the REST form must be trimmed
 * or every request would go to `/rest/v1/rest/v1/...` and fail with PGRST125.
 */
function normalizeSupabaseUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().replace(/\/+$/, '');
  return trimmed.replace(/\/rest\/v1$/, '') || undefined;
}

const projectUrl = normalizeSupabaseUrl(supabaseUrl);

/**
 * Supabase is optional: the dashboard runs entirely on local data, so the app
 * must still boot when these env vars are missing. `createClient` throws on an
 * empty URL, so the client is created lazily and only when it is usable.
 */
export const isSupabaseConfigured = Boolean(projectUrl && supabaseAnonKey);

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!client) {
    client = createClient(projectUrl as string, supabaseAnonKey as string);
  }
  return client;
}

/** @deprecated Prefer `getSupabase()`, which returns null when unconfigured. */
export const supabase = getSupabase();
