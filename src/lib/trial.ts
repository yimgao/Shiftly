import { getSupabase } from './supabase';

/**
 * Free trial status for the signed-in account.
 *
 * The server is the only authority on the countdown: `get_trial_status()`
 * returns the trial window anchored to the account's registration time. The
 * client never computes the remaining days itself — it renders what the
 * server reports. That is what makes the trial real rather than decorative.
 */
export type TrialStatus = 'active' | 'expired' | 'converted';

export interface TrialInfo {
  status: TrialStatus;
  /** Total length of the granted trial, in days. */
  trialDays: number;
  /** Whole days left, floored at 0. */
  daysRemaining: number;
  /** When the trial started (account registration time). */
  trialStartedAt: string;
  /** When the trial ends. */
  trialEndsAt: string;
  /** When the account was registered. */
  registeredAt: string;
}

/** The JSON shape `get_trial_status()` returns. */
interface TrialWire {
  status?: string;
  trial_days?: number;
  days_remaining?: number;
  trial_started_at?: string;
  trial_ends_at?: string;
  registered_at?: string;
}

export const TRIAL_DAYS = 14;

export function trialLabel(trial: TrialInfo | null): string {
  if (!trial) return 'Free trial';
  if (trial.status === 'converted') return 'Active plan';
  if (trial.status === 'expired') return 'Trial ended';
  if (trial.daysRemaining <= 0) return 'Trial ends today';
  if (trial.daysRemaining === 1) return '1 day left';
  return `${trial.daysRemaining} days left`;
}

/**
 * Fetch the signed-in account's authoritative trial status.
 * Returns null when the account has no trial record or the call fails —
 * callers must handle "unknown" without crashing.
 */
export async function fetchTrialStatus(): Promise<TrialInfo | null> {
  const client = getSupabase();
  if (!client) return null;
  const { data, error } = await client.rpc('get_trial_status');
  if (error || !data) return null;
  const raw = data as TrialWire;
  if (!raw || typeof raw.trial_days !== 'number' || typeof raw.days_remaining !== 'number') {
    return null;
  }
  return {
    status: (raw.status as TrialStatus) ?? 'active',
    trialDays: raw.trial_days,
    daysRemaining: Math.max(0, raw.days_remaining),
    trialStartedAt: raw.trial_started_at ?? '',
    trialEndsAt: raw.trial_ends_at ?? '',
    registeredAt: raw.registered_at ?? '',
  };
}

/**
 * Fraction of the trial already consumed, 0..1.
 * Used for the progress bar. 0 means untouched, 1 means fully elapsed.
 */
export function trialProgress(trial: TrialInfo | null): number {
  if (!trial || trial.trialDays <= 0) return 0;
  const remaining = Math.max(0, Math.min(trial.trialDays, trial.daysRemaining));
  return 1 - remaining / trial.trialDays;
}
