import { useEffect, useRef, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { useAuth } from '@/lib/useAuth';
import { useStore } from '@/lib/useStore';
import { syncToSupabase } from '@/lib/dashboard-sync';
import { defaultChecklistData } from '@/lib/checklists';

export type Shift = {
  id: string;
  employeeId: string;
  day: number; // 0 = Monday
  start: string; // "09:00"
  end: string; // "17:00"
  role: string;
  week: string; // ISO date (Monday) of the week this shift belongs to
  status: ShiftStatus;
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
};

export type ChecklistItem = {
  id: string;
  label: string;
  description: string;
  standard: string;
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

export const AVATAR_COLORS = [
  'bg-brand-500',
  'bg-coral-500',
  'bg-brand-500',
  'bg-amber2-500',
  'bg-sky-600',
  'bg-rose-500',
];

export const uid = () => Math.random().toString(36).slice(2, 10);

/**
 * Generates a staff portal access token. Mirrors the Postgres default
 * (`encode(gen_random_bytes(12), 'hex')`) so Demo Mode and Supabase tokens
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

export function mondayOf(d: Date): Date {
  const date = new Date(d);
  const day = date.getDay();
  const diff = date.getDate() - day + (day === 0 ? -6 : 1);
  date.setDate(diff);
  date.setHours(0, 0, 0, 0);
  return date;
}

/** ISO 8601 week: Monday-based, week 1 contains January 4. */
export function isoWeekNumber(d: Date): number {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function weekKey(monday: Date): string {
  const y = monday.getFullYear();
  const m = String(monday.getMonth() + 1).padStart(2, '0');
  const d = String(monday.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Local calendar day as YYYY-MM-DD (avoids the UTC shift of toISOString). */
export function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayKey(): string {
  return dateKey(new Date());
}

export function formatDateShort(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatDateLong(d: Date): string {
  return d.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

/** Hours between two "HH:MM" strings, rounded to the nearest half hour. */
export function hoursBetween(start: string, end: string): number {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return 0;
  const mins = eh * 60 + em - (sh * 60 + sm);
  return Math.max(0, Math.round((mins / 60) * 2) / 2);
}

export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function weekDates(week: string): Date[] {
  const [y, m, d] = week.split('-').map(Number);
  const monday = new Date(y, m - 1, d);
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + i);
    return date;
  });
}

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

/** Deterministic mock access token so /staff/:token works in Demo Mode. */
export function mockAccessToken(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) {
    h = (h * 31 + id.charCodeAt(i)) >>> 0;
  }
  return `demo${id}${h.toString(16).padStart(8, '0')}`.slice(0, 24);
}

export function defaultData(): DashboardData {
  const employees: Employee[] = [
    { id: 'e1', name: 'Ava Martinez', role: 'Barista', color: AVATAR_COLORS[0], accessToken: mockAccessToken('e1') },
    { id: 'e2', name: 'Leo Kim', role: 'Cashier', color: AVATAR_COLORS[1], accessToken: mockAccessToken('e2') },
    { id: 'e3', name: 'Nia Patel', role: 'Shift Lead', color: AVATAR_COLORS[2], accessToken: mockAccessToken('e3') },
    { id: 'e4', name: 'Sam Turner', role: 'Baker', color: AVATAR_COLORS[3], accessToken: mockAccessToken('e4') },
  ];

  const thisWeek = weekKey(mondayOf(new Date()));

  const shifts: Shift[] = [
    { id: uid(), employeeId: 'e1', day: 0, start: '07:00', end: '12:00', role: 'Barista', week: thisWeek, status: 'published' },
    { id: uid(), employeeId: 'e1', day: 2, start: '07:00', end: '13:00', role: 'Barista', week: thisWeek, status: 'published' },
    { id: uid(), employeeId: 'e2', day: 1, start: '11:00', end: '17:00', role: 'Cashier', week: thisWeek, status: 'published' },
    { id: uid(), employeeId: 'e2', day: 4, start: '11:00', end: '18:00', role: 'Cashier', week: thisWeek, status: 'published' },
    { id: uid(), employeeId: 'e3', day: 3, start: '06:30', end: '14:30', role: 'Shift Lead', week: thisWeek, status: 'published' },
    { id: uid(), employeeId: 'e4', day: 0, start: '05:00', end: '11:00', role: 'Baker', week: thisWeek, status: 'published' },
    { id: uid(), employeeId: 'e4', day: 3, start: '05:00', end: '11:00', role: 'Baker', week: thisWeek, status: 'published' },
  ];

  return {
    checklistAssignments: [],
    onboarding: [
      { id: uid(), label: 'Add your team members', minutes: 2, done: true },
      { id: uid(), label: 'Create your first schedule', minutes: 3, done: true },
      { id: uid(), label: 'Set up the time clock', minutes: 2, done: false },
      { id: uid(), label: 'Invite employees to the app', minutes: 1, done: false },
    ],
    employees,
    shifts,
    publishedWeeks: [thisWeek],
    checklists: [
      {
        id: 'opening',
        title: 'Opening',
        ...defaultChecklistData('Opening'),
      },
      {
        id: 'closing',
        title: 'Closing',
        ...defaultChecklistData('Closing'),
      },
    ],
    checklistLog: {},
  };
}

// ---------------------------------------------------------------------------
// Local (Demo Mode) adapter
// ---------------------------------------------------------------------------

/**
 * A blank dataset for accounts that have not created anything yet. Used as the
 * initial state so an authenticated user never sees the demo seed before
 * their own (empty) Supabase rows arrive.
 */
export function emptyData(): DashboardData {
  return {
    checklistAssignments: [],
    onboarding: defaultData().onboarding,
    employees: [],
    shifts: [],
    publishedWeeks: [],
    checklists: [],
    checklistLog: {},
  };
}

export const STORAGE_KEY = 'shiftly-dashboard-v1';

/**
 * Fills in fields added after v1 (shift.week / status, access tokens, checklist
 * item completions and the per-day checklist log) so persisted data from an
 * earlier session still loads.
 */
export function migrate(raw: DashboardData): DashboardData {
  const thisWeek = weekKey(mondayOf(new Date()));
  const today = todayKey();

  const shifts = raw.shifts.map((s) => ({
    ...s,
    week: s.week ?? thisWeek,
    status: s.status ?? 'published',
  }));

  const employees = (raw.employees ?? []).map((e) => ({
    ...e,
    accessToken: e.accessToken ?? mockAccessToken(e.id),
  }));

  const checklists = (raw.checklists ?? []).map((c) => {
    let sections = (c.sections ?? []) as ChecklistSection[];
    let items = (c.items ?? []).map((i) => ({
      ...i,
      description: i.description ?? '',
      standard: i.standard ?? '',
      sectionId: (i as ChecklistItem & { sectionId?: string | null }).sectionId ?? null,
      photos: i.photos ?? {},
      notes: i.notes ?? {},
      completedOn: i.completedOn ?? (i.done ? [today] : []),
      completedBy: i.completedBy ?? {},
      completedAt: i.completedAt ?? {},
    }));

    if (!sections.length) {
      // Persisted data from the flat list: keep every task, grouped into one
      // section so existing completions and assignments survive. The id is
      // deterministic so repeated Demo Mode loads keep the same assignment.
      const section: ChecklistSection = {
        id: `legacy-${c.id}-section-a`,
        category: c.title,
        name: 'Section A',
        sortOrder: 1,
        parentSectionId: null,
        splitAtStaff: null,
      };
      sections = [section];
      items = items.map((item) => ({ ...item, sectionId: section.id }));
    } else {
      const sectionIds = new Set(sections.map((section) => section.id));
      const fallback = topLevelSection(sections);
      items = items.map((item) =>
        item.sectionId && sectionIds.has(item.sectionId)
          ? item
          : { ...item, sectionId: fallback?.id ?? sections[0].id },
      );
    }

    return { ...c, sections, items };
  });

  // Convert legacy item-level assignments into one section assignment per day.
  const sectionByItem = new Map<string, string>();
  for (const list of checklists) {
    for (const item of list.items) {
      if (item.sectionId) sectionByItem.set(item.id, item.sectionId);
    }
  }
  const seenAssignments = new Set<string>();
  const checklistAssignments: ChecklistAssignment[] = [];
  for (const assignment of raw.checklistAssignments ?? []) {
    const legacy = assignment as ChecklistAssignment & { itemId?: string };
    const sectionId = legacy.sectionId ?? (legacy.itemId ? sectionByItem.get(legacy.itemId) : undefined);
    if (!sectionId) continue;
    const key = `${sectionId}:${assignment.assignedDate}`;
    if (seenAssignments.has(key)) continue;
    seenAssignments.add(key);
    checklistAssignments.push({
      id: assignment.id,
      sectionId,
      employeeId: assignment.employeeId,
      assignedDate: assignment.assignedDate,
    });
  }

  return {
    ...raw,
    employees,
    shifts,
    publishedWeeks: raw.publishedWeeks ?? [],
    checklists,
    checklistLog: raw.checklistLog ?? {},
    checklistAssignments,
  };
}

function topLevelSection(sections: ChecklistSection[]): ChecklistSection | undefined {
  return [...sections]
    .filter((section) => !section.parentSectionId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))[0];
}

export function loadLocalData(): DashboardData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return migrate(JSON.parse(raw) as DashboardData);
  } catch {
    // fall through to defaults
  }
  const initial = defaultData();
  try {
    saveLocalData(initial);
  } catch {
    // ignore storage quota / private mode errors
  }
  return initial;
}

