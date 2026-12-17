import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bell, X } from 'lucide-react';
import { useAuth } from '@/lib/useAuth';
import { useStore } from '@/lib/useStore';
import {
  acceptInvitationByCode,
  invitationErrorMessage,
  listPendingInvitations,
  type PendingInvitation,
} from '@/lib/invitations';

/**
 * The in-app invitation prompt.
 *
 * It appears when the signed-in account has an invitation addressed to its
 * own email. Accepting adds manager access to that store; the account keeps
 * its own store and keeps viewing it until it chooses to switch.
 */
export default function InvitationPrompt() {
  const { user, loading: authLoading } = useAuth();
  const { refreshStore } = useStore();
  const { pathname } = useLocation();
  const [invitations, setInvitations] = useState<PendingInvitation[]>([]);
  const [dismissed, setDismissed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The join screens already explain the invitation flow, so the prompt would
  // only repeat itself there.
  const onJoinScreen = pathname.startsWith('/join');

  const load = useCallback(async () => {
    if (!user) { setInvitations([]); return; }
    try {
      const rows = await listPendingInvitations();
      setInvitations(rows.filter((row) => !row.already_member));
    } catch {
      // A failed lookup must never block the app; the prompt simply stays shut.
      setInvitations([]);
    }
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    void load();
  }, [authLoading, load]);

  const accept = async (invitation: PendingInvitation) => {
    if (!invitation.short_code || busyId) return;
    setBusyId(invitation.invitation_id);
    setError(null);
    try {
      await acceptInvitationByCode(invitation.short_code);
      await refreshStore();
      setInvitations((rows) => rows.filter((row) => row.invitation_id !== invitation.invitation_id));
    } catch (err) {
      setError(invitationErrorMessage(err, 'Could not accept this invitation.'));
    } finally {
      setBusyId(null);
    }
  };

  if (dismissed || onJoinScreen || invitations.length === 0) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 px-4 pb-4 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:px-0 sm:pb-0">
      <div className="mx-auto max-w-sm rounded-2xl border border-ink-100 bg-white p-4 shadow-card sm:w-96">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <Bell className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-sm font-bold">
              {invitations.length === 1 ? 'You have a store invitation' : `You have ${invitations.length} store invitations`}
            </p>
            <ul className="mt-2 space-y-2">
              {invitations.map((invitation) => (
                <li key={invitation.invitation_id} className="rounded-xl bg-ink-50 p-3">
                  <p className="truncate text-sm font-semibold">{invitation.store_name}</p>
                  <p className="mt-0.5 text-xs text-ink-500">
                    from {invitation.owner_name} · expires {new Date(invitation.expires_at).toLocaleDateString()}
                  </p>
                  <button
                    type="button"
                    onClick={() => void accept(invitation)}
                    disabled={busyId !== null}
                    className="mt-2 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-700 disabled:opacity-50"
                  >
                    {busyId === invitation.invitation_id ? 'Joining…' : 'Join as manager'}
                  </button>
                </li>
              ))}
            </ul>
            {error && <p role="alert" className="mt-2 text-xs text-coral-700">{error}</p>}
            <Link
              to="/join-code"
              className="mt-3 inline-block text-xs font-semibold text-brand-700"
            >
              Enter a code instead
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss invitations"
            className="rounded-lg p-1 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
