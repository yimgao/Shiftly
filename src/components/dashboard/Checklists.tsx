import { useEffect, useMemo, useRef, useState, type ReactNode, type FormEvent } from 'react';
import { CalendarDays, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, GitBranch, Moon, Pencil, Plus, Shuffle, Sunrise, Trash2, X } from 'lucide-react';
import { useDashboard, dateKey, todayKey, formatDateLong, formatClock, type Checklist, type ChecklistItem, type Employee } from '@/lib/dashboard';
import { activeTasks, assignChecklist, eligibleStaff } from '@/lib/checklists';
import { getSupabase } from '@/lib/supabase';

const field = 'mt-1.5 w-full rounded-xl border border-ink-200 bg-white px-3.5 py-2.5 text-sm text-ink-900 outline-none focus:border-grape-500 focus:ring-2 focus:ring-grape-500/20';
const primary = 'inline-flex items-center justify-center gap-2 rounded-full bg-grape-900 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-grape-800 disabled:cursor-not-allowed disabled:opacity-50';
const secondary = 'inline-flex items-center justify-center gap-2 rounded-full border border-ink-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink-700 hover:bg-ink-50 disabled:cursor-not-allowed disabled:opacity-50';

type TaskFields = { id: string; label: string; description: string; standard: string };
type Draft = TaskFields & { listId: string; editing: boolean; split: boolean; threshold: string; children: TaskFields[] };
const blankFields = (): TaskFields => ({ id: crypto.randomUUID(), label: '', description: '', standard: '' });
const emptyItem = (id: string): ChecklistItem => ({ id, label: '', description: '', standard: '', parentItemId: null, splitAtStaff: null, done: false, completedOn: [], completedBy: {}, completedAt: {}, photos: {}, notes: {} });

/** Native modal supplies focus trapping, Escape handling, and focus restoration. */
function Modal({ title, onClose, busy = false, children }: { title: string; onClose: () => void; busy?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    return () => { dialog?.close(); previous?.focus(); };
  }, []);
  return <dialog ref={ref} aria-label={title} aria-modal="true" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }} className="m-auto max-h-[90dvh] w-[calc(100vw-2rem)] max-w-2xl overflow-x-hidden overflow-y-auto rounded-3xl bg-white p-5 text-ink-900 shadow-2xl backdrop:bg-ink-950/50 backdrop:backdrop-blur-sm sm:p-7">
    <div className="mb-5 flex items-center justify-between gap-4">
      <h2 className="font-display text-lg font-bold">{title}</h2>
      <button type="button" disabled={busy} onClick={onClose} aria-label="Close dialog" className="rounded-full p-2 text-ink-500 hover:bg-ink-50 disabled:opacity-50"><X className="h-5 w-5" /></button>
    </div>
    {children}
  </dialog>;
}

function TaskInputs({ value, onChange, prefix }: { value: TaskFields; onChange: (value: TaskFields) => void; prefix: string }) {
  return <div className="space-y-3">
    <label className="block text-sm font-semibold text-ink-800" htmlFor={`${prefix}-name`}>Name
      <input id={`${prefix}-name`} required maxLength={200} value={value.label} onChange={(event) => onChange({ ...value, label: event.target.value })} className={field} placeholder="e.g. Prepare the coffee station" />
    </label>
    <label className="block text-sm font-semibold text-ink-800" htmlFor={`${prefix}-description`}>Description
      <textarea id={`${prefix}-description`} rows={2} value={value.description} onChange={(event) => onChange({ ...value, description: event.target.value })} className={field} placeholder="What should the team do?" />
    </label>
    <label className="block text-sm font-semibold text-ink-800" htmlFor={`${prefix}-standard`}>Standard
      <textarea id={`${prefix}-standard`} rows={2} value={value.standard} onChange={(event) => onChange({ ...value, standard: event.target.value })} className={field} placeholder="What does a completed task look like?" />
    </label>
  </div>;
}

