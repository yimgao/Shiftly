import type {
  Checklist,
  ChecklistCategory,
  ChecklistItem,
  ChecklistSection,
  DashboardData,
  Employee,
} from '@/lib/dashboard';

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

export function childrenOf(sections: ChecklistSection[], parentId: string): ChecklistSection[] {
  return sections
    .filter((section) => section.parentSectionId === parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

export function topLevelSections(sections: ChecklistSection[]): ChecklistSection[] {
  return sections
    .filter((section) => !section.parentSectionId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

export function sectionItems(items: ChecklistItem[], sectionId: string): ChecklistItem[] {
  return items.filter((item) => item.sectionId === sectionId);
}

/**
 * A split section is active when the team is large enough, or when a child
 * section already has completion proof or an assignment. A completed parent
 * keeps the parent active so existing work is never hidden.
 */
export function isSectionSplit(
  section: ChecklistSection,
  sections: ChecklistSection[],
  items: ChecklistItem[],
  headcount: number,
  date?: string,
  assignments: DashboardData['checklistAssignments'] = [],
): boolean {
  const children = childrenOf(sections, section.id);
  if (!children.length) return false;

  const assigned = new Set(
    date ? assignments.filter((assignment) => assignment.assignedDate === date).map((assignment) => assignment.sectionId) : [],
  );
  const parentTasks = sectionItems(items, section.id);
  const parentTouched = Boolean(date) && parentTasks.some((item) => item.completedOn.includes(date!));

  if (parentTouched || assigned.has(section.id)) return false;
  if (children.some((child) => assigned.has(child.id))) return true;
  if (date && children.some((child) => sectionItems(items, child.id).some((item) => item.completedOn.includes(date)))) {
    return true;
  }
  return section.splitAtStaff !== null && headcount >= section.splitAtStaff;
}

/** The sections that own work for a date: a parent, or its children when split. */
export function activeSections(
  list: Checklist,
  headcount: number,
  date?: string,
  assignments: DashboardData['checklistAssignments'] = [],
): ChecklistSection[] {
  return topLevelSections(list.sections).flatMap((section) =>
    isSectionSplit(section, list.sections, list.items, headcount, date, assignments)
      ? childrenOf(list.sections, section.id)
      : [section],
  );
}

/** Every task belonging to the currently active sections for a date. */
export function activeItems(
  list: Checklist,
  headcount: number,
  date?: string,
  assignments: DashboardData['checklistAssignments'] = [],
): ChecklistItem[] {
  const sectionIds = new Set(activeSections(list, headcount, date, assignments).map((section) => section.id));
  return list.items.filter((item) => item.sectionId !== null && sectionIds.has(item.sectionId));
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

  const sectionIds = new Set(list.sections.map((section) => section.id));
  const existing = data.checklistAssignments.filter(
    (assignment) => assignment.assignedDate === date && sectionIds.has(assignment.sectionId),
  );
  if (!force && existing.length) return data;

  const staff = shuffle(eligibleStaff(data, date, category));
  const touchedSectionIds = new Set(
    list.sections
      .filter((section) => sectionItems(list.items, section.id).some((item) => item.completedOn.includes(date)))
      .map((section) => section.id),
  );

  // Keep ownership of sections that already have completion proof.
  const kept = data.checklistAssignments.filter(
    (assignment) =>
      assignment.assignedDate !== date ||
      !sectionIds.has(assignment.sectionId) ||
      touchedSectionIds.has(assignment.sectionId),
  );
  const active = activeSections(list, staff.length, date, kept);
  const pool = shuffle(active.filter((section) => !touchedSectionIds.has(section.id)));

  return {
    ...data,
    checklistAssignments: [
      ...kept,
      ...(staff.length
        ? pool.map((section, index) => ({
            id: crypto.randomUUID(),
            sectionId: section.id,
            employeeId: staff[index % staff.length].id,
            assignedDate: date,
          }))
        : []),
    ],
  };
}

export function newChecklistSection(
  category: ChecklistCategory,
  name: string,
  sortOrder: number,
  parentSectionId: string | null = null,
  splitAtStaff: number | null = null,
): ChecklistSection {
  return {
    id: crypto.randomUUID(),
    category,
    name,
    sortOrder,
    parentSectionId,
    splitAtStaff,
  };
}

export function newChecklistItem(
  label: string,
  description = '',
  standard = '',
  sectionId: string | null = null,
): ChecklistItem {
  return {
    id: crypto.randomUUID(),
    label,
    description,
    standard,
    sectionId,
    done: false,
    completedOn: [],
    completedBy: {},
    completedAt: {},
    photos: {},
    notes: {},
  };
}

type SeedTask = [label: string, description: string, standard: string];
type SeedSection = {
  name: string;
  splitAtStaff?: number;
  tasks: SeedTask[];
  children?: SeedSection[];
};

function seedSections(category: ChecklistCategory): SeedSection[] {
  if (category === 'Opening') {
    return [
      {
        name: 'Section A',
        tasks: [
          ['Unlock doors & disarm alarm', 'Inspect the entrance, disarm the alarm and unlock customer doors.', 'Entrance clear, alarm disarmed and doors ready for opening.'],
          ['Turn on espresso machine & preheat ovens', 'Start the espresso machine and ovens; check temperature indicators.', 'Equipment reaches operating temperature with no warning lights.'],
          ['Count opening till / verify float', 'Count each denomination and compare the total with the opening float.', 'Float matches the approved amount; record any discrepancy before service.'],
        ],
      },
      {
        name: 'Section B',
        tasks: [
          ['Stock pastry case and cups', 'Rotate pastries, label allergens and replenish cups at the service counter.', 'Fresh stock faces forward, labels are visible and cups are filled to par.'],
          ['Check restrooms & seating area', 'Inspect restrooms and wipe tables, chairs and customer touch points.', 'Surfaces clean and dry; soap, tissue and seating ready for customers.'],
        ],
      },
    ];
  }

  return [
    {
      name: 'Section A',
      splitAtStaff: 4,
      tasks: [
        ['Reconcile registers and close till', 'Count cash and reconcile register totals against the daily sales report.', 'Totals match the report; discrepancies are documented and cash is secured.'],
        ['Clean machines and prep stations', 'Backflush the espresso machine and sanitize all preparation surfaces.', 'No residue on equipment; surfaces sanitized and left dry.'],
      ],
      children: [
        {
          name: 'Section A1',
          tasks: [
            ['Count and reconcile all registers', 'Count cash and reconcile register totals against the daily sales report.', 'Totals match the report; discrepancies are documented and cash is secured.'],
            ['Secure cash drawers', 'Remove cash drawers, count the float and store them in the safe.', 'Drawers empty, float verified and cash secured in the safe.'],
          ],
        },
        {
          name: 'Section A2',
          tasks: [
            ['Backflush espresso machine', 'Run the cleaning cycle and wash removable machine parts.', 'No coffee residue; parts rinsed and left drying safely.'],
            ['Sanitize prep stations', 'Clear counters and sanitize all food preparation surfaces.', 'Food stored safely; counters sanitized and dry.'],
          ],
        },
      ],
    },
    {
      name: 'Section B',
      tasks: [
        ['Take out trash & recycling', 'Empty bins, separate recycling and carry waste to the collection area.', 'All bins empty and the waste area clean and secure.'],
        ['Replace bin liners', 'Fit fresh liners in every bin and return them to their stations.', 'Every bin lined and positioned for the next day.'],
      ],
    },
    {
      name: 'Section C',
      tasks: [
        ['Wipe tables and chairs', 'Wipe tables, chairs and customer touch points with approved cleaner.', 'Tables spotless, chairs aligned and aisles clear.'],
        ['Sweep entrance and patio', 'Sweep the entrance, patio and surrounding walkway.', 'Entrance and patio free of debris and ready for opening.'],
      ],
    },
    {
      name: 'Section D',
      tasks: [
        ['Set alarm & lock doors', 'Check exits, turn off nonessential equipment and arm the alarm.', 'All doors locked, alarm armed and the premises secure.'],
        ['Turn off nonessential equipment', 'Switch off lights, signage and equipment that is not needed overnight.', 'Nonessential equipment off; essential refrigeration remains on.'],
      ],
    },
  ];
}

export function defaultChecklistData(category: ChecklistCategory): {
  sections: ChecklistSection[];
  items: ChecklistItem[];
} {
  const sections: ChecklistSection[] = [];
  const items: ChecklistItem[] = [];

  seedSections(category).forEach((definition, index) => {
    const section = newChecklistSection(
      category,
      definition.name,
      index + 1,
      null,
      definition.splitAtStaff ?? null,
    );
    sections.push(section);
    items.push(...definition.tasks.map(([label, description, standard]) =>
      newChecklistItem(label, description, standard, section.id),
    ));

    (definition.children ?? []).forEach((child, childIndex) => {
      const childSection = newChecklistSection(category, child.name, childIndex + 1, section.id, null);
      sections.push(childSection);
      items.push(...child.tasks.map(([label, description, standard]) =>
        newChecklistItem(label, description, standard, childSection.id),
      ));
    });
  });

  return { sections, items };
}
