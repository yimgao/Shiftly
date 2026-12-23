import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/useAuth';
import { useStore } from '@/lib/useStore';
import { getSupabase } from '@/lib/supabase';
import { parseStoreIdentity } from '@/lib/store-state';
import { invitationErrorMessage } from '@/lib/invitations';

export default function JoinStore() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { user, loading, signOut } = useAuth();
  const { stores, refreshStore } = useStore();
  // The store list is refreshed asynchronously, so the render closure is stale
  // right after refreshStore() resolves. Keep the newest list in a ref.
  const storesRef = useRef(stores);
  useEffect(() => { storesRef.current = stores; }, [stores]);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The login and signup pages read `?next=`, so the invitation token has to
  // travel in that parameter or it is lost on sign in.
  const returnTo = `/join?token=${encodeURIComponent(token)}`;
  const accept = async () => {
    if (!user || !token || busy) return;
    setBusy(true);
    setError(null);
    try {
      const client = getSupabase();
      if (!client) throw new Error('Store connection is unavailable. Please try again later.');
      const result = await client.rpc('accept_store_invitation', { p_token: token });
      if (result.error) throw new Error(result.error.message);
      const accepted = parseStoreIdentity(result.data);
      // Accepting adds the store to the account but deliberately leaves the
      // active store alone, so verify membership through the store LIST, not
      // through whichever store happens to be active.
      await refreshStore();
      const joined = storesRef.current.some((s) => s.owner_user_id === accepted.owner_user_id);
      if (!joined) {
        throw new Error('Membership could not be verified. Reload this invitation to try again.');
      }
      navigate('/app', { replace: true });
    } catch (err) {
      setError(invitationErrorMessage(err, 'Could not accept this invitation.'));
    } finally { setBusy(false); }
  };
  return <main className="min-h-screen bg-bone dark:bg-[#171512] px-4 py-16 font-sans text-coal dark:text-[#F5F0E6]">
    <section className="mx-auto max-w-lg rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft sm:p-8">
      <Link to="/" className="font-display text-xl font-bold text-coal dark:text-[#F5F0E6]">Shiftly</Link>
      <h1 className="mt-8 font-display text-2xl font-bold">Join your store</h1>
      <p className="mt-3 text-sm text-coal-soft dark:text-[#C9C0AE]">Accept an owner’s invitation to manage their team, schedules, and checklists using your own account.</p>
      {!token ? <p role="alert" className="mt-5 rounded-xl bg-ember-soft dark:bg-[#3A2A1E] px-4 py-3 text-sm font-medium text-ember-deep dark:text-[#FFB37E]">This invitation is missing its token. Ask your store owner for the complete link.</p>
        : loading ? <p className="mt-5" role="status">Checking your account…</p>
        : !user ? <><p className="mt-5 text-sm text-coal-soft dark:text-[#C9C0AE]">Sign in or create an account with the email address your owner invited. Your invitation will be kept.</p><div className="mt-5 flex flex-wrap gap-3"><Link to={`/login?next=${encodeURIComponent(returnTo)}`} className="inline-flex min-h-[44px] items-center rounded-full bg-indigo2-dark px-5 py-2 text-sm font-semibold text-white shadow-soft transition hover:bg-indigo2">Sign in</Link><Link to={`/signup?next=${encodeURIComponent(returnTo)}`} className="inline-flex min-h-[44px] items-center rounded-full border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-5 py-2 text-sm font-semibold text-coal dark:text-[#F5F0E6] transition hover:border-indigo2 hover:text-indigo2-dark dark:hover:text-[#9DB4FF]">Create account</Link></div></>
        : <><p className="mt-5 break-words text-sm text-coal-soft dark:text-[#C9C0AE]">Signed in as <strong>{user.email}</strong>. Only the invited email can accept this link. Joining adds manager access to that store; you can switch between stores at any time.</p><button disabled={busy} onClick={() => void accept()} className="mt-5 inline-flex min-h-[44px] items-center rounded-full bg-indigo2-dark px-5 py-2 text-sm font-semibold text-white shadow-soft transition hover:bg-indigo2 disabled:opacity-50">{busy ? 'Joining…' : 'Accept invitation'}</button><button disabled={busy} onClick={() => void signOut().catch(() => setError('Could not sign out. Please retry.'))} className="ml-4 mt-3 min-h-[44px] text-sm font-semibold text-indigo2-dark dark:text-[#9DB4FF]">Use another account</button></>}
      {error && <p role="alert" className="mt-5 rounded-xl bg-ember-soft dark:bg-[#3A2A1E] px-4 py-3 text-sm font-medium text-ember-deep dark:text-[#FFB37E]">{error}</p>}
      <p className="mt-6 text-sm text-coal-soft dark:text-[#C9C0AE]">
        Got a short code instead of a link?{' '}
        <Link to="/join-code" className="font-semibold text-indigo2-dark dark:text-[#9DB4FF]">Enter your invitation code</Link>
      </p>
    </section>
  </main>;
}
