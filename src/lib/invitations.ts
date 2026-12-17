import { getSupabase } from '@/lib/supabase';

/**
 * Invitation short codes are 6 characters from a 31-symbol alphabet (no 0/O,
 * 1/I/L, so they survive being read aloud or copied off a screen). The server
 * is the source of truth for the alphabet; this constant is only used to
 * normalise what a person typed.
 */
export const SHORT_CODE_LENGTH = 6;
const SHORT_CODE_PATTERN = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;

/** An invitation addressed to the signed-in account, not yet accepted. */
export type PendingInvitation = {
  invitation_id: string;
  owner_user_id: string;
  store_name: string;
  owner_name: string;
  invited_email: string;
  short_code: string | null;
  expires_at: string;
  created_at: string;
  already_member: boolean;
};

/** A preview of the store a short code refers to. */
export type InvitationPreview = {
  invitation_id: string;
  owner_user_id: string;
  store_name: string;
  owner_name: string;
  invited_email: string;
  short_code: string | null;
  expires_at: string;
  already_member: boolean;
};

/**
 * Server error codes raised by the invitation RPCs, mapped to something a
 * store owner or manager can act on. The raw Postgres message is never shown:
 * "store_already_assigned" or "invitation_email_mismatch" means nothing to
 * the person reading the screen.
 */
const INVITATION_ERRORS: Record<string, string> = {
  authentication_required: 'Please sign in to continue.',
  email_not_confirmed: 'Confirm your email address first, then accept the invitation.',
  invalid_or_expired_invitation: 'This invitation is no longer valid. Ask the store owner for a new one.',
  invitation_email_mismatch: 'This invitation was sent to a different email address.',
  cannot_join_own_store: 'This invitation belongs to a store you already own.',
  store_already_assigned: 'Your account already has access to this store.',
  owner_required: 'Only the store owner can manage access.',
  no_store: 'Your store could not be resolved. Please reload and try again.',
  invalid_email: 'That email address does not look valid.',
  cannot_invite_self: 'You cannot invite the email address you signed up with.',
  could_not_generate_short_code: 'Could not create an invitation right now. Please try again.',
  permission_denied: 'You do not have permission to do that.',
};

export function invitationErrorMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const code = raw.trim().toLowerCase();
  if (INVITATION_ERRORS[code]) return INVITATION_ERRORS[code];
  // Postgres surfaces the RAISE code verbatim, sometimes prefixed.
  for (const [key, message] of Object.entries(INVITATION_ERRORS)) {
    if (code.includes(key)) return message;
  }
  if (raw && !/^[a-z_]+$/.test(code)) return raw;
  return fallback;
}

/** Normalise a typed code: uppercase, strip separators, keep 0/O/1 out. */
export function normalizeShortCode(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/0/g, '')
    .replace(/1/g, '')
    .slice(0, SHORT_CODE_LENGTH);
}

export function isValidShortCode(value: string): boolean {
  return SHORT_CODE_PATTERN.test(value.toUpperCase());
}

function parseRow<T>(value: unknown): T | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== 'object') return null;
  return row as T;
}

/** The invitations addressed to the signed-in account's own email. */
export async function listPendingInvitations(): Promise<PendingInvitation[]> {
  const client = getSupabase();
  if (!client) throw new Error('Store connection is unavailable.');
  const result = await client.rpc('list_my_pending_invitations');
  if (result.error) throw new Error(result.error.message);
  if (!Array.isArray(result.data)) return [];
  return result.data as PendingInvitation[];
}

/**
 * Resolve a short code to a store preview so the person can see which store
 * they are joining before they commit.
 */
export async function lookupInvitation(code: string): Promise<InvitationPreview | null> {
  const client = getSupabase();
  if (!client) throw new Error('Store connection is unavailable.');
  const result = await client.rpc('lookup_store_invitation', { p_code: code.trim().toUpperCase() });
  if (result.error) throw new Error(result.error.message);
  return parseRow<InvitationPreview>(result.data);
}

/**
 * Accept an invitation by short code. The store the account was viewing is
 * NOT changed: the new store appears in the switcher and the account switches
 * to it deliberately.
 */
export async function acceptInvitationByCode(code: string): Promise<{ store_name: string; owner_user_id: string }> {
  const client = getSupabase();
  if (!client) throw new Error('Store connection is unavailable.');
  const result = await client.rpc('accept_store_invitation_by_code', { p_code: code.trim().toUpperCase() });
  if (result.error) throw new Error(result.error.message);
  const row = parseRow<{ store_name: string; owner_user_id: string }>(result.data);
  if (!row?.owner_user_id) throw new Error('The invitation could not be accepted. Please try again.');
  return row;
}
