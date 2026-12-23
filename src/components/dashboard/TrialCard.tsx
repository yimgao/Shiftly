import { useEffect, useState } from 'react';
import { fetchTrialStatus, trialLabel, trialProgress, type TrialInfo } from '../../lib/trial';

/**
 * The sidebar's free-trial card.
 *
 * Everything shown here comes from the server's `get_trial_status()` answer:
 * the day count, the total length, and the progress bar. The client never
 * derives the countdown locally, so the number on screen is the number the
 * database holds.
 */
export default function TrialCard() {
  const [trial, setTrial] = useState<TrialInfo | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    fetchTrialStatus()
      .then((t) => {
        if (!active) return;
        setTrial(t);
        setLoaded(true);
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // While loading, keep the card's shape stable so the sidebar does not jump.
  if (!loaded) {
    return (
      <div className="mx-3 mb-4 rounded-card border border-bone-line dark:border-[#35302A] bg-pastel-info dark:bg-[#232A44] p-4" aria-hidden="true">
        <div className="h-3 w-32 animate-pulse rounded bg-indigo2-soft dark:bg-[#2A3358]" />
        <div className="mt-2 h-1.5 w-full rounded-full bg-white dark:bg-[#211E1A]" />
      </div>
    );
  }

  // No trial record for this account: do not show a fake countdown.
  if (!trial) {
    return (
      <div className="mx-3 mb-4 rounded-card border border-bone-line dark:border-[#35302A] bg-pastel-info dark:bg-[#232A44] p-4">
        <p className="text-xs font-semibold text-coal dark:text-[#F5F0E6]">No active trial</p>
        <a
          href="/#pricing"
          className="mt-3 flex min-h-[44px] items-center justify-center rounded-full bg-indigo2-dark py-2 text-center text-xs font-bold text-white transition hover:bg-indigo2"
        >
          Upgrade plan
        </a>
      </div>
    );
  }

  const progress = trialProgress(trial);
  const expired = trial.status !== 'active';

  return (
    <div className="mx-3 mb-4 rounded-card border border-bone-line dark:border-[#35302A] bg-pastel-info dark:bg-[#232A44] p-4" data-testid="trial-card">
      <p className="text-xs font-semibold text-coal dark:text-[#F5F0E6]" data-testid="trial-label">
        {trialLabel(trial)}
      </p>
      <p className="mt-0.5 text-[11px] text-coal-soft dark:text-[#C9C0AE]" data-testid="trial-window">
        {expired
          ? `Trial of ${trial.trialDays} days ended`
          : `${trial.trialDays}-day free trial`}
      </p>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-white dark:bg-[#211E1A]"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={trial.trialDays}
        aria-valuenow={trial.daysRemaining}
        aria-label="Free trial remaining"
      >
        <div
          className={`h-full rounded-full ${expired ? 'bg-coal-faint dark:bg-[#9A917F]' : 'bg-indigo2-dark'}`}
          style={{ width: `${Math.round((1 - progress) * 100)}%` }}
          data-testid="trial-progress"
        />
      </div>
      <a
        href="/#pricing"
        className="mt-3 flex min-h-[44px] items-center justify-center rounded-full bg-indigo2-dark py-2 text-center text-xs font-bold text-white transition hover:bg-indigo2"
      >
        Upgrade plan
      </a>
    </div>
  );
}
