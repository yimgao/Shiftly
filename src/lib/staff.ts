import { getSupabase } from '@/lib/supabase';
import { compressChecklistPhoto, photoDataUrl } from '@/lib/checklist-photo';
import {
  loadLocalData,
  saveLocalData,
  sundayOf,
  weekKey,
  dateKey,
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
};

export type StaffChecklistItem = {
  id: string;
  sectionId: string;
  sectionName: string;
  category: string;
  title: string;
  description: string;
  standard: string;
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

function localPortalData(token: string, week: string, date: string): StaffPortalData {
  const data = loadLocalData();
  const employee = data.employees.find((e) => e.accessToken === token);
  if (!employee) throw new StaffError('invalid_access_token');

  const published = data.shifts.filter((s) => s.week === week && s.status === 'published');
  const assignedSections = new Set(
    data.checklistAssignments
      .filter((assignment) => assignment.employeeId === employee.id && assignment.assignedDate === date)
      .map((assignment) => assignment.sectionId),
  );

  const toStaffShift = (s: (typeof data.shifts)[number]): StaffShift => {
    const emp = data.employees.find((e) => e.id === s.employeeId);
    return {
      id: s.id,
      employeeId: s.employeeId,
      employeeName: emp?.name ?? 'Team member',
      employeeRole: emp?.role ?? '',
      employeeColor: emp?.color ?? 'bg-brand-500',
      day: s.day,
      start: s.start,
      end: s.end,
      role: s.role,
    };
  };

  const logs: StaffChecklistLog[] = [];
  const checklistItems: StaffChecklistItem[] = [];

  for (const list of data.checklists) {
    const ordered: typeof list.sections = [];
    const tops = list.sections
      .filter((section) => !section.parentSectionId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    for (const top of tops) {
      ordered.push(top);
      ordered.push(
        ...list.sections
          .filter((section) => section.parentSectionId === top.id)
          .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
      );
    }

    for (const section of ordered) {
      if (!assignedSections.has(section.id)) continue;
      for (const item of list.items.filter((entry) => entry.sectionId === section.id)) {
        checklistItems.push({
          id: item.id,
          sectionId: section.id,
          sectionName: section.name,
          category: list.title,
          title: item.label,
          description: item.description,
          standard: item.standard,
          sortOrder: checklistItems.length,
        });
        if (!item.completedOn.includes(date)) continue;
        logs.push({
          itemId: item.id,
          completedDate: date,
          completedBy: item.completedBy?.[date] ?? 'Manager',
          completedAt: item.completedAt?.[date] ?? new Date().toISOString(),
          photoUrl: item.photos[date] ?? '',
          notes: item.notes[date] ?? '',
        });
      }
    }
  }

  return {
    employee: {
      id: employee.id,
      name: employee.name,
      role: employee.role,
      color: employee.color,
    },
    myShifts: published.filter((s) => s.employeeId === employee.id).map(toStaffShift),

    checklistItems,
    checklistLogs: logs,
  };
}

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

/** Loads the portal data for a token, using Supabase when it is configured. */
export function loadStaffPortalData(
  token: string,
  week: string,
  date: string,
): Promise<StaffPortalData> {
  if (localStorage.getItem('shiftly-demo-mode') !== '1' && getSupabase()) return supabasePortalData(token, week, date);
  return Promise.resolve().then(() => localPortalData(token, week, date));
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
  const supabase = localStorage.getItem('shiftly-demo-mode') === '1' ? null : getSupabase();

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

  // Demo Mode: mutate the localStorage store directly.
  const data = loadLocalData();
  const employee = data.employees.find((e) => e.accessToken === token);
  if (!employee) throw new StaffError('invalid_access_token');
  if (date !== dateKey(new Date())) throw new StaffError('Only today’s assigned tasks can be completed.');
  const task = data.checklists.flatMap((list) => list.items).find((item) => item.id === itemId);
  if (!task) throw new StaffError('Task not found.');
  if (
    !task.sectionId ||
    !data.checklistAssignments.some(
      (assignment) =>
        assignment.sectionId === task.sectionId &&
        assignment.employeeId === employee.id &&
        assignment.assignedDate === date,
    )
  ) {
    throw new StaffError('This task is not assigned to you.');
  }
  if (!/^data:image\/jpeg;base64,/.test(photoUrl)) throw new StaffError('Please attach a JPEG photo.');
  if (task.completedOn.includes(date)) return { completed: true, completedAt: task.completedAt[date] };
  const completedAt = new Date().toISOString();
  const updated = {
    ...data,
    checklists: data.checklists.map((list) => ({
      ...list,
      items: list.items.map((item) => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          done: true,
          completedOn: [...item.completedOn, date],
          completedBy: { ...item.completedBy, [date]: employee.name },
          completedAt: { ...item.completedAt, [date]: completedAt },
          photos: { ...item.photos, [date]: photoUrl },
          notes: { ...item.notes, [date]: notes.trim() },
        };
      }),
    })),
  };

  saveLocalData(updated);
  return { completed: true, completedAt };
}

export function currentWeek(): string {
  return weekKey(sundayOf(new Date()));
}

export async function uploadStaffPhoto(token: string, itemId: string, date: string, file: File): Promise<string> {
  const blob = await compressChecklistPhoto(file);
  const client = localStorage.getItem('shiftly-demo-mode') === '1' ? null : getSupabase();
  if (!client) return photoDataUrl(blob);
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
