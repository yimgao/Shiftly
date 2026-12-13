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
        <h1 className="font-display text-2xl font-bold text-ink-900">Profile</h1>
        <p className="mt-2 text-sm text-ink-500">
          Your account and every store you can open.
        </p>
      </header>

      {(error || switchError) && (
        <p role="alert" className="rounded-xl bg-coral-50 p-4 text-sm text-coral-700">
          {switchError || error}
        </p>
      )}

      {/* Identity */}
      <section className="rounded-2xl border border-ink-100 bg-white p-6 shadow-card">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-lg font-bold text-white">
            {initials}
          </span>
          <div className="min-w-0">
            <p className="truncate text-base font-semibold text-ink-900">{email || 'Signed in'}</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-sm text-ink-500">
              <ShieldCheck className="h-4 w-4 shrink-0 text-brand-600" />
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
        className="rounded-2xl border border-ink-100 bg-white p-6 shadow-card"
        data-testid="profile-trial"
      >
        <div className="flex items-center gap-2">
          <CalendarClock className="h-5 w-5 text-brand-600" />
          <h2 className="font-display text-lg font-bold">Free trial</h2>
        </div>
        {!trial ? (
          <p className="mt-3 text-sm text-ink-500">
            We could not read your trial status. Refresh to try again.
          </p>
        ) : (
          <>
            <p className="mt-3 text-sm font-semibold text-ink-900" data-testid="profile-trial-label">
              {trialLabel(trial)}
            </p>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <dt className="text-ink-500">Trial length</dt>
                <dd className="font-semibold text-ink-800">{trial.trialDays} days</dd>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <dt className="text-ink-500">Started</dt>
                <dd className="font-semibold text-ink-800">
                  {trial.trialStartedAt
                    ? new Date(trial.trialStartedAt).toLocaleDateString()
                    : '—'}
                </dd>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <dt className="text-ink-500">Ends</dt>
                <dd className="font-semibold text-ink-800">
                  {trial.trialEndsAt ? new Date(trial.trialEndsAt).toLocaleDateString() : '—'}
                </dd>
              </div>
            </dl>
            <p className="mt-4 text-xs text-ink-500">
              Your trial starts the day you register and runs for {trial.trialDays} days.
              The dates are set on the server and cannot be changed from this device.
            </p>
          </>
        )}
      </section>

      {/* Store access — personal, read + switch. */}
      <section className="rounded-2xl border border-ink-100 bg-white p-6 shadow-card">
        <div className="flex items-center gap-2">
          <StoreIcon className="h-5 w-5 text-brand-600" />
          <h2 className="font-display text-lg font-bold">Store access</h2>
        </div>
        <p className="mt-2 text-sm text-ink-500">
          Every store your account can open. Switching changes which store the
          schedule and checklists show.
        </p>

        {loading ? (
          <p className="mt-4 text-sm text-ink-500" role="status">
            Loading stores…
          </p>
        ) : stores.length === 0 ? (
          <p className="mt-4 text-sm text-ink-500">
            No store access yet. Ask your store owner for an invitation.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-ink-100">
            {stores.map((store) => {
              const isActive = store.owner_user_id === activeStore?.owner_user_id;
              const busy = switching && pending === store.owner_user_id;
              return (
                <li key={store.owner_user_id} className="flex flex-wrap items-center gap-3 py-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50">
                    <Building2 className="h-4 w-4 text-brand-600" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink-800">{store.name}</p>
                    <p className="text-xs capitalize text-ink-500">
                      {store.role === 'owner' ? 'You own this store' : 'Manager access'}
                    </p>
                  </div>
                  {isActive ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
                      <Check className="h-3.5 w-3.5" />
                      Active
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={switching}
                      onClick={() => void choose(store.owner_user_id)}
                      className="rounded-xl border border-ink-200 px-3 py-1.5 text-xs font-semibold text-ink-700 transition hover:bg-ink-50 disabled:opacity-50"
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
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-ink-200 px-4 py-2 text-sm font-semibold text-ink-700 transition hover:bg-ink-50"
          >
            <Settings2 className="h-4 w-4" />
            Store settings
          </button>
        )}
      </section>

      {/* Account */}
      <section className="rounded-2xl border border-ink-100 bg-white p-6 shadow-card">
        <h2 className="font-display text-lg font-bold">Account</h2>
        <dl className="mt-4 space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <dt className="text-ink-500">Email</dt>
            <dd className="font-semibold text-ink-800">{email || '—'}</dd>
          </div>
        </dl>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-ink-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-ink-800"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </section>
    </div>
  );
}
