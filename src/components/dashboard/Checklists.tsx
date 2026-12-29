import { useEffect, useMemo, useRef, useState, type ReactNode, type FormEvent } from 'react';
import { CalendarDays, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, GitBranch, ImagePlus, Moon, Pencil, Plus, Shuffle, Sunrise, Trash2, X } from 'lucide-react';
import { useDashboard, dateKey, todayKey, formatDateLong, formatClock, type Checklist, type ChecklistItem, type ChecklistSection, type Employee } from '@/lib/dashboard';
import { activeItems, activeSections, childrenOf, eligibleStaff, isSectionSplit, sectionItems, topLevelSections } from '@/lib/checklists';
import { getSupabase } from '@/lib/supabase';
import { uploadStandardPhoto } from '@/lib/standard-photo';
import { useStore } from '@/lib/useStore';

const field = 'mt-1.5 w-full rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-3.5 py-2.5 text-sm text-coal dark:text-[#F5F0E6] outline-none focus:border-indigo2-dark focus:ring-2 focus:ring-indigo2/30';
const primary = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-indigo2-dark px-4 py-2.5 text-sm font-bold text-white transition hover:bg-indigo2-dark/90 disabled:cursor-not-allowed disabled:opacity-50';
const secondary = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-4 py-2.5 text-sm font-semibold text-coal dark:text-[#F5F0E6] hover:bg-bone dark:hover:bg-[#171512] disabled:cursor-not-allowed disabled:opacity-50';

type TaskFields = {
  id: string;
  label: string;
  description: string;
  standard: string;
  standardPhotoUrl: string;
};
type TaskDraft = TaskFields & { listId: string; sectionId: string; editing: boolean };
type ChildFields = { id: string; name: string };
type SectionDraft = {
  id: string;
  listId: string;
  editing: boolean;
  parentSectionId: string | null;
  name: string;
  split: boolean;
  threshold: string;
  role: string;
  children: ChildFields[];
};

const blankChild = (name = ''): ChildFields => ({ id: crypto.randomUUID(), name });

/** Native modal supplies focus trapping, Escape handling, and focus restoration. */
function Modal({ title, onClose, busy = false, children }: { title: string; onClose: () => void; busy?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    return () => { dialog?.close(); previous?.focus(); };
  }, []);
  return <dialog ref={ref} aria-label={title} aria-modal="true" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }} className="m-auto max-h-[90dvh] w-[calc(100vw-2rem)] max-w-2xl overflow-x-hidden overflow-y-auto rounded-plate bg-white dark:bg-[#211E1A] p-5 text-coal dark:text-[#F5F0E6] shadow-2xl backdrop:bg-coal/50 backdrop:backdrop-blur-sm sm:p-7">
    <div className="mb-5 flex items-center justify-between gap-4">
      <h2 className="font-display text-lg font-bold">{title}</h2>
      <button type="button" disabled={busy} onClick={onClose} aria-label="Close dialog" className="rounded-full p-2 text-coal-soft dark:text-[#C9C0AE] hover:bg-bone dark:hover:bg-[#171512] disabled:opacity-50"><X className="h-5 w-5" /></button>
    </div>
    {children}
  </dialog>;
}

/**
 * A task's written standard plus an optional reference photo.
 *
 * The photo is what turns an abstract instruction into something the employee
 * can compare their own work against, so it sits directly under the standard
 * text rather than behind a separate control.
 */
function TaskInputs({
  value,
  onChange,
  prefix,
  canUpload,
  uploadBusy,
  uploadError,
  onUpload,
  onRemovePhoto,
}: {
  value: TaskFields;
  onChange: (value: TaskFields) => void;
  prefix: string;
  canUpload: boolean;
  uploadBusy: boolean;
  uploadError: string;
  onUpload: (file: File) => void;
  onRemovePhoto: () => void;
}) {
  return <div className="space-y-3">
    <label className="block text-sm font-semibold text-coal dark:text-[#F5F0E6]" htmlFor={`${prefix}-name`}>Name
      <input id={`${prefix}-name`} required maxLength={200} value={value.label} onChange={(event) => onChange({ ...value, label: event.target.value })} className={field} placeholder="e.g. Prepare the coffee station" />
    </label>
    <label className="block text-sm font-semibold text-coal dark:text-[#F5F0E6]" htmlFor={`${prefix}-description`}>Description
      <textarea id={`${prefix}-description`} rows={2} value={value.description} onChange={(event) => onChange({ ...value, description: event.target.value })} className={field} placeholder="What should the team do?" />
    </label>
    <label className="block text-sm font-semibold text-coal dark:text-[#F5F0E6]" htmlFor={`${prefix}-standard`}>Standard
      <textarea id={`${prefix}-standard`} rows={2} value={value.standard} onChange={(event) => onChange({ ...value, standard: event.target.value })} className={field} placeholder="What does a completed task look like?" />
    </label>
    <div>
      <span className="block text-sm font-semibold text-coal dark:text-[#F5F0E6]">Reference photo</span>
      <p className="mt-1 text-xs text-coal-soft dark:text-[#C9C0AE]">Show the team what a finished task looks like. Employees see this while they work the task.</p>
      {value.standardPhotoUrl
        ? <div className="mt-2 flex items-start gap-3">
            <img
              src={value.standardPhotoUrl}
              alt={`Reference for ${value.label || 'this task'}`}
              className="h-24 w-32 rounded-xl border border-bone-line dark:border-[#35302A] object-cover"
            />
            <div className="flex flex-col gap-2">
              <button type="button" disabled={uploadBusy} onClick={onRemovePhoto} className={secondary}>Remove photo</button>
              {uploadBusy && <span className="text-xs text-coal-soft dark:text-[#C9C0AE]">Uploading…</span>}
            </div>
          </div>
        : <label className={`${secondary} mt-2 cursor-pointer`}>
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            {uploadBusy ? 'Uploading…' : 'Upload reference photo'}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={!canUpload || uploadBusy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) onUpload(file);
              }}
            />
          </label>}
      {uploadError && <p role="alert" className="mt-2 text-sm text-ember-deep dark:text-[#FFB37E]">{uploadError}</p>}
    </div>
  </div>;
}

