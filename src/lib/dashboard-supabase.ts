import { getSupabase } from '@/lib/supabase';
import type {
  ChecklistCategory,
  ChecklistItem,
  ChecklistSection,
  Employee,
  Shift,
  ShiftStatus,
} from '@/lib/dashboard';

export class DataError extends Error {}

function client() {
  const supabase = getSupabase();
  if (!supabase) throw new DataError('Supabase is not configured for this deployment.');
  return supabase;
}

function fail(error: { message: string } | null): never {
  throw new DataError(error?.message ?? 'Something went wrong. Please try again.');
}

// ---------------------------------------------------------------------------
// Team
// ---------------------------------------------------------------------------

export async function createEmployee(
  userId: string,
  employee: { name: string; role: string; color: string },
): Promise<Employee> {
  const supabase = client();
  const { data, error } = await supabase
    .from('employees')
    .insert({
      user_id: userId,
      name: employee.name.trim(),
      role: employee.role.trim(),
      color: employee.color,
    })
    .select('*')
    .single();

  if (error) fail(error);

  const row = data as Record<string, unknown>;
  return {
    id: String(row.id),
    name: String(row.name),
    role: String(row.role),
    color: String(row.color),
    accessToken: String(row.access_token ?? ''),
  };
}

export async function updateEmployee(
  userId: string,
  employeeId: string,
  patch: { name?: string; role?: string; color?: string },
): Promise<void> {
  const supabase = client();
  const body: Record<string, unknown> = {};
  if (patch.name !== undefined) body.name = patch.name.trim();
  if (patch.role !== undefined) body.role = patch.role.trim();
  if (patch.color !== undefined) body.color = patch.color;
  if (Object.keys(body).length === 0) return;

  const { error } = await supabase
    .from('employees')
    .update(body)
    .eq('id', employeeId)
    .eq('user_id', userId);
  if (error) fail(error);
}

export async function deleteEmployee(userId: string, employeeId: string): Promise<void> {
  const supabase = client();
  const { error } = await supabase.from('employees').delete().eq('id', employeeId).eq('user_id', userId);
  if (error) fail(error);
}

// ---------------------------------------------------------------------------
// Schedule
// ---------------------------------------------------------------------------

export async function createShift(
  userId: string,
  shift: {
    employeeId: string;
    week: string;
    day: number;
    start: string;
    end: string;
    role: string;
    status: ShiftStatus;
  },
): Promise<Shift> {
  const supabase = client();
  const { data, error } = await supabase
    .from('shifts')
    .insert({
      user_id: userId,
      employee_id: shift.employeeId,
      week: shift.week,
      day_index: shift.day,
      start_time: shift.start,
      end_time: shift.end,
      role: shift.role,
      status: shift.status,
    })
    .select('*')
    .single();

  if (error) fail(error);

  const row = data as Record<string, unknown>;
  return {
    id: String(row.id),
    employeeId: String(row.employee_id),
    day: Number(row.day_index),
    start: String(row.start_time ?? ''),
    end: String(row.end_time ?? ''),
    role: String(row.role ?? ''),
    week: String(row.week),
    status: (row.status as ShiftStatus) ?? 'draft',
  };
}

export async function updateShift(
  userId: string,
  shiftId: string,
  patch: Partial<{
    employeeId: string;
    week: string;
    day: number;
    start: string;
    end: string;
    role: string;
    status: ShiftStatus;
  }>,
): Promise<void> {
  const supabase = client();
  const body: Record<string, unknown> = {};
  if (patch.employeeId !== undefined) body.employee_id = patch.employeeId;
  if (patch.week !== undefined) body.week = patch.week;
  if (patch.day !== undefined) body.day_index = patch.day;
  if (patch.start !== undefined) body.start_time = patch.start;
  if (patch.end !== undefined) body.end_time = patch.end;
  if (patch.role !== undefined) body.role = patch.role;
  if (patch.status !== undefined) body.status = patch.status;
  if (Object.keys(body).length === 0) return;

  const { error } = await supabase.from('shifts').update(body).eq('id', shiftId).eq('user_id', userId);
  if (error) fail(error);
}

export async function deleteShift(userId: string, shiftId: string): Promise<void> {
  const supabase = client();
  const { error } = await supabase.from('shifts').delete().eq('id', shiftId).eq('user_id', userId);
  if (error) fail(error);
}

/** Publishes every shift of a week in one statement. */
export async function publishWeek(userId: string, week: string): Promise<void> {
  const supabase = client();
  const { error } = await supabase
    .from('shifts')
    .update({ status: 'published' })
    .eq('user_id', userId)
    .eq('week', week);
  if (error) fail(error);
}

/** Copies a week of shifts onto another week, preserving relative positions. */
export async function copyWeek(
  userId: string,
  fromWeek: string,
  toWeek: string,
): Promise<void> {
  const supabase = client();

  const { data: source, error: readError } = await supabase
    .from('shifts')
    .select('*')
    .eq('user_id', userId)
    .eq('week', fromWeek);
  if (readError) fail(readError);

  const rows = ((source ?? []) as Record<string, unknown>[]).filter((r) => r.status === 'published');
  if (rows.length === 0) return;

  const { data: existing, error: existingError } = await supabase
    .from('shifts')
    .select('id')
    .eq('user_id', userId)
    .eq('week', toWeek);
  if (existingError) fail(existingError);

  if ((existing ?? []).length > 0) {
    const { error: deleteError } = await supabase
      .from('shifts')
      .delete()
      .eq('user_id', userId)
      .eq('week', toWeek);
    if (deleteError) fail(deleteError);
  }

  const inserts = rows.map((r) => ({
    user_id: userId,
    employee_id: r.employee_id,
    week: toWeek,
    day_index: r.day_index,
    start_time: r.start_time,
    end_time: r.end_time,
    role: r.role,
    status: 'published' as ShiftStatus,
  }));

  const { error } = await supabase.from('shifts').insert(inserts);
  if (error) fail(error);
}

