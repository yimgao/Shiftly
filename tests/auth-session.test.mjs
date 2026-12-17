import test from 'node:test';
import assert from 'node:assert/strict';
import { transform } from 'esbuild';
import { readFile } from 'node:fs/promises';
const { code } = await transform(await readFile(new URL('../src/lib/auth-session.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'esm' });
const { observeAuth, authRedirect, safeNext, emailActionError, ALREADY_REGISTERED, EMAIL_NOTICE } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture() {
  let resolve, reject, callback, unsubscribed = false;
  const pending = new Promise((yes, no) => { resolve = yes; reject = no; });
  const updates = [], failures = [];
  const stop = observeAuth({
    getSession: () => pending,
    onAuthStateChange: cb => { callback = cb; return { data: { subscription: { unsubscribe() { unsubscribed = true; } } } }; },
  }, (...args) => updates.push(args), () => failures.push(true));
  return { resolve, reject, emit: (...args) => callback(...args), stop, updates, failures, unsubscribed: () => unsubscribed };
}
test('rejected initialization releases loading through failure callback', async () => {
  const f = fixture(); f.reject(new Error('offline')); await tick();
  assert.equal(f.failures.length, 1); assert.deepEqual(f.updates, []);
});
test('returned session error also releases loading', async () => {
  const f = fixture(); f.resolve({ data: { session: null }, error: new Error('expired') }); await tick();
  assert.equal(f.failures.length, 1);
});
test('initial valid session is applied', async () => {
  const f = fixture(); f.resolve({ data: { session: { user: { id: 'verified' } } }, error: null }); await tick();
  assert.deepEqual(f.updates, [[{ id: 'verified' }, undefined]]);
});
test('recovery event wins over a stale lookup and remains active on token refresh', async () => {
  const f = fixture(); f.emit('PASSWORD_RECOVERY', { user: { id: 'recovery' } });
  f.resolve({ data: { session: null }, error: null }); await tick();
  f.emit('TOKEN_REFRESHED', { user: { id: 'recovery' } });
  assert.deepEqual(f.updates, [[{ id: 'recovery' }, true], [{ id: 'recovery' }, undefined]]);
  f.emit('SIGNED_OUT', null); assert.deepEqual(f.updates.at(-1), [null, false]);
});
test('late failures cannot overwrite a verified sign in', async () => {
  const f = fixture(); f.emit('SIGNED_IN', { user: { id: 'verified' } }); f.reject(new Error('late')); await tick();
  assert.deepEqual(f.failures, []); assert.equal(f.updates.length, 1);
});
test('cleanup ignores all late callbacks and unsubscribes', async () => {
  const f = fixture(); f.stop(); f.emit('PASSWORD_RECOVERY', { user: { id: 'ignored' } }); f.reject(new Error('late')); await tick();
  assert.equal(f.unsubscribed(), true); assert.deepEqual(f.updates, []); assert.deepEqual(f.failures, []);
});
test('redirects use deployment origin and correct routes', () => {
  assert.equal(authRedirect('/login', 'https://preview.example'), 'https://preview.example/login');
  assert.equal(authRedirect('/reset-password', 'http://localhost:5173'), 'http://localhost:5173/reset-password');
});
test('safe next preserves invite tokens and rejects external destinations', () => {
  assert.equal(safeNext('/join?token=abc%2Fdef'), '/join?token=abc%2Fdef');
  for (const value of ['//evil.example', 'https://evil.example', '/\\evil.example', 'javascript:alert(1)', '/\nevil', null]) assert.equal(safeNext(value), '/app/schedule');
});
test('email error messages do not expose server account details', () => {
  assert.equal(emailActionError({ message: 'user not found' }), emailActionError({ message: 'already registered' }));
  assert.match(emailActionError({ status: 429 }), /wait/);
});
test('already registered notice tells the user to sign in instead of registering again', () => {
  assert.match(ALREADY_REGISTERED, /already have an account/i);
  assert.match(ALREADY_REGISTERED, /sign in/i);
  // The two notices must stay distinct, otherwise an existing user waits for a mail that never arrives.
  assert.notEqual(ALREADY_REGISTERED, EMAIL_NOTICE);
});
