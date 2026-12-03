import { useEffect, useState } from 'react';

export type Shift = {
  id: string;
  employeeId: string;
  day: number; // 0 = Monday
  start: string; // "09:00"
  end: string; // "17:00"
  role: string;
};

export type Employee = {
  id: string;
  name: string;
  role: string;
  color: string;
};

export type ChecklistItem = {
  id: string;
  label: string;
  done: boolean;
};

export type Checklist = {
  id: string;
  title: string;
  items: ChecklistItem[];
};

export type OnboardingTask = {
  id: string;
  label: string;
  minutes: number;
  done: boolean;
};

export type DashboardData = {
  onboarding: OnboardingTask[];
  employees: Employee[];
  shifts: Shift[];
  publishedWeeks: string[];
  checklists: Checklist[];
};

export const AVATAR_COLORS = [
  'bg-grape-500',
  'bg-coral-500',
  'bg-brand-500',
  'bg-amber2-500',
  'bg-sky-600',
  'bg-rose-500',
];

const uid = () => Math.random().toString(36).slice(2, 10);

function mondayOf(d: Date): Date {
  const date = new Date(d);
  const day = date.getDay();
  const diff = date.getDate() - day + (day === 0 ? -6 : 1);
  date.setDate(diff);
  date.setHours(0, 0, 0, 0);
  return date;
}

export function weekKey(monday: Date): string {
  return monday.toISOString().slice(0, 10);
}

export function formatDateShort(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function defaultData(): DashboardData {
  const employees: Employee[] = [
    { id: 'e1', name: 'Ava Martinez', role: 'Barista', color: AVATAR_COLORS[0] },
    { id: 'e2', name: 'Leo Kim', role: 'Cashier', color: AVATAR_COLORS[1] },
    { id: 'e3', name: 'Nia Patel', role: 'Shift Lead', color: AVATAR_COLORS[2] },
    { id: 'e4', name: 'Sam Turner', role: 'Baker', color: AVATAR_COLORS[3] },
  ];

  const shifts: Shift[] = [
    { id: uid(), employeeId: 'e1', day: 0, start: '07:00', end: '12:00', role: 'Barista' },
    { id: uid(), employeeId: 'e1', day: 2, start: '07:00', end: '13:00', role: 'Barista' },
    { id: uid(), employeeId: 'e2', day: 1, start: '11:00', end: '17:00', role: 'Cashier' },
    { id: uid(), employeeId: 'e2', day: 4, start: '11:00', end: '18:00', role: 'Cashier' },
    { id: uid(), employeeId: 'e3', day: 3, start: '06:30', end: '14:30', role: 'Shift Lead' },
    { id: uid(), employeeId: 'e4', day: 0, start: '05:00', end: '11:00', role: 'Baker' },
    { id: uid(), employeeId: 'e4', day: 3, start: '05:00', end: '11:00', role: 'Baker' },
  ];

  return {
    onboarding: [
      { id: uid(), label: 'Add your team members', minutes: 2, done: true },
      { id: uid(), label: 'Create your first schedule', minutes: 3, done: true },
      { id: uid(), label: 'Set up the time clock', minutes: 2, done: false },
      { id: uid(), label: 'Invite employees to the app', minutes: 1, done: false },
    ],
    employees,
    shifts,
    publishedWeeks: [],
    checklists: [
      {
        id: uid(),
        title: 'Opening',
        items: [
          { id: uid(), label: 'Unlock doors & disarm alarm', done: true },
          { id: uid(), label: 'Turn on espresso machine & preheat ovens', done: true },
          { id: uid(), label: 'Count opening till / verify float', done: false },
          { id: uid(), label: 'Stock pastry case and cups', done: false },
          { id: uid(), label: 'Check restrooms & seating area', done: false },
        ],
      },
      {
        id: uid(),
        title: 'Closing',
        items: [
          { id: uid(), label: 'Count and reconcile all registers', done: false },
          { id: uid(), label: 'Clean machines and prep stations', done: false },
          { id: uid(), label: 'Take out trash & recycling', done: false },
          { id: uid(), label: 'Set alarm & lock doors', done: false },
        ],
      },
    ],
  };
}

const STORAGE_KEY = 'shiftly-dashboard-v1';

export function useDashboard() {
  const [data, setData] = useState<DashboardData>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw) as DashboardData;
    } catch {
      // fall through to defaults
    }
    return defaultData();
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }, [data]);

  const update = (fn: (d: DashboardData) => DashboardData) => setData((d) => fn(d));

  return { data, update, uid, mondayOf, AVATAR_COLORS };
}
