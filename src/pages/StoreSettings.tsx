import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy, Store as StoreIcon, Users } from 'lucide-react';
import { useStore } from '@/lib/useStore';
import { getSupabase } from '@/lib/supabase';

type Member = { user_id: string; email: string; role: 'owner' | 'manager' };
type Invitation = { token: string; email: string; expires_at: string; short_code: string | null };
const button = 'min-h-[44px] shrink-0 rounded-full bg-indigo2-dark px-5 py-2 text-sm font-bold text-white transition hover:bg-indigo2-dark/90 disabled:opacity-50';

export default function StoreSettings() {
  const { ownerUserId, role, loading: storeLoading, error: storeError, activeStore, refreshStore } = useStore();
  const [members, setMembers] = useState<Member[]>([]);
  const [email, setEmail] = useState('');
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [storeName, setStoreName] = useState('');
  const loadMembers = useCallback(async () => {
    if (!ownerUserId || role !== 'owner') throw new Error('Only store owners can manage access.');
    const client = getSupabase();
    if (!client) throw new Error('Store connection is unavailable.');
    const result = await client.rpc('list_store_members');
    if (result.error) throw new Error(result.error.message);
    if (!Array.isArray(result.data)) throw new Error('Could not read store members.');
    const rows = result.data as Member[];
    setMembers(rows);
    return rows;
  }, [ownerUserId, role]);
  useEffect(() => {
    if (role !== 'owner') { setLoading(false); return; }
    setLoading(true);
    void loadMembers().catch((err: Error) => setError(err.message)).finally(() => setLoading(false));
  }, [loadMembers, role]);
  useEffect(() => {
    setStoreName(activeStore?.name ?? '');
  }, [activeStore]);
  const saveStoreName = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !ownerUserId || role !== 'owner') return;
    const next = storeName.trim();
    if (!next) { setError('Store name cannot be empty.'); return; }
    setBusy(true); setError(null); setMessage('');
    try {
      const client = getSupabase();
      if (!client) throw new Error('Store connection is unavailable.');
      const { error: writeError } = await client
        .from('store_names')
        .upsert({ owner_user_id: ownerUserId, name: next }, { onConflict: 'owner_user_id' });
      if (writeError) throw new Error(writeError.message);
      await refreshStore();
      setMessage('Store name updated.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update the store name.'); }
    finally { setBusy(false); }
  };
  const createInvitation = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || loading || storeLoading || storeError || !ownerUserId || role !== 'owner') return;
    setBusy(true); setError(null); setMessage(''); setInvitation(null);
    try {
      const client = getSupabase();
      if (!client) throw new Error('Store connection is unavailable.');
      const result = await client.rpc('create_store_invitation', { p_email: email.trim() });
      if (result.error) throw new Error(result.error.message);
      const row = Array.isArray(result.data) ? result.data[0] : result.data;
      if (!row?.token || !row.email || !row.expires_at) throw new Error('The invitation response was incomplete. Please retry.');
      setInvitation(row as Invitation);
      setMessage(row.short_code
        ? 'Invitation created. Share the short code or the private link with the invited email. No email has been sent.'
        : 'Invitation created. Copy the link and send it privately to the invited email. No email has been sent.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not create invitation.'); }
    finally { setBusy(false); }
  };
  const remove = async (userId: string) => {
    if (busy || !ownerUserId || role !== 'owner' || userId === ownerUserId) return;
    setBusy(true); setError(null); setMessage('');
    try {
      const client = getSupabase();
      if (!client) throw new Error('Store connection is unavailable.');
      const result = await client.rpc('remove_store_member', { p_member_user_id: userId });
      if (result.error) throw new Error(result.error.message);
      const remaining = await loadMembers();
      if (remaining.some((member) => member.user_id === userId)) throw new Error('Removal could not be verified. Refresh members before trying again.');
      setRemoveId(null); setMessage('Manager access removed.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not remove manager.'); }
    finally { setBusy(false); }
  };
  if (role !== 'owner') return <section className="rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft"><h1 className="font-display text-2xl font-bold">Store settings</h1><p className="mt-3 text-sm text-coal-soft dark:text-[#C9C0AE]">Only the store owner can change the store name or manage members. Your own stores are listed in <a href="/app/profile" className="font-semibold text-indigo2-dark dark:text-[#9DB4FF]">Profile</a>.</p></section>;
  const invitationUrl = invitation ? `${window.location.origin}/join?token=${encodeURIComponent(invitation.token)}` : '';
  return <div className="mx-auto max-w-3xl space-y-6">
    <header><h1 className="font-display text-2xl font-bold text-coal dark:text-[#F5F0E6]">Store settings</h1><p className="mt-2 text-sm text-coal-soft dark:text-[#C9C0AE]">Manage <span className="font-semibold text-coal dark:text-[#F5F0E6]">{activeStore?.name ?? 'this store'}</span> — its name and who can access it.</p></header>
    {(error || storeError) && <p role="alert" className="rounded-xl bg-ember-soft dark:bg-[#3A2A1E] p-4 text-sm text-ember-deep dark:text-[#FFB37E]">{error || storeError}</p>}
    {message && <p role="status" className="rounded-xl bg-pastel-info dark:bg-[#232A44] p-4 text-sm text-indigo2-dark dark:text-[#9DB4FF]">{message}</p>}
    <section className="rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft">
      <div className="flex items-center gap-2"><StoreIcon className="h-5 w-5 text-indigo2-dark dark:text-[#9DB4FF]"/><h2 className="font-display text-lg font-bold">Store name</h2></div><p className="mt-2 text-sm text-coal-soft dark:text-[#C9C0AE]">Managers see this name in the store switcher so they know which store they are working in.</p>
      <form onSubmit={(event) => void saveStoreName(event)} className="mt-5 space-y-3"><label htmlFor="store-name" className="block text-sm font-semibold">Name</label><div className="flex flex-col gap-3 sm:flex-row"><input id="store-name" type="text" required maxLength={80} value={storeName} onChange={(event) => setStoreName(event.target.value)} placeholder="Yardkoo Cafe" disabled={busy} className="min-w-0 flex-1 rounded-xl border border-bone-line dark:border-[#35302A] px-3 py-2 text-sm outline-none focus:border-indigo2-dark focus:ring-2 focus:ring-indigo2/30"/><button disabled={busy} className={button}>{busy ? 'Working…' : 'Save name'}</button></div></form>
    </section>
    <section className="rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft">
      <h2 className="font-display text-lg font-bold">Invite a manager</h2><p className="mt-2 text-sm text-coal-soft dark:text-[#C9C0AE]">Managers can edit shared store data, but cannot manage account access. Invitations are tied to the recipient’s email.</p>
      <form onSubmit={(event) => void createInvitation(event)} className="mt-5 space-y-3"><label htmlFor="manager-email" className="block text-sm font-semibold">Manager email</label><div className="flex flex-col gap-3 sm:flex-row"><input id="manager-email" type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="manager@example.com" disabled={busy} className="min-w-0 flex-1 rounded-xl border border-bone-line dark:border-[#35302A] px-3 py-2 text-sm outline-none focus:border-indigo2-dark focus:ring-2 focus:ring-indigo2/30"/><button disabled={busy || loading || storeLoading || !!storeError} className={button}>{busy ? 'Working…' : 'Create invitation'}</button></div></form>
      {invitation && <div className="mt-5 rounded-card border border-bone-line dark:border-[#35302A] bg-pastel-invite dark:bg-[#3A2A1E] p-4">
        <p className="break-words text-sm">For {invitation.email} · expires {new Date(invitation.expires_at).toLocaleString()}</p>
        {invitation.short_code && <div className="mt-4">
          <label htmlFor="invitation-code" className="block text-xs font-semibold">Short code</label>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <input id="invitation-code" readOnly value={invitation.short_code} onFocus={(event) => event.target.select()} className="min-h-[44px] w-36 rounded-lg border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-2 text-center font-mono text-xl font-bold tracking-[0.25em] text-ember-deep dark:text-[#FFB37E] uppercase"/>
            <button type="button" onClick={() => void (navigator.clipboard ? navigator.clipboard.writeText(invitation.short_code ?? '') : Promise.reject(new Error('Clipboard unavailable'))).then(() => setMessage('Short code copied.')).catch(() => setMessage('Select the short code above and copy it manually.'))} className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-indigo2-dark dark:text-[#9DB4FF]"><Copy className="h-4 w-4"/>Copy code</button>
          </div>
          <p className="mt-2 text-xs text-coal-soft dark:text-[#C9C0AE]">Your manager can type this code at <span className="font-semibold">/join-code</span>. It only works for the invited email address.</p>
        </div>}
        <label htmlFor="invitation-url" className="mt-4 block text-xs font-semibold">Private invitation link</label><input id="invitation-url" readOnly value={invitationUrl} onFocus={(event) => event.target.select()} className="mt-1 w-full min-w-0 rounded-lg border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-2 text-sm"/><button type="button" onClick={() => void (navigator.clipboard ? navigator.clipboard.writeText(invitationUrl) : Promise.reject(new Error('Clipboard unavailable'))).then(() => setMessage('Invitation link copied.')).catch(() => setMessage('Select the invitation link above and copy it manually.'))} className="mt-3 inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-indigo2-dark dark:text-[#9DB4FF]"><Copy className="h-4 w-4"/>Copy link</button></div>}
    </section>
    <section className="rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft"><div className="flex items-center gap-2"><Users className="h-5 w-5 text-indigo2-dark dark:text-[#9DB4FF]"/><h2 className="font-display text-lg font-bold">Store members</h2><button disabled={busy || loading} className="ml-auto min-h-[44px] text-sm font-semibold text-indigo2-dark dark:text-[#9DB4FF]" onClick={() => { setError(null); setLoading(true); void loadMembers().catch((err: Error) => setError(err.message)).finally(() => setLoading(false)); }}>Refresh</button></div>
      {loading ? <p className="mt-4 text-sm" role="status">Loading members…</p> : <ul className="mt-4 divide-y divide-bone-line dark:divide-[#35302A]">{members.map((member) => <li key={member.user_id} className="flex flex-wrap items-center gap-3 py-4"><div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{member.email}</p><p className="text-xs capitalize text-coal-soft dark:text-[#C9C0AE]">{member.role}</p></div>{member.role === 'manager' && (removeId === member.user_id ? <div className="flex flex-wrap items-center gap-3"><span className="text-xs text-coal-soft dark:text-[#C9C0AE]">Remove access?</span><button disabled={busy} onClick={() => void remove(member.user_id)} className="text-sm font-semibold text-ember-deep dark:text-[#FFB37E]">Confirm removal</button><button disabled={busy} onClick={() => setRemoveId(null)} className="text-sm text-coal-soft dark:text-[#C9C0AE]">Cancel</button></div> : <button disabled={busy} onClick={() => setRemoveId(member.user_id)} className="text-sm font-semibold text-ember-deep dark:text-[#FFB37E]">Remove</button>)}</li>)}</ul>}
    </section>
  </div>;
}
