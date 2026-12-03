import type { DashboardData } from '@/lib/dashboard';
import {
  copyWeek,
  createChecklistItem,
  createEmployee,
  createShift,
  deleteChecklistItem,
  deleteEmployee,
  deleteShift,
  publishWeek,
  setChecklistCompletion,
  updateEmployee,
  updateShift,
} from '@/lib/dashboard-supabase';

/**
 * Diffs the previous dashboard state against the next one and writes the
 * difference to Supabase. Called after the optimistic local update so the UI
 * stays responsive; a failed write is reported through `onError`.
 *
 * Only the manager's own rows are touched — RLS on the tables guarantees the
 * same restriction server-side.
 */
export async function syncToSupabase(
  userId: string,
  prev: DashboardData,
  next: DashboardData,
  onError: (message: string) => void,
): Promise<void> {
  try {
    await syncEmployees(userId, prev, next);
    await syncShifts(userId, prev, next);
    await syncChecklists(userId, prev, next);
  } catch (err) {
    onError(err instanceof Error ? err.message : 'Could not save your changes.');
  }
}

async function syncEmployees(
  userId: string,
  prev: DashboardData,
  next: DashboardData,
): Promise<void> {
  const prevById = new Map(prev.employees.map((e) => [e.id, e]));

  for (const employee of next.employees) {
    const before = prevById.get(employee.id);
    if (!before) {
      const created = await createEmployee(userId, {
        name: employee.name,
        role: employee.role,
        color: employee.color,
      });
      // Keep the generated token (and server id) in the local state so the
      // "Copy Staff Link" button points at a working portal URL.
      employee.id = created.id;
      employee.accessToken = created.accessToken;
      continue;
    }
    if (before.name !== employee.name || before.role !== employee.role || before.color !== employee.color) {
      await updateEmployee(userId, employee.id, {
        name: employee.name,
        role: employee.role,
        color: employee.color,
      });
    }
  }

  const nextIds = new Set(next.employees.map((e) => e.id));
  for (const employee of prev.employees) {
    if (!nextIds.has(employee.id)) {
      await deleteEmployee(userId, employee.id);
    }
  }
}

async function syncShifts(
  userId: string,
  prev: DashboardData,
  next: DashboardData,
): Promise<void> {
  const prevById = new Map(prev.shifts.map((s) => [s.id, s]));

  for (const shift of next.shifts) {
    const before = prevById.get(shift.id);
    if (!before) {
      const created = await createShift(userId, {
        employeeId: shift.employeeId,
        week: shift.week,
        day: shift.day,
        start: shift.start,
        end: shift.end,
        role: shift.role,
        status: shift.status,
      });
      shift.id = created.id;
      continue;
    }
    const changed =
      before.employeeId !== shift.employeeId ||
      before.week !== shift.week ||
      before.day !== shift.day ||
      before.start !== shift.start ||
      before.end !== shift.end ||
      before.role !== shift.role ||
      before.status !== shift.status;

    if (changed) {
      await updateShift(userId, shift.id, {
        employeeId: shift.employeeId,
        week: shift.week,
        day: shift.day,
        start: shift.start,
        end: shift.end,
        role: shift.role,
        status: shift.status,
      });
    }
  }

  const nextIds = new Set(next.shifts.map((s) => s.id));
  for (const shift of prev.shifts) {
    if (!nextIds.has(shift.id)) {
      await deleteShift(userId, shift.id);
    }
  }

  // A week that just became published needs an explicit publish.
  for (const week of next.publishedWeeks) {
    if (!prev.publishedWeeks.includes(week)) {
      const allPublished = next.shifts
        .filter((s) => s.week === week)
        .every((s) => s.status === 'published');
      if (!allPublished) await publishWeek(userId, week);
    }
  }
}

async function syncChecklists(
  userId: string,
  prev: DashboardData,
  next: DashboardData,
): Promise<void> {
  const prevItems = new Map<string, { label: string; completedOn: string[]; completedBy: Record<string, string> }>();
  for (const list of prev.checklists) {
    for (const item of list.items) {
      prevItems.set(item.id, {
        label: item.label,
        completedOn: item.completedOn,
        completedBy: item.completedBy,
      });
    }
  }

  for (const list of next.checklists) {
    const before = prev.checklists.find((c) => c.id === list.id);
    for (const item of list.items) {
      const previous = prevItems.get(item.id);
      if (!previous) {
        const created = await createChecklistItem(userId, {
          category: list.title,
          title: item.label,
          sortOrder: list.items.indexOf(item) + 1,
        });
        item.id = created.id;
        continue;
      }

      // Sync per-day completion state, including who did it.
      const beforeDates = new Set(previous.completedOn);
      const afterDates = new Set(item.completedOn);
      for (const date of afterDates) {
        if (!beforeDates.has(date)) {
          await setChecklistCompletion(userId, item.id, date, true, item.completedBy[date] ?? 'Manager');
        }
      }
      for (const date of beforeDates) {
        if (!afterDates.has(date)) {
          await setChecklistCompletion(userId, item.id, date, false, previous.completedBy[date] ?? 'Manager');
        }
      }
      // Someone completing an already-done task again updates the attribution.
      for (const date of afterDates) {
        if (beforeDates.has(date) && previous.completedBy[date] !== item.completedBy[date]) {
          await setChecklistCompletion(userId, item.id, date, true, item.completedBy[date] ?? 'Manager');
        }
      }
    }

    // Removed items.
    const nextIds = new Set(list.items.map((i) => i.id));
    for (const item of before?.items ?? []) {
      if (!nextIds.has(item.id)) {
        await deleteChecklistItem(userId, item.id);
      }
    }
  }
}

export { copyWeek };
