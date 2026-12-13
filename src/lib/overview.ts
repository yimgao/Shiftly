/**
 * Overview metrics.
 *
 * The Overview is the manager's read-only landing page: what the store looks
 * like today, and how far the day's side work has progressed. The numbers
 * here are derived from the same published-only view the rest of the app
 * shows, so the helper is kept dependency-free and unit tested.
 *
 * Two rules drive the design:
 *
 * 1. Only `published` shifts count. A draft week is a plan, not a fact, and
 *    the Overview answers "what is true right now".
 * 2. "Today" is the store's calendar day in the store's timezone, not the
 *    server's clock. A manager in New York should not see yesterday's roster
 *    because the API server is in UTC.
 */

/** The timezone every Shiftly store schedules in. */
export const STORE_TIME_ZONE = 'America/New_York';

/** A shift reduced to what the Overview needs. */
export type OverviewShift = {
  employeeId: string;
  /** 0 = Sunday ... 6 = Saturday. */
  day: number;
  start: string;
  end: string;
  status: 'draft' | 'published';
  off?: boolean;
};

/** An employee reduced to what the Overview needs. */
export type OverviewEmployee = {
  id: string;
  name: string;
  role: string;
  color: string;
};

/** A checklist task reduced to what the Overview needs. */
export type OverviewTask = {
  id: string;
  label: string;
  sectionId: string | null;
  standard: string;
  standardPhotoUrl: string;
  /** The ISO dates this task was completed on. */
  completedOn: string[];
};

/** A checklist section reduced to what the Overview needs. */
export type OverviewSection = {
  id: string;
  name: string;
  category: string;
};

/** One assignment: a section given to an employee for one date. */
export type OverviewAssignment = {
  sectionId: string;
  employeeId: string;
  assignedDate: string;
};

/**
 * The calendar day in the store's timezone, as YYYY-MM-DD.
 *
 * `Intl.DateTimeFormat` with an explicit timeZone is the reliable way to do
 * this: `toISOString()` would convert to UTC and silently roll the date over
 * for anyone west of Greenwich.
 */
