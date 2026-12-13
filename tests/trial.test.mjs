import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(path.join(here, '../src/lib/trial.ts'), 'utf8');

// trial.ts imports the supabase client, which cannot resolve under plain Node.
// Strip that import and evaluate only the pure helpers.
const stripped = src.replace(/^import \{ getSupabase \}.*$/m, '');

const out = await build({
  stdin: {
    contents: stripped,
    resolveDir: here,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  write: false,
});

const mod = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`
);

const { trialLabel, trialProgress, TRIAL_DAYS } = mod;

function trial(overrides = {}) {
  return {
    status: 'active',
    trialDays: 14,
    daysRemaining: 14,
    trialStartedAt: '2026-12-13T10:00:00Z',
    trialEndsAt: '2026-12-27T10:00:00Z',
    registeredAt: '2026-12-13T10:00:00Z',
    ...overrides,
  };
}

test('trial length is 14 days', () => {
  assert.equal(TRIAL_DAYS, 14);
});

test('an untouched trial reports the full length', () => {
  assert.equal(trialLabel(trial()), '14 days left');
});

test('a single remaining day is singular', () => {
  assert.equal(trialLabel(trial({ daysRemaining: 1 })), '1 day left');
});

test('the last day of the trial says so', () => {
  assert.equal(trialLabel(trial({ daysRemaining: 0 })), 'Trial ends today');
});

test('an expired trial is labelled as ended', () => {
  assert.equal(trialLabel(trial({ status: 'expired', daysRemaining: 0 })), 'Trial ended');
});

test('a converted account shows its plan, not a countdown', () => {
  assert.equal(trialLabel(trial({ status: 'converted', daysRemaining: 0 })), 'Active plan');
});

test('a missing trial record never invents a countdown', () => {
  assert.equal(trialLabel(null), 'Free trial');
});

test('progress starts at zero and ends at one', () => {
  assert.equal(trialProgress(trial()), 0);
  assert.equal(trialProgress(trial({ daysRemaining: 0 })), 1);
});

test('progress tracks the fraction consumed', () => {
  assert.equal(trialProgress(trial({ daysRemaining: 7 })), 0.5);
});

test('progress is clamped when the server reports odd numbers', () => {
  assert.equal(trialProgress(trial({ daysRemaining: 99 })), 0);
  assert.equal(trialProgress(trial({ daysRemaining: -5 })), 1);
});

test('progress of a missing trial is zero', () => {
  assert.equal(trialProgress(null), 0);
});
