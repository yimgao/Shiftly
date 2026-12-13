import { getSupabase } from '@/lib/supabase';
import { compressChecklistPhoto } from '@/lib/checklist-photo';
import {
  sundayOf,
  weekKey,
  type Employee,
} from '@/lib/dashboard';

export type StaffShift = {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeRole: string;
  employeeColor: string;
  day: number;
  start: string;
  end: string;
  role: string;
  /** The day is explicitly marked off — no working hours. */
  off: boolean;
};

export type StaffChecklistItem = {
  id: string;
  sectionId: string;
  sectionName: string;
  category: string;
  title: string;
  description: string;
  standard: string;
  /** Manager-authored reference photo showing what "done" looks like. */
  standardPhotoUrl: string;
  sortOrder: number;
};

export type StaffChecklistLog = {
  itemId: string;
  completedDate: string;
  completedBy: string;
  completedAt: string;
  photoUrl: string;
  notes: string;
};

export type StaffPortalData = {
  employee: Pick<Employee, 'id' | 'name' | 'role' | 'color'>;
  myShifts: StaffShift[];

  checklistItems: StaffChecklistItem[];
  checklistLogs: StaffChecklistLog[];
};

export class StaffError extends Error {}

type JsonRow = Record<string, unknown>;

const str = (value: unknown, fallback = ''): string =>
  value === null || value === undefined ? fallback : String(value);

function supabasePortalData(token: string, week: string, date: string): Promise<StaffPortalData> {
  const supabase = getSupabase();
  if (!supabase) throw new StaffError('Supabase is not configured for this deployment.');

  return Promise.resolve(
    supabase.rpc(
      'get_staff_portal_data',
      { p_token: token, p_week: week, p_date: date },
    ),
  ).then((res): StaffPortalData => {
    if (res.error) throw new StaffError(res.error.message);
    const payload = (res.data ?? {}) as JsonRow;

    const employee = (payload.employee ?? {}) as JsonRow;
    const toShift = (s: JsonRow): StaffShift => ({
      id: str(s.id),
      employeeId: str(s.employee_id, str(employee.id)),
      employeeName: str(s.employee_name, str(employee.name)),
      employeeRole: str(s.employee_role, str(employee.role)),
      employeeColor: str(s.employee_color, str(employee.color, 'bg-brand-500')),
      day: Number(s.day_index ?? 0),
      start: str(s.start_time),
      end: str(s.end_time),
      role: str(s.role),
      off: s.is_off === true || s.is_off === 'true',
    });

    const asArray = (value: unknown): JsonRow[] =>
      Array.isArray(value) ? (value as JsonRow[]) : [];

    return {
      employee: {
        id: str(employee.id),
        name: str(employee.name),
        role: str(employee.role),
        color: str(employee.color, 'bg-brand-500'),
      },
      myShifts: asArray(payload.my_shifts).map(toShift),

      checklistItems: asArray(payload.checklist_items).map((i) => ({
        id: str(i.id),
        sectionId: str(i.section_id),
        sectionName: str(i.section_name, 'Section'),
        category: str(i.category),
        title: str(i.title),
        description: str(i.description),
        standard: str(i.standard),
        standardPhotoUrl: str(i.standard_photo_url),
        sortOrder: Number(i.sort_order ?? 0),
      })),
      checklistLogs: asArray(payload.checklist_logs).map((l) => ({
        itemId: str(l.item_id),
        completedDate: str(l.completed_date),
        completedBy: str(l.completed_by, 'Manager'),
        completedAt: str(l.completed_at),
        photoUrl: str(l.photo_url),
        notes: str(l.notes),
      })),
    } satisfies StaffPortalData;
  });
}

/** Loads the portal data for a token. */
export function loadStaffPortalData(
  token: string,
  week: string,
  date: string,
): Promise<StaffPortalData> {
  if (!getSupabase()) throw new StaffError('Supabase is not configured for this deployment.');
  return supabasePortalData(token, week, date);
}

/** Completion is one-way and requires photographic proof of assigned work. */
export async function completeStaffChecklist(
  token: string,
  itemId: string,
  date: string,
  photoUrl: string,
  notes: string,
): Promise<{ completed: boolean; completedAt: string }> {
  if (!photoUrl.trim()) throw new StaffError('A completion photo is required.');
  const supabase = getSupabase();

  if (supabase) {
    const { data, error } = await supabase.rpc('complete_staff_checklist_item', {
      p_token: token,
      p_item_id: itemId,
      p_date: date,
      p_photo_url: photoUrl,
      p_notes: notes.trim(),
    });
    if (error) throw new StaffError(error.message);
    const payload = (data ?? {}) as JsonRow;
    return {
      completed: Boolean(payload.completed),
      completedAt: str(payload.completed_at, new Date().toISOString()),
    };
  }

  throw new StaffError('Supabase is not configured for this deployment.');
}

export function currentWeek(): string {
  return weekKey(sundayOf(new Date()));
}

export async function uploadStaffPhoto(token: string, itemId: string, date: string, file: File): Promise<string> {
  const blob = await compressChecklistPhoto(file);
  const client = getSupabase();
  if (!client) throw new StaffError('Supabase is not configured for this deployment.');
  const { data, error } = await client.rpc('create_staff_checklist_photo_upload', {
    p_token: token, p_item_id: itemId, p_date: date,
  });
  if (error) throw new StaffError(error.message);
  const path = String(data.path);
  const bucket = client.storage.from('checklist-photos');
  const result = await bucket.upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (result.error) throw new StaffError(result.error.message);
  return bucket.getPublicUrl(path).data.publicUrl;
}
