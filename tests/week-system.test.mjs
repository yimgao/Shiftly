import test from 'node:test';
import assert from 'node:assert/strict';
import { transform } from 'esbuild';
import { readFile } from 'node:fs/promises';

// week.ts is dependency-free, so it can be compiled and loaded directly.
// The alias bundle below is only needed because tsx would otherwise have to
// resolve the '@/' path aliases used by the rest of the lib.
const source = await readFile(new URL('../src/lib/week.ts', import.meta.url), 'utf8');
const { code } = await transform(source, { loader: 'ts', format: 'esm' });
const module = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

const { sundayOf, weekNumber, weekKey, weekDates, DAY_NAMES, DAY_SHORT, hoursBetween } = module;

const SUN = 0;
const MON = 1;
const TUE = 2;
const WED = 3;
const THU = 4;
const FRI = 5;
const SAT = 6;

function ymd(y, m, d) {
  return new Date(y, m - 1, d);
}

test('sundayOf returns the Sunday that opens the week', () => {
  // A Monday belongs to the week that started the previous day.
  assert.equal(sundayOf(ymd(2026, 12, 7)).getDay(), SUN);
  assert.equal(dateKeyOf(sundayOf(ymd(2026, 12, 7))), '2026-12-06');
  // A Sunday belongs to the week it opens.
  assert.equal(dateKeyOf(sundayOf(ymd(2026, 12, 6))), '2026-12-06');
  // A Saturday belongs to the week that opened six days earlier.
  assert.equal(dateKeyOf(sundayOf(ymd(2026, 12, 12))), '2026-12-06');
});

test('sundayOf clears the time component', () => {
  const result = sundayOf(new Date(2026, 11, 3, 15, 45, 30, 250));
  assert.equal(result.getHours(), 0);
  assert.equal(result.getMinutes(), 0);
  assert.equal(result.getSeconds(), 0);
  assert.equal(result.getMilliseconds(), 0);
});

test('sundayOf is idempotent', () => {
  for (let day = 1; day <= 31; day++) {
    const d = ymd(2026, 12, day);
    const once = sundayOf(d);
    assert.equal(dateKeyOf(sundayOf(once)), dateKeyOf(once));
  }
});

test('weekDates yields Sunday through Saturday', () => {
  const dates = weekDates('2026-11-29');
  assert.equal(dates.length, 7);
  assert.equal(dateKeyOf(dates[0]), '2026-11-29');
  assert.equal(dates[0].getDay(), SUN);
  assert.equal(dateKeyOf(dates[6]), '2026-12-05');
  assert.equal(dates[6].getDay(), SAT);
  // Consecutive days, no gaps.
  for (let i = 1; i < 7; i++) {
    const diff = dates[i].getTime() - dates[i - 1].getTime();
    assert.equal(diff, 86400000);
  }
});

test('day name tables are ordered Sunday first', () => {
  assert.equal(DAY_NAMES[0], 'Sunday');
  assert.equal(DAY_NAMES[6], 'Saturday');
  assert.equal(DAY_SHORT[0], 'Sun');
  assert.equal(DAY_SHORT[6], 'Sat');
});

test('weekKey is the ISO date of the week start', () => {
  assert.equal(weekKey(sundayOf(ymd(2026, 12, 3))), '2026-11-29');
  assert.match(weekKey(new Date()), /^\d{4}-\d{2}-\d{2}$/);
});

test('weekNumber follows the US Sunday convention', () => {
  // Week 1 of a year is the week that contains Jan 1.
  // Jan 1 2026 is a Thursday, so that week opens on Sunday Dec 28 2025.
  assert.equal(weekNumber(ymd(2026, 1, 1)), 1);
  assert.equal(weekNumber(ymd(2025, 12, 28)), 1);
  assert.equal(weekNumber(ymd(2026, 1, 3)), 1);
  // The next Sunday opens week 2.
  assert.equal(weekNumber(ymd(2026, 1, 4)), 2);
  // Dec 3 2026 sits in the week opened Nov 29 2026.
  assert.equal(weekNumber(ymd(2026, 12, 3)), 49);
  assert.equal(weekNumber(ymd(2026, 11, 29)), 49);
  assert.equal(weekNumber(ymd(2026, 12, 5)), 49);
  assert.equal(weekNumber(ymd(2026, 12, 6)), 50);
  // A week that straddles New Year belongs to the year whose Jan 1 it holds.
  // Dec 31 2026 is a Thursday, so its week (Dec 27 2026 - Jan 2 2027) is
  // week 1 of 2027 even though it opened in December 2026.
  assert.equal(weekNumber(ymd(2026, 12, 31)), 1);
  assert.equal(weekNumber(ymd(2027, 1, 1)), 1);
  assert.equal(weekNumber(ymd(2026, 12, 26)), 52);
});

test('every day of a week reports the same week number', () => {
  for (let year = 2015; year < 2035; year++) {
    for (let month = 0; month < 12; month++) {
      for (let day = 1; day <= 31; day++) {
        const d = new Date(year, month, day);
        if (d.getMonth() !== month) continue;
        const sunday = sundayOf(d);
        const numbers = new Set();
        for (let i = 0; i < 7; i++) {
          const x = new Date(sunday);
          x.setDate(sunday.getDate() + i);
          numbers.add(weekNumber(x));
        }
        assert.equal(numbers.size, 1, `week split at ${d.toDateString()}`);
      }
    }
  }
});

test('weekNumber never decreases as the date advances', () => {
  let previous = 0;
  const start = new Date(2020, 0, 1);
  for (let i = 0; i < 4000; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const current = weekNumber(d);
    // A reset from 52/53 back to 1 at New Year is the expected behaviour.
    assert.ok(
      current === previous || current === previous + 1 || (previous >= 52 && current === 1),
      `week went backwards at ${d.toDateString()}: ${previous} -> ${current}`,
    );
    previous = current;
  }
});

test('weekNumber is stable across a DST transition', () => {
  // US DST ends on the first Sunday of November. Counting elapsed milliseconds
  // instead of calendar days shifts the week number by one around that date.
  assert.equal(weekNumber(ymd(2020, 11, 1)), 45);
  assert.equal(weekNumber(ymd(2020, 11, 8)), 46);
  // And the same for the spring-forward boundary in March.
  assert.equal(weekNumber(ymd(2021, 3, 7)), 11);
  assert.equal(weekNumber(ymd(2021, 3, 14)), 12);
});

test('hoursBetween measures clock time', () => {
  assert.equal(hoursBetween('07:00', '12:00'), 5);
  assert.equal(hoursBetween('07:00', '07:30'), 0.5);
  assert.equal(hoursBetween('', '07:00'), 0);
});

function dateKeyOf(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
