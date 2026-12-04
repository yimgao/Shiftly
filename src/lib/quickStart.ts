import { useEffect, useState } from 'react';
import { useDashboard } from '@/lib/dashboard';
import { useAuth } from '@/lib/useAuth';
import { useStore } from '@/lib/useStore';

export type QuickStartStepId = 'team' | 'schedule' | 'checklists' | 'share';

export type QuickStartStepDefinition = {
  id: QuickStartStepId;
  title: string;
  guide: string;
  cta: string;
  to: string;
  minutes: number;
};

/**
 * The onboarding checklist is derived from real dashboard state, so the copy
 * here is intentionally short: it tells the manager exactly what to do next.
 */
export const QUICK_START_STEPS: QuickStartStepDefinition[] = [
  {
    id: 'team',
    title: 'Add your team',
    guide:
      'Add staff names and roles. Shiftly automatically creates a private mobile link for each person.',
    cta: 'Go to Team',
    to: '/app/team',
    minutes: 2,
  },
  {
    id: 'schedule',
    title: 'Publish your first schedule',
    guide:
      'Click any grid cell to add shifts, use Copy Last Week to save time, then click Publish so staff can see their hours.',
    cta: 'Open Schedule',
    to: '/app/schedule',
    minutes: 3,
  },
  {
    id: 'checklists',
    title: "Auto-assign today's checklists",
    guide:
      'Customize Opening/Closing sections and click Auto-Assign to fairly split sections among scheduled staff (heavy sections auto-split at 4+ staff).',
    cta: 'Set up Checklists',
    to: '/app/checklists',
    minutes: 2,
  },
  {
    id: 'share',
    title: 'Share a staff portal link',
    guide:
      'Send each employee their private link via text or WeChat. They see only their own shifts and submit photo proof—no login required.',
    cta: 'Copy Links in Team',
    to: '/app/team',
    minutes: 1,
  },
];

const STAFF_LINK_PREFIX = 'shiftly-staff-link-shared';
const CHANGE_EVENT = 'shiftly:quick-start-change';

/** Demo and each store have separate completion flags on this device. */
export function staffLinkScope(ownerUserId: string | null, demoMode: boolean): string {
  return demoMode ? 'demo' : ownerUserId ?? 'unresolved';
}

function staffLinkStorageKey(scope: string): string {
  return `${STAFF_LINK_PREFIX}:${scope}`;
}

export function hasSharedStaffLink(scope: string): boolean {
  try {
    return localStorage.getItem(staffLinkStorageKey(scope)) === '1';
  } catch {
    return false;
  }
}

/**
 * Called from Team.tsx when the manager copies a portal link. A custom event
 * keeps the sidebar badge and Quick Start page in sync without a reload.
 */
export function markStaffLinkShared(scope: string): void {
  try {
    localStorage.setItem(staffLinkStorageKey(scope), '1');
  } catch {
    // Ignore storage quota / private mode errors.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function useStaffLinkShared(scope: string): boolean {
  const [shared, setShared] = useState(() => hasSharedStaffLink(scope));

  useEffect(() => {
    const sync = () => setShared(hasSharedStaffLink(scope));
    sync();
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [scope]);

  return shared;
}

export type QuickStartStep = QuickStartStepDefinition & { done: boolean };

export function useQuickStartSteps() {
  const { data, refresh } = useDashboard();
  const { demoMode } = useAuth();
  const { ownerUserId } = useStore();
  const scope = staffLinkScope(ownerUserId, demoMode);
  const shared = useStaffLinkShared(scope);

  const completion: Record<QuickStartStepId, boolean> = {
    team: data.employees.length > 0,
    schedule: data.shifts.some((shift) => shift.status === 'published'),
    checklists: data.checklistAssignments.length > 0,
    share: shared,
  };

  const steps: QuickStartStep[] = QUICK_START_STEPS.map((step) => ({
    ...step,
    done: completion[step.id],
  }));

  const total = steps.length;
  const completed = steps.filter((step) => step.done).length;
  const remaining = total - completed;
  const minutesLeft = steps
    .filter((step) => !step.done)
    .reduce((sum, step) => sum + step.minutes, 0);
  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);

  return {
    steps,
    total,
    completed,
    remaining,
    minutesLeft,
    percent,
    allDone: completed === total,
    scope,
    refresh,
    markShared: () => markStaffLinkShared(scope),
  };
}
