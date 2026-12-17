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
  return <main className="min-h-screen bg-ink-50 px-4 py-16 font-sans text-ink-800">
    <section className="mx-auto max-w-lg rounded-2xl border border-ink-100 bg-white p-6 shadow-card sm:p-8">
      <Link to="/" className="font-display text-xl font-bold text-brand-900">Shiftly</Link>
      <h1 className="mt-8 font-display text-2xl font-bold">Join your store</h1>
      <p className="mt-3 text-sm text-ink-600">Accept an owner’s invitation to manage their team, schedules, and checklists using your own account.</p>
      {!token ? <p role="alert" className="mt-5 text-sm text-coral-700">This invitation is missing its token. Ask your store owner for the complete link.</p>
        : loading ? <p className="mt-5" role="status">Checking your account…</p>
        : !user ? <><p className="mt-5 text-sm text-ink-600">Sign in or create an account with the email address your owner invited. Your invitation will be kept.</p><div className="mt-5 flex flex-wrap gap-3"><Link to={`/login?next=${encodeURIComponent(returnTo)}`} className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white">Sign in</Link><Link to={`/signup?next=${encodeURIComponent(returnTo)}`} className="rounded-xl border border-ink-200 px-4 py-2 text-sm font-semibold">Create account</Link></div></>
        : <><p className="mt-5 break-words text-sm text-ink-600">Signed in as <strong>{user.email}</strong>. Only the invited email can accept this link. Joining adds manager access to that store; you can switch between stores at any time.</p><button disabled={busy} onClick={() => void accept()} className="mt-5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Joining…' : 'Accept invitation'}</button><button disabled={busy} onClick={() => void signOut().catch(() => setError('Could not sign out. Please retry.'))} className="ml-4 mt-3 text-sm text-brand-700">Use another account</button></>}
      {error && <p role="alert" className="mt-5 text-sm text-coral-700">{error}</p>}
      <p className="mt-6 text-sm text-ink-500">
        Got a short code instead of a link?{' '}
        <Link to="/join-code" className="font-semibold text-brand-700">Enter your invitation code</Link>
      </p>
    </section>
  </main>;
}
