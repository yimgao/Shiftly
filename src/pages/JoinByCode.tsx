import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, KeyRound } from 'lucide-react';
import { useAuth } from '@/lib/useAuth';
import { useStore } from '@/lib/useStore';
import {
  acceptInvitationByCode,
  invitationErrorMessage,
  isValidShortCode,
  lookupInvitation,
  normalizeShortCode,
  SHORT_CODE_LENGTH,
  type InvitationPreview,
} from '@/lib/invitations';

/**
 * Enter an invitation code.
 *
 * Two audiences land here:
 *  - a signed-in person who was given a 6-character code to type in, and
 *  - a signed-out person who follows /join-code from a shared link.
 *
 * The code only resolves for the account whose email the invitation was sent
 * to; the server enforces that, so there is nothing to guess here.
 */
export default function JoinByCode() {
  const { user, loading: authLoading } = useAuth();
  const { refreshStore } = useStore();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = isValidShortCode(code);

  const previewCode = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const found = await lookupInvitation(code);
      if (!found) throw new Error('invalid_or_expired_invitation');
      setPreview(found);
    } catch (err) {
      setPreview(null);
      setError(invitationErrorMessage(err, 'Could not look up that code.'));
    } finally {
      setBusy(false);
    }
  };

  const accept = async () => {
    if (busy || !preview) return;
    setBusy(true);
    setError(null);
    try {
      await acceptInvitationByCode(preview.short_code ?? code);
      // Re-read the membership list so the new store appears in the switcher.
      await refreshStore();
      navigate('/app/team', { replace: true });
    } catch (err) {
      setError(invitationErrorMessage(err, 'Could not accept this invitation.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-bone dark:bg-[#171512] px-4 py-16 font-sans text-coal dark:text-[#F5F0E6]">
      <section className="mx-auto max-w-lg rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft sm:p-8">
        <Link to="/" className="font-display text-xl font-bold text-coal dark:text-[#F5F0E6]">Shiftly</Link>
        <h1 className="mt-8 font-display text-2xl font-bold">Enter your invitation code</h1>
        <p className="mt-3 text-sm text-coal-soft dark:text-[#C9C0AE]">
          Your store owner gave you a {SHORT_CODE_LENGTH}-character code. Type it below to see the store
          you are joining.
        </p>

        <form onSubmit={(event) => void previewCode(event)} className="mt-6 space-y-3">
          <label htmlFor="invite-code" className="block text-sm font-semibold">Invitation code</label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              id="invite-code"
              type="text"
              inputMode="text"
              autoComplete="one-time-code"
              spellCheck={false}
              maxLength={SHORT_CODE_LENGTH}
              value={code}
              onChange={(event) => setCode(normalizeShortCode(event.target.value))}
              placeholder="e.g. K7QM3P"
              disabled={busy}
              aria-describedby={error ? 'invite-code-error' : undefined}
              className="min-w-0 flex-1 rounded-xl border min-h-[48px] border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-3 py-2 text-coal dark:text-[#F5F0E6] placeholder-coal-faint dark:placeholder-[#9A917F] text-center font-mono text-lg tracking-[0.3em] uppercase outline-none focus:border-indigo2 focus:ring-2 focus:ring-indigo2/25 sm:text-left"
            />
            <button
              type="submit"
              disabled={busy || !canSubmit}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-indigo2-dark px-5 py-2 text-sm font-semibold text-white shadow-soft transition hover:bg-indigo2 disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {busy ? 'Checking…' : 'Find store'}
            </button>
          </div>
          <p className="text-xs text-coal-soft dark:text-[#C9C0AE]">
            {SHORT_CODE_LENGTH} characters. The letter O and the number 0 are not used.
          </p>
        </form>

        {error && (
          <p id="invite-code-error" role="alert" className="mt-5 rounded-xl bg-ember-soft dark:bg-[#3A2A1E] px-4 py-3 text-sm font-medium text-ember-deep dark:text-[#FFB37E]">
            {error}
          </p>
        )}

        {preview && (
          <div className="mt-6 rounded-card border border-bone-line dark:border-[#35302A] bg-pastel-invite dark:bg-[#3A2A1E] p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-ember-deep dark:text-[#FFB37E]">You are joining</p>
            <p className="mt-1 font-display text-lg font-bold">{preview.store_name}</p>
            <p className="mt-1 text-sm text-coal-soft dark:text-[#C9C0AE]">
              Owned by {preview.owner_name} · expires {new Date(preview.expires_at).toLocaleString()}
            </p>
            {preview.already_member ? (
              <p className="mt-4 text-sm text-coal-soft dark:text-[#C9C0AE]">
                You already have access to this store. Find it in the store switcher at the top of the app.
              </p>
            ) : (
              <button
                type="button"
                onClick={() => void accept()}
                disabled={busy}
                className="mt-4 inline-flex min-h-[48px] items-center gap-2 rounded-full bg-indigo2-dark px-5 py-2 text-sm font-semibold text-white shadow-soft transition hover:bg-indigo2 disabled:opacity-50"
              >
                Join {preview.store_name}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        <p className="mt-6 text-sm text-coal-soft dark:text-[#C9C0AE]">
          Have the full invitation link instead?{' '}
          <Link to="/join" className="font-semibold text-indigo2-dark dark:text-[#9DB4FF]">Open the invitation</Link>
        </p>
        {authLoading && <p className="mt-2 text-xs text-coal-soft dark:text-[#C9C0AE]">Checking your account…</p>}
        {!authLoading && !user && (
          <p className="mt-2 text-xs text-coal-soft dark:text-[#C9C0AE]">
            You need to be signed in with the invited email address to use a code.
          </p>
        )}
      </section>
    </main>
  );
}