// ---------------------------------------------------------------------------
// Checklists
// ---------------------------------------------------------------------------

export async function createChecklistSection(
  userId: string,
  section: {
    id: string;
    category: ChecklistCategory;
    name: string;
    sortOrder: number;
    parentSectionId: string | null;
    splitAtStaff: number | null;
  },
): Promise<ChecklistSection> {
  const supabase = client();
  const { data, error } = await supabase
    .from('checklist_sections')
    .insert({
      id: section.id,
      user_id: userId,
      category: section.category,
      name: section.name.trim(),
      sort_order: section.sortOrder,
      parent_section_id: section.parentSectionId,
      split_at_staff: section.splitAtStaff,
    })
    .select('*')
    .single();

  if (error) fail(error);

  const row = data as Record<string, unknown>;
  return {
    id: String(row.id),
    category: String(row.category) as ChecklistCategory,
    name: String(row.name),
    sortOrder: Number(row.sort_order ?? 0),
    parentSectionId: row.parent_section_id ? String(row.parent_section_id) : null,
    splitAtStaff: typeof row.split_at_staff === 'number' ? row.split_at_staff : null,
  };
}

export async function updateChecklistSection(
  userId: string,
  sectionId: string,
  patch: Partial<{
    name: string;
    sortOrder: number;
    parentSectionId: string | null;
    splitAtStaff: number | null;
  }>,
): Promise<void> {
  const supabase = client();
  const body: Record<string, unknown> = {};
  if (patch.name !== undefined) body.name = patch.name.trim();
  if (patch.sortOrder !== undefined) body.sort_order = patch.sortOrder;
  if (patch.parentSectionId !== undefined) body.parent_section_id = patch.parentSectionId;
  if (patch.splitAtStaff !== undefined) body.split_at_staff = patch.splitAtStaff;
  if (Object.keys(body).length === 0) return;

  const { error } = await supabase
    .from('checklist_sections')
    .update(body)
    .eq('id', sectionId)
    .eq('user_id', userId);
  if (error) fail(error);
}

export async function deleteChecklistSection(userId: string, sectionId: string): Promise<void> {
  const supabase = client();
  const { error } = await supabase
    .from('checklist_sections')
    .delete()
    .eq('id', sectionId)
    .eq('user_id', userId);
  if (error) fail(error);
}

export async function createChecklistItem(
  userId: string,
  item: {
    id: string;
    category: string;
    sectionId: string | null;
    title: string;
    sortOrder: number;
    description: string;
    standard: string;
  },
): Promise<ChecklistItem> {
  const supabase = client();
  const { data, error } = await supabase
    .from('checklist_items')
    .insert({
      id: item.id,
      user_id: userId,
      category: item.category,
      section_id: item.sectionId,
      title: item.title.trim(),
      sort_order: item.sortOrder,
      description: item.description,
      standard: item.standard,
    })
    .select('*')
    .single();

  if (error) fail(error);

  const row = data as Record<string, unknown>;
  return {
    id: String(row.id),
    label: String(row.title),
    description: String(row.description ?? ''),
    standard: String(row.standard ?? ''),
    sectionId: row.section_id ? String(row.section_id) : null,
    photos: {},
    notes: {},
    done: false,
    completedOn: [],
    completedBy: {},
    completedAt: {},
  };
}

export async function deleteChecklistItem(userId: string, itemId: string): Promise<void> {
  const supabase = client();
  const { error } = await supabase
    .from('checklist_items')
    .delete()
    .eq('id', itemId)
    .eq('user_id', userId);
  if (error) fail(error);
}

/** Marks an item complete/uncomplete for a given day, recording who did it. */
export async function setChecklistCompletion(
  userId: string,
  itemId: string,
  date: string,
  completed: boolean,
  completedBy: string,
): Promise<{ completedAt: string }> {
  const supabase = client();

  if (completed) {
    const { data, error } = await supabase
      .from('checklist_logs')
      .upsert(
        {
          user_id: userId,
          item_id: itemId,
          completed_date: date,
          completed_by: completedBy,
          completed_at: new Date().toISOString(),
        },
        { onConflict: 'item_id,completed_date' },
      )
      .select('completed_at')
      .single();

    if (error) fail(error);
    const row = data as Record<string, unknown> | null;
    return { completedAt: String(row?.completed_at ?? new Date().toISOString()) };
  }

  const { error } = await supabase
    .from('checklist_logs')
    .delete()
    .eq('item_id', itemId)
    .eq('completed_date', date)
    .eq('user_id', userId);
  if (error) fail(error);
  return { completedAt: '' };
}

// ---------------------------------------------------------------------------
// Optimistic helpers
// ---------------------------------------------------------------------------

/**
 * Applies an optimistic change to the local dashboard state, then runs the
 * remote write. On failure the state is rolled back and the error surfaced.
 */
export async function optimistic(
  apply: () => void,
  revert: () => void,
  remote: () => Promise<void>,
  onError?: (message: string) => void,
): Promise<void> {
  apply();
  try {
    await remote();
  } catch (err) {
    revert();
    onError?.(err instanceof Error ? err.message : 'Something went wrong.');
  }
}
