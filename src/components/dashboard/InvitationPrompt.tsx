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
      <div className="mx-auto max-w-sm rounded-card border border-bone-line dark:border-[#35302A] bg-pastel-invite dark:bg-[#3A2A1E] p-4 shadow-soft sm:w-96">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-white dark:bg-[#211E1A] text-ember-deep dark:text-[#FFB37E]">
            <Bell className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-sm font-bold text-coal dark:text-[#F5F0E6]">
              {invitations.length === 1 ? 'You have a store invitation' : `You have ${invitations.length} store invitations`}
            </p>
            <ul className="mt-2 space-y-2">
              {invitations.map((invitation) => (
                <li key={invitation.invitation_id} className="rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-3">
                  <p className="truncate text-sm font-semibold text-coal dark:text-[#F5F0E6]">{invitation.store_name}</p>
                  <p className="mt-0.5 text-xs text-coal-soft dark:text-[#C9C0AE]">
                    from {invitation.owner_name} · expires {new Date(invitation.expires_at).toLocaleDateString()}
                  </p>
                  <button
                    type="button"
                    onClick={() => void accept(invitation)}
                    disabled={busyId !== null}
                    className="mt-2 inline-flex min-h-[44px] items-center rounded-full bg-indigo2-dark px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo2 disabled:opacity-50"
                  >
                    {busyId === invitation.invitation_id ? 'Joining…' : 'Join as manager'}
                  </button>
                </li>
              ))}
            </ul>
            {error && <p role="alert" className="mt-2 rounded-lg bg-ember-soft dark:bg-[#3A2A1E] px-2 py-1 text-xs font-medium text-ember-deep dark:text-[#FFB37E]">{error}</p>}
            <Link
              to="/join-code"
              className="mt-3 inline-flex min-h-[44px] items-center text-xs font-semibold text-indigo2-dark dark:text-[#9DB4FF] hover:underline"
            >
              Enter a code instead
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss invitations"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-coal-faint dark:text-[#9A917F] transition hover:bg-white dark:hover:bg-[#211E1A] hover:text-coal dark:hover:text-[#F5F0E6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