export default function Checklists() {
  const { data, update, loading, error, refresh, flush } = useDashboard();
  const { ownerUserId, loading: storeLoading, error: storeError } = useStore();
  // Role options come from the roles this store's staff actually hold, so the
  // manager only picks from roles that exist on the current roster.
  const roleOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const employee of data.employees) {
      const role = employee.role?.trim();
      if (!role) continue;
      const key = role.toLowerCase();
      if (!seen.has(key)) seen.set(key, role);
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }, [data.employees]);
  const [openId, setOpenId] = useState<string | null>(null);
  const initialized = useRef(false);
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [sectionDraft, setSectionDraft] = useState<SectionDraft | null>(null);
  const [taskDraft, setTaskDraft] = useState<TaskDraft | null>(null);
  const [photo, setPhoto] = useState<{ url: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [failure, setFailure] = useState('');
  const [standardUploadBusy, setStandardUploadBusy] = useState(false);
  const [standardUploadError, setStandardUploadError] = useState('');
  useEffect(() => {
    if (!initialized.current && data.checklists.length) {
      setOpenId(data.checklists[0].id);
      initialized.current = true;
    }
  }, [data.checklists]);
  const selected = useMemo(() => {
    const [year, month, day] = selectedDate.split('-').map(Number);
    return new Date(year, month - 1, day);
  }, [selectedDate]);
  const shiftDay = (delta: number) => { const next = new Date(selected); next.setDate(next.getDate() + delta); setSelectedDate(dateKey(next)); };
  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true); setFailure(''); setFeedback('');
    try { await action(); setFeedback(success); }
    catch (cause) { setFailure(cause instanceof Error ? cause.message : 'Could not save changes. Please try again.'); }
    finally { setBusy(false); }
  };

  const editSection = (list: Checklist, section?: ChecklistSection) => {
    setFailure('');
    if (section) {
      const kids = childrenOf(list.sections, section.id);
      setSectionDraft({
        id: section.id,
        listId: list.id,
        editing: true,
        parentSectionId: section.parentSectionId,
        name: section.name,
        split: section.splitAtStaff !== null,
        threshold: String(section.splitAtStaff ?? 4),
        role: section.role ?? '',
        children: kids.map((child) => ({ id: child.id, name: child.name })),
      });
      return;
    }
    setSectionDraft({
      id: crypto.randomUUID(),
      listId: list.id,
      editing: false,
      parentSectionId: null,
      name: '',
      split: false,
      threshold: '4',
      role: '',
      children: [],
    });
  };

  const saveSection = (event: FormEvent) => {
    event.preventDefault();
    if (!sectionDraft || busy) return;
    const name = sectionDraft.name.trim();
    if (!name) { setFailure('Enter a section name.'); return; }
    const isChild = Boolean(sectionDraft.parentSectionId);
    const threshold = Number(sectionDraft.threshold || 4);
    const role = sectionDraft.role.trim();
    if (!isChild && sectionDraft.split) {
      if (sectionDraft.children.length < 2 || !Number.isInteger(threshold) || threshold < 2) {
        setFailure('Splittable sections need at least two child sections and a staff threshold of two or more.');
        return;
      }
      if (sectionDraft.children.some((child) => !child.name.trim())) {
        setFailure('Enter a name for every child section.');
        return;
      }
    }
    void run(async () => {
      update((current) => {
        const list = current.checklists.find((entry) => entry.id === sectionDraft.listId);
        if (!list) return current;
        const existing = list.sections.find((section) => section.id === sectionDraft.id);
        const existingChildren = childrenOf(list.sections, sectionDraft.id);
        const parentRole = sectionDraft.parentSectionId
          ? list.sections.find((section) => section.id === sectionDraft.parentSectionId)?.role ?? null
          : null;
        const keptChildIds = new Set(!isChild && sectionDraft.split ? sectionDraft.children.map((child) => child.id) : []);
        const removedChildIds = new Set(existingChildren.filter((child) => !keptChildIds.has(child.id)).map((child) => child.id));
        const removedSectionIds = new Set(removedChildIds);

        let nextSection: ChecklistSection;
        if (isChild) {
          nextSection = existing
            ? { ...existing, name }
            : { id: sectionDraft.id, category: list.title, name, sortOrder: 1, parentSectionId: sectionDraft.parentSectionId, splitAtStaff: null, role: parentRole || null };
        } else {
          const sortOrder = existing?.sortOrder ?? Math.max(0, ...topLevelSections(list.sections).map((section) => section.sortOrder)) + 1;
          nextSection = {
            id: sectionDraft.id,
            category: list.title,
            name,
            sortOrder,
            parentSectionId: null,
            splitAtStaff: sectionDraft.split ? threshold : null,
            role: role || null,
          };
        }

        const sections = list.sections.filter((section) => section.id !== sectionDraft.id && !removedSectionIds.has(section.id));
        sections.push(nextSection);

        if (!isChild && sectionDraft.split) {
          sectionDraft.children.forEach((child, index) => {
            sections.push({
              id: child.id,
              category: list.title,
              name: child.name.trim(),
              sortOrder: index + 1,
              parentSectionId: sectionDraft.id,
              splitAtStaff: null,
              role: role || null,
            });
          });
        }

        const items = list.items.filter((item) => !item.sectionId || !removedSectionIds.has(item.sectionId));
        const assignments = current.checklistAssignments.filter((assignment) => !removedSectionIds.has(assignment.sectionId));

        return {
          ...current,
          checklists: current.checklists.map((entry) => entry.id === list.id ? { ...entry, sections, items } : entry),
          checklistAssignments: assignments,
        };
      });
      await flush();
      setSectionDraft(null);
    }, 'Section saved.');
  };

  const removeSection = (list: Checklist, section: ChecklistSection) => {
    const ids = new Set([section.id, ...childrenOf(list.sections, section.id).map((child) => child.id)]);
    if (!window.confirm(`Delete “${section.name}” and its tasks? Completion history and assignments will also be removed.`)) return;
    void run(async () => {
      update((current) => ({
        ...current,
        checklists: current.checklists.map((entry) => entry.id === list.id ? {
          ...entry,
          sections: entry.sections.filter((candidate) => !ids.has(candidate.id)),
          items: entry.items.filter((item) => !item.sectionId || !ids.has(item.sectionId)),
        } : entry),
        checklistAssignments: current.checklistAssignments.filter((assignment) => !ids.has(assignment.sectionId)),
      }));
      await flush();
    }, 'Section deleted.');
  };

  const editTask = (list: Checklist, section: ChecklistSection, item?: ChecklistItem) => {
    setFailure('');
    setTaskDraft({
      id: item?.id ?? crypto.randomUUID(),
      listId: list.id,
      sectionId: section.id,
      editing: Boolean(item),
      label: item?.label ?? '',
      description: item?.description ?? '',
      standard: item?.standard ?? '',
      standardPhotoUrl: item?.standardPhotoUrl ?? '',
    });
  };

  const saveTask = (event: FormEvent) => {
    event.preventDefault();
    if (!taskDraft || busy) return;
    if (!taskDraft.label.trim()) { setFailure('Enter a task name.'); return; }
    void run(async () => {
      update((current) => {
        const list = current.checklists.find((entry) => entry.id === taskDraft.listId);
        if (!list) return current;
        const previous = list.items.find((item) => item.id === taskDraft.id);
        const item: ChecklistItem = {
          ...(previous ?? {
            id: taskDraft.id,
            label: '',
            description: '',
            standard: '',
            standardPhotoUrl: '',
            sectionId: taskDraft.sectionId,
            done: false,
            completedOn: [],
            completedBy: {},
            completedAt: {},
            photos: {},
            notes: {},
          }),
          label: taskDraft.label.trim(),
          description: taskDraft.description.trim(),
          standard: taskDraft.standard.trim(),
          standardPhotoUrl: taskDraft.standardPhotoUrl,
          sectionId: taskDraft.sectionId,
        };
        const items = previous
          ? list.items.map((entry) => entry.id === item.id ? item : entry)
          : [...list.items, item];
        return { ...current, checklists: current.checklists.map((entry) => entry.id === list.id ? { ...entry, items } : entry) };
      });
      await flush();
      setTaskDraft(null);
    }, 'Task saved.');
  };

  /**
   * Upload a reference photo for the task being edited.
   *
   * The upload ticket is minted against a persisted checklist_items row, so a
   * task that has never been saved has nothing to attach a photo to yet. Say
   * so plainly instead of failing with an opaque storage error.
   */
  const uploadTaskStandardPhoto = async (file: File) => {
    if (!taskDraft || standardUploadBusy) return;
    setStandardUploadError('');
    const existing = data.checklists
      .flatMap((list) => list.items)
      .find((item) => item.id === taskDraft.id);
    if (!existing) {
      setStandardUploadError('Save the task first, then add its reference photo.');
      return;
    }
    setStandardUploadBusy(true);
    try {
      const url = await uploadStandardPhoto(existing.id, file);
      setTaskDraft((draft) => (draft ? { ...draft, standardPhotoUrl: url } : draft));
    } catch (cause) {
      setStandardUploadError(cause instanceof Error ? cause.message : 'Could not upload the photo. Try again.');
    } finally {
      setStandardUploadBusy(false);
    }
  };

  const removeTaskStandardPhoto = () => {
    setStandardUploadError('');
    setTaskDraft((draft) => (draft ? { ...draft, standardPhotoUrl: '' } : draft));
  };

  const removeTask = (list: Checklist, item: ChecklistItem) => {
    if (!window.confirm(`Delete “${item.label}”? Its completion history will also be removed.`)) return;
    void run(async () => {
      update((current) => ({
        ...current,
        checklists: current.checklists.map((entry) => entry.id === list.id ? { ...entry, items: entry.items.filter((task) => task.id !== item.id) } : entry),
      }));
      await flush();
    }, 'Task deleted.');
  };

  const assignSection = (list: Checklist, section: ChecklistSection, employeeId: string) => {
    void run(async () => {
      update((current) => {
        const target = current.checklists.find((entry) => entry.id === list.id);
        if (!target) return current;
        const familyIds = new Set<string>([section.id]);
        if (section.parentSectionId) {
          familyIds.add(section.parentSectionId);
        } else {
          for (const child of childrenOf(target.sections, section.id)) familyIds.add(child.id);
        }
        const kept = current.checklistAssignments.filter(
          (assignment) => assignment.assignedDate !== selectedDate || !familyIds.has(assignment.sectionId),
        );
        return {
          ...current,
          checklistAssignments: employeeId
            ? [...kept, { id: crypto.randomUUID(), sectionId: section.id, employeeId, assignedDate: selectedDate }]
            : kept,
        };
      });
      await flush();
    }, employeeId ? 'Assignment saved.' : 'Section unassigned.');
  };

  const autoAssign = (list: Checklist, hasAssignments: boolean) => {
    if (hasAssignments && !window.confirm(`Shuffle assignments for ${list.title} on ${formatDateLong(selected)}? Existing manual assignments may change. Completion records and photos are preserved.`)) return;
    void run(async () => {
      await flush();
      if (storeLoading || storeError || !ownerUserId || loading || error) throw new Error('Store data is not ready. Reload before making changes.');
      const client = getSupabase();
      if (!client) throw new Error('The server connection is unavailable.');
      const result = await client.rpc('auto_assign_checklist', { p_category: list.title, p_date: selectedDate, p_force: true });
      if (result.error) throw new Error(result.error.message);
      await refresh();
    }, `${list.title} assignments updated.`);
  };

  const taskDetails = (item: ChecklistItem) => {
    const done = item.completedOn.includes(selectedDate);
    const photoUrl = item.photos?.[selectedDate];
    return <>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm text-coal-soft dark:text-[#C9C0AE]"><span className="font-semibold text-coal dark:text-[#F5F0E6]">Description: </span>{item.description || 'No description yet.'}</p>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-coal-soft dark:text-[#C9C0AE]"><span className="font-semibold text-coal dark:text-[#F5F0E6]">Standard: </span>{item.standard || 'No standard yet.'}</p>
      {item.standardPhotoUrl && <button
        type="button"
        onClick={() => setPhoto({ url: item.standardPhotoUrl, label: item.label })}
        className="mt-2 overflow-hidden rounded-xl border border-bone-line dark:border-[#35302A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo2-dark"
        aria-label={`View reference photo for ${item.label}`}
      >
        <img src={item.standardPhotoUrl} alt={`Reference for ${item.label}`} className="h-20 w-28 object-cover" loading="lazy" />
      </button>}
      <div className="mt-3">
        {done
          ? <p className="flex items-start gap-1.5 text-xs font-semibold text-indigo2-dark dark:text-[#9DB4FF]"><CheckCircle2 className="h-4 w-4 shrink-0" /><span>Completed by {item.completedBy?.[selectedDate] || 'staff'}{item.completedAt?.[selectedDate] && ` · ${formatClock(item.completedAt[selectedDate])}`}</span></p>
          : <p className="text-xs font-semibold text-coal-soft dark:text-[#C9C0AE]">Awaiting completion</p>}
        {item.notes?.[selectedDate] && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-coal-soft dark:text-[#C9C0AE]"><span className="font-semibold">Notes: </span>{item.notes[selectedDate]}</p>}
        {photoUrl && <button type="button" onClick={() => setPhoto({ url: photoUrl, label: item.label })} className="mt-2 overflow-hidden rounded-xl border border-bone-line dark:border-[#35302A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo2-dark" aria-label={`View completion photo for ${item.label}`}><img src={photoUrl} alt={`Completion of ${item.label}`} className="h-20 w-28 object-cover" loading="lazy" /></button>}
      </div>
    </>;
  };

  const renderSection = (list: Checklist, section: ChecklistSection, staff: Employee[], depth: number) => {
    const kids = childrenOf(list.sections, section.id);
    const split = depth === 0 && isSectionSplit(section, list.sections, list.items, staff.length, selectedDate, data.checklistAssignments);
    const ownTasks = sectionItems(list.items, section.id);
    const visibleTasks = split ? kids.flatMap((child) => sectionItems(list.items, child.id)) : ownTasks;
    const done = visibleTasks.filter((item) => item.completedOn.includes(selectedDate)).length;
    const percent = visibleTasks.length ? Math.round((done / visibleTasks.length) * 100) : 0;
    const assignment = data.checklistAssignments.find((entry) => entry.sectionId === section.id && entry.assignedDate === selectedDate);
    const assignedEmployee = data.employees.find((employee) => employee.id === assignment?.employeeId);
    const eligible = staff.some((employee) => employee.id === assignment?.employeeId);
    const sectionLocked = ownTasks.some((item) => item.completedOn.includes(selectedDate)) ||
      (split && kids.some((child) => sectionItems(list.items, child.id).some((item) => item.completedOn.includes(selectedDate))));
    const isChild = depth > 0;

    return <div key={section.id} className={isChild ? 'rounded-xl border border-bone-line dark:border-[#35302A] bg-bone dark:bg-[#171512] p-4' : 'rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-4'}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words text-sm font-bold text-coal dark:text-[#F5F0E6]">{section.name}</h3>
            {section.role && <span className="inline-flex items-center gap-1 rounded-full bg-pastel-mint dark:bg-[#1E332C] px-2.5 py-1 text-xs font-semibold text-mint-deep dark:text-[#7FE3C0]">{section.role}</span>}
            {section.splitAtStaff !== null && <span className="inline-flex items-center gap-1 rounded-full bg-pastel-info dark:bg-[#232A44] px-2.5 py-1 text-xs font-semibold text-indigo2-dark dark:text-[#9DB4FF]"><GitBranch className="h-3 w-3" />Split at {section.splitAtStaff}+ staff</span>}
            <span className="rounded-full bg-white dark:bg-[#211E1A] px-2.5 py-1 text-xs font-bold text-coal-soft dark:text-[#C9C0AE] ring-1 ring-bone-line dark:ring-[#35302A]">{done}/{visibleTasks.length} complete</span>
          </div>
          <div className="mt-2 h-2 max-w-xs overflow-hidden rounded-full bg-bone-deep dark:bg-[#26221D]">
            <div className={`h-full rounded-full ${percent === 100 && visibleTasks.length > 0 ? 'bg-indigo2-dark' : 'bg-indigo2-dark'}`} style={{ width: `${percent}%` }} />
          </div>
        </div>
        <div className="flex shrink-0">
          <button disabled={busy} onClick={() => editSection(list, section)} aria-label={`Edit ${section.name}`} className="rounded-lg p-2 text-coal-soft dark:text-[#C9C0AE] hover:bg-pastel-info dark:hover:bg-[#232A44] hover:text-indigo2-dark dark:hover:text-[#9DB4FF]"><Pencil className="h-4 w-4" /></button>
          <button disabled={busy} onClick={() => removeSection(list, section)} aria-label={`Delete ${section.name}`} className="rounded-lg p-2 text-coal-soft dark:text-[#C9C0AE] hover:bg-ember-soft dark:hover:bg-[#3A2A1E] hover:text-ember-deep dark:hover:text-[#FFB37E]"><Trash2 className="h-4 w-4" /></button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 sm:max-w-xs">
          <label className="block text-xs font-semibold text-coal-soft dark:text-[#C9C0AE]" htmlFor={`assign-section-${section.id}`}>Section assignee</label>
          <select
            id={`assign-section-${section.id}`}
            value={assignment?.employeeId ?? ''}
            disabled={busy || split || sectionLocked}
            onChange={(event) => assignSection(list, section, event.target.value)}
            className={`${field} disabled:bg-bone dark:disabled:bg-[#171512] disabled:opacity-70`}
          >
            <option value="">{split ? 'Split across child sections' : 'Unassigned'}</option>
            {staff.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
            {assignment && !eligible && assignedEmployee && <option value={assignedEmployee.id}>{assignedEmployee.name} (not eligible)</option>}
          </select>
          {sectionLocked && <p className="mt-1 text-xs text-coal-soft dark:text-[#C9C0AE]">Completed tasks lock this section assignment.</p>}
          {assignment && !eligible && <p className="mt-1 text-xs text-ember-deep dark:text-[#FFB37E]">Previously assigned to {assignedEmployee?.name ?? 'unavailable staff'}; not eligible on this date.</p>}
        </div>
        <button disabled={busy} onClick={() => editTask(list, section)} className={secondary}><Plus className="h-4 w-4" />Add Task</button>
      </div>

      {split && <p className="mt-3 rounded-xl bg-pastel-info dark:bg-[#232A44] px-3 py-2 text-xs text-indigo2-dark dark:text-[#9DB4FF]">Split into {kids.map((child) => child.name).join(' / ')} for {staff.length} staff. Parent tasks are paused while split.</p>}

      {!ownTasks.length && <p className="mt-3 text-sm text-coal-soft dark:text-[#C9C0AE]">No tasks in this section yet.</p>}
      <ul className="mt-3 space-y-3">
        {ownTasks.map((item) => <li key={item.id} className={`rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-3 ${split ? 'opacity-60' : ''}`}>
          <div className="flex items-start justify-between gap-2">
            <h4 className="min-w-0 break-words text-sm font-bold text-coal dark:text-[#F5F0E6]">{item.label}</h4>
            <div className="flex shrink-0">
              <button disabled={busy} onClick={() => editTask(list, section, item)} aria-label={`Edit ${item.label}`} className="rounded-lg p-2 text-coal-soft dark:text-[#C9C0AE] hover:bg-pastel-info dark:hover:bg-[#232A44] hover:text-indigo2-dark dark:hover:text-[#9DB4FF]"><Pencil className="h-4 w-4" /></button>
              <button disabled={busy} onClick={() => removeTask(list, item)} aria-label={`Delete ${item.label}`} className="rounded-lg p-2 text-coal-soft dark:text-[#C9C0AE] hover:bg-ember-soft dark:hover:bg-[#3A2A1E] hover:text-ember-deep dark:hover:text-[#FFB37E]"><Trash2 className="h-4 w-4" /></button>
            </div>
          </div>
          {taskDetails(item)}
        </li>)}
      </ul>

      {kids.length > 0 && <div className="mt-4 space-y-3 border-t border-bone-line dark:border-[#35302A] pt-4">
        {kids.map((child) => renderSection(list, child, staff, depth + 1))}
      </div>}
    </div>;
  };

  return <div className="mx-auto max-w-3xl">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="font-display text-2xl font-bold text-coal dark:text-[#F5F0E6]">Checklists</h1><p className="mt-0.5 text-sm text-coal-soft dark:text-[#C9C0AE]">Daily operational routines, section assignments, and completion proof.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-full border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] shadow-soft">
          <button disabled={busy} onClick={() => shiftDay(-1)} className="rounded-l-full p-2.5 text-coal-soft dark:text-[#C9C0AE] hover:bg-bone dark:hover:bg-[#171512]" aria-label="Previous day"><ChevronLeft className="h-4 w-4" /></button>
          <label className="relative flex cursor-pointer items-center gap-2 px-2 py-2 text-sm font-semibold text-coal dark:text-[#F5F0E6]"><CalendarDays className="h-4 w-4 text-indigo2-dark dark:text-[#9DB4FF]" /><span>{selectedDate === todayKey() ? 'Today' : formatDateLong(selected)}</span><input type="date" disabled={busy} value={selectedDate} onChange={(event) => event.target.value && setSelectedDate(event.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label="Checklist date" /></label>
          <button disabled={busy} onClick={() => shiftDay(1)} className="rounded-r-full p-2.5 text-coal-soft dark:text-[#C9C0AE] hover:bg-bone dark:hover:bg-[#171512]" aria-label="Next day"><ChevronRight className="h-4 w-4" /></button>
        </div>
        {selectedDate !== todayKey() && <button disabled={busy} onClick={() => setSelectedDate(todayKey())} className={secondary}>Today</button>}
      </div>
    </div>
    {(failure || error) && <p role="alert" className="mt-4 rounded-xl bg-ember-soft dark:bg-[#3A2A1E] px-4 py-3 text-sm text-ember-deep dark:text-[#FFB37E]">{failure || error}</p>}
    <p role="status" className="mt-3 text-sm text-coal-soft dark:text-[#C9C0AE]">{busy ? 'Saving changes…' : feedback}</p>
    {loading && <p className="mt-4 text-sm text-coal-soft dark:text-[#C9C0AE]">Loading checklists…</p>}
    {!loading && !data.checklists.length && <p className="mt-6 rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 text-sm text-coal-soft dark:text-[#C9C0AE]">No checklist categories are available yet.</p>}
    <div className="mt-4 space-y-4">
      {data.checklists.map((list) => {
        const staff = eligibleStaff(data, selectedDate, list.title);
        const active = activeSections(list, staff.length, selectedDate, data.checklistAssignments);
        const visible = activeItems(list, staff.length, selectedDate, data.checklistAssignments);
        const done = visible.filter((item) => item.completedOn.includes(selectedDate)).length;
        const percent = visible.length ? Math.round(done / visible.length * 100) : 0;
        const isOpen = openId === list.id;
        const hasCompletions = list.items.some((item) => item.completedOn.includes(selectedDate));
        const hasAssignments = data.checklistAssignments.some((entry) => entry.assignedDate === selectedDate && list.sections.some((section) => section.id === entry.sectionId));
        const topSections = topLevelSections(list.sections);
        const canAssign = staff.length > 0 && active.length > 0 && !hasCompletions;
        return <section key={list.id} className={`overflow-hidden rounded-card border bg-white dark:bg-[#211E1A] shadow-soft ${isOpen ? 'border-indigo2' : 'border-bone-line dark:border-[#35302A]'}`}>
          <button onClick={() => setOpenId(isOpen ? null : list.id)} aria-expanded={isOpen} aria-controls={`list-${list.id}`} className="flex w-full items-center gap-4 p-5 text-left sm:px-6">
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${list.title === 'Opening' ? 'bg-ember-soft dark:bg-[#3A2A1E] text-ember-deep dark:text-[#FFB37E]' : 'bg-pastel-info dark:bg-[#232A44] text-indigo2-dark dark:text-[#9DB4FF]'}`}>{list.title === 'Opening' ? <Sunrise className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</span>
            <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-3"><h2 className="font-display text-lg font-bold text-coal dark:text-[#F5F0E6]">{list.title}</h2><span className="rounded-full bg-bone dark:bg-[#171512] px-3 py-0.5 text-xs font-bold text-coal-soft dark:text-[#C9C0AE]">{done}/{visible.length} complete</span></div><p className="mt-1 text-xs text-coal-soft dark:text-[#C9C0AE]">{staff.length} eligible staff · {active.length} active section{active.length === 1 ? '' : 's'}</p><div className="mt-2 h-2 max-w-xs overflow-hidden rounded-full bg-bone-deep dark:bg-[#26221D]"><div className={`h-full rounded-full ${percent === 100 && visible.length > 0 ? 'bg-indigo2-dark' : 'bg-indigo2-dark'}`} style={{ width: `${percent}%` }} /></div></div>
            <ChevronDown className={`h-5 w-5 shrink-0 text-coal-soft dark:text-[#C9C0AE] transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>
          {isOpen && <div id={`list-${list.id}`} className="border-t border-bone-line dark:border-[#35302A] p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap gap-2"><button disabled={busy || loading || !canAssign} onClick={() => autoAssign(list, hasAssignments)} className={secondary}><Shuffle className="h-4 w-4" />{hasAssignments ? 'Shuffle assignments' : 'Auto-Assign'}</button><button disabled={busy || loading} onClick={() => editSection(list)} className={primary}><Plus className="h-4 w-4" />Add Section</button></div>
            {hasCompletions && <p className="mb-4 rounded-xl bg-pastel-info dark:bg-[#232A44] px-4 py-3 text-sm text-indigo2-dark dark:text-[#9DB4FF]">Auto-assignment and shuffling are locked once this category has completions for the selected date. Existing completion proof is retained.</p>}
            {!staff.length && <p className="mb-4 rounded-xl bg-pastel-invite dark:bg-[#3A2A1E] px-4 py-3 text-sm text-coal dark:text-[#F5F0E6]">No eligible staff on published shifts for this category and date. Publish matching shifts in Schedule to enable assignment.</p>}
            {!topSections.length && <p className="mb-4 rounded-xl bg-bone dark:bg-[#171512] px-4 py-3 text-sm text-coal-soft dark:text-[#C9C0AE]">No sections yet. Add your first section to start building this checklist.</p>}
            <div className="space-y-4">{topSections.map((section) => renderSection(list, section, staff, 0))}</div>
          </div>}
        </section>;
      })}
    </div>
    {sectionDraft && <Modal title={sectionDraft.parentSectionId ? 'Edit child section' : sectionDraft.editing ? 'Edit section' : 'Add section'} busy={busy} onClose={() => setSectionDraft(null)}>
      <form onSubmit={saveSection}>
        <fieldset disabled={busy} className="space-y-5">
          <label className="block text-sm font-semibold text-coal dark:text-[#F5F0E6]" htmlFor="section-name">Section name
            <input id="section-name" required maxLength={120} value={sectionDraft.name} onChange={(event) => setSectionDraft({ ...sectionDraft, name: event.target.value })} className={field} placeholder="e.g. Section A" />
          </label>
          <label className="block text-sm font-semibold text-coal dark:text-[#F5F0E6]" htmlFor="section-role">Role
            <select id="section-role" value={sectionDraft.role} onChange={(event) => setSectionDraft({ ...sectionDraft, role: event.target.value })} className={field}>
              <option value="">Any role</option>
              {roleOptions.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
          <p className="-mt-3 text-xs text-coal-soft dark:text-[#C9C0AE]">Auto-assignment gives this section to staff who hold the matching role on shift. “Any role” assigns it to whoever is available.</p>
          {!sectionDraft.parentSectionId && <div className="rounded-card border border-indigo2-soft dark:border-[#2A3358] bg-pastel-info dark:bg-[#232A44] p-4">
            <label className="flex items-center gap-3 text-sm font-semibold text-coal dark:text-[#F5F0E6]"><input type="checkbox" checked={sectionDraft.split} onChange={(event) => {
              const checked = event.target.checked;
              const base = sectionDraft.name.trim() || 'Section A';
              const children = [...sectionDraft.children];
              while (checked && children.length < 2) children.push(blankChild(`${base}${children.length + 1}`));
              setSectionDraft({ ...sectionDraft, split: checked, children });
            }} className="h-4 w-4 accent-indigo2-dark dark:accent-[#4570FF]" />Split when staff ≥ N</label>
            <p className="mt-2 text-xs text-coal-soft dark:text-[#C9C0AE]">Below the threshold, staff complete the parent section. At or above it, they complete the child sections instead.</p>
            {sectionDraft.split && <>
              <label className="mt-3 block text-sm font-semibold text-coal dark:text-[#F5F0E6]" htmlFor="split-threshold">Minimum eligible staff (N)<input id="split-threshold" type="number" min={2} step={1} placeholder="4" value={sectionDraft.threshold} onChange={(event) => setSectionDraft({ ...sectionDraft, threshold: event.target.value })} className={field} /></label>
              <div className="mt-4 space-y-3">
                {sectionDraft.children.map((child, index) => <div key={child.id} className="rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-3">
                  <label className="block text-sm font-semibold text-coal dark:text-[#F5F0E6]" htmlFor={`child-section-${child.id}`}>Child section {index + 1}
                    <input id={`child-section-${child.id}`} required maxLength={120} value={child.name} onChange={(event) => setSectionDraft({ ...sectionDraft, children: sectionDraft.children.map((entry) => entry.id === child.id ? { ...entry, name: event.target.value } : entry) })} className={field} placeholder={`e.g. Section A${index + 1}`} />
                  </label>
                  <button type="button" disabled={sectionDraft.children.length <= 2} onClick={() => setSectionDraft({ ...sectionDraft, children: sectionDraft.children.filter((entry) => entry.id !== child.id) })} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-ember-deep dark:text-[#FFB37E] disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" />Remove child section</button>
                </div>)}
                <button type="button" className={secondary} onClick={() => setSectionDraft({ ...sectionDraft, children: [...sectionDraft.children, blankChild(`${sectionDraft.name.trim() || 'Section A'}${sectionDraft.children.length + 1}`)] })}><Plus className="h-4 w-4" />Add child section</button>
              </div>
            </>}
          </div>}
          {sectionDraft.parentSectionId && <p className="rounded-xl bg-bone dark:bg-[#171512] px-4 py-3 text-xs text-coal-soft dark:text-[#C9C0AE]">This is a child section. Edit the parent section to change split rules.</p>}
          {sectionDraft.editing && <p className="text-xs text-coal-soft dark:text-[#C9C0AE]">Removing child sections or turning off splitting deletes the removed child sections, their tasks, assignments, and completion history.</p>}
        </fieldset>
        {failure && <p role="alert" className="mt-4 rounded-xl bg-ember-soft dark:bg-[#3A2A1E] p-3 text-sm text-ember-deep dark:text-[#FFB37E]">{failure}</p>}
        <div className="mt-6 flex justify-end gap-3"><button type="button" disabled={busy} onClick={() => setSectionDraft(null)} className={secondary}>Cancel</button><button type="submit" disabled={busy} className={primary}>{busy ? 'Saving…' : sectionDraft.editing ? 'Save section' : 'Add section'}</button></div>
      </form>
    </Modal>}
    {taskDraft && <Modal title={taskDraft.editing ? 'Edit task' : 'Add task'} busy={busy} onClose={() => setTaskDraft(null)}>
      <form onSubmit={saveTask}>
        <fieldset disabled={busy} className="space-y-5">
          <TaskInputs
            value={taskDraft}
            prefix="task"
            onChange={(value) => setTaskDraft({ ...taskDraft, ...value })}
            canUpload
            uploadBusy={standardUploadBusy}
            uploadError={standardUploadError}
            onUpload={(file) => void uploadTaskStandardPhoto(file)}
            onRemovePhoto={removeTaskStandardPhoto}
          />
        </fieldset>
        {failure && <p role="alert" className="mt-4 rounded-xl bg-ember-soft dark:bg-[#3A2A1E] p-3 text-sm text-ember-deep dark:text-[#FFB37E]">{failure}</p>}
        <div className="mt-6 flex justify-end gap-3"><button type="button" disabled={busy} onClick={() => setTaskDraft(null)} className={secondary}>Cancel</button><button type="submit" disabled={busy} className={primary}>{busy ? 'Saving…' : taskDraft.editing ? 'Save changes' : 'Add task'}</button></div>
      </form>
    </Modal>}
    {photo && <Modal title={`Completion photo · ${photo.label}`} onClose={() => setPhoto(null)}><img src={photo.url} alt={`Completion proof for ${photo.label}`} className="max-h-[65dvh] w-full rounded-xl object-contain" /><p className="mt-3 text-sm text-coal-soft dark:text-[#C9C0AE]">{formatDateLong(selected)}</p></Modal>}
  </div>;
}