export function saveLocalData(data: DashboardData): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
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
    onboarding: defaultData().onboarding,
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
        sort_order: index + 1,
      })),
    );
    if (itemError) return;
  }
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export type DashboardMode = 'local' | 'supabase';

export function useDashboard() {
  const { demoMode } = useAuth();
  const { ownerUserId } = useStore();
  // Start empty rather than with the demo seed: an authenticated user must
  // never see (or act on) demo employees before their real data arrives.
  const [data, setData] = useState<DashboardData>(() => emptyData());
  const [mode, setMode] = useState<DashboardMode>('local');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const useSupabase = !demoMode;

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

    if (demoMode) {
      setLoading(false);
      setMode('local');
      const local = loadLocalData();
      dataRef.current = local;
      setData(local);
      setError(null);
      syncedRef.current = null;
      return;
    }

    dataRef.current = emptyData();
    setData(dataRef.current);
    syncedRef.current = null;
    setMode('supabase');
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
  }, [useSupabase, demoMode, ownerUserId]);

  // Persist only in Demo Mode — Supabase is the source of truth otherwise.
  const update = (fn: (d: DashboardData) => DashboardData) => {
    if (!demoMode && (!ownerUserId || loading || !syncedRef.current || error)) {
      setError('Store data is not ready. Reload before making changes.');
      return;
    }
    // Compute the next state from the current value directly. Doing this inside
    // a `setData` updater would run it twice in StrictMode and kick off two
    // identical Supabase writes.
    const previous = dataRef.current;
    const next = fn(previous);
    if (demoMode) saveLocalData(next);
    dataRef.current = next;
    setData(next);

    if (!demoMode && ownerUserId) {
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
    if (!demoMode && !ownerUserId) throw new Error('Your store has not loaded.');
    const loaded = demoMode ? loadLocalData() : await loadSupabaseData(ownerUserId!);
    setError(null);
    setLoading(false);
    dataRef.current = loaded;
    syncedRef.current = mode === 'supabase' ? loaded : null;
    setData(loaded);
  };

  return { data, update, refresh, flush, mode, loading, error, uid, mondayOf, AVATAR_COLORS };
}