export default function Checklists() {
  const { data, update, mode, loading, error, refresh, flush } = useDashboard();
  const [openId, setOpenId] = useState<string | null>(null);
  const initialized = useRef(false);
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [photo, setPhoto] = useState<{ url: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [failure, setFailure] = useState('');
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
  const editTask = (list: Checklist, item?: ChecklistItem) => {
    setFailure('');
    setDraft({ ...(item ?? blankFields()), listId: list.id, editing: Boolean(item), split: Boolean(item?.splitAtStaff), threshold: String(item?.splitAtStaff ?? 4), children: item ? list.items.filter((child) => child.parentItemId === item.id).map((child) => ({ ...child })) : [blankFields(), blankFields()] });
  };
  const saveTask = (event: FormEvent) => {
    event.preventDefault();
    if (!draft || busy) return;
    const fields = [draft, ...(draft.split ? draft.children : [])];
    if (fields.some((item) => !item.label.trim())) { setFailure('Enter a name for every task.'); return; }
    const threshold = Number(draft.threshold || 4);
    if (draft.split && (draft.children.length < 2 || !Number.isInteger(threshold) || threshold < 2)) { setFailure('Splittable tasks need at least two subtasks and a staff threshold of two or more.'); return; }
    void run(async () => {
      update((current) => {
        const list = current.checklists.find((entry) => entry.id === draft.listId);
        if (!list) return current;
        const previous = list.items.find((item) => item.id === draft.id);
        const clean = (item: TaskFields) => ({ label: item.label.trim(), description: item.description.trim(), standard: item.standard.trim() });
        const parent: ChecklistItem = { ...(previous ?? emptyItem(draft.id)), ...clean(draft), splitAtStaff: draft.split ? threshold : null };
        const children = draft.split ? draft.children.map((child) => ({ ...(list.items.find((item) => item.id === child.id) ?? emptyItem(child.id)), ...clean(child), parentItemId: draft.id, splitAtStaff: null })) : [];
        const keptIds = new Set(children.map((child) => child.id));
        const removedIds = new Set(list.items.filter((item) => item.parentItemId === draft.id && !keptIds.has(item.id)).map((item) => item.id));
        const items = list.items.filter((item) => item.parentItemId !== draft.id).map((item) => item.id === draft.id ? parent : item);
        if (!previous) items.push(parent);
        items.push(...children);
        return { ...current, checklists: current.checklists.map((entry) => entry.id === list.id ? { ...entry, items } : entry), checklistAssignments: current.checklistAssignments.filter((assignment) => !removedIds.has(assignment.itemId)) };
      });
      await flush(); setDraft(null);
    }, 'Task saved.');
  };
  const removeTask = (list: Checklist, item: ChecklistItem) => {
    if (!window.confirm(`Delete “${item.label}” and its subtasks? Their completion history and assignments will also be removed.`)) return;
    void run(async () => {
      update((current) => {
        const target = current.checklists.find((entry) => entry.id === list.id);
        const ids = new Set([item.id, ...(target?.items.filter((child) => child.parentItemId === item.id).map((child) => child.id) ?? [])]);
        return { ...current, checklists: current.checklists.map((entry) => entry.id === list.id ? { ...entry, items: entry.items.filter((task) => !ids.has(task.id)) } : entry), checklistAssignments: current.checklistAssignments.filter((assignment) => !ids.has(assignment.itemId)) };
      });
      await flush();
    }, 'Task deleted.');
  };
  const autoAssign = (list: Checklist, hasAssignments: boolean) => {
    if (hasAssignments && !window.confirm(`Shuffle assignments for ${list.title} on ${formatDateLong(selected)}? Existing manual assignments may change. Completion records and photos are preserved.`)) return;
    void run(async () => {
      await flush();
      if (mode === 'supabase') {
        const client = getSupabase();
        if (!client) throw new Error('The server connection is unavailable.');
        const result = await client.rpc('auto_assign_checklist', { p_category: list.title, p_date: selectedDate, p_force: true });
        if (result.error) throw new Error(result.error.message);
        await refresh();
      } else {
        update((current) => assignChecklist(current, list.title, selectedDate, true));
        await flush();
      }
    }, `${list.title} assignments updated.`);
  };
  const assign = (item: ChecklistItem, employeeId: string) => {
    void run(async () => {
      update((current) => {
        const previous = current.checklistAssignments.find((entry) => entry.itemId === item.id && entry.assignedDate === selectedDate);
        return { ...current, checklistAssignments: [...current.checklistAssignments.filter((entry) => entry.itemId !== item.id || entry.assignedDate !== selectedDate), ...(employeeId ? [{ id: previous?.id ?? crypto.randomUUID(), itemId: item.id, employeeId, assignedDate: selectedDate }] : [])] };
      });
      await flush();
    }, employeeId ? 'Assignment saved.' : 'Task unassigned.');
  };
  const taskDetails = (item: ChecklistItem, staff: Employee[], active: boolean) => {
    const done = item.completedOn.includes(selectedDate);
    const assignment = data.checklistAssignments.find((entry) => entry.itemId === item.id && entry.assignedDate === selectedDate);
    const eligible = staff.some((employee) => employee.id === assignment?.employeeId);
    const photoUrl = item.photos?.[selectedDate];
    return <>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink-600"><span className="font-semibold text-ink-700">Description: </span>{item.description || 'No description yet.'}</p>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-600"><span className="font-semibold text-ink-700">Standard: </span>{item.standard || 'No standard yet.'}</p>
      {active && <div className="mt-3 flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1 sm:max-w-xs">
          <label className="block text-xs font-semibold text-ink-600" htmlFor={`assign-${item.id}`}>Assigned to</label>
          <select id={`assign-${item.id}`} value={eligible ? assignment?.employeeId : ''} disabled={busy || done} onChange={(event) => assign(item, event.target.value)} className={`${field} disabled:bg-ink-50 disabled:opacity-70`}>
            <option value="">Unassigned</option>
            {staff.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
          {assignment && !eligible && <p className="mt-1 text-xs text-coral-700">Previously assigned to {data.employees.find((employee) => employee.id === assignment.employeeId)?.name ?? 'unavailable staff'}; not eligible on this date.</p>}
          {done && <p className="mt-1 text-xs text-ink-500">Completed task; manual reassignment is locked.</p>}
        </div>
        <div className="min-w-0 flex-1 pt-1">
          {done ? <p className="flex items-start gap-1.5 text-xs font-semibold text-brand-700"><CheckCircle2 className="h-4 w-4 shrink-0" /><span>Completed by {item.completedBy?.[selectedDate] || 'staff'}{item.completedAt?.[selectedDate] && ` · ${formatClock(item.completedAt[selectedDate])}`}</span></p> : <p className="text-xs font-semibold text-ink-500">Awaiting completion</p>}
          {item.notes?.[selectedDate] && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink-600"><span className="font-semibold">Notes: </span>{item.notes[selectedDate]}</p>}
          {photoUrl && <button type="button" onClick={() => setPhoto({ url: photoUrl, label: item.label })} className="mt-2 overflow-hidden rounded-xl border border-ink-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-grape-600" aria-label={`View completion photo for ${item.label}`}><img src={photoUrl} alt={`Completion of ${item.label}`} className="h-20 w-28 object-cover" loading="lazy" /></button>}
        </div>
      </div>}
    </>;
  };

  return <div className="mx-auto max-w-3xl">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="font-display text-2xl font-bold text-ink-900">Checklists</h1><p className="mt-0.5 text-sm text-ink-500">Daily operational routines, assignments, and completion proof.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-full border border-ink-100 bg-white shadow-card">
          <button disabled={busy} onClick={() => shiftDay(-1)} className="rounded-l-full p-2.5 text-ink-500 hover:bg-ink-50" aria-label="Previous day"><ChevronLeft className="h-4 w-4" /></button>
          <label className="relative flex cursor-pointer items-center gap-2 px-2 py-2 text-sm font-semibold text-ink-700"><CalendarDays className="h-4 w-4 text-grape-600" /><span>{selectedDate === todayKey() ? 'Today' : formatDateLong(selected)}</span><input type="date" disabled={busy} value={selectedDate} onChange={(event) => event.target.value && setSelectedDate(event.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label="Checklist date" /></label>
          <button disabled={busy} onClick={() => shiftDay(1)} className="rounded-r-full p-2.5 text-ink-500 hover:bg-ink-50" aria-label="Next day"><ChevronRight className="h-4 w-4" /></button>
        </div>
        {selectedDate !== todayKey() && <button disabled={busy} onClick={() => setSelectedDate(todayKey())} className={secondary}>Today</button>}
      </div>
    </div>
    {(failure || error) && <p role="alert" className="mt-4 rounded-xl bg-coral-50 px-4 py-3 text-sm text-coral-700">{failure || error}</p>}
    <p role="status" className="mt-3 text-sm text-ink-600">{busy ? 'Saving changes…' : feedback}</p>
    {loading && <p className="mt-4 text-sm text-ink-500">Loading checklists…</p>}
    {!loading && !data.checklists.length && <p className="mt-6 rounded-2xl border border-ink-100 bg-white p-6 text-sm text-ink-500">No checklist categories are available yet.</p>}
    <div className="mt-4 space-y-4">
      {data.checklists.map((list) => {
        const staff = eligibleStaff(data, selectedDate, list.title);
        const tasks = activeTasks(list.items, staff.length, selectedDate, data.checklistAssignments);
        const activeIds = new Set(tasks.map((item) => item.id));
        const done = tasks.filter((item) => item.completedOn.includes(selectedDate)).length;
        const percent = tasks.length ? Math.round(done / tasks.length * 100) : 0;
        const isOpen = openId === list.id;
        const hasCompletions = list.items.some((item) => item.completedOn.includes(selectedDate));
        const hasAssignments = data.checklistAssignments.some((entry) => entry.assignedDate === selectedDate && list.items.some((item) => item.id === entry.itemId));
        return <section key={list.id} className={`overflow-hidden rounded-2xl border bg-white shadow-card ${isOpen ? 'border-grape-300' : 'border-ink-100'}`}>
          <button onClick={() => setOpenId(isOpen ? null : list.id)} aria-expanded={isOpen} aria-controls={`list-${list.id}`} className="flex w-full items-center gap-4 p-5 text-left sm:px-6">
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${list.title === 'Opening' ? 'bg-amber2-100 text-ink-700' : 'bg-grape-50 text-grape-700'}`}>{list.title === 'Opening' ? <Sunrise className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</span>
            <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-3"><h2 className="font-display text-lg font-bold text-ink-900">{list.title}</h2><span className="rounded-full bg-ink-50 px-3 py-0.5 text-xs font-bold text-ink-500">{done}/{tasks.length} complete</span></div><p className="mt-1 text-xs text-ink-500">{staff.length} eligible staff · published shifts</p><div className="mt-2 h-2 max-w-xs overflow-hidden rounded-full bg-ink-100"><div className={`h-full rounded-full ${percent === 100 ? 'bg-brand-500' : 'bg-grape-500'}`} style={{ width: `${percent}%` }} /></div></div>
            <ChevronDown className={`h-5 w-5 shrink-0 text-ink-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>
          {isOpen && <div id={`list-${list.id}`} className="border-t border-ink-100 p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap gap-2"><button disabled={busy || loading || !staff.length || !tasks.length || hasCompletions} onClick={() => autoAssign(list, hasAssignments)} className={secondary}><Shuffle className="h-4 w-4" />{hasAssignments ? 'Shuffle assignments' : 'Auto-Assign'}</button><button disabled={busy || loading} onClick={() => editTask(list)} className={primary}><Plus className="h-4 w-4" />Add Task</button></div>
            {hasCompletions && <p className="mb-4 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-700">Auto-assignment and shuffling are locked once this category has completions for the selected date. Existing completion proof is retained.</p>}
            {!staff.length && <p className="mb-4 rounded-xl bg-amber2-100 px-4 py-3 text-sm text-ink-700">No eligible staff on published shifts for this category and date. Publish matching shifts in Schedule to enable assignment.</p>}
            {!list.items.length && <p className="py-5 text-sm text-ink-500">No tasks yet. Add your first routine above.</p>}
            <ul className="space-y-4">{list.items.filter((item) => !item.parentItemId).map((item) => {
              const children = tasks.filter((child) => child.parentItemId === item.id);
              return <li key={item.id} className="rounded-2xl border border-ink-100 p-4">
                <div className="flex items-start justify-between gap-2"><div className="min-w-0"><h3 className="break-words text-sm font-bold text-ink-900">{item.label}</h3>{item.splitAtStaff && <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-grape-50 px-2.5 py-1 text-xs font-semibold text-grape-700"><GitBranch className="h-3 w-3" />Splittable · {item.splitAtStaff}+ staff</span>}</div><div className="flex shrink-0"><button disabled={busy} onClick={() => editTask(list, item)} aria-label={`Edit ${item.label}`} className="rounded-lg p-2 text-ink-500 hover:bg-grape-50 hover:text-grape-700"><Pencil className="h-4 w-4" /></button><button disabled={busy} onClick={() => removeTask(list, item)} aria-label={`Delete ${item.label}`} className="rounded-lg p-2 text-ink-500 hover:bg-coral-50 hover:text-coral-700"><Trash2 className="h-4 w-4" /></button></div></div>
                {taskDetails(item, staff, activeIds.has(item.id))}
                {children.length > 0 && <><p className="mt-4 text-xs font-semibold text-grape-700">Split into {children.length} subtasks for this team</p><ul className="mt-2 space-y-3 border-l-2 border-grape-100 pl-3">{children.map((child) => <li key={child.id} className="rounded-xl bg-ink-50 p-3"><h4 className="break-words text-sm font-bold text-ink-900">{child.label}</h4>{taskDetails(child, staff, true)}</li>)}</ul></>}
              </li>;
            })}</ul>
          </div>}
        </section>;
      })}
    </div>
    {draft && <Modal title={draft.editing ? 'Edit task' : 'Add task'} busy={busy} onClose={() => setDraft(null)}>
      <form onSubmit={saveTask}>
        <fieldset disabled={busy} className="space-y-5">
          <TaskInputs value={draft} prefix="task" onChange={(value) => setDraft({ ...draft, ...value })} />
          <div className="rounded-2xl border border-grape-100 bg-grape-50 p-4">
            <label className="flex items-center gap-3 text-sm font-semibold text-ink-900"><input type="checkbox" checked={draft.split} onChange={(event) => setDraft({ ...draft, split: event.target.checked, children: draft.children.length >= 2 ? draft.children : [...draft.children, ...Array.from({ length: 2 - draft.children.length }, blankFields)] })} className="h-4 w-4 accent-grape-700" />Split this task with a larger team</label>
            <p className="mt-2 text-xs text-ink-600">Below the threshold, staff complete the parent task. At or above it, they complete the subtasks instead.</p>
            {draft.split && <label className="mt-3 block text-sm font-semibold text-ink-800" htmlFor="split-threshold">Minimum eligible staff<input id="split-threshold" type="number" min={2} step={1} placeholder="4" value={draft.threshold} onChange={(event) => setDraft({ ...draft, threshold: event.target.value })} className={field} /></label>}
          </div>
          {draft.split && <div className="space-y-4">{draft.children.map((child, index) => <fieldset key={child.id} className="min-w-0 rounded-2xl border border-ink-200 p-4"><legend className="px-2 text-sm font-bold text-ink-700">Subtask {index + 1}</legend><TaskInputs value={child} prefix={`child-${child.id}`} onChange={(value) => setDraft({ ...draft, children: draft.children.map((entry) => entry.id === child.id ? value : entry) })} /><button type="button" disabled={draft.children.length <= 2} onClick={() => setDraft({ ...draft, children: draft.children.filter((entry) => entry.id !== child.id) })} className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-coral-700 disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" />Remove subtask</button></fieldset>)}<button type="button" className={secondary} onClick={() => setDraft({ ...draft, children: [...draft.children, blankFields()] })}><Plus className="h-4 w-4" />Add subtask</button></div>}
          {draft.editing && <p className="text-xs text-ink-500">Removing subtasks or turning off splitting deletes the removed subtasks, their assignments, and completion history.</p>}
        </fieldset>
        {failure && <p role="alert" className="mt-4 rounded-xl bg-coral-50 p-3 text-sm text-coral-700">{failure}</p>}
        <div className="mt-6 flex justify-end gap-3"><button type="button" disabled={busy} onClick={() => setDraft(null)} className={secondary}>Cancel</button><button type="submit" disabled={busy} className={primary}>{busy ? 'Saving…' : draft.editing ? 'Save changes' : 'Add task'}</button></div>
      </form>
    </Modal>}
    {photo && <Modal title={`Completion photo · ${photo.label}`} onClose={() => setPhoto(null)}><img src={photo.url} alt={`Completion proof for ${photo.label}`} className="max-h-[65dvh] w-full rounded-xl object-contain" /><p className="mt-3 text-sm text-ink-500">{formatDateLong(selected)}</p></Modal>}
  </div>;
}
