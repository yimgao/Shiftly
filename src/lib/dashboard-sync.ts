import type { DashboardData, ChecklistItem } from '@/lib/dashboard';
import { getSupabase } from '@/lib/supabase';
import {
  copyWeek,
  createChecklistItem,
  createEmployee,
  createShift,
  deleteChecklistItem,
  deleteEmployee,
  deleteShift,
  publishWeek,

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
    await syncAssignments(userId, prev, next);
  } catch (err) {
    onError(err instanceof Error ? err.message : 'Could not save your changes.');
    throw err;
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
  const prevItems = new Map<string, ChecklistItem>();
  for (const list of prev.checklists) {
    for (const item of list.items) {
      prevItems.set(item.id, item);
    }
  }

  for (const list of next.checklists) {
    const before = prev.checklists.find((c) => c.id === list.id);
    // Parents precede children for the self-referencing foreign key.
    for (const item of [...list.items].sort((a, b) => Number(Boolean(a.parentItemId)) - Number(Boolean(b.parentItemId)))) {
      const previous = prevItems.get(item.id);
      if (!previous) {
        const created = await createChecklistItem(userId, {
          id: item.id,
          category: list.title,
          title: item.label,
          sortOrder: list.items.indexOf(item) + 1,
          description: item.description,
          standard: item.standard,
          parentItemId: item.parentItemId,
          splitAtStaff: item.splitAtStaff,
        });
        item.id = created.id;
        continue;
      }

      if (previous.label !== item.label || previous.description !== item.description || previous.standard !== item.standard || previous.parentItemId !== item.parentItemId || previous.splitAtStaff !== item.splitAtStaff) {
        const { error } = await getSupabase()!.from('checklist_items').update({
          title: item.label, description: item.description, standard: item.standard,
          parent_item_id: item.parentItemId, split_at_staff: item.splitAtStaff,
        }).eq('id', item.id).eq('user_id', userId);
        if (error) throw new Error(error.message);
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

async function syncAssignments(userId: string, prev: DashboardData, next: DashboardData): Promise<void> {
  const client = getSupabase()!;
  const key = (a: DashboardData['checklistAssignments'][number]) => `${a.itemId}:${a.assignedDate}`;
  const before = new Map(prev.checklistAssignments.map((a) => [key(a), a]));
  const after = new Set(next.checklistAssignments.map(key));
  for (const assignment of prev.checklistAssignments) {
    if (!after.has(key(assignment))) {
      const { error } = await client.from('checklist_assignments').delete().eq('user_id', userId)
        .eq('item_id', assignment.itemId).eq('assigned_date', assignment.assignedDate);
      if (error) throw new Error(error.message);
    }
  }
  const rows = next.checklistAssignments.filter((a) => before.get(key(a))?.employeeId !== a.employeeId).map((a) => ({
    user_id: userId, item_id: a.itemId, employee_id: a.employeeId, assigned_date: a.assignedDate,
  }));
  if (rows.length) {
    const { error } = await client.from('checklist_assignments').upsert(rows, { onConflict: 'item_id,assigned_date' });
    if (error) throw new Error(error.message);
  }
}

export { copyWeek };
