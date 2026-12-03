import type { ChecklistItem, DashboardData, Employee } from '@/lib/dashboard';

export function eligibleStaff(data: DashboardData, date: string, category: string): Employee[] {
  const scheduled = new Set(data.shifts.filter((shift) => {
    const day = new Date(`${shift.week}T12:00:00`);
    day.setDate(day.getDate() + shift.day);
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    return key === date && shift.status === 'published' &&
      (category === 'Opening' ? shift.start < '14:00' : category === 'Closing' && shift.end >= '17:00');
  }).map((shift) => shift.employeeId));
  return data.employees.filter((employee) => scheduled.has(employee.id));
}

export function activeTasks(
  items: ChecklistItem[],
  headcount: number,
  date?: string,
  assignments: DashboardData['checklistAssignments'] = [],
): ChecklistItem[] {
  const completed = new Set(date ? items.filter((item) => item.completedOn.includes(date)).map((item) => item.id) : []);
  const assigned = new Set(date ? assignments.filter((a) => a.assignedDate === date).map((a) => a.itemId) : []);
  return items.filter((item) => !item.parentItemId).flatMap((parent) => {
    const children = items.filter((item) => item.parentItemId === parent.id);
    if (!children.length) return [parent];
    if (completed.has(parent.id) || assigned.has(parent.id)) return [parent];
    if (children.some((child) => completed.has(child.id) || assigned.has(child.id))) return children;
    return parent.splitAtStaff !== null && headcount >= parent.splitAtStaff ? children : [parent];
  });
}

export function shuffle<T>(values: T[], random = Math.random): T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/** Only an explicit manager action assigns. Reading/refreshing never shuffles. */
export function assignChecklist(data: DashboardData, category: string, date: string, force = false): DashboardData {
  const list = data.checklists.find((entry) => entry.title === category);
  if (!list) return data;
  const ids = new Set(list.items.map((item) => item.id));
  const existing = data.checklistAssignments.filter((a) => a.assignedDate === date && ids.has(a.itemId));
  if (!force && existing.length) return data;
  const staff = shuffle(eligibleStaff(data, date, category));
  const completed = new Set(list.items.filter((item) => item.completedOn.includes(date)).map((item) => item.id));
  const pool = list.items.filter((item) => !item.parentItemId).flatMap((parent) => {
    const children = list.items.filter((item) => item.parentItemId === parent.id);
    const split = !completed.has(parent.id) && children.length > 0 &&
      ((parent.splitAtStaff !== null && staff.length >= parent.splitAtStaff) || children.some((child) => completed.has(child.id)));
    return split ? children : [parent];
  });
  const tasks = staff.length ? shuffle(pool.filter((item) => !completed.has(item.id))) : [];
  return {
    ...data,
    checklistAssignments: [
      ...data.checklistAssignments.filter((a) => a.assignedDate !== date || !ids.has(a.itemId) || completed.has(a.itemId)),
      ...tasks.map((item, i) => ({
        id: crypto.randomUUID(), itemId: item.id, employeeId: staff[i % staff.length].id, assignedDate: date,
      })),
    ],
  };
}

export function newChecklistItem(label: string, description = '', standard = ''): ChecklistItem {
  return {
    id: crypto.randomUUID(), label, description, standard, parentItemId: null, splitAtStaff: null,
    done: false, completedOn: [], completedBy: {}, completedAt: {}, photos: {}, notes: {},
  };
}

export function defaultChecklistItems(category: 'Opening' | 'Closing'): ChecklistItem[] {
  const rows = category === 'Opening' ? [
    ['Unlock doors & disarm alarm', 'Inspect the entrance, disarm the alarm and unlock customer doors.', 'Entrance clear, alarm disarmed and doors ready for opening.'],
    ['Turn on espresso machine & preheat ovens', 'Start the espresso machine and ovens; check temperature indicators.', 'Equipment reaches operating temperature with no warning lights.'],
    ['Count opening till / verify float', 'Count each denomination and compare the total with the opening float.', 'Float matches the approved amount; record any discrepancy before service.'],
    ['Stock pastry case and cups', 'Rotate pastries, label allergens and replenish cups at the service counter.', 'Fresh stock faces forward, labels are visible and cups are filled to par.'],
    ['Check restrooms & seating area', 'Inspect restrooms and wipe tables, chairs and customer touch points.', 'Surfaces clean and dry; soap, tissue and seating ready for customers.'],
  ] : [
    ['Count and reconcile all registers', 'Count cash and reconcile register totals against the daily sales report.', 'Totals match the report; discrepancies are documented and cash is secured.'],
    ['Clean machines and prep stations', 'Backflush the espresso machine and sanitize all preparation surfaces.', 'No residue on equipment; surfaces sanitized and left dry.'],
    ['Take out trash & recycling', 'Empty bins, separate recycling and fit fresh liners.', 'All bins empty and relined; waste area clean and secure.'],
    ['Set alarm & lock doors', 'Check exits, turn off nonessential equipment and arm the alarm.', 'All doors locked, alarm armed and the premises secure.'],
  ];
  const items = rows.map(([label, description, standard]) => newChecklistItem(label, description, standard));
  const parent = items[category === 'Opening' ? 4 : 1];
  parent.splitAtStaff = 4;
  const children = category === 'Opening' ? [
    ['A1 · Prepare restrooms', 'Clean fixtures and refill soap and tissue.', 'Fixtures sanitized, supplies full and floor dry.'],
    ['A2 · Prepare seating area', 'Wipe tables and chairs; arrange customer seating.', 'Tables spotless, chairs aligned and aisles clear.'],
  ] : [
    ['A1 · Clean machines', 'Backflush the espresso machine and wash removable parts.', 'No coffee residue; parts rinsed and drying safely.'],
    ['A2 · Sanitize prep stations', 'Clear counters and sanitize all food preparation surfaces.', 'Food stored safely; counters sanitized and dry.'],
  ];
  return [...items, ...children.map(([label, description, standard]) => ({
    ...newChecklistItem(label, description, standard), parentItemId: parent.id,
  }))];
}
