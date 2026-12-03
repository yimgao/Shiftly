import { useState } from 'react';
import { ChevronDown, Plus, Trash2, Sunrise, Moon } from 'lucide-react';
import { useDashboard } from '@/lib/dashboard';

export default function Checklists() {
  const { data, update, uid } = useDashboard();
  const [openId, setOpenId] = useState<string | null>(data.checklists[0]?.id ?? null);
  const [newTask, setNewTask] = useState<Record<string, string>>({});

  const toggleItem = (listId: string, itemId: string) =>
    update((d) => ({
      ...d,
      checklists: d.checklists.map((c) =>
        c.id !== listId
          ? c
          : {
              ...c,
              items: c.items.map((i) => (i.id === itemId ? { ...i, done: !i.done } : i)),
            }
      ),
    }));

  const addTask = (listId: string) => {
    const label = (newTask[listId] ?? '').trim();
    if (!label) return;
    update((d) => ({
      ...d,
      checklists: d.checklists.map((c) =>
        c.id !== listId ? c : { ...c, items: [...c.items, { id: uid(), label, done: false }] }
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
      <h1 className="font-display text-2xl font-bold text-ink-900">Checklists</h1>
      <p className="mt-0.5 text-sm text-ink-500">Daily operational routines for your team.</p>

      <div className="mt-6 space-y-4">
        {data.checklists.map((list) => {
          const done = list.items.filter((i) => i.done).length;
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
                    {list.items.map((item) => (
                      <li
                        key={item.id}
                        className="group flex items-center gap-3 border-b border-ink-50 py-2.5 last:border-0"
                      >
                        <input
                          type="checkbox"
                          checked={item.done}
                          onChange={() => toggleItem(list.id, item.id)}
                          className="h-5 w-5 cursor-pointer rounded border-ink-300 text-grape-600 accent-grape-700"
                        />
                        <span
                          className={`flex-1 text-sm ${
                            item.done ? 'text-ink-400 line-through' : 'text-ink-800'
                          }`}
                        >
                          {item.label}
                        </span>
                        <button
                          onClick={() => removeTask(list.id, item.id)}
                          className="rounded-lg p-1.5 text-ink-300 opacity-0 transition group-hover:opacity-100 hover:bg-coral-50 hover:text-coral-500"
                          aria-label={`Delete ${item.label}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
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
