import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  CalendarClock,
  Check,
  LogOut,
  Settings2,
  ShieldCheck,
  Store as StoreIcon,
} from 'lucide-react';
import { useAuth } from '@/lib/useAuth';
import { useStore } from '@/lib/useStore';
import { fetchTrialStatus, trialLabel, type TrialInfo } from '@/lib/trial';

/**
 * Personal profile. Every account has one. It answers "who am I, which
 * stores can I open, and what am I allowed to do in each of them".
 *
 * Store *administration* (rename, invite, remove) stays in Store settings,
 * which belongs to the store rather than to the person.
 */
export default function Profile() {
  const { user, signOut } = useAuth();
  const { stores, activeStore, switchStore, switching, loading, error } = useStore();
  const navigate = useNavigate();
  const [pending, setPending] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [trial, setTrial] = useState<TrialInfo | null>(null);

  useEffect(() => {
    let active = true;
    fetchTrialStatus()
      .then((t) => {
        if (active) setTrial(t);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const email = user?.email ?? '';
  const initials = email ? email.slice(0, 2).toUpperCase() : 'GU';
  const role = activeStore?.role ?? null;

  const choose = async (ownerUserId: string) => {
    setSwitchError(null);
    setPending(ownerUserId);
    try {
      await switchStore(ownerUserId);
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : 'Could not switch store.');
    } finally {
      setPending(null);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-coal dark:text-[#F5F0E6]">Profile</h1>
        <p className="mt-2 text-sm text-coal-soft dark:text-[#C9C0AE]">
          Your account and every store you can open.
        </p>
      </header>

      {(error || switchError) && (
        <p role="alert" className="rounded-xl bg-ember-soft dark:bg-[#3A2A1E] p-4 text-sm text-ember-deep dark:text-[#FFB37E]">
          {switchError || error}
        </p>
      )}

      {/* Identity */}
      <section className="rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-card bg-indigo2-dark text-lg font-bold text-white">
            {initials}
          </span>
          <div className="min-w-0">
            <p className="truncate text-base font-semibold text-coal dark:text-[#F5F0E6]">{email || 'Signed in'}</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-sm text-coal-soft dark:text-[#C9C0AE]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-indigo2-dark dark:text-[#9DB4FF]" />
              {role === 'owner'
                ? 'Owner — you manage this store'
                : role === 'manager'
                  ? 'Manager — shared access'
                  : 'Signed in'}
            </p>
          </div>
        </div>
      </section>

      {/* Free trial — the countdown comes from the server, not the browser. */}
      <section
        className="rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft"
        data-testid="profile-trial"
      >
        <div className="flex items-center gap-2">
          <CalendarClock className="h-5 w-5 text-indigo2-dark dark:text-[#9DB4FF]" />
          <h2 className="font-display text-lg font-bold">Free trial</h2>
        </div>
        {!trial ? (
          <p className="mt-3 text-sm text-coal-soft dark:text-[#C9C0AE]">
            We could not read your trial status. Refresh to try again.
          </p>
        ) : (
          <>
            <p className="mt-3 text-sm font-semibold text-coal dark:text-[#F5F0E6]" data-testid="profile-trial-label">
              {trialLabel(trial)}
            </p>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <dt className="text-coal-soft dark:text-[#C9C0AE]">Trial length</dt>
                <dd className="font-semibold text-coal dark:text-[#F5F0E6]">{trial.trialDays} days</dd>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <dt className="text-coal-soft dark:text-[#C9C0AE]">Started</dt>
                <dd className="font-semibold text-coal dark:text-[#F5F0E6]">
                  {trial.trialStartedAt
                    ? new Date(trial.trialStartedAt).toLocaleDateString()
                    : '—'}
                </dd>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <dt className="text-coal-soft dark:text-[#C9C0AE]">Ends</dt>
                <dd className="font-semibold text-coal dark:text-[#F5F0E6]">
                  {trial.trialEndsAt ? new Date(trial.trialEndsAt).toLocaleDateString() : '—'}
                </dd>
              </div>
            </dl>
            <p className="mt-4 text-xs text-coal-soft dark:text-[#C9C0AE]">
              Your trial starts the day you register and runs for {trial.trialDays} days.
              The dates are set on the server and cannot be changed from this device.
            </p>
          </>
        )}
      </section>

      {/* Store access — personal, read + switch. */}
      <section className="rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft">
        <div className="flex items-center gap-2">
          <StoreIcon className="h-5 w-5 text-indigo2-dark dark:text-[#9DB4FF]" />
          <h2 className="font-display text-lg font-bold">Store access</h2>
        </div>
        <p className="mt-2 text-sm text-coal-soft dark:text-[#C9C0AE]">
          Every store your account can open. Switching changes which store the
          schedule and checklists show.
        </p>

        {loading ? (
          <p className="mt-4 text-sm text-coal-soft dark:text-[#C9C0AE]" role="status">
            Loading stores…
          </p>
        ) : stores.length === 0 ? (
          <p className="mt-4 text-sm text-coal-soft dark:text-[#C9C0AE]">
            No store access yet. Ask your store owner for an invitation.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-bone-line dark:divide-[#35302A]">
            {stores.map((store) => {
              const isActive = store.owner_user_id === activeStore?.owner_user_id;
              const busy = switching && pending === store.owner_user_id;
              return (
                <li key={store.owner_user_id} className="flex flex-wrap items-center gap-3 py-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pastel-info dark:bg-[#232A44]">
                    <Building2 className="h-4 w-4 text-indigo2-dark dark:text-[#9DB4FF]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-coal dark:text-[#F5F0E6]">{store.name}</p>
                    <p className="text-xs capitalize text-coal-soft dark:text-[#C9C0AE]">
                      {store.role === 'owner' ? 'You own this store' : 'Manager access'}
                    </p>
                  </div>
                  {isActive ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-pastel-info dark:bg-[#232A44] px-3 py-1 text-xs font-semibold text-indigo2-dark dark:text-[#9DB4FF]">
                      <Check className="h-3.5 w-3.5" />
                      Active
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={switching}
                      onClick={() => void choose(store.owner_user_id)}
                      className="min-h-[44px] rounded-full border border-bone-line dark:border-[#35302A] px-4 py-1.5 text-xs font-semibold text-coal dark:text-[#F5F0E6] transition hover:bg-bone dark:hover:bg-[#171512] disabled:opacity-50"
                    >
                      {busy ? 'Switching…' : 'Switch'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {role === 'owner' && (
          <button
            type="button"
            onClick={() => navigate('/app/settings')}
            className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-full border border-bone-line dark:border-[#35302A] px-4 py-2 text-sm font-semibold text-coal dark:text-[#F5F0E6] transition hover:bg-bone dark:hover:bg-[#171512]"
          >
            <Settings2 className="h-4 w-4" />
            Store settings
          </button>
        )}
      </section>

      {/* Account */}
      <section className="rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft">
        <h2 className="font-display text-lg font-bold">Account</h2>
        <dl className="mt-4 space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <dt className="text-coal-soft dark:text-[#C9C0AE]">Email</dt>
            <dd className="font-semibold text-coal dark:text-[#F5F0E6]">{email || '—'}</dd>
          </div>
        </dl>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-coal dark:bg-[#F5F0E6] px-4 py-2 text-sm font-semibold text-white dark:text-[#171512] transition hover:bg-coal/85 dark:hover:bg-[#F5F0E6]/85"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </section>
    </div>
  );
}
