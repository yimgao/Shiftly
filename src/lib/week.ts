/**
 * Week and date helpers for Shiftly.
 *
 * Shiftly weeks start on SUNDAY and run through Saturday. This is the US
 * convention and it matches the `shifts.day_index` column, which counts
 * 0 = Sunday ... 6 = Saturday.
 *
 * These helpers are deliberately dependency-free so they can be unit tested
 * without pulling in React or Supabase.
 */

/**
 * The Sunday that opens the week containing `d`.
 * A Sunday belongs to the week it opens, so this is idempotent on Sundays.
 */
export function sundayOf(d: Date): Date {
  const date = new Date(d);
  // Step back to the Sunday by calendar day, then normalise to midnight.
  // Using setDate (rather than subtracting milliseconds) keeps the result on
  // the intended calendar day across DST transitions.
  date.setDate(date.getDate() - date.getDay());
  date.setHours(0, 0, 0, 0);
  return date;
}

/** Days between two calendar dates, ignoring time of day and DST shifts. */
function calendarDayDiff(later: Date, earlier: Date): number {
  return Math.round(
    (Date.UTC(later.getFullYear(), later.getMonth(), later.getDate()) -
      Date.UTC(earlier.getFullYear(), earlier.getMonth(), earlier.getDate())) /
      86400000,
  );
}

/**
 * Week number with weeks starting on Sunday (the US convention).
 *
 * Week 1 of a year is the week that contains January 1. A week runs Sunday
 * through Saturday, and the Sunday that opens it is the anchor. Because a
 * week can straddle New Year, the year that owns a week is not always the
 * calendar year of its Sunday: the week containing Jan 1 is week 1 of the new
 * year even when it opened in December of the previous one.
 */
export function weekNumber(d: Date): number {
  const sunday = sundayOf(d);
  // Find the single year Y whose week sequence contains this Sunday, i.e.
  // week1Start(Y) <= sunday < week1Start(Y + 1). The boundaries are monotone
  // in Y, so walking outwards from the Sunday's own year always terminates.
  let year = sunday.getFullYear();
  while (calendarDayDiff(sunday, sundayOf(new Date(year, 0, 1))) < 0) year--;
  while (calendarDayDiff(sunday, sundayOf(new Date(year + 1, 0, 1))) >= 0) year++;
  const firstWeekStart = sundayOf(new Date(year, 0, 1));
  return Math.floor(calendarDayDiff(sunday, firstWeekStart) / 7) + 1;
}

/** ISO date of the Sunday starting that week. */
export function weekKey(sunday: Date): string {
  const y = sunday.getFullYear();
  const m = String(sunday.getMonth() + 1).padStart(2, '0');
  const d = String(sunday.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Local calendar day as YYYY-MM-DD (avoids the UTC shift of toISOString). */
export function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayKey(): string {
  return dateKey(new Date());
}

export function formatDateShort(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatDateLong(d: Date): string {
  return d.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

/** Hours between two "HH:MM" strings, rounded to the nearest half hour. */
export function hoursBetween(start: string, end: string): number {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return 0;
  const mins = eh * 60 + em - (sh * 60 + sm);
  return Math.max(0, Math.round((mins / 60) * 2) / 2);
}

// Day names are ordered to match the database's day_index, which counts from
// Sunday (0) through Saturday (6).
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The seven dates of a week, starting from its Sunday. */
export function weekDates(week: string): Date[] {
  const [y, m, d] = week.split('-').map(Number);
  const sunday = new Date(y, m - 1, d);
  const dates: Date[] = [];
  for (let i = 0; i < 7; i++) {
    const date = new Date(sunday);
    date.setDate(sunday.getDate() + i);
    dates.push(date);
  }
  return dates;
}
