import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Upload,
  X,
  Trash2,
  Copy,
  Users,
  SearchX,
} from 'lucide-react';
import { useDashboard, avatarColorClass, weekKey, weekNumber, formatDateShort, type Shift } from '@/lib/dashboard';
import { useSearch } from '@/lib/useSearch';
import { matchesEmployee } from '@/lib/searchUtils';
import { loadByEmployee, sortEmployeesByLoad } from '@/lib/schedule-sort';

// Day labels are ordered to match the database's day_index, which counts from
// Sunday (0) through Saturday (6).
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function fmtTime(t: string): string {
  const [h, m] = t.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr}:${String(m).padStart(2, '0')} ${ampm}`;
}

function shiftHours(s: Shift): string {
  if (s.off) return 'Off';
  const [sh, sm] = s.start.split(':').map(Number);
  const [eh, em] = s.end.split(':').map(Number);
  const mins = eh * 60 + em - (sh * 60 + sm);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

/** Total scheduled hours for one shift, as a number. */
function shiftHoursValue(s: Shift): number {
  if (s.off) return 0;
  const [sh, sm] = s.start.split(':').map(Number);
  const [eh, em] = s.end.split(':').map(Number);
  return (eh * 60 + em - (sh * 60 + sm)) / 60;
}

/** Formats a weekly hour total the way the employee list shows it (e.g. "11h", "11.5h"). */
function formatWeeklyHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}h` : `${rounded}h`;
}

type Draft = {
  employeeId: string;
  day: number;
  start: string;
  end: string;
  role: string;
  shiftId: string | null;
  /** The day is explicitly marked off — no working hours. */
  off: boolean;
};

