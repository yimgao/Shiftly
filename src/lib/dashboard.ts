import { useEffect, useRef, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { useStore } from '@/lib/useStore';
import { syncToSupabase } from '@/lib/dashboard-sync';
import { defaultChecklistData } from '@/lib/checklists';

export type Shift = {
  id: string;
  employeeId: string;
  day: number; // 0 = Sunday
  start: string; // "09:00"
  end: string; // "17:00"
  role: string;
  week: string; // ISO date (Sunday) of the week this shift belongs to
  status: ShiftStatus;
  /**
   * True when the manager explicitly marked this day as "off" for the
   * employee. An off day is real schedule data — it is not the same as the
   * employee simply having no row yet — so it is stored with empty start/end
   * times and counted as zero hours.
   */
  off?: boolean;
};

export type ShiftStatus = 'draft' | 'published';

export type Employee = {
  id: string;
  name: string;
  role: string;
  color: string;
  /** Secret token used for the /staff/:token employee portal. */
  accessToken: string;
};

export type ChecklistCategory = 'Opening' | 'Closing';

export type ChecklistSection = {
  id: string;
  category: ChecklistCategory;
  name: string;
  sortOrder: number;
  parentSectionId: string | null;
  splitAtStaff: number | null;
  /**
   * Staff role this section belongs to, e.g. "Server" or "Bartender".
   * Auto-assignment prefers staff whose role matches; null means any role.
   */
  role: string | null;
};

export type ChecklistItem = {
  id: string;
  label: string;
  description: string;
  standard: string;
  /** Manager-authored reference photo showing what "done" looks like. */
  standardPhotoUrl: string;
  sectionId: string | null;
  photos: Record<string, string>;
  notes: Record<string, string>;
  done: boolean;
  // Days (YYYY-MM-DD) on which this item was completed.
  completedOn: string[];
  /** Who completed it, per day: YYYY-MM-DD -> "Ava" | "Manager". */
  completedBy: Record<string, string>;
  /** Completion timestamp per day: YYYY-MM-DD -> ISO string. */
  completedAt: Record<string, string>;
};

export type Checklist = {
  id: string;
  title: ChecklistCategory;
  sections: ChecklistSection[];
  items: ChecklistItem[];
};

/** Completed item ids per list per calendar day (YYYY-MM-DD). */
export type ChecklistLog = Record<string, Record<string, string[]>>;

export type OnboardingTask = {
  id: string;
  label: string;
  minutes: number;
  done: boolean;
};

export type ChecklistAssignment = {
  id: string;
  sectionId: string;
  employeeId: string;
  assignedDate: string;
};

export type DashboardData = {
  checklistAssignments: ChecklistAssignment[];
  onboarding: OnboardingTask[];
  employees: Employee[];
  shifts: Shift[];
  publishedWeeks: string[];
  checklists: Checklist[];
  checklistLog: ChecklistLog;
};

// Pastel avatar palette (v3): light background + dark initials text.
// Every entry is a literal class string so Tailwind generates it.
export const AVATAR_COLORS = [
  'bg-emerald-100 text-emerald-800',
  'bg-orange-100 text-orange-800',
  'bg-indigo-100 text-indigo-700',
  'bg-amber-100 text-amber-800',
  'bg-sky-100 text-sky-800',
  'bg-rose-100 text-rose-700',
];

// Employees created before the v3 reskin have an old-palette class string
// stored in the DB. Map each legacy value to its nearest pastel equivalent
// at render time so existing avatars keep a background without a data
// migration. Unknown values fall back to the first palette entry.
const LEGACY_AVATAR_COLORS: Record<string, string> = {
  'bg-brand-500': 'bg-emerald-100 text-emerald-800',
  'bg-coral-500': 'bg-orange-100 text-orange-800',
  'bg-amber2-500': 'bg-amber-100 text-amber-800',
  'bg-sky-600': 'bg-sky-100 text-sky-800',
  'bg-rose-500': 'bg-rose-100 text-rose-700',
};

export function avatarColorClass(color: string | null | undefined): string {
  if (color && AVATAR_COLORS.includes(color)) return color;
  if (color && LEGACY_AVATAR_COLORS[color]) return LEGACY_AVATAR_COLORS[color];
  return AVATAR_COLORS[0];
}

export const uid = () => Math.random().toString(36).slice(2, 10);

/**
 * Generates a staff portal access token. Mirrors the Postgres default
 * (`encode(gen_random_bytes(12), 'hex')`) so Supabase tokens
 * look the same.
 */
export function makeAccessToken(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Week and date helpers live in their own dependency-free module so they can
// be unit tested without pulling in React or Supabase. They are re-exported
// here because most call sites already import them from '@/lib/dashboard'.
import {
  sundayOf,
  weekNumber,
  weekKey,
  dateKey,
  todayKey,
  formatDateShort,
  formatDateLong,
  hoursBetween,
  weekDates,
  DAY_NAMES,
  DAY_SHORT,
} from './week';

export {
  sundayOf,
  weekNumber,
  weekKey,
  dateKey,
  todayKey,
  formatDateShort,
  formatDateLong,
  hoursBetween,
  weekDates,
  DAY_NAMES,
  DAY_SHORT,
};

export function formatTime12(time: string): string {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  if (Number.isNaN(h)) return time;
  const period = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return m ? `${hour}:${String(m).padStart(2, '0')} ${period}` : `${hour} ${period}`;
}

/** "7:15 AM" style stamp used by the checklist completion metadata. */
export function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

// ---------------------------------------------------------------------------
// Default seed data
// ---------------------------------------------------------------------------

/**
 * The onboarding checklist every new store starts with. These are progress
 * markers for the owner, not sample data.
 */
export function defaultOnboarding(): OnboardingTask[] {
  return [
    { id: uid(), label: 'Add your team members', minutes: 2, done: true },
    { id: uid(), label: 'Create your first schedule', minutes: 3, done: true },
    { id: uid(), label: 'Set up the time clock', minutes: 2, done: false },
    { id: uid(), label: 'Invite employees to the app', minutes: 1, done: false },
  ];
}

/**
 * A blank dataset for accounts that have not created anything yet. Used as the
 * initial state so an authenticated user never sees seed data before their
 * own Supabase rows arrive.
 */
export function emptyData(): DashboardData {
  return {
    checklistAssignments: [],
    onboarding: defaultOnboarding(),
    employees: [],
    shifts: [],
    publishedWeeks: [],
    checklists: [],
    checklistLog: {},
  };
}

// ---------------------------------------------------------------------------
// Supabase adapter
// ---------------------------------------------------------------------------

type SupabaseRow = Record<string, unknown>;

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function asNumber(v: unknown, fallback = 0): number {
  return typeof v === 'number' ? v : fallback;
}

function toEmployees(rows: SupabaseRow[]): Employee[] {
  return rows.map((r) => ({
    id: asString(r.id),
    name: asString(r.name),
    role: asString(r.role),
    color: asString(r.color, AVATAR_COLORS[0]),
    accessToken: asString(r.access_token),
  }));
}

function toShifts(rows: SupabaseRow[]): Shift[] {
  return rows.map((r) => ({
    id: asString(r.id),
    employeeId: asString(r.employee_id),
    day: asNumber(r.day_index),
    start: asString(r.start_time),
    end: asString(r.end_time),
    role: asString(r.role),
    week: asString(r.week),
    status: (asString(r.status, 'draft') as ShiftStatus),
    off: r.is_off === true,
  }));
}

/**
 * Loads every row owned by the resolved store owner and folds it into the same
 * shape the local adapter uses.
 */
export async function loadSupabaseData(userId: string): Promise<DashboardData> {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured for this deployment.');

  const [employeesRes, shiftsRes, sectionsRes, itemsRes, logsRes, assignmentsRes] = await Promise.all([
    supabase.from('employees').select('*').eq('user_id', userId),
    supabase.from('shifts').select('*').eq('user_id', userId),
    supabase.from('checklist_sections').select('*').eq('user_id', userId),
    supabase.from('checklist_items').select('*').eq('user_id', userId),
    supabase.from('checklist_logs').select('*').eq('user_id', userId),
    supabase.from('checklist_assignments').select('*').eq('user_id', userId),
  ]);

  const firstError = employeesRes.error ?? shiftsRes.error ?? sectionsRes.error ?? itemsRes.error ?? logsRes.error ?? assignmentsRes.error;
  if (firstError) throw new Error(firstError.message);

  const employees = toEmployees((employeesRes.data ?? []) as SupabaseRow[]);
  const shifts = toShifts((shiftsRes.data ?? []) as SupabaseRow[]);

  const sections: ChecklistSection[] = ((sectionsRes.data ?? []) as SupabaseRow[])
    .map((r) => ({
      id: asString(r.id),
      category: asString(r.category) as ChecklistCategory,
      name: asString(r.name),
      sortOrder: asNumber(r.sort_order),
      parentSectionId: asString(r.parent_section_id) || null,
      splitAtStaff: typeof r.split_at_staff === 'number' ? r.split_at_staff : null,
      role: asString(r.role) || null,
    }))
    .sort((a, b) => {
      if (a.category !== b.category) return a.category === 'Opening' ? -1 : b.category === 'Opening' ? 1 : 0;
      return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
    });

  // Group checklist items into Opening / Closing lists.
  const itemRows = ((itemsRes.data ?? []) as SupabaseRow[]).slice().sort((a, b) => {
    const ca = asString(a.category);
    const cb = asString(b.category);
    if (ca !== cb) return ca === 'Opening' ? -1 : cb === 'Opening' ? 1 : 0;
    return asNumber(a.sort_order) - asNumber(b.sort_order);
  });

  const categoryOrder: string[] = [];
  for (const section of sections) {
    if (!categoryOrder.includes(section.category)) categoryOrder.push(section.category);
  }
  for (const row of itemRows) {
    const cat = asString(row.category);
    if (!categoryOrder.includes(cat)) categoryOrder.push(cat);
  }
  if (!categoryOrder.includes('Opening')) categoryOrder.unshift('Opening');
  if (!categoryOrder.includes('Closing')) categoryOrder.push('Closing');

  const checklists: Checklist[] = categoryOrder.map((cat) => ({
    id: cat.toLowerCase(),
    title: cat as ChecklistCategory,
    sections: sections.filter((section) => section.category === cat),
    items: itemRows
      .filter((r) => asString(r.category) === cat)
      .map((r) => {
        const id = asString(r.id);
        const logs = ((logsRes.data ?? []) as SupabaseRow[]).filter(
          (l) => asString(l.item_id) === id,
        );
        const completedOn: string[] = [];
        const completedBy: Record<string, string> = {};
        const completedAt: Record<string, string> = {};
        const photos: Record<string, string> = {};
        const notes: Record<string, string> = {};
        for (const log of logs) {
          const date = asString(log.completed_date);
          completedOn.push(date);
          completedBy[date] = asString(log.completed_by, 'Manager');
          completedAt[date] = asString(log.completed_at);
          photos[date] = asString(log.photo_url);
          notes[date] = asString(log.notes);
        }
        return {
          id,
          label: asString(r.title),
          description: asString(r.description),
          standard: asString(r.standard),
          standardPhotoUrl: asString(r.standard_photo_url),
          sectionId: asString(r.section_id) || null,
          photos,
          notes,
          done: completedOn.includes(todayKey()),
          completedOn,
          completedBy,
          completedAt,
        };
      }),
  }));

  const checklistLog: ChecklistLog = {};
  for (const list of checklists) {
    checklistLog[list.id] = {};
    for (const item of list.items) {
      checklistLog[list.id][item.id] = item.completedOn;
    }
  }

  const publishedWeeks = Array.from(
    new Set(shifts.filter((s) => s.status === 'published').map((s) => s.week)),
  ).sort();

  return {
    onboarding: defaultOnboarding(),
    employees,
    shifts,
    publishedWeeks,
    checklists,
    checklistLog,
    checklistAssignments: ((assignmentsRes.data ?? []) as SupabaseRow[])
      .filter((r) => asString(r.section_id))
      .map((r) => ({
        id: asString(r.id),
        sectionId: asString(r.section_id),
        employeeId: asString(r.employee_id),
        assignedDate: asString(r.assigned_date),
      })),
  };
}

/**
 * Gives a brand-new account its default Opening/Closing checklist. Uses the
 * `seed_default_checklist` RPC when available (idempotent, server-side) and
 * falls back to a direct insert so the flow works on older projects.
 */
export async function seedSupabaseChecklist(userId: string): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) return;

  const [sectionCheck, itemCheck] = await Promise.all([
    supabase.from('checklist_sections').select('id').eq('user_id', userId).limit(1),
    supabase.from('checklist_items').select('id').eq('user_id', userId).limit(1),
  ]);

  if (sectionCheck.error || itemCheck.error) return;
  if ((sectionCheck.data ?? []).length > 0 || (itemCheck.data ?? []).length > 0) return;

  const { error: rpcError } = await supabase.rpc('seed_default_checklist', {
    p_user_id: userId,
  });

  if (!rpcError) return;

  // Fallback for projects without the RPC: insert the same default sections.
  for (const category of ['Opening', 'Closing'] as const) {
    const { sections, items } = defaultChecklistData(category);
    const parents = sections.filter((section) => !section.parentSectionId);
    const children = sections.filter((section) => section.parentSectionId);

    const { error: parentError } = await supabase.from('checklist_sections').insert(
      parents.map((section) => ({
        id: section.id,
        user_id: userId,
        category,
        name: section.name,
        sort_order: section.sortOrder,
        split_at_staff: section.splitAtStaff,
        role: section.role,
      })),
    );
    if (parentError) return;

    if (children.length) {
      const { error: childError } = await supabase.from('checklist_sections').insert(
        children.map((section) => ({
          id: section.id,
          user_id: userId,
          category,
          name: section.name,
          sort_order: section.sortOrder,
          parent_section_id: section.parentSectionId,
        })),
      );
      if (childError) return;
    }

    const { error: itemError } = await supabase.from('checklist_items').insert(
      items.map((item, index) => ({
        id: item.id,
        user_id: userId,
        category,
        section_id: item.sectionId,
        title: item.label,
        description: item.description,
        standard: item.standard,
        standardPhotoUrl: item.standardPhotoUrl,
        sort_order: index + 1,
      })),
    );
    if (itemError) return;
  }
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useDashboard() {
  const { ownerUserId } = useStore();
  // Start empty rather than with a seed: an authenticated user must never see
  // (or act on) other people's employees before their real data arrives.
  const [data, setData] = useState<DashboardData>(() => emptyData());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Keep a snapshot of the last synced state so we can diff against it.
  const syncedRef = useRef<DashboardData | null>(null);
  // Mirror of the current state, so `update` can read the latest value without
  // doing work inside a state updater (React may call an updater twice).
  const dataRef = useRef<DashboardData>(data);
  // Serialises the writes: each diff is taken against the state the previous
  // sync finished with, so two rapid edits cannot insert the same row twice.
  const syncChainRef = useRef<Promise<void>>(Promise.resolve());

  // Load the right source whenever the auth state changes.
  useEffect(() => {
    let cancelled = false;

    dataRef.current = emptyData();
    setData(dataRef.current);
    syncedRef.current = null;
    setLoading(true);
    if (!ownerUserId) return;
    setError(null);
    syncedRef.current = null;

    (async () => {
      try {
        await seedSupabaseChecklist(ownerUserId);
        const loaded = await loadSupabaseData(ownerUserId);
        if (cancelled) return;
        dataRef.current = loaded;
        setData(loaded);
        syncedRef.current = loaded;
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Could not load your data.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [ownerUserId]);

  const update = (fn: (d: DashboardData) => DashboardData) => {
    if (!ownerUserId || loading || !syncedRef.current || error) {
      setError('Store data is not ready. Reload before making changes.');
      return;
    }
    // Compute the next state from the current value directly. Doing this inside
    // a `setData` updater would run it twice in StrictMode and kick off two
    // identical Supabase writes.
    const previous = dataRef.current;
    const next = fn(previous);
    dataRef.current = next;
    setData(next);

    if (ownerUserId) {
      const userId = ownerUserId;
      // Chain onto the previous sync so the diff always starts from the state
      // the last write finished with.
      syncChainRef.current = syncChainRef.current
        .catch(() => undefined)
        .then(async () => {
          const baseline = syncedRef.current ?? previous;
          await syncToSupabase(userId, baseline, next, setError);
          syncedRef.current = next;
        });
      // The caller may await flush; also handle rejection when it does not.
      void syncChainRef.current.catch(() => undefined);
    }
  };

  const flush = () => syncChainRef.current;
  const refresh = async () => {
    await flush();
    if (!ownerUserId) throw new Error('Your store has not loaded.');
    const loaded = await loadSupabaseData(ownerUserId);
    setError(null);
    setLoading(false);
    dataRef.current = loaded;
    syncedRef.current = loaded;
    setData(loaded);
  };

  return { data, update, refresh, flush, loading, error, uid, sundayOf, AVATAR_COLORS };
}