export function storeTodayKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: STORE_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${pick('year')}-${pick('month')}-${pick('day')}`;
}

/** The day-of-week index (0 = Sunday) of an ISO date in the store's timezone. */
export function storeDayIndex(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return 0;
  // Noon avoids the DST edge case where midnight belongs to the prior day.
  return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
}

/** Hours worked by one shift. Off days and incomplete shifts are zero. */
export function shiftHours(shift: OverviewShift): number {
  if (shift.off) return 0;
  if (!shift.start || !shift.end) return 0;
  const [sh, sm] = shift.start.split(':').map(Number);
  const [eh, em] = shift.end.split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => !Number.isFinite(n))) return 0;
  const mins = eh * 60 + em - (sh * 60 + sm);
  return mins <= 0 ? 0 : mins / 60;
}

/** One employee's line on the Overview. */
export type RosterEntry = {
  employeeId: string;
  name: string;
  role: string;
  color: string;
  /** Shifts scheduled today, published only. */
  shiftCount: number;
  /** Hours scheduled today, published only. */
  hours: number;
  /** True when the manager marked today as a day off. */
  off: boolean;
  /** Today's shift times, as [start, end] pairs. */
  times: Array<[string, string]>;
  /** True when the employee has no published shift at all today. */
  unscheduled: boolean;
};

/**
 * Today's roster, published shifts only.
 *
 * An employee is "off" when they have an explicit off day, and
 * "unscheduled" when they have no row for today — the two states are
 * deliberately distinct so the manager can tell a planned day off from a
 * gap nobody has filled in yet.
 */
export function buildRoster(
  employees: OverviewEmployee[],
  shifts: OverviewShift[],
  today: string,
  dayIndex: number,
): RosterEntry[] {
  const published = shifts.filter((shift) => shift.status === 'published');

  return employees.map((employee) => {
    const own = published.filter((shift) => shift.employeeId === employee.id);
    const todays = own.filter((shift) => shift.day === dayIndex);
    const off = todays.some((shift) => shift.off);
    const worked = todays.filter((shift) => !shift.off);
    return {
      times: worked.map((shift) => [shift.start, shift.end] as [string, string]),
      employeeId: employee.id,
      name: employee.name,
      role: employee.role,
      color: employee.color,
      shiftCount: worked.length,
      hours: worked.reduce((total, shift) => total + shiftHours(shift), 0),
      off,
      unscheduled: todays.length === 0,
    };
  }).sort((a, b) => {
    // Working today first, then by hours descending, then by name so the
    // order is stable and predictable for the reader.
    if (a.unscheduled !== b.unscheduled) return a.unscheduled ? 1 : -1;
    if (a.hours !== b.hours) return b.hours - a.hours;
    return a.name.localeCompare(b.name);
  });
}

/** The headline numbers on the Overview. */
export type OverviewMetrics = {
  /** People working today (published, not off). */
  onShift: number;
  /** People marked off today. */
  offToday: number;
  /** People with no shift today at all. */
  unscheduled: number;
  /** Total published hours scheduled today. */
  hoursToday: number;
  /** Days whose schedule has not been published yet. */
  unpublishedDays: number;
  /** Total published shifts across the week. */
  publishedShifts: number;
};

/**
 * Headline metrics for the Overview.
 *
 * `unpublishedDays` counts calendar days in the current week that have
 * draft shifts but no published ones — the manager needs to know the roster
 * is incomplete even though the published numbers look clean.
 */
export function buildMetrics(
  employees: OverviewEmployee[],
  shifts: OverviewShift[],
  today: string,
  dayIndex: number,
  weekDays: number[] = [0, 1, 2, 3, 4, 5, 6],
): OverviewMetrics {
  const roster = buildRoster(employees, shifts, today, dayIndex);
  const published = shifts.filter((shift) => shift.status === 'published');

  const publishedDays = new Set(
    shifts.filter((shift) => shift.status === 'published').map((shift) => shift.day),
  );
  const draftDays = new Set(
    shifts.filter((shift) => shift.status === 'draft').map((shift) => shift.day),
  );
  const unpublishedDays = weekDays.filter(
    (day) => draftDays.has(day) && !publishedDays.has(day),
  ).length;

  return {
    onShift: roster.filter((entry) => !entry.unscheduled && !entry.off).length,
    offToday: roster.filter((entry) => entry.off).length,
    unscheduled: roster.filter((entry) => entry.unscheduled).length,
    hoursToday: roster.reduce((total, entry) => total + entry.hours, 0),
    unpublishedDays,
    publishedShifts: published.length,
  };
}

/** One task's execution state for one assignee on one date. */
export type TaskExecution = {
  taskId: string;
  label: string;
  standard: string;
  standardPhotoUrl: string;
  completed: boolean;
};

/** One assignee's slice of a section, as shown in the Overview. */
export type SectionExecution = {
  sectionId: string;
  sectionName: string;
  category: string;
  employeeId: string;
  employeeName: string;
  tasks: TaskExecution[];
  completedCount: number;
};

/**
 * Side work for a date, organised as Section -> assignee -> tasks.
 *
 * Assignment is section-level in Shiftly, so a section shows up once per
 * employee who was given it. Tasks inside a section are ordered by the
 * order the manager gave them.
 */
export function buildSideWork(
  sections: OverviewSection[],
  tasks: OverviewTask[],
  assignments: OverviewAssignment[],
  employees: OverviewEmployee[],
  date: string,
): SectionExecution[] {
  const byId = new Map(employees.map((employee) => [employee.id, employee]));
  const todayAssignments = assignments.filter((entry) => entry.assignedDate === date);

  const result: SectionExecution[] = [];
  for (const assignment of todayAssignments) {
    const section = sections.find((entry) => entry.id === assignment.sectionId);
    if (!section) continue;
    const employee = byId.get(assignment.employeeId);
    if (!employee) continue;

    const sectionTasks = tasks
      .filter((task) => task.sectionId === assignment.sectionId)
      .map((task) => ({
        taskId: task.id,
        label: task.label,
        standard: task.standard,
        standardPhotoUrl: task.standardPhotoUrl,
        completed: task.completedOn.includes(date),
      }));

    result.push({
      sectionId: section.id,
      sectionName: section.name,
      category: section.category,
      employeeId: employee.id,
      employeeName: employee.name,
      tasks: sectionTasks,
      completedCount: sectionTasks.filter((task) => task.completed).length,
    });
  }

  // Published checklists first, then by category, section, and assignee.
  const categoryOrder = ['Opening', 'Closing'];
  return result.sort((a, b) => {
    const ai = categoryOrder.indexOf(a.category);
    const bi = categoryOrder.indexOf(b.category);
    if (ai !== bi) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    if (a.sectionName !== b.sectionName) return a.sectionName.localeCompare(b.sectionName);
    return a.employeeName.localeCompare(b.employeeName);
  });
}
