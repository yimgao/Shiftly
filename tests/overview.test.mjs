import test from 'node:test';
import assert from 'node:assert/strict';
import { transform } from 'esbuild';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/lib/overview.ts', import.meta.url), 'utf8');
const { code } = await transform(source, { loader: 'ts', format: 'esm' });
const overview = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

const {
  storeTodayKey,
  storeDayIndex,
  shiftHours,
  buildRoster,
  buildMetrics,
  buildSideWork,
  STORE_TIME_ZONE,
} = overview;

const employee = (id, name = id, role = 'Server') => ({ id, name, role, color: 'bg-brand-500' });

test('store timezone is the one the store schedules in', () => {
  assert.equal(STORE_TIME_ZONE, 'America/New_York');
});

test('storeTodayKey uses the store timezone, not UTC', () => {
  // 2026-03-01T03:00:00Z is 2026-02-28 22:00 in New York. A UTC-based
  // implementation would return March 1st; the store is still on Feb 28.
  const late = new Date('2026-03-01T03:00:00Z');
  assert.equal(storeTodayKey(late), '2026-02-28');

  // 2026-03-01T17:00:00Z is 2026-03-01 12:00 in New York.
  const midday = new Date('2026-03-01T17:00:00Z');
  assert.equal(storeTodayKey(midday), '2026-03-01');
});

test('storeDayIndex maps an ISO date to Sunday-based index', () => {
  assert.equal(storeDayIndex('2026-02-28'), 6); // Saturday
  assert.equal(storeDayIndex('2026-03-01'), 0); // Sunday
  assert.equal(storeDayIndex('2026-03-02'), 1); // Monday
});

test('shiftHours counts real hours and zeroes out off days', () => {
  assert.equal(shiftHours({ employeeId: 'a', day: 1, start: '09:00', end: '17:00', status: 'published' }), 8);
  assert.equal(shiftHours({ employeeId: 'a', day: 1, start: '09:00', end: '17:00', status: 'published', off: true }), 0);
  assert.equal(shiftHours({ employeeId: 'a', day: 1, start: '', end: '', status: 'published' }), 0);
});

test('roster counts published shifts only', () => {
  const employees = [employee('a', 'Ava'), employee('b', 'Ben')];
  const shifts = [
    { employeeId: 'a', day: 1, start: '09:00', end: '17:00', status: 'published' },
    // A draft shift must not count toward today's roster.
    { employeeId: 'b', day: 1, start: '09:00', end: '13:00', status: 'draft' },
  ];
  const roster = buildRoster(employees, shifts, '2026-03-02', 1);
  const ava = roster.find((entry) => entry.employeeId === 'a');
  const ben = roster.find((entry) => entry.employeeId === 'b');
  assert.equal(ava.hours, 8);
  assert.equal(ava.unscheduled, false);
  assert.equal(ben.unscheduled, true);
  assert.equal(ben.hours, 0);
});

test('roster distinguishes an explicit day off from an unscheduled day', () => {
  const employees = [employee('a', 'Ava'), employee('b', 'Ben')];
  const shifts = [{ employeeId: 'a', day: 1, start: '', end: '', status: 'published', off: true }];
  const roster = buildRoster(employees, shifts, '2026-03-02', 1);
  const ava = roster.find((entry) => entry.employeeId === 'a');
  const ben = roster.find((entry) => entry.employeeId === 'b');
  assert.equal(ava.off, true);
  assert.equal(ava.unscheduled, false, 'an off day is not an unscheduled day');
  assert.equal(ben.off, false);
  assert.equal(ben.unscheduled, true);
});

test('roster orders working staff before off and unscheduled staff', () => {
  const employees = [employee('a', 'Ava'), employee('b', 'Ben'), employee('c', 'Cai')];
  const shifts = [
    { employeeId: 'c', day: 1, start: '', end: '', status: 'published', off: true },
    { employeeId: 'a', day: 1, start: '09:00', end: '17:00', status: 'published' },
  ];
  const roster = buildRoster(employees, shifts, '2026-03-02', 1);
  assert.deepEqual(roster.map((entry) => entry.employeeId), ['a', 'c', 'b']);
});

