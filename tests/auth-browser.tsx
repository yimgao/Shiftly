import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from '../src/lib/auth';
import { useAuth } from '../src/lib/useAuth';
import Login from '../src/pages/Login';
import AuthRecovery from '../src/pages/AuthRecovery';
import RecoveryGate from '../src/pages/RecoveryGate';
import type { AuthState } from '../src/lib/auth-context';

// Test-only mocks never connect to a Supabase project or load environment files.
const state = window as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean; authMock: unknown; authResults: string[] };
state.IS_REACT_ACT_ENVIRONMENT = true;
let context: AuthState;
let event: (name: string, session: unknown) => void;
let root: Root;
let calls: { name: string; payload: unknown }[] = [];
let signOutError: unknown = null;
let hold: Promise<unknown> | null = null;
let pathname = '';
const user = { id: 'test-user', email: 'test@example.invalid' };
// This is an executable test fixture, not a hot-reloaded app module.
// eslint-disable-next-line react-refresh/only-export-components
function Probe() { context = useAuth(); pathname = useLocation().pathname; return null; }
function assert(condition: unknown, label: string) { if (!condition) throw new Error(label); }
async function mount(route: string, rejected = false) {
  if (root) await act(async () => root.unmount());
  calls = []; signOutError = null; hold = null;
  const record = async (name: string, payload: unknown) => { calls.push({ name, payload }); if (hold) await hold; return { error: null }; };
  state.authMock = { auth: {
    getSession: () => rejected ? Promise.reject(new Error('offline')) : Promise.resolve({ data: { session: null }, error: null }),
    onAuthStateChange: (cb: typeof event) => { event = cb; return { data: { subscription: { unsubscribe() {} } } }; },
    signOut: async () => ({ error: signOutError }),
    resetPasswordForEmail: (email: string, options: unknown) => record('reset', { email, options }),
    resend: (payload: unknown) => record('resend', payload),
    updateUser: (payload: unknown) => record('update', payload),
    signUp: async (payload: unknown) => { await record('signup', payload); return { error: null, data: { session: null, user: { identities: [] } } }; },
    signInWithPassword: async (payload: unknown) => { await record('signin', payload); event('SIGNED_IN', { user }); return { error: null }; },
  } };
  root = createRoot(document.getElementById('root')!);
  await act(async () => root.render(<MemoryRouter initialEntries={[route]}><AuthProvider><Probe /><RecoveryGate><Routes>
    <Route path="/login" element={<Login />} /><Route path="/signup" element={<Login />} />
    <Route path="/forgot-password" element={<AuthRecovery />} /><Route path="/resend-confirmation" element={<AuthRecovery />} /><Route path="/reset-password" element={<AuthRecovery />} />
    <Route path="/app/schedule" element={<p>Dashboard</p>} /><Route path="/join" element={<p>Join invite</p>} />
  </Routes></RecoveryGate></AuthProvider></MemoryRouter>));
}
async function input(id: string, value: string) {
  await act(async () => { const el = document.getElementById(id) as HTMLInputElement; assert(el, `input ${id} exists`); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
}
async function submit() { await act(async () => { document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }); }
const results: string[] = [];
async function test(name: string, run: () => Promise<void>) { try { await run(); results.push('PASS ' + name); } catch (err) { results.push('FAIL ' + name + ': ' + (err as Error).message); } }
await test('getSession rejection exits loading and exposes retry guidance', async () => {
  await mount('/login', true); assert(!context.loading && context.sessionError, 'session failure handled'); assert(document.querySelector('form'), 'login remains usable');
});
await test('verified sign-in clears persisted demo and preserves invite next', async () => {
  localStorage.setItem('shiftly-demo-mode', '1'); await mount('/login?next=%2Fjoin%3Ftoken%3Dinvite');
  await input('email', 'person@example.invalid'); await input('password', 'test-password'); await submit();
  assert(pathname === '/join', 'invite destination'); assert(!context.demoMode && localStorage.getItem('shiftly-demo-mode') === null, 'demo cleared');
});
await test('signup keeps invite in email redirect and uses non-enumerating notice', async () => {
  await mount('/signup?next=%2Fjoin%3Ftoken%3Dinvite'); await input('email', 'person@example.invalid'); await input('password', 'test-password'); await input('confirm-password', 'test-password'); await submit();
  const payload = calls[0].payload as { options: { emailRedirectTo: string } };
  const url = new URL(payload.options.emailRedirectTo); assert(url.origin === location.origin && url.pathname === '/login' && url.searchParams.get('next') === '/join?token=invite', 'confirmation URL');
  assert(document.body.textContent?.includes('If this address is eligible'), 'generic notice');
});
await test('reset request prevents duplicate submissions and uses correct callback', async () => {
  await mount('/forgot-password'); await input('email', 'person@example.invalid');
  let release!: () => void; hold = new Promise<void>(resolve => { release = resolve; });
  await submit(); await submit(); assert(calls.length === 1, 'single reset request');
  await act(async () => release());
  const payload = calls[0].payload as { options: { redirectTo: string } }; assert(payload.options.redirectTo === location.origin + '/reset-password', 'reset URL');
  assert(document.body.textContent?.includes('If this address is eligible'), 'generic notice');
});
await test('resend confirmation request is available', async () => {
  await mount('/resend-confirmation'); await input('email', 'person@example.invalid'); await submit(); assert(calls[0].name === 'resend', 'resend invoked');
});
await test('reset route rejects ordinary sessions and direct navigation', async () => {
  await mount('/reset-password'); assert(!document.querySelector('form'), 'no reset form without recovery');
  await act(async () => event('SIGNED_IN', { user })); assert(!document.querySelector('form'), 'ordinary session not recovery');
  let denied = false; try { await context.updatePassword('test-password'); } catch { denied = true; } assert(denied, 'provider rejects update');
});
await test('recovery event gates dashboard; mismatch and successful password update', async () => {
  await mount('/login'); await act(async () => event('PASSWORD_RECOVERY', { user })); assert(pathname === '/reset-password', 'recovery route wins');
  await input('new-password', 'new-password'); await input('confirm-password', 'different'); await submit(); assert(calls.length === 0, 'mismatch does not update');
  await input('confirm-password', 'new-password'); await submit(); assert(calls.length === 1 && calls[0].name === 'update', 'update invoked'); assert(context.recoveryMode, 'gate retained until acknowledged');
  await act(async () => { (document.querySelector('form button') as HTMLButtonElement).click(); }); assert(!context.recoveryMode && pathname === '/app/schedule', 'success continues');
});
await test('signOut propagates backend failure, preserves user, clears demo', async () => {
  await mount('/login'); await act(async () => { event('SIGNED_IN', { user }); context.enterDemoMode(); }); signOutError = new Error('offline');
  let denied = false; await act(async () => { try { await context.signOut(); } catch { denied = true; } });
  assert(denied && context.user && !context.demoMode, 'failure not hidden and demo cleared');
  signOutError = null; await act(async () => context.signOut()); assert(!context.user && !context.recoveryMode, 'successful logout clears session');
});
state.authResults = results;
document.getElementById('results')!.textContent = results.join('\n');
