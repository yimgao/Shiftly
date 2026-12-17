import type { SupabaseClient, User } from '@supabase/supabase-js';

/** Subscribe first; a stale initial lookup must never overwrite a newer event. */
export function observeAuth(
  auth: SupabaseClient['auth'],
  update: (user: User | null, recovery: boolean | undefined) => void,
  failed: () => void,
) {
  let active = true;
  let revision = 0;
  const { data } = auth.onAuthStateChange((event, session) => {
    if (!active) return;
    revision++;
    update(session?.user ?? null, event === 'PASSWORD_RECOVERY' ? true : event === 'SIGNED_OUT' ? false : undefined);
  });
  const initialRevision = 0;
  void auth.getSession().then(({ data: result, error }) => {
    if (!active || revision !== initialRevision) return;
    if (error) failed();
    else update(result.session?.user ?? null, undefined);
  }).catch(() => {
    if (active && revision === initialRevision) failed();
  });
  return () => { active = false; data.subscription.unsubscribe(); };
}

export function authRedirect(path: '/login' | '/reset-password', origin = window.location.origin) {
  return new URL(path, origin).href;
}

/** Only local absolute paths, never protocol-relative or backslash URLs. */
export function safeNext(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\\\s]/.test(value)) return '/app/schedule';
  try {
    const url = new URL(value, 'https://shiftly.invalid');
    if (url.origin !== 'https://shiftly.invalid') return '/app/schedule';
    return url.pathname + url.search + url.hash;
  } catch { return '/app/schedule'; }
}

export const EMAIL_NOTICE = 'If this address is eligible, an email will arrive shortly. Check your inbox and spam folder. Wait a minute before requesting another link.';

/**
 * Shown when the address already has an account. Supabase reports this two ways:
 * a `user_already_exists` error, or a sign up that returns a user with no identities.
 * Either way the fix is to sign in, not to register again.
 */
export const ALREADY_REGISTERED = 'You already have an account with this email. You can sign in directly with your existing password.';

export function emailActionError(error: unknown) {
  const status = (error as { status?: number })?.status;
  return status === 429
    ? 'Too many requests. Please wait a minute before trying again.'
    : 'Unable to send the email right now. Please check your connection and try again.';
}
