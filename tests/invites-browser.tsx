/* eslint-disable react-refresh/only-export-components -- test harness, not an app module */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from '../src/lib/auth';
import { StoreProvider } from '../src/lib/store-context';
import { useStore } from '../src/lib/useStore';
import type { StoreState } from '../src/lib/store-state';
import JoinByCode from '../src/pages/JoinByCode';
import JoinStore from '../src/pages/JoinStore';
import InvitationPrompt from '../src/components/dashboard/InvitationPrompt';

// Test-only mocks never connect to a Supabase project or load environment files.
const state = window as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean; authMock: unknown; inviteResults: string[] };
state.IS_REACT_ACT_ENVIRONMENT = true;

let storeContext: StoreState;
let root: Root;
let pathname = '';
let calls: { name: string; payload: unknown }[] = [];
let rpcError: string | null = null;
const acceptedCodes = new Set<string>();
const user = { id: 'invitee-user', email: 'invitee@example.invalid' };

function Probe() {
  storeContext = useStore() as StoreState;
  pathname = useLocation().pathname;
  return null;
}
function assert(condition: unknown, label: string) { if (!condition) throw new Error(label); }

const PENDING = [{
  invitation_id: 'inv-1',
  owner_user_id: 'owner-1',
  store_name: "Other Person's Store",
  owner_name: 'Other Person',
  invited_email: 'invitee@example.invalid',
  short_code: 'K7QM3P',
  expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  created_at: new Date().toISOString(),
  already_member: false,
}];