test('metrics separate on-shift, off, and unscheduled people', () => {
  const employees = [employee('a'), employee('b'), employee('c')];
  const shifts = [
    { employeeId: 'a', day: 1, start: '09:00', end: '17:00', status: 'published' },
    { employeeId: 'b', day: 1, start: '', end: '', status: 'published', off: true },
  ];
  const metrics = buildMetrics(employees, shifts, '2026-03-02', 1);
  assert.equal(metrics.onShift, 1);
  assert.equal(metrics.offToday, 1);
  assert.equal(metrics.unscheduled, 1);
  assert.equal(metrics.hoursToday, 8);
});

test('metrics flag days whose schedule is drafted but not published', () => {
  const employees = [employee('a')];
  const shifts = [
    { employeeId: 'a', day: 1, start: '09:00', end: '17:00', status: 'published' },
    { employeeId: 'a', day: 2, start: '09:00', end: '17:00', status: 'draft' },
  ];
  const metrics = buildMetrics(employees, shifts, '2026-03-02', 1);
  assert.equal(metrics.unpublishedDays, 1);
});

test('a day with both draft and published shifts is not counted as unpublished', () => {
  const employees = [employee('a')];
  const shifts = [
    { employeeId: 'a', day: 1, start: '09:00', end: '17:00', status: 'published' },
    { employeeId: 'a', day: 1, start: '12:00', end: '17:00', status: 'draft' },
  ];
  const metrics = buildMetrics(employees, shifts, '2026-03-02', 1);
  assert.equal(metrics.unpublishedDays, 0);
});

test('side work is organised as section, then assignee, then tasks', () => {
  const sections = [
    { id: 's1', name: 'Front of house', category: 'Opening' },
    { id: 's2', name: 'Register', category: 'Closing' },
  ];
  const tasks = [
    { id: 't1', label: 'Wipe the counter', sectionId: 's1', standard: 'Dry and streak-free', standardPhotoUrl: '', completedOn: ['2026-03-02'] },
    { id: 't2', label: 'Restock cups', sectionId: 's1', standard: 'Full shelf', standardPhotoUrl: '', completedOn: [] },
    { id: 't3', label: 'Count the drawer', sectionId: 's2', standard: 'Counts match', standardPhotoUrl: '', completedOn: [] },
  ];
  const assignments = [
    { sectionId: 's1', employeeId: 'a', assignedDate: '2026-03-02' },
    { sectionId: 's2', employeeId: 'b', assignedDate: '2026-03-02' },
    // An assignment for another date must not appear.
    { sectionId: 's1', employeeId: 'a', assignedDate: '2026-03-03' },
  ];
  const employees = [employee('a', 'Ava'), employee('b', 'Ben')];

  const work = buildSideWork(sections, tasks, assignments, employees, '2026-03-02');
  assert.equal(work.length, 2);
  // Opening sorts before Closing.
  assert.equal(work[0].category, 'Opening');
  assert.equal(work[0].sectionName, 'Front of house');
  assert.equal(work[0].employeeName, 'Ava');
  assert.equal(work[0].tasks.length, 2);
  assert.equal(work[0].tasks[0].completed, true);
  assert.equal(work[0].tasks[1].completed, false);
  assert.equal(work[0].completedCount, 1);
  assert.equal(work[1].employeeName, 'Ben');
});

test('side work skips assignments for unknown sections or employees', () => {
  const sections = [{ id: 's1', name: 'Known', category: 'Opening' }];
  const tasks = [];
  const assignments = [
    { sectionId: 'missing', employeeId: 'a', assignedDate: '2026-03-02' },
    { sectionId: 's1', employeeId: 'ghost', assignedDate: '2026-03-02' },
  ];
  const work = buildSideWork(sections, tasks, assignments, [employee('a')], '2026-03-02');
  assert.equal(work.length, 0);
});