export default function Schedule() {
  const { data, update, uid, sundayOf, loading: dataLoading, error: dataError } = useDashboard();
  const { query, isEmpty } = useSearch();
  const [weekOffset, setWeekOffset] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [copied, setCopied] = useState(false);
  // Mobile shows one day at a time; desktop shows the full 7-day grid.
  const [mobileDay, setMobileDay] = useState(() => {
    const today = new Date();
    return today.getDay(); // 0 = Sunday
  });
  const dayStripRef = useRef<HTMLDivElement>(null);

  const sunday = useMemo(
    () => sundayOf(new Date(Date.now() + weekOffset * 7 * 86400000)),
    [weekOffset, sundayOf]
  );
  const key = weekKey(sunday);
  const isPublished = data.publishedWeeks.includes(key);

  const weekDates = useMemo(
    () => DAYS.map((_, i) => new Date(sunday.getTime() + i * 86400000)),
    [sunday]
  );

  /** Shifts belonging to the week currently on screen. */
  const weekShifts = useMemo(
    () => data.shifts.filter((s) => s.week === key),
    [data.shifts, key]
  );

  /**
   * Rows are ordered by the load each employee carries in the week on screen:
   * most hours first, and anyone with no schedule at the bottom. Employees
   * with identical load keep their existing order, so the grid never
   * reshuffles under the manager's cursor.
   */
  const visibleEmployees = useMemo(() => {
    const matched = data.employees.filter((e) => matchesEmployee(e, query));
    const loads = loadByEmployee(
      weekShifts.map((s) => ({
        employeeId: s.employeeId,
        day: s.day,
        minutes: Math.round(shiftHoursValue(s) * 60),
        off: s.off,
      }))
    );
    return sortEmployeesByLoad(matched, loads);
  }, [data.employees, query, weekShifts]);

  // Keep the selected day chip visible on narrow screens, where the 7-day
  // strip scrolls horizontally and later days would otherwise sit off-screen.
  useEffect(() => {
    const strip = dayStripRef.current;
    if (!strip) return;
    const chip = strip.querySelector<HTMLElement>(
      `[data-day-chip="${mobileDay}"]`
    );
    if (!chip) return;
    const target = chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2;
    // Clamp to the real scroll range: the last chips cannot be centered because
    // there is not enough content to their right, so they would stay clipped.
    const maxScroll = strip.scrollWidth - strip.clientWidth;
    const left = Math.min(Math.max(0, target), Math.max(0, maxScroll));
    strip.scrollTo({ left, behavior: 'smooth' });
  }, [mobileDay, weekDates]);

  const openCell = (employeeId: string, day: number) => {
    const existing = weekShifts.find((s) => s.employeeId === employeeId && s.day === day);
    const emp = data.employees.find((e) => e.id === employeeId);
    setDraft({
      employeeId,
      day,
      start: existing?.start ?? '09:00',
      end: existing?.end ?? '17:00',
      role: existing?.role ?? emp?.role ?? 'Team Member',
      shiftId: existing?.id ?? null,
      off: existing?.off ?? false,
    });
  };

  const saveDraft = () => {
    if (!draft) return;
    update((d) => {
      let shifts = [...d.shifts];
      if (draft.shiftId) {
        shifts = shifts.map((s) =>
          s.id === draft.shiftId
            ? {
                ...s,
                ...draft,
                id: s.id,
                week: key,
                // An off day never carries hours, so the two states can never
                // disagree in the stored data.
                start: draft.off ? '' : draft.start,
                end: draft.off ? '' : draft.end,
              }
            : s
        );
      } else {
        shifts.push({
          id: uid(),
          employeeId: draft.employeeId,
          day: draft.day,
          start: draft.off ? '' : draft.start,
          end: draft.off ? '' : draft.end,
          role: draft.role,
          week: key,
          status: 'draft',
          off: draft.off,
        });
      }
      return {
        ...d,
        shifts,
        publishedWeeks: d.publishedWeeks.filter((w) => w !== key),
      };
    });
    setDraft(null);
  };

  const deleteDraft = () => {
    if (!draft?.shiftId) return;
    update((d) => ({
      ...d,
      shifts: d.shifts.filter((s) => s.id !== draft.shiftId),
      publishedWeeks: d.publishedWeeks.filter((w) => w !== key),
    }));
    setDraft(null);
  };

  const publish = () =>
    update((d) => ({
      ...d,
      // Mark the week's shifts as published too. Supabase already does this
      // server-side; keeping the local state in sync makes the staff portal and
      // the onboarding checklist reflect the same truth.
      shifts: d.shifts.map((s) =>
        s.week === key ? { ...s, status: 'published' as const } : s
      ),
      publishedWeeks: d.publishedWeeks.includes(key)
        ? d.publishedWeeks
        : [...d.publishedWeeks, key],
    }));

  /** Copies the previous week's shifts onto the week currently on screen. */
  const copyLastWeek = () => {
    const prevKey = weekKey(sundayOf(new Date(sunday.getTime() - 7 * 86400000)));
    const prevShifts = data.shifts.filter((s) => s.week === prevKey);

    update((d) => {
      // Replace this week's shifts with copies of the previous week's.
      const kept = d.shifts.filter((s) => s.week !== key);
      const copies = prevShifts.map((s) => ({
        ...s,
        id: uid(),
        week: key,
        // A copied week starts as a draft until the manager publishes it.
        status: 'draft' as const,
      }));
      return {
        ...d,
        shifts: [...kept, ...copies],
        publishedWeeks: d.publishedWeeks.filter((w) => w !== key),
      };
    });

    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  };

  const totalHours = weekShifts.reduce((a, s) => a + shiftHoursValue(s), 0);

  /** Weekly hours per employee, for the sub-label under each role. */
  const hoursByEmployee = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of weekShifts) {
      map.set(s.employeeId, (map.get(s.employeeId) ?? 0) + shiftHoursValue(s));
    }
    return map;
  }, [weekShifts]);

  const canCopy = data.shifts.some((s) => s.week === weekKey(sundayOf(new Date(sunday.getTime() - 7 * 86400000))));

  if (dataLoading || dataError) return <section className="rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft"><p role={dataError ? 'alert' : 'status'} className="text-sm text-coal dark:text-[#F5F0E6]">{dataError || 'Loading store data…'}</p>{dataError && <button onClick={() => window.location.reload()} className="mt-4 rounded-xl bg-indigo2-dark px-4 py-2 text-sm font-semibold text-white">Reload store data</button>}</section>;

  return (
    <div className="mx-auto w-full max-w-6xl min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-coal dark:text-[#F5F0E6]">Schedule</h1>
          <p className="mt-0.5 text-sm text-coal-soft dark:text-[#C9C0AE]">
            {formatDateShort(sunday)} – {formatDateShort(new Date(sunday.getTime() + 6 * 86400000))},{' '}
            {sunday.getFullYear()}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center rounded-full border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] shadow-soft">
            <button
              onClick={() => setWeekOffset((w) => w - 1)}
              className="rounded-l-full p-2.5 text-coal-soft dark:text-[#C9C0AE] transition hover:bg-bone dark:hover:bg-[#171512]"
              aria-label="Previous week"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              onClick={() => setWeekOffset(0)}
              className="px-3 text-xs font-semibold text-coal-soft dark:text-[#C9C0AE] hover:text-indigo2-dark dark:hover:text-[#9DB4FF]"
            >
              Week {weekNumber(sunday)}
              {weekOffset === 0 && <span className="ml-1.5 text-[10px] font-normal text-coal-soft dark:text-[#C9C0AE]">Current</span>}
            </button>
            <button
              onClick={() => setWeekOffset((w) => w + 1)}
              className="rounded-r-full p-2.5 text-coal-soft dark:text-[#C9C0AE] transition hover:bg-bone dark:hover:bg-[#171512]"
              aria-label="Next week"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <button
            onClick={copyLastWeek}
            disabled={!canCopy}
            title={canCopy ? 'Copy last week’s shifts onto this week' : 'No shifts to copy from last week'}
            className={`flex min-h-[44px] items-center gap-2 rounded-full border px-4 py-2.5 text-sm font-bold transition active:scale-95 ${
              canCopy
                ? 'border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] text-coal dark:text-[#F5F0E6] hover:border-indigo2 hover:bg-pastel-info dark:hover:bg-[#232A44] hover:text-indigo2-dark dark:hover:text-[#9DB4FF]'
                : 'cursor-not-allowed border-bone-line dark:border-[#35302A] bg-bone dark:bg-[#171512] text-coal-faint dark:text-[#9A917F]'
            }`}
          >
            <Copy className="h-4 w-4" />
            {copied ? 'Copied!' : 'Copy Last Week'}
          </button>
          <button
            onClick={publish}
            disabled={isPublished}
            className={`flex min-h-[44px] items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold transition active:scale-95 ${
              isPublished
                ? 'cursor-default bg-pastel-info dark:bg-[#232A44] text-indigo2-dark dark:text-[#9DB4FF]'
                : 'bg-indigo2-dark text-white hover:bg-indigo2-dark/90'
            }`}
          >
            <Upload className="h-4 w-4" />
            {isPublished ? 'Published' : 'Publish'}
          </button>
        </div>
      </div>

      {!isPublished && (
        <p className="mt-3 inline-flex rounded-full bg-ember-soft dark:bg-[#3A2A1E] px-4 py-1.5 text-xs font-semibold text-ember-deep dark:text-[#FFB37E]">
          Draft — this week hasn't been published yet · {totalHours.toFixed(1)} scheduled hours
        </p>
      )}
      {isPublished && (
        <p className="mt-3 inline-flex rounded-full bg-pastel-info dark:bg-[#232A44] px-4 py-1.5 text-xs font-semibold text-indigo2-dark dark:text-[#9DB4FF]">
          Published · {totalHours.toFixed(1)} scheduled hours
        </p>
      )}

      {/* Mobile: day switcher + that day's shifts. The 7-day grid below is
          hidden on small screens because it forces horizontal scrolling. */}
      <div className="mt-6 md:hidden">
        <div
          ref={dayStripRef}
          role="tablist"
          aria-label="Day of week"
          className="flex snap-x snap-mandatory gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {DAYS.map((d, i) => {
            const date = weekDates[i];
            const count = weekShifts.filter((s) => s.day === i).length;
            const active = mobileDay === i;
            return (
              <button
                key={d}
                role="tab"
                aria-selected={active}
                data-day-chip={i}
                onClick={() => setMobileDay(i)}
                className={`flex min-w-[3.25rem] flex-1 snap-start flex-col items-center rounded-card border px-2 py-2.5 transition ${
                  active
                    ? 'border-indigo2-dark bg-indigo2-dark text-white shadow-soft'
                    : 'border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] text-coal-soft dark:text-[#C9C0AE] hover:border-indigo2'
                }`}
              >
                <span className="text-[10px] font-bold uppercase tracking-wider">
                  {d}
                </span>
                <span
                  className={`text-base font-bold leading-tight ${
                    active ? 'text-white' : 'text-coal dark:text-[#F5F0E6]'
                  }`}
                >
                  {date.getDate()}
                </span>
                {weekOffset === 0 && i === new Date().getDay() && (
                  <span aria-hidden="true" className="mt-0.5 h-1.5 w-1.5 rounded-full bg-ember" />
                )}
                <span
                  className={`mt-0.5 text-[10px] font-semibold ${
                    active
                      ? 'text-indigo2-soft'
                      : count > 0
                        ? 'text-indigo2-dark dark:text-[#9DB4FF]'
                        : 'text-coal-faint dark:text-[#9A917F]'
                  }`}
                >
                  {count > 0 ? `${count} shift${count > 1 ? 's' : ''}` : 'Off'}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 space-y-3">
          {visibleEmployees.length === 0 ? (
            <div className="rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-6 py-12 text-center shadow-soft">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-card bg-bone dark:bg-[#171512]">
                {isEmpty ? (
                  <Users className="h-7 w-7 text-indigo2-dark dark:text-[#9DB4FF]" />
                ) : (
                  <SearchX className="h-7 w-7 text-coal-soft dark:text-[#C9C0AE]" />
                )}
              </span>
              <p className="mt-4 font-display font-bold text-coal dark:text-[#F5F0E6]">
                {isEmpty ? 'No team members yet' : 'No matches found'}
              </p>
              <p className="mt-1 text-sm text-coal-soft dark:text-[#C9C0AE]">
                {isEmpty
                  ? 'Add your first employee to start scheduling.'
                  : `No team member matches “${query.trim()}”. Try a different name or role.`}
              </p>
            </div>
          ) : (
            visibleEmployees.map((emp) => {
              const dayShifts = weekShifts.filter(
                (s) => s.employeeId === emp.id && s.day === mobileDay
              );
              const weeklyHours = hoursByEmployee.get(emp.id) ?? 0;
              return (
                <div
                  key={emp.id}
                  className="flex flex-wrap items-center gap-3 rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-3 shadow-soft"
                >
                  <span
                    className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold ${avatarColorClass(emp.color)}`}
                  >
                    {emp.name
                      .split(' ')
                      .map((n) => n[0])
                      .join('')}
                  </span>
                  <div className="min-w-0 flex-1 basis-24">
                    <p className="truncate text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                      {emp.name}
                    </p>
                    <p className="truncate text-xs text-coal-soft dark:text-[#C9C0AE]">
                      {emp.role}
                      {weeklyHours > 0 && (
                        <span className="font-semibold text-coal-soft dark:text-[#C9C0AE]">
                          {' '}
                          • {formatWeeklyHours(weeklyHours)}
                        </span>
                      )}
                    </p>
                  </div>
                  {dayShifts.length > 0 ? (
                    <div className="flex min-w-0 basis-full flex-col items-stretch gap-1.5 sm:basis-auto sm:flex-row sm:items-center">
                      {dayShifts.map((shift) => (
                        <button
                          key={shift.id ?? `${shift.employeeId}-${shift.start}-${shift.end}`}
                          onClick={() => openCell(emp.id, mobileDay)}
                          className={`rounded-xl border px-3 py-2 text-left transition ${
                            shift.off
                              ? 'border-bone-line dark:border-[#35302A] bg-bone dark:bg-[#171512] hover:border-indigo2'
                              : 'border-indigo2-soft dark:border-[#2A3358] bg-pastel-info dark:bg-[#232A44] hover:border-indigo2'
                          }`}
                        >
                          {shift.off ? (
                            <>
                              <span className="block text-xs font-bold text-coal-soft dark:text-[#C9C0AE]">Off</span>
                              <span className="block text-[11px] text-coal-soft dark:text-[#C9C0AE]">{shift.role}</span>
                            </>
                          ) : (
                            <>
                              <span className="block text-xs font-bold text-coal dark:text-[#F5F0E6]">
                                {fmtTime(shift.start)} – {fmtTime(shift.end)}
                              </span>
                              <span className="block text-[11px] text-coal-soft dark:text-[#C9C0AE]">
                                {shift.role} · {shiftHours(shift)}
                              </span>
                            </>
                          )}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <button
                      onClick={() => openCell(emp.id, mobileDay)}
                      aria-label={`Add shift for ${emp.name} on ${DAYS[mobileDay]}`}
                      className="h-10 w-24 flex-shrink-0 rounded-xl border border-dashed border-bone-line dark:border-[#35302A] text-xs font-semibold text-coal-soft dark:text-[#C9C0AE] transition hover:border-ember hover:text-ember-deep dark:hover:text-[#FFB37E]"
                    >
                      Off
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="mt-6 hidden w-full min-w-0 overflow-x-auto rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] shadow-soft md:block">
        <table className="w-full min-w-[1102px] table-fixed border-collapse">
          <colgroup>
            <col className="w-48" />
            {DAYS.map((d) => (
              <col key={d} />
            ))}
          </colgroup>
          <thead>
            <tr className="border-b border-bone-line dark:border-[#35302A]">
              <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-coal-soft dark:text-[#C9C0AE]">
                Employee
              </th>
              {DAYS.map((d, i) => (
                <th key={d} className="px-2 py-3 text-center">
                  <span className="block text-xs font-bold uppercase tracking-wider text-coal-soft dark:text-[#C9C0AE]">
                    {d}
                  </span>
                  <span className="block text-xs text-coal-soft dark:text-[#C9C0AE]">
                    {weekDates[i].getDate()}
                  </span>
                  {weekOffset === 0 && i === new Date().getDay() && (
                    <span aria-hidden="true" className="mx-auto mt-1 block h-1.5 w-1.5 rounded-full bg-ember" />
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleEmployees.length === 0 ? (
              <tr>
                <td colSpan={DAYS.length + 1} className="px-6 py-16 text-center">
                  <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-card bg-bone dark:bg-[#171512]">
                    {isEmpty ? (
                      <Users className="h-7 w-7 text-indigo2-dark dark:text-[#9DB4FF]" />
                    ) : (
                      <SearchX className="h-7 w-7 text-coal-soft dark:text-[#C9C0AE]" />
                    )}
                  </span>
                  <p className="mt-4 font-display font-bold text-coal dark:text-[#F5F0E6]">
                    {isEmpty ? 'No team members yet' : 'No matches found'}
                  </p>
                  <p className="mt-1 text-sm text-coal-soft dark:text-[#C9C0AE]">
                    {isEmpty
                      ? 'Add your first employee to start scheduling.'
                      : `No team member matches “${query.trim()}”. Try a different name or role.`}
                  </p>
                </td>
              </tr>
            ) : (
              visibleEmployees.map((emp) => {
                const weeklyHours = hoursByEmployee.get(emp.id) ?? 0;
                return (
                  <tr key={emp.id} className="border-b border-bone-line dark:border-[#35302A] last:border-0">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${avatarColorClass(emp.color)}`}
                        >
                          {emp.name
                            .split(' ')
                            .map((n) => n[0])
                            .join('')}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-coal dark:text-[#F5F0E6]">{emp.name}</p>
                          <p className="truncate text-xs text-coal-soft dark:text-[#C9C0AE]">
                            {emp.role}
                            {weeklyHours > 0 && (
                              <span className="text-coal-faint dark:text-[#9A917F]"> • </span>
                            )}
                            {weeklyHours > 0 && (
                              <span className="font-semibold text-coal-soft dark:text-[#C9C0AE]">
                                {formatWeeklyHours(weeklyHours)}
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                    </td>
                    {DAYS.map((_, day) => {
                      const dayShifts = weekShifts.filter(
                        (s) => s.employeeId === emp.id && s.day === day
                      );
                      return (
                        <td key={day} className="px-2 py-2 align-top">
                          {dayShifts.length > 0 ? (
                            <div className="flex flex-col gap-1.5">
                              {dayShifts.map((s) => (
                                <button
                                  key={s.id ?? `${s.employeeId}-${s.start}-${s.end}`}
                                  onClick={() => openCell(emp.id, day)}
                                  className={`w-full rounded-xl border px-2 py-2 text-left text-xs transition ${
                                    s.off
                                      ? 'border-bone-line dark:border-[#35302A] bg-bone dark:bg-[#171512] text-coal-soft dark:text-[#C9C0AE] hover:border-indigo2 hover:bg-pastel-info dark:hover:bg-[#232A44]'
                                      : 'border-indigo2-soft dark:border-[#2A3358] bg-pastel-info dark:bg-[#232A44] hover:border-indigo2'
                                  }`}
                                >
                                  {s.off ? (
                                    <>
                                      <span className="block font-bold text-coal-soft dark:text-[#C9C0AE]">Off</span>
                                      <span className="block text-[11px] text-coal-soft dark:text-[#C9C0AE]">
                                        {s.role}
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <span className="block font-bold text-coal dark:text-[#F5F0E6]">
                                        {fmtTime(s.start)} – {fmtTime(s.end)}
                                      </span>
                                      <span className="block text-[11px] text-coal-soft dark:text-[#C9C0AE]">
                                        {s.role} · {shiftHours(s)}
                                      </span>
                                    </>
                                  )}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <button
                              onClick={() => openCell(emp.id, day)}
                              aria-label={`Add shift for ${emp.name} on ${DAYS[day]}`}
                              className="h-16 w-full rounded-xl border border-dashed border-bone-line dark:border-[#35302A] text-xs font-semibold text-coal-soft dark:text-[#C9C0AE] transition hover:border-ember hover:bg-pastel-invite dark:hover:bg-[#3A2A1E] hover:text-ember-deep dark:hover:text-[#FFB37E]"
                            >
                              Off
                            </button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {draft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-coal/50 p-4 backdrop-blur-sm"
          onClick={() => setDraft(null)}
        >
          <div
            className="w-full max-w-md rounded-plate bg-white dark:bg-[#211E1A] p-7 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-coal dark:text-[#F5F0E6]">
                {draft.shiftId ? 'Edit shift' : 'Add shift'}
              </h3>
              <button
                onClick={() => setDraft(null)}
                className="rounded-full p-1.5 text-coal-soft dark:text-[#C9C0AE] transition hover:bg-bone dark:hover:bg-[#171512]"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">Employee</label>
                <select
                  value={draft.employeeId}
                  onChange={(e) => {
                    const emp = data.employees.find((x) => x.id === e.target.value);
                    setDraft((p) =>
                      p ? { ...p, employeeId: e.target.value, role: emp?.role ?? p.role } : p
                    );
                  }}
                  className="w-full rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-3.5 py-2.5 text-sm text-coal dark:text-[#F5F0E6] outline-none transition focus:border-indigo2-dark focus:ring-2 focus:ring-indigo2/30"
                >
                  {data.employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">Day</label>
                <select
                  value={draft.day}
                  onChange={(e) =>
                    setDraft((p) => (p ? { ...p, day: Number(e.target.value) } : p))
                  }
                  className="w-full rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-3.5 py-2.5 text-sm text-coal dark:text-[#F5F0E6] outline-none transition focus:border-indigo2-dark focus:ring-2 focus:ring-indigo2/30"
                >
                  {DAYS.map((d, i) => (
                    <option key={d} value={i}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() =>
                  setDraft((p) =>
                    p
                      ? {
                          ...p,
                          off: !p.off,
                          start: p.off ? '09:00' : p.start,
                          end: p.off ? '17:00' : p.end,
                        }
                      : p
                  )
                }
                aria-pressed={draft.off}
                className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-3 text-left transition ${
                  draft.off
                    ? 'border-indigo2-dark bg-pastel-info dark:bg-[#232A44] ring-2 ring-indigo2/30'
                    : 'border-bone-line dark:border-[#35302A] hover:border-indigo2 hover:bg-pastel-info dark:hover:bg-[#232A44]'
                }`}
              >
                <span>
                  <span className="block text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                    {draft.off ? 'Day off' : 'Working'}
                  </span>
                  <span className="block text-xs text-coal-soft dark:text-[#C9C0AE]">
                    {draft.off
                      ? 'No hours scheduled for this day.'
                      : 'This day is scheduled with hours.'}
                  </span>
                </span>
                <span
                  className={`relative h-6 w-11 flex-shrink-0 rounded-full transition ${
                    draft.off ? 'bg-indigo2-dark' : 'bg-coal-faint dark:bg-[#9A917F]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-5 w-5 rounded-full bg-white dark:bg-[#211E1A] shadow transition ${
                      draft.off ? 'left-[22px]' : 'left-0.5'
                    }`}
                  />
                </span>
              </button>

              <div
                className={`grid grid-cols-2 gap-4 ${draft.off ? 'pointer-events-none opacity-40' : ''}`}
              >
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                    Start time
                  </label>
                  <input
                    type="time"
                    value={draft.start}
                    disabled={draft.off}
                    onChange={(e) =>
                      setDraft((p) => (p ? { ...p, start: e.target.value } : p))
                    }
                    className="w-full rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-3.5 py-2.5 text-sm text-coal dark:text-[#F5F0E6] outline-none transition focus:border-indigo2-dark focus:ring-2 focus:ring-indigo2/30"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">End time</label>
                  <input
                    type="time"
                    value={draft.end}
                    disabled={draft.off}
                    onChange={(e) =>
                      setDraft((p) => (p ? { ...p, end: e.target.value } : p))
                    }
                    className="w-full rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-3.5 py-2.5 text-sm text-coal dark:text-[#F5F0E6] outline-none transition focus:border-indigo2-dark focus:ring-2 focus:ring-indigo2/30"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">Role</label>
                <input
                  type="text"
                  value={draft.role}
                  onChange={(e) => setDraft((p) => (p ? { ...p, role: e.target.value } : p))}
                  className="w-full rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-3.5 py-2.5 text-sm text-coal dark:text-[#F5F0E6] outline-none transition focus:border-indigo2-dark focus:ring-2 focus:ring-indigo2/30"
                />
              </div>
            </div>

            <div className="mt-6 flex items-center gap-3">
              {draft.shiftId && (
                <button
                  onClick={deleteDraft}
                  className="flex items-center gap-1.5 rounded-full border min-h-[44px] border-ember/40 px-4 py-2.5 text-sm font-semibold text-ember-deep dark:text-[#FFB37E] transition hover:bg-ember-soft dark:hover:bg-[#3A2A1E]"
                >
                  <Trash2 className="h-4 w-4" /> Delete
                </button>
              )}
              <button
                onClick={saveDraft}
                className="ml-auto min-h-[44px] rounded-full bg-indigo2-dark px-6 py-2.5 text-sm font-bold text-white transition hover:bg-indigo2-dark/90 active:scale-95"
              >
                Save shift
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
