import { getSupabase } from '@/lib/supabase';
import {
  loadLocalData,
  mondayOf,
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
  category: string;
  title: string;
  sortOrder: number;
};

export type StaffChecklistLog = {
  itemId: string;
  completedDate: string;
  completedBy: string;
  completedAt: string;
};

export type StaffPortalData = {
  employee: Pick<Employee, 'id' | 'name' | 'role' | 'color'>;
  myShifts: StaffShift[];
  teamShifts: StaffShift[];
  checklistItems: StaffChecklistItem[];
  checklistLogs: StaffChecklistLog[];
};

export class StaffError extends Error {}

function localPortalData(token: string, week: string, date: string): StaffPortalData {
  const data = loadLocalData();
  const employee = data.employees.find((e) => e.accessToken === token);
  if (!employee) throw new StaffError('invalid_access_token');

  const published = data.shifts.filter((s) => s.week === week && s.status === 'published');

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
  for (const list of data.checklists) {
    for (const item of list.items) {
      if (!item.completedOn.includes(date)) continue;
      logs.push({
        itemId: item.id,
        completedDate: date,
        completedBy: item.completedBy?.[date] ?? 'Manager',
        completedAt: item.completedAt?.[date] ?? new Date().toISOString(),
      });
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
    teamShifts: published.map(toStaffShift),
    checklistItems: data.checklists.flatMap((list) =>
      list.items.map((item) => ({
        id: item.id,
        category: list.title,
        title: item.label,
        sortOrder: 0,
      })),
    ),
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
      teamShifts: asArray(payload.team_shifts).map(toShift),
      checklistItems: asArray(payload.checklist_items).map((i) => ({
        id: str(i.id),
        category: str(i.category),
        title: str(i.title),
        sortOrder: Number(i.sort_order ?? 0),
      })),
      checklistLogs: asArray(payload.checklist_logs).map((l) => ({
        itemId: str(l.item_id),
        completedDate: str(l.completed_date),
        completedBy: str(l.completed_by, 'Manager'),
        completedAt: str(l.completed_at),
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
  if (getSupabase()) return supabasePortalData(token, week, date);
  return Promise.resolve().then(() => localPortalData(token, week, date));
}

/**
 * Toggles a checklist item for the given day. Uses the staff RPC when Supabase
 * is available, otherwise falls back to the localStorage demo store.
 */
export async function toggleStaffChecklist(
  token: string,
  itemId: string,
  date: string,
  completedBy: string,
): Promise<{ completed: boolean; completedAt: string }> {
  const supabase = getSupabase();

  if (supabase) {
    const { data, error } = await supabase.rpc('toggle_staff_checklist_item', {
      p_token: token,
      p_item_id: itemId,
      p_date: date,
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
  let updated = data;
  let completed = false;
  let completedAt = '';

  updated = {
    ...updated,
    checklists: updated.checklists.map((list) => ({
      ...list,
      items: list.items.map((item) => {
        if (item.id !== itemId) return item;
        const completedOn = item.completedOn.includes(date)
          ? item.completedOn.filter((d) => d !== date)
          : [...item.completedOn, date];
        const completedByMap = { ...item.completedBy };
        const completedAtMap = { ...item.completedAt };
        if (completedOn.includes(date)) {
          completed = true;
          completedByMap[date] = completedBy;
          completedAtMap[date] = new Date().toISOString();
          completedAt = completedAtMap[date];
        } else {
          delete completedByMap[date];
          delete completedAtMap[date];
        }
        return {
          ...item,
          done: completedOn.includes(dateKey(new Date())),
          completedOn,
          completedBy: completedByMap,
          completedAt: completedAtMap,
        };
      }),
    })),
  };

  try {
    localStorage.setItem('shiftly-dashboard-v1', JSON.stringify(updated));
  } catch {
    // ignore
  }

  return { completed, completedAt };
}

export function currentWeek(): string {
  return weekKey(mondayOf(new Date()));
}
