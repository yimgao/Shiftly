import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Upload, X, Trash2 } from 'lucide-react';
import { useDashboard, weekKey, formatDateShort, type Shift } from '@/lib/dashboard';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function fmtTime(t: string): string {
  const [h, m] = t.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr}:${String(m).padStart(2, '0')} ${ampm}`;
}

function shiftHours(s: Shift): string {
  const [sh, sm] = s.start.split(':').map(Number);
  const [eh, em] = s.end.split(':').map(Number);
  const mins = eh * 60 + em - (sh * 60 + sm);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

type Draft = {
  employeeId: string;
  day: number;
  start: string;
  end: string;
  role: string;
  shiftId: string | null;
};

export default function Schedule() {
  const { data, update, uid, mondayOf } = useDashboard();
  const [weekOffset, setWeekOffset] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);

  const monday = useMemo(
    () => mondayOf(new Date(Date.now() + weekOffset * 7 * 86400000)),
    [weekOffset, mondayOf]
  );
  const key = weekKey(monday);
  const isPublished = data.publishedWeeks.includes(key);

  const weekDates = useMemo(
    () => DAYS.map((_, i) => new Date(monday.getTime() + i * 86400000)),
    [monday]
  );

  const openCell = (employeeId: string, day: number) => {
    const existing = data.shifts.find((s) => s.employeeId === employeeId && s.day === day);
    const emp = data.employees.find((e) => e.id === employeeId);
    setDraft({
      employeeId,
      day,
      start: existing?.start ?? '09:00',
      end: existing?.end ?? '17:00',
      role: existing?.role ?? emp?.role ?? 'Team Member',
      shiftId: existing?.id ?? null,
    });
  };

  const saveDraft = () => {
    if (!draft) return;
    update((d) => {
      let shifts = [...d.shifts];
      if (draft.shiftId) {
        shifts = shifts.map((s) => (s.id === draft.shiftId ? { ...s, ...draft, id: s.id } : s));
      } else {
        shifts.push({
          id: uid(),
          employeeId: draft.employeeId,
          day: draft.day,
          start: draft.start,
          end: draft.end,
          role: draft.role,
        });
      }
      return {
        ...d,
        shifts,
        publishedWeeks: d.publishedWeeks.filter((w) => w !== key),
      };
    });
    setDraft(null);
  };

  const deleteDraft = () => {
    if (!draft?.shiftId) return;
    update((d) => ({
      ...d,
      shifts: d.shifts.filter((s) => s.id !== draft.shiftId),
      publishedWeeks: d.publishedWeeks.filter((w) => w !== key),
    }));
    setDraft(null);
  };

  const publish = () =>
    update((d) => ({
      ...d,
      publishedWeeks: d.publishedWeeks.includes(key)
        ? d.publishedWeeks
        : [...d.publishedWeeks, key],
    }));

  const totalHours = data.shifts.reduce((a, s) => {
    const [sh, sm] = s.start.split(':').map(Number);
    const [eh, em] = s.end.split(':').map(Number);
    return a + (eh * 60 + em - (sh * 60 + sm)) / 60;
  }, 0);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Schedule</h1>
          <p className="mt-0.5 text-sm text-ink-500">
            {formatDateShort(monday)} – {formatDateShort(new Date(monday.getTime() + 6 * 86400000))},{' '}
            {monday.getFullYear()}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center rounded-full border border-ink-100 bg-white shadow-card">
            <button
              onClick={() => setWeekOffset((w) => w - 1)}
              className="rounded-l-full p-2.5 text-ink-500 transition hover:bg-ink-50"
              aria-label="Previous week"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              onClick={() => setWeekOffset(0)}
              className="px-3 text-xs font-semibold text-ink-600 hover:text-grape-600"
            >
              Today
            </button>
            <button
              onClick={() => setWeekOffset((w) => w + 1)}
              className="rounded-r-full p-2.5 text-ink-500 transition hover:bg-ink-50"
              aria-label="Next week"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <button
            onClick={publish}
            disabled={isPublished}
            className={`flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold transition active:scale-95 ${
              isPublished
                ? 'cursor-default bg-brand-50 text-brand-600'
                : 'bg-grape-900 text-white hover:bg-grape-800'
            }`}
          >
            <Upload className="h-4 w-4" />
            {isPublished ? 'Published' : 'Publish'}
          </button>
        </div>
      </div>

      {!isPublished && (
        <p className="mt-3 inline-flex rounded-full bg-amber2-100 px-4 py-1.5 text-xs font-semibold text-yellow-800">
          Draft — this week hasn't been published yet · {totalHours.toFixed(1)} scheduled hours
        </p>
      )}
      {isPublished && (
        <p className="mt-3 inline-flex rounded-full bg-brand-50 px-4 py-1.5 text-xs font-semibold text-brand-600">
          Published · {totalHours.toFixed(1)} scheduled hours
        </p>
      )}

      <div className="mt-6 overflow-x-auto rounded-2xl border border-ink-100 bg-white shadow-card">
        <table className="w-full min-w-[840px] border-collapse">
          <thead>
            <tr className="border-b border-ink-100">
              <th className="w-44 px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-ink-400">
                Employee
              </th>
              {DAYS.map((d, i) => (
                <th key={d} className="px-2 py-3 text-center">
                  <span className="block text-xs font-bold uppercase tracking-wider text-ink-400">
                    {d}
                  </span>
                  <span className="block text-xs text-ink-400">
                    {weekDates[i].getDate()}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.employees.map((emp) => (
              <tr key={emp.id} className="border-b border-ink-50 last:border-0">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold text-white ${emp.color}`}
                    >
                      {emp.name
                        .split(' ')
                        .map((n) => n[0])
                        .join('')}
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-ink-900">{emp.name}</p>
                      <p className="text-xs text-ink-400">{emp.role}</p>
                    </div>
                  </div>
                </td>
                {DAYS.map((_, day) => {
                  const shift = data.shifts.find(
                    (s) => s.employeeId === emp.id && s.day === day
                  );
                  return (
                    <td key={day} className="px-2 py-2">
                      <button
                        onClick={() => openCell(emp.id, day)}
                        className={`h-16 w-full rounded-xl border text-xs transition ${
                          shift
                            ? 'border-grape-200 bg-grape-50 hover:border-grape-400'
                            : 'border-dashed border-ink-100 text-transparent hover:border-grape-300 hover:bg-grape-50/50'
                        }`}
                      >
                        {shift ? (
                          <span className="block px-2">
                            <span className="block font-bold text-grape-800">
                              {fmtTime(shift.start)} – {fmtTime(shift.end)}
                            </span>
                            <span className="block text-[11px] text-grape-500">
                              {shift.role} · {shiftHours(shift)}
                            </span>
                          </span>
                        ) : (
                          <span className="block text-ink-300">+</span>
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {draft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/50 p-4 backdrop-blur-sm"
          onClick={() => setDraft(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-ink-900">
                {draft.shiftId ? 'Edit shift' : 'Add shift'}
              </h3>
              <button
                onClick={() => setDraft(null)}
                className="rounded-full p-1.5 text-ink-400 transition hover:bg-ink-50"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-ink-800">Employee</label>
                <select
                  value={draft.employeeId}
                  onChange={(e) => {
                    const emp = data.employees.find((x) => x.id === e.target.value);
                    setDraft((p) =>
                      p ? { ...p, employeeId: e.target.value, role: emp?.role ?? p.role } : p
                    );
                  }}
                  className="w-full rounded-xl border border-ink-200 px-3.5 py-2.5 text-sm outline-none transition focus:border-grape-500 focus:ring-2 focus:ring-grape-500/20"
                >
                  {data.employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-ink-800">Day</label>
                <select
                  value={draft.day}
                  onChange={(e) =>
                    setDraft((p) => (p ? { ...p, day: Number(e.target.value) } : p))
                  }
                  className="w-full rounded-xl border border-ink-200 px-3.5 py-2.5 text-sm outline-none transition focus:border-grape-500 focus:ring-2 focus:ring-grape-500/20"
                >
                  {DAYS.map((d, i) => (
                    <option key={d} value={i}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-ink-800">
                    Start time
                  </label>
                  <input
                    type="time"
                    value={draft.start}
                    onChange={(e) =>
                      setDraft((p) => (p ? { ...p, start: e.target.value } : p))
                    }
                    className="w-full rounded-xl border border-ink-200 px-3.5 py-2.5 text-sm outline-none transition focus:border-grape-500 focus:ring-2 focus:ring-grape-500/20"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-ink-800">End time</label>
                  <input
                    type="time"
                    value={draft.end}
                    onChange={(e) => setDraft((p) => (p ? { ...p, end: e.target.value } : p))}
                    className="w-full rounded-xl border border-ink-200 px-3.5 py-2.5 text-sm outline-none transition focus:border-grape-500 focus:ring-2 focus:ring-grape-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-ink-800">Role</label>
                <input
                  type="text"
                  value={draft.role}
                  onChange={(e) => setDraft((p) => (p ? { ...p, role: e.target.value } : p))}
                  className="w-full rounded-xl border border-ink-200 px-3.5 py-2.5 text-sm outline-none transition focus:border-grape-500 focus:ring-2 focus:ring-grape-500/20"
                />
              </div>
            </div>

            <div className="mt-6 flex items-center gap-3">
              {draft.shiftId && (
                <button
                  onClick={deleteDraft}
                  className="flex items-center gap-1.5 rounded-full border border-coral-200 px-4 py-2.5 text-sm font-semibold text-coral-600 transition hover:bg-coral-50"
                >
                  <Trash2 className="h-4 w-4" /> Delete
                </button>
              )}
              <button
                onClick={saveDraft}
                className="ml-auto rounded-full bg-grape-900 px-6 py-2.5 text-sm font-bold text-white transition hover:bg-grape-800 active:scale-95"
              >
                Save shift
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
