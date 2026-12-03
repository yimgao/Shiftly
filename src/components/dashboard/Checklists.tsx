import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  Plus,
  Trash2,
  Sunrise,
  Moon,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useDashboard, dateKey, todayKey, formatDateLong, formatClock } from '@/lib/dashboard';

export default function Checklists() {
  const { data, update, uid } = useDashboard();
  const [openId, setOpenId] = useState<string | null>(data.checklists[0]?.id ?? null);
  const [newTask, setNewTask] = useState<Record<string, string>>({});
  const [selectedDate, setSelectedDate] = useState<string>(todayKey());

  // The checklist categories arrive asynchronously from Supabase, so the
  // initially computed openId can be null (nothing loaded yet). Keep it in sync
  // with the first available category once the data lands.
  useEffect(() => {
    if (openId === null && data.checklists.length > 0) {
      setOpenId(data.checklists[0].id);
    }
  }, [data.checklists, openId]);

  const today = todayKey();

  const isToday = selectedDate === today;
  const selected = useMemo(() => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    return new Date(y, m - 1, d);
  }, [selectedDate]);

  const shiftDay = (delta: number) => {
    const next = new Date(selected);
    next.setDate(next.getDate() + delta);
    setSelectedDate(dateKey(next));
  };

  /** Whether an item is complete for the selected day. */
  const isDoneOn = (itemId: string, completedOn: string[]) =>
    completedOn.includes(selectedDate);

  const toggleItem = (listId: string, itemId: string) =>
    update((d) => ({
      ...d,
      checklists: d.checklists.map((c) =>
        c.id !== listId
          ? c
          : {
              ...c,
              items: c.items.map((i) => {
                if (i.id !== itemId) return i;
                const done = !isDoneOn(itemId, i.completedOn);
                const completedOn = done
                  ? [...new Set([...i.completedOn, selectedDate])]
                  : i.completedOn.filter((day) => day !== selectedDate);
                const completedBy = { ...i.completedBy };
                const completedAt = { ...i.completedAt };
                if (done) {
                  completedBy[selectedDate] = 'Manager';
                  completedAt[selectedDate] = new Date().toISOString();
                } else {
                  delete completedBy[selectedDate];
                  delete completedAt[selectedDate];
                }
                return {
                  ...i,
                  // The item's "live" state follows the selected day.
                  done,
                  completedOn,
                  completedBy,
                  completedAt,
                };
              }),
            }
      ),
      checklistLog: {
        ...d.checklistLog,
        [listId]: {
          ...(d.checklistLog[listId] ?? {}),
          [selectedDate]: d.checklistLog[listId]?.[selectedDate] ?? [],
        },
      },
    }));

  const addTask = (listId: string) => {
    const label = (newTask[listId] ?? '').trim();
    if (!label) return;
    update((d) => ({
      ...d,
      checklists: d.checklists.map((c) =>
        c.id !== listId
          ? c
          : {
              ...c,
              items: [...c.items, { id: uid(), label, done: false, completedOn: [], completedBy: {}, completedAt: {} }],
            }
      ),
    }));
    setNewTask((n) => ({ ...n, [listId]: '' }));
  };

  const removeTask = (listId: string, itemId: string) =>
    update((d) => ({
      ...d,
      checklists: d.checklists.map((c) =>
        c.id !== listId ? c : { ...c, items: c.items.filter((i) => i.id !== itemId) }
      ),
    }));

  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Checklists</h1>
          <p className="mt-0.5 text-sm text-ink-500">
            Daily operational routines for your team.
          </p>
        </div>

        {/* Date selector — completions are tracked per calendar day. */}
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-full border border-ink-100 bg-white shadow-card">
            <button
              onClick={() => shiftDay(-1)}
              className="rounded-l-full p-2.5 text-ink-500 transition hover:bg-ink-50"
              aria-label="Previous day"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <label className="relative flex cursor-pointer items-center gap-2 px-2 py-2 text-sm font-semibold text-ink-700">
              <CalendarDays className="h-4 w-4 text-grape-600" />
              <span className="whitespace-nowrap">
                {isToday ? 'Today' : formatDateLong(selected)}
              </span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                className="absolute inset-0 cursor-pointer opacity-0"
                aria-label="Checklist date"
              />
            </label>
            <button
              onClick={() => shiftDay(1)}
              className="rounded-r-full p-2.5 text-ink-500 transition hover:bg-ink-50"
              aria-label="Next day"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          {!isToday && (
            <button
              onClick={() => setSelectedDate(today)}
              className="rounded-full border border-ink-200 bg-white px-3.5 py-2 text-xs font-bold text-ink-600 transition hover:bg-ink-50"
            >
              Today
            </button>
          )}
        </div>
      </div>

      {!isToday && (
        <p className="mt-3 inline-flex rounded-full bg-amber2-100 px-4 py-1.5 text-xs font-semibold text-yellow-800">
          Viewing {formatDateLong(selected)} — checkboxes reflect this day
        </p>
      )}

      <div className="mt-6 space-y-4">
        {data.checklists.map((list) => {
          const done = list.items.filter((i) => isDoneOn(i.id, i.completedOn)).length;
          const pct = list.items.length ? Math.round((done / list.items.length) * 100) : 0;
          const isOpen = openId === list.id;
          const isOpening = list.title === 'Opening';

          return (
            <div
              key={list.id}
              className={`overflow-hidden rounded-2xl border bg-white shadow-card transition-colors ${
                isOpen ? 'border-grape-300' : 'border-ink-100'
              }`}
            >
              <button
                onClick={() => setOpenId(isOpen ? null : list.id)}
                className="flex w-full items-center gap-4 px-6 py-5 text-left"
                aria-expanded={isOpen}
              >
                <span
                  className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl ${
                    isOpening ? 'bg-amber2-100 text-amber2-500' : 'bg-grape-50 text-grape-700'
                  }`}
                >
                  {isOpening ? <Sunrise className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-3">
                    <h2 className="font-display text-lg font-bold text-ink-900">{list.title}</h2>
                    <span className="rounded-full bg-[#F7F8FA] px-3 py-0.5 text-xs font-bold text-ink-500">
                      {done}/{list.items.length}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full max-w-xs overflow-hidden rounded-full bg-ink-100">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        pct === 100 ? 'bg-brand-500' : 'bg-grape-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
                {pct === 100 && (
                  <span className="hidden rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-600 sm:block">
                    Done
                  </span>
                )}
                <ChevronDown
                  className={`h-5 w-5 flex-shrink-0 text-ink-400 transition-transform duration-300 ${
                    isOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <div
                className={`grid transition-all duration-300 ${
                  isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                }`}
              >
                <div className="overflow-hidden">
                  <ul className="border-t border-ink-50 px-6 py-3">
                    {list.items.map((item) => {
                      const doneOnSelected = isDoneOn(item.id, item.completedOn);
                      const completedBy = item.completedBy?.[selectedDate];
                      const completedAt = item.completedAt?.[selectedDate];
                      return (
                        <li
                          key={item.id}
                          className="group flex items-center gap-3 border-b border-ink-50 py-2.5 last:border-0"
                        >
                          <input
                            type="checkbox"
                            checked={doneOnSelected}
                            onChange={() => toggleItem(list.id, item.id)}
                            className="h-5 w-5 cursor-pointer rounded border-ink-300 text-grape-600 accent-grape-700"
                          />
                          <div className="min-w-0 flex-1">
                            <span
                              className={`block text-sm ${
                                doneOnSelected ? 'text-ink-400 line-through' : 'text-ink-800'
                              }`}
                            >
                              {item.label}
                            </span>
                            {doneOnSelected && (completedBy || completedAt) && (
                              <span className="mt-0.5 block text-[11px] font-medium text-brand-600">
                                Completed by {completedBy ?? 'Manager'}
                                {completedAt && ` • ${formatClock(completedAt)}`}
                              </span>
                            )}
                          </div>
                          {item.completedOn.length > 0 && !doneOnSelected && (
                            <span className="hidden rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-semibold text-brand-600 sm:inline">
                              Done {item.completedOn.length === 1 ? 'once' : `${item.completedOn.length}×`}
                            </span>
                          )}
                          <button
                            onClick={() => removeTask(list.id, item.id)}
                            className="rounded-lg p-1.5 text-ink-300 opacity-0 transition group-hover:opacity-100 hover:bg-coral-50 hover:text-coral-500 focus:opacity-100"
                            aria-label={`Delete ${item.label}`}
                            title={`Delete ${item.label}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="flex items-center gap-2 px-6 pb-5">
                    <input
                      type="text"
                      value={newTask[list.id] ?? ''}
                      onChange={(e) => setNewTask((n) => ({ ...n, [list.id]: e.target.value }))}
                      onKeyDown={(e) => e.key === 'Enter' && addTask(list.id)}
                      placeholder="Add a task…"
                      className="flex-1 rounded-xl border border-ink-200 px-4 py-2.5 text-sm outline-none transition focus:border-grape-500 focus:ring-2 focus:ring-grape-500/20"
                    />
                    <button
                      onClick={() => addTask(list.id)}
                      className="flex items-center gap-1.5 rounded-full bg-grape-900 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-grape-800 active:scale-95"
                    >
                      <Plus className="h-4 w-4" /> Add Task
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
