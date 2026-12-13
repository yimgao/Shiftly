import test from 'node:test';
import assert from 'node:assert/strict';
import { transform } from 'esbuild';
import { readFile } from 'node:fs/promises';

// schedule-sort.ts is dependency-free, so it can be compiled and loaded directly.
const source = await readFile(new URL('../src/lib/schedule-sort.ts', import.meta.url), 'utf8');
const { code } = await transform(source, { loader: 'ts', format: 'esm' });
const module = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

const { summarizeLoad, loadByEmployee, sortEmployeesByLoad } = module;

/** Builds a shift. `hours` are converted to whole minutes. */
function shift(employeeId, day, hours, off = false) {
  return { employeeId, day, minutes: Math.round(hours * 60), off };
}

const emptyLoads = new Map();

test('summarizeLoad counts hours, days, and shifts', () => {
  const load = summarizeLoad([
    shift('a', 1, 8),
    shift('a', 3, 6),
  ]);
  assert.equal(load.totalMinutes, 14 * 60);
  assert.equal(load.shiftDays, 2);
  assert.equal(load.hasShifts, true);
});

test('summarizeLoad treats a day off as scheduled but not as hours', () => {
  const load = summarizeLoad([shift('a', 2, 0, true)]);
  assert.equal(load.totalMinutes, 0);
  assert.equal(load.shiftDays, 0);
  assert.equal(load.hasShifts, true);
});

test('summarizeLoad reports no shifts for an empty week', () => {
  const load = summarizeLoad([]);
  assert.equal(load.totalMinutes, 0);
  assert.equal(load.shiftDays, 0);
  assert.equal(load.hasShifts, false);
});

test('summarizeLoad counts distinct days, not shifts', () => {
  // Two shifts on the same day is still one scheduled day.
  const load = summarizeLoad([shift('a', 1, 4), shift('a', 1, 4)]);
  assert.equal(load.shiftDays, 1);
  assert.equal(load.totalMinutes, 8 * 60);
});

test('loadByEmployee groups shifts per employee', () => {
  const loads = loadByEmployee([shift('a', 1, 8), shift('b', 1, 4), shift('a', 2, 4)]);
  assert.equal(loads.get('a').totalMinutes, 12 * 60);
  assert.equal(loads.get('b').totalMinutes, 4 * 60);
  assert.equal(loads.has('c'), false);
});

test('sortEmployeesByLoad orders by hours descending', () => {
  const employees = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const loads = new Map([
    ['a', { totalMinutes: 8 * 60, shiftDays: 1, hasShifts: true }],
    ['b', { totalMinutes: 32 * 60, shiftDays: 4, hasShifts: true }],
    ['c', { totalMinutes: 16 * 60, shiftDays: 2, hasShifts: true }],
  ]);
  const sorted = sortEmployeesByLoad(employees, loads).map((e) => e.id);
  assert.deepEqual(sorted, ['b', 'c', 'a']);
});

test('sortEmployeesByLoad puts employees with no schedule last', () => {
  const employees = [{ id: 'none' }, { id: 'some' }];
  const loads = new Map([['some', { totalMinutes: 60, shiftDays: 1, hasShifts: true }]]);
  const sorted = sortEmployeesByLoad(employees, loads).map((e) => e.id);
  assert.deepEqual(sorted, ['some', 'none']);
});

test('sortEmployeesByLoad puts an employee with only days off ahead of an unrostered employee', () => {
  const employees = [{ id: 'none' }, { id: 'off' }];
  const loads = new Map([['off', { totalMinutes: 0, shiftDays: 0, hasShifts: true }]]);
  const sorted = sortEmployeesByLoad(employees, loads).map((e) => e.id);
  assert.deepEqual(sorted, ['off', 'none']);
});

test('sortEmployeesByLoad breaks equal hours by scheduled days', () => {
  const employees = [{ id: 'one' }, { id: 'two' }];
  const loads = new Map([
    ['one', { totalMinutes: 16 * 60, shiftDays: 1, hasShifts: true }],
    ['two', { totalMinutes: 16 * 60, shiftDays: 4, hasShifts: true }],
  ]);
  const sorted = sortEmployeesByLoad(employees, loads).map((e) => e.id);
  assert.deepEqual(sorted, ['two', 'one']);
});

test('sortEmployeesByLoad is stable for identical load', () => {
  const employees = [{ id: 'x' }, { id: 'y' }, { id: 'z' }];
  const load = { totalMinutes: 16 * 60, shiftDays: 2, hasShifts: true };
  const loads = new Map([
    ['x', load],
    ['y', load],
    ['z', load],
  ]);
  const sorted = sortEmployeesByLoad(employees, loads).map((e) => e.id);
  assert.deepEqual(sorted, ['x', 'y', 'z']);
});

test('sortEmployeesByLoad does not mutate the input array', () => {
  const employees = [{ id: 'a' }, { id: 'b' }];
  const loads = new Map([
    ['a', { totalMinutes: 60, shiftDays: 1, hasShifts: true }],
    ['b', { totalMinutes: 600, shiftDays: 2, hasShifts: true }],
  ]);
  sortEmployeesByLoad(employees, loads);
  assert.deepEqual(employees.map((e) => e.id), ['a', 'b']);
});

test('sortEmployeesByLoad handles an employee with no load entry', () => {
  const employees = [{ id: 'a' }, { id: 'b' }];
  const loads = new Map([['b', { totalMinutes: 600, shiftDays: 2, hasShifts: true }]]);
  const sorted = sortEmployeesByLoad(employees, loads).map((e) => e.id);
  assert.deepEqual(sorted, ['b', 'a']);
});

test('sortEmployeesByLoad with empty loads keeps original order', () => {
  const employees = [{ id: 'a' }, { id: 'b' }];
  const sorted = sortEmployeesByLoad(employees, emptyLoads).map((e) => e.id);
  assert.deepEqual(sorted, ['a', 'b']);
});

test('sortEmployeesByLoad does not sort by name', () => {
  const employees = [{ id: 'a', name: 'Zoe' }, { id: 'b', name: 'Adam' }];
  const loads = new Map([
    ['a', { totalMinutes: 600, shiftDays: 2, hasShifts: true }],
    ['b', { totalMinutes: 60, shiftDays: 1, hasShifts: true }],
  ]);
  const sorted = sortEmployeesByLoad(employees, loads).map((e) => e.name);
  assert.deepEqual(sorted, ['Zoe', 'Adam']);
});