async function mount(route: string, opts: { signedIn?: boolean; pending?: unknown[] } = {}) {
  if (root) await act(async () => root.unmount());
  calls = []; rpcError = null; acceptedCodes.clear();
  const pending = opts.pending ?? PENDING;
  const record = async (name: string, payload: unknown) => {
    calls.push({ name, payload });
    if (rpcError) return { error: { message: rpcError } };
    if (name === 'list_my_pending_invitations') {
      // Mirror the server: an accepted invitation is no longer pending.
      return { error: null, data: pending.filter((p) => !acceptedCodes.has((p as { short_code: string }).short_code)) };
    }
    if (name === 'lookup_store_invitation') {
      const code = (payload as { p_code: string }).p_code;
      const hit = pending.find((p) => (p as { short_code: string }).short_code === code);
      if (!hit) return { error: { message: 'invalid_or_expired_invitation' }, data: null };
      return { error: null, data: { ...(hit as object), already_member: false } };
    }
    if (name === 'accept_store_invitation_by_code') {
      acceptedCodes.add((payload as { p_code: string }).p_code);
      return { error: null, data: { owner_user_id: 'owner-1', role: 'manager', store_name: "Other Person's Store" } };
    }
    if (name === 'accept_store_invitation') {
      return { error: null, data: { owner_user_id: 'owner-1', role: 'manager', store_name: "Other Person's Store" } };
    }
    if (name === 'get_my_stores') {
      return { error: null, data: [
        { owner_user_id: 'invitee-user', role: 'owner', is_active: true, name: "Invitee's Store" },
        { owner_user_id: 'owner-1', role: 'manager', is_active: false, name: "Other Person's Store" },
      ] };
    }
    return { error: null, data: null };
  };
  state.authMock = { auth: {
    getSession: () => Promise.resolve({
      data: { session: opts.signedIn ? { user } : null }, error: null,
    }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => ({ error: null }),
  }, rpc: record };

  root = createRoot(document.getElementById('root')!);
  await act(async () => root.render(
    <MemoryRouter initialEntries={[route]}>
      <AuthProvider>
        <StoreProvider>
          <Probe />
          <Routes>
            <Route path="/join" element={<JoinStore />} />
            <Route path="/join-code" element={<JoinByCode />} />
            <Route path="/app/team" element={<p>Team page</p>} />
            <Route path="/app" element={<p>Dashboard</p>} />
          </Routes>
          {/* The prompt is mounted outside the routes in the real AppLayout. */}
          <InvitationPrompt />
        </StoreProvider>
      </AuthProvider>
    </MemoryRouter>,
  ));
}

async function input(id: string, value: string) {
  await act(async () => {
    const el = document.getElementById(id) as HTMLInputElement;
    assert(el, `input ${id} exists`);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function submit() {
  await act(async () => {
    document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}
async function click(text: string) {
  await act(async () => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
    assert(btn, `button "${text}" exists`);
    btn!.click();
  });
}

const results: string[] = [];
async function test(name: string, run: () => Promise<void>) {
  try { await run(); results.push('PASS ' + name); }
  catch (err) { results.push('FAIL ' + name + ': ' + (err as Error).message); }
}

// --- the short code page -------------------------------------------------
await test('short code page rejects an invalid code shape', async () => {
  await mount('/join-code', { signedIn: true });
  await input('invite-code', 'ZZ');
  const disabled = (document.querySelector('form button[type=submit]') as HTMLButtonElement).disabled;
  assert(disabled, 'submit disabled for incomplete code');
});

await test('short code page previews the store then accepts it', async () => {
  await mount('/join-code', { signedIn: true });
  await input('invite-code', 'K7QM3P');
  await submit();
  assert(document.body.textContent?.includes("Other Person's Store"), 'store name shown in preview');
  assert(document.body.textContent?.includes('Other Person'), 'owner name shown in preview');
  await click('Join');
  const acceptCall = calls.find((c) => c.name === 'accept_store_invitation_by_code');
  assert(acceptCall, 'accept by code invoked');
  assert((acceptCall!.payload as { p_code: string }).p_code === 'K7QM3P', 'code forwarded');
});

await test('short code page shows a friendly message for an unknown code', async () => {
  await mount('/join-code', { signedIn: true });
  await input('invite-code', 'ZZZZZZ');
  await submit();
  const text = document.body.textContent ?? '';
  assert(text.includes('no longer valid'), 'human message, not the raw code');
  assert(!text.includes('invalid_or_expired_invitation'), 'raw error not leaked');
});

await test('short code page explains a wrong email in plain language', async () => {
  await mount('/join-code', { signedIn: true });
  rpcError = 'invitation_email_mismatch';
  await input('invite-code', 'K7QM3P');
  await submit();
  const text = document.body.textContent ?? '';
  assert(text.includes('different email address'), 'email mismatch explained');
  assert(!text.includes('invitation_email_mismatch'), 'raw error not leaked');
});

// --- the invitation link page --------------------------------------------
await test('join page keeps the invite token in ?next= for sign in', async () => {
  await mount('/join?token=invite-token', { signedIn: false });
  const link = document.querySelector('a[href*="next="]') as HTMLAnchorElement;
  assert(link, 'sign-in link exists');
  const next = new URL(link.href, location.origin).searchParams.get('next');
  assert(next === '/join?token=invite-token', `token preserved in next, got ${next}`);
  assert(!link.href.includes('redirect='), 'legacy redirect param is gone');
});

await test('join page accepts an invitation for a signed-in account', async () => {
  await mount('/join?token=invite-token', { signedIn: true });
  await click('Accept invitation');
  const acceptCall = calls.find((c) => c.name === 'accept_store_invitation');
  assert(acceptCall, 'accept invoked');
  assert((acceptCall!.payload as { p_token: string }).p_token === 'invite-token', 'token forwarded');
  assert(pathname === '/app', 'navigates into the app');
});

await test('accepting keeps the account own store and adds the new one', async () => {
  await mount('/join?token=invite-token', { signedIn: true });
  await click('Accept invitation');
  const owners = storeContext.stores.map((s) => s.owner_user_id);
  assert(owners.includes('invitee-user'), 'own store retained');
  assert(owners.includes('owner-1'), 'joined store added');
  assert(storeContext.activeStore?.owner_user_id === 'invitee-user', 'own store stays active');
});

// --- the in-app prompt ----------------------------------------------------
await test('in-app prompt appears when a pending invitation exists', async () => {
  await mount('/app/team', { signedIn: true });
  assert(document.body.textContent?.includes('You have a store invitation'), 'prompt shown');
  assert(document.body.textContent?.includes("Other Person's Store"), 'store named');
});

await test('in-app prompt stays hidden when there are no invitations', async () => {
  await mount('/app/team', { signedIn: true, pending: [] });
  assert(!document.body.textContent?.includes('You have a store invitation'), 'prompt hidden');
});

await test('in-app prompt accepts and clears the invitation', async () => {
  await mount('/app/team', { signedIn: true });
  await click('Join as manager');
  const acceptCall = calls.find((c) => c.name === 'accept_store_invitation_by_code');
  assert(acceptCall, 'accept invoked from the prompt');
  assert(!document.body.textContent?.includes('You have a store invitation'), 'prompt dismissed after accept');
});

await test('in-app prompt can be dismissed by hand', async () => {
  await mount('/app/team', { signedIn: true });
  await act(async () => {
    (document.querySelector('button[aria-label="Dismiss invitations"]') as HTMLButtonElement).click();
  });
  assert(!document.body.textContent?.includes('You have a store invitation'), 'prompt hidden after dismiss');
});

await test('in-app prompt does not open for a signed-out visitor', async () => {
  await mount('/app/team', { signedIn: false });
  assert(!document.body.textContent?.includes('You have a store invitation'), 'no prompt without a session');
});

await test('in-app prompt stays out of the way on the join screens', async () => {
  await mount('/join-code', { signedIn: true });
  assert(!document.body.textContent?.includes('You have a store invitation'), 'no prompt on the code page');
  await mount('/join?token=invite-token', { signedIn: true });
  assert(!document.body.textContent?.includes('You have a store invitation'), 'no prompt on the link page');
});

state.inviteResults = results;
document.getElementById('results')!.textContent = results.join('\n');

// Visual mode: ?scene=<name> mounts one scenario and leaves it on screen so
// the UI can be inspected and screenshotted.
const scene = new URLSearchParams(location.search).get('scene');
if (scene) {
  const scenes: Record<string, () => Promise<void>> = {
    'code': async () => {
      await mount('/join-code', { signedIn: true });
      await input('invite-code', 'K7QM3P');
      await submit();
    },
    'code-empty': async () => { await mount('/join-code', { signedIn: true }); },
    'code-error': async () => {
      await mount('/join-code', { signedIn: true });
      rpcError = 'invitation_email_mismatch';
      await input('invite-code', 'K7QM3P');
      await submit();
    },
    'prompt': async () => { await mount('/app/team', { signedIn: true }); },
    'link': async () => { await mount('/join?token=invite-token', { signedIn: false }); },
  };
  await scenes[scene]?.();
}