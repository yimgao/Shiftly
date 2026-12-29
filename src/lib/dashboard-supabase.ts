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

/**
 * Normalizes the two time fields of a shift so the stored row can never
 * disagree with the `shifts_off_day_consistent` CHECK constraint.
 *
 * An off day carries no hours, so both times are stored as NULL. A working
 * day must carry both times; a blank string is not a valid time and would
 * otherwise slip past the constraint (which only rejects NULL) and persist a
 * "working" shift with zero hours.
 */
function normalizeTimes(
  times: { start?: string | null; end?: string | null },
  off: boolean,
): { start_time: string | null; end_time: string | null } {
  if (off) return { start_time: null, end_time: null };
  const start = (times.start ?? '').trim();
  const end = (times.end ?? '').trim();
  if (!start || !end) {
    throw new DataError('A working shift needs both a start and an end time.');
  }
  return { start_time: start, end_time: end };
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
    off?: boolean;
  },
): Promise<Shift> {
  const supabase = client();
  const off = shift.off === true;
  const times = normalizeTimes({ start: shift.start, end: shift.end }, off);
  const { data, error } = await supabase
    .from('shifts')
    .insert({
      user_id: userId,
      employee_id: shift.employeeId,
      week: shift.week,
      day_index: shift.day,
      // An off day carries no times; store NULL so "off" is distinguishable
      // from a shift that was never filled in.
      start_time: times.start_time,
      end_time: times.end_time,
      role: shift.role,
      status: shift.status,
      is_off: off,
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
    off: row.is_off === true,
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
    off: boolean;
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
  if (patch.off !== undefined) {
    body.is_off = patch.off;
    // Switching to "off" clears the times so the two states can never
    // disagree; switching back to a working shift clears the flag. Only the
    // times that were actually supplied are rewritten, so a partial patch
    // cannot wipe the hours of a working shift.
    if (patch.off) {
      body.start_time = null;
      body.end_time = null;
    } else {
      if (patch.start !== undefined) body.start_time = patch.start;
      if (patch.end !== undefined) body.end_time = patch.end;
    }
  }

  // A working shift must always carry both times. Blank strings are not
  // valid times and would pass the CHECK constraint (which only rejects
  // NULL), so they are rejected here instead of being stored.
  //
  // Only times that are part of THIS patch can be judged: a partial patch
  // (say, only the role changed) must not be rejected because it does not
  // carry the hours of the stored row. Switching a shift back on from an off
  // day is different — it needs BOTH times supplied, because the off day
  // stored NULL for both.
  const switchingOn = patch.off === false;
  const touchesTime = patch.start !== undefined || patch.end !== undefined;
  if (switchingOn || touchesTime) {
    const startText = typeof patch.start === 'string' ? patch.start.trim() : '';
    const endText = typeof patch.end === 'string' ? patch.end.trim() : '';
    const startMissing = switchingOn || patch.start !== undefined ? !startText : false;
    const endMissing = switchingOn || patch.end !== undefined ? !endText : false;
    if (startMissing || endMissing) {
      throw new DataError('A working shift needs both a start and an end time.');
    }
    if (body.start_time !== undefined) body.start_time = startText;
    if (body.end_time !== undefined) body.end_time = endText;
  }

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
    is_off: r.is_off === true,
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
    role: string | null;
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
      role: section.role,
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
    role: row.role ? String(row.role) : null,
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
    role: string | null;
  }>,
): Promise<void> {
  const supabase = client();
  const body: Record<string, unknown> = {};
  if (patch.name !== undefined) body.name = patch.name.trim();
  if (patch.sortOrder !== undefined) body.sort_order = patch.sortOrder;
  if (patch.parentSectionId !== undefined) body.parent_section_id = patch.parentSectionId;
  if (patch.splitAtStaff !== undefined) body.split_at_staff = patch.splitAtStaff;
  if (patch.role !== undefined) body.role = patch.role;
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
    standardPhotoUrl: string;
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
      standard_photo_url: item.standardPhotoUrl,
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
    standardPhotoUrl: String(row.standard_photo_url ?? ''),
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
