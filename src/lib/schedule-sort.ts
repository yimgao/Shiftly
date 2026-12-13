/**
 * Schedule row ordering.
 *
 * The manager reads the schedule as "who is carrying the week". Employees are
 * therefore ordered by the hours they are actually scheduled for in the week
 * on screen: most loaded first, and employees with no schedule at the bottom.
 *
 * Ordering is stable. Employees with identical load keep the order they
 * already had, so re-rendering the grid never shuffles rows under the cursor.
 */

/** A shift reduced to what the sorter needs. */
export type SortableShift = {
  employeeId: string;
  /** Day index within the week (0 = Sunday). */
  day: number;
  /** Minutes worked. Zero for a day off. */
  minutes: number;
  /** True when the shift is an explicit day off (no hours). */
  off?: boolean;
};

/** Minimal shape the sorter needs from an employee. */
export type SortableEmployee = {
  id: string;
};

export type EmployeeLoad = {
  /** Scheduled working minutes for the week. */
  totalMinutes: number;
  /** Number of distinct days with a scheduled shift (a day off does not count). */
  shiftDays: number;
  /** True when the employee has any shift scheduled at all, including days off. */
  hasShifts: boolean;
};

/**
 * Summarise one employee's load for a week.
 *
 * An explicit day off is scheduled work with zero hours: it counts as "has a
 * shift" (so the employee is not treated as unrostered) but contributes no
 * hours and no scheduled day.
 */
export function summarizeLoad(shifts: SortableShift[]): EmployeeLoad {
  let totalMinutes = 0;
  let hasShifts = false;
  const days = new Set<number>();

  for (const shift of shifts) {
    hasShifts = true;
    if (shift.off) continue;
    totalMinutes += shift.minutes;
    days.add(shift.day);
  }

  return { totalMinutes, shiftDays: days.size, hasShifts };
}

/** Build a per-employee load map from a week's shifts. */
export function loadByEmployee(shifts: SortableShift[]): Map<string, EmployeeLoad> {
  const grouped = new Map<string, SortableShift[]>();
  for (const shift of shifts) {
    const list = grouped.get(shift.employeeId);
    if (list) list.push(shift);
    else grouped.set(shift.employeeId, [shift]);
  }
  const loads = new Map<string, EmployeeLoad>();
  for (const [employeeId, list] of grouped) {
    loads.set(employeeId, summarizeLoad(list));
  }
  return loads;
}

/**
 * Sort employees by weekly load.
 *
 * 1. Employees with shifts come before employees with none.
 * 2. More scheduled hours first.
 * 3. More scheduled days first.
 * 4. Original order — the final tie-breaker, which keeps the grid stable.
 *
 * The input array is never mutated.
 */
export function sortEmployeesByLoad<T extends SortableEmployee>(
  employees: T[],
  loads: Map<string, EmployeeLoad>,
): T[] {
  const decorated = employees.map((employee, index) => {
    const load = loads.get(employee.id) ?? {
      totalMinutes: 0,
      shiftDays: 0,
      hasShifts: false,
    };
    return { employee, index, load };
  });

  decorated.sort((a, b) => {
    if (a.load.hasShifts !== b.load.hasShifts) return a.load.hasShifts ? -1 : 1;
    if (a.load.totalMinutes !== b.load.totalMinutes) {
      return b.load.totalMinutes - a.load.totalMinutes;
    }
    if (a.load.shiftDays !== b.load.shiftDays) return b.load.shiftDays - a.load.shiftDays;
    return a.index - b.index;
  });

  return decorated.map((entry) => entry.employee);
}
