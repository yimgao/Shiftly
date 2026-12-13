import test from 'node:test';
import assert from 'node:assert/strict';
import { transform } from 'esbuild';
import { readFile } from 'node:fs/promises';

// The helper under test is pure and lives in src/lib/dashboard-supabase.ts.
// That module imports '@/lib/supabase', which cannot be resolved outside the
// bundler, so we extract ONLY the helper's source and evaluate it alone.
const source = await readFile(new URL('../src/lib/dashboard-supabase.ts', import.meta.url), 'utf8');

const helperMatch = source.match(/function normalizeTimes\([\s\S]*?\n\}/);
assert.ok(helperMatch, 'normalizeTimes helper must exist in dashboard-supabase.ts');

const helperSource = helperMatch[0]
  .replace('function normalizeTimes', 'export function normalizeTimes')
  // DataError is defined in the same module; provide a local stand-in so the
  // helper can be evaluated in isolation.
  .replace(/throw new DataError\(/g, 'throw new Error(');

const { code } = await transform(helperSource, { loader: 'ts', format: 'esm' });
const helperMod = await import(
  `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
);
const { normalizeTimes } = helperMod;

test('off shift stores NULL for both times', () => {
  assert.deepEqual(normalizeTimes({ start: '09:00', end: '17:00' }, true), {
    start_time: null,
    end_time: null,
  });
});

test('off shift ignores blank times', () => {
  assert.deepEqual(normalizeTimes({ start: '', end: '' }, true), {
    start_time: null,
    end_time: null,
  });
});

test('working shift keeps both times', () => {
  assert.deepEqual(normalizeTimes({ start: '09:00', end: '17:00' }, false), {
    start_time: '09:00',
    end_time: '17:00',
  });
});

test('working shift trims surrounding whitespace', () => {
  assert.deepEqual(normalizeTimes({ start: ' 09:00 ', end: ' 17:00 ' }, false), {
    start_time: '09:00',
    end_time: '17:00',
  });
});

test('working shift rejects a blank start', () => {
  assert.throws(() => normalizeTimes({ start: '', end: '17:00' }, false), /start and an end time/);
});

test('working shift rejects a blank end', () => {
  assert.throws(() => normalizeTimes({ start: '09:00', end: '' }, false), /start and an end time/);
});

test('working shift rejects whitespace-only times', () => {
  assert.throws(() => normalizeTimes({ start: '   ', end: '  ' }, false), /start and an end time/);
});

test('working shift rejects a missing start or end', () => {
  assert.throws(() => normalizeTimes({ start: undefined, end: '17:00' }, false), /start and an end time/);
  assert.throws(() => normalizeTimes({ start: '09:00', end: undefined }, false), /start and an end time/);
});
