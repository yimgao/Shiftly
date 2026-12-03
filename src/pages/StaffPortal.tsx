import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  AlertCircle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Loader2,
  Users,
} from 'lucide-react';
import {
  DAY_NAMES,
  DAY_SHORT,
  dateKey,
  formatTime12,
  hoursBetween,
  mondayOf,
  weekKey,
  weekDates,
} from '@/lib/dashboard';
import {
  StaffError,
  loadStaffPortalData,
  toggleStaffChecklist,
  type StaffChecklistLog,
  type StaffPortalData,
} from '@/lib/staff';

type Tab = 'shifts' | 'checklists';

export default function StaffPortal() {
  const { token = '' } = useParams();
  const today = dateKey(new Date());
  const thisWeek = weekKey(mondayOf(new Date()));

  const [week, setWeek] = useState(thisWeek);
  const [tab, setTab] = useState<Tab>('shifts');
  const [data, setData] = useState<StaffPortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showFullTeam, setShowFullTeam] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [pendingItem, setPendingItem] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await loadStaffPortalData(token, week, today);
      setData(result);
    } catch (err) {
      setError(
        err instanceof StaffError || err instanceof Error
          ? err.message
          : 'Could not load your schedule.',
      );
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [token, week, today]);

  useEffect(() => {
    void load();
  }, [load]);

  const shiftWeek = useCallback((delta: number) => {
    const monday = mondayOf(new Date());
    const [y, m, d] = week.split('-').map(Number);
    const base = new Date(y, m - 1, d);
    base.setDate(base.getDate() + delta * 7);
    setWeek(weekKey(base));
    void monday;
  }, [week]);

  const logFor = useMemo(() => {
    const map = new Map<string, StaffChecklistLog>();
    for (const log of data?.checklistLogs ?? []) map.set(log.itemId, log);
    return map;
  }, [data]);

  const myHours = useMemo(
    () =>
      (data?.myShifts ?? []).reduce(
        (sum, s) => sum + hoursBetween(s.start, s.end),
        0,
      ),
    [data],
  );

  const handleToggle = async (itemId: string) => {
    if (!data) return;
    setPendingItem(itemId);
    const optimisticCompleted = !logFor.has(itemId);

    // Optimistic update.
    setData((prev) => {
      if (!prev) return prev;
      const next: StaffPortalData = {
        ...prev,
        checklistLogs: optimisticCompleted
          ? [
              ...prev.checklistLogs,
              {
                itemId,
                completedDate: today,
                completedBy: prev.employee.name,
                completedAt: new Date().toISOString(),
              },
            ]
          : prev.checklistLogs.filter((l) => l.itemId !== itemId),
      };
      return next;
    });

    try {
      await toggleStaffChecklist(token, itemId, today, data.employee.name);
    } catch {
      // Roll back the optimistic change.
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          checklistLogs: optimisticCompleted
            ? prev.checklistLogs.filter((l) => l.itemId !== itemId)
            : [
                ...prev.checklistLogs,
                {
                  itemId,
                  completedDate: today,
                  completedBy: prev.employee.name,
                  completedAt: new Date().toISOString(),
                },
              ],
        };
      });
    } finally {
      setPendingItem(null);
    }
  };

  // --- Error / loading states -------------------------------------------

  if (loading && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-950 text-white">
        <Loader2 className="h-6 w-6 animate-spin text-grape-400" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-950 px-5 text-white">
        <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-white/[0.06] p-8 text-center shadow-2xl backdrop-blur-xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-coral-500/20">
            <AlertCircle className="h-7 w-7 text-coral-400" />
          </div>
          <h1 className="mt-5 font-display text-2xl font-bold">Link not valid</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-300">
            This staff link is no longer active. Ask your manager for a new link, or check that
            you copied it correctly.
          </p>
        </div>
      </div>
    );
  }

  const employee = data.employee;
  const days = weekDates(week);
  const categories = Array.from(new Set(data.checklistItems.map((i) => i.category)));
  const totalItems = data.checklistItems.length;
  const doneCount = data.checklistItems.filter((i) => logFor.has(i.id)).length;
  const progress = totalItems === 0 ? 0 : Math.round((doneCount / totalItems) * 100);
  const isThisWeek = week === thisWeek;

  const weekLabel = `${days[0].toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${days[6].toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;

  const myByDay = days.map((_, dayIndex) =>
    data.myShifts.filter((s) => s.day === dayIndex).sort((a, b) => a.start.localeCompare(b.start)),
  );
  const teamByDay = days.map((_, dayIndex) =>
    data.teamShifts.filter((s) => s.day === dayIndex).sort((a, b) => a.start.localeCompare(b.start)),
  );

  return (
    <div className="min-h-screen bg-ink-950 pb-28 font-sans text-white antialiased">
      {/* Header */}
      <header className="relative overflow-hidden bg-grape-700 pb-10 pt-8">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -top-24 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full bg-grape-500/40 blur-3xl" />
          <div className="absolute -bottom-20 right-0 h-48 w-48 rounded-full bg-grape-500/30 blur-3xl" />
        </div>
        <div className="relative mx-auto max-w-md px-5">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-grape-200">
            Shiftly · Rosedale Café
          </p>
          <div className="mt-3 flex items-center gap-3.5">
            <div
              className={`flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl text-xl font-bold text-white shadow-lg ${employee.color}`}
            >
              {employee.name.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <h1 className="truncate font-display text-2xl font-bold tracking-tight">
                {employee.name}
              </h1>
              <p className="mt-0.5 flex items-center gap-1.5 text-sm text-grape-100">
                <ClipboardList className="h-3.5 w-3.5" />
                {employee.role}
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4">
        {/* Tab switcher */}
        <div className="sticky top-0 z-20 -mx-4 bg-ink-950/95 px-4 pt-4 backdrop-blur">
          <div className="grid grid-cols-2 gap-1 rounded-full bg-white/[0.07] p-1">
            {(
              [
                { id: 'shifts' as Tab, label: 'My Shifts', icon: CalendarDays },
                { id: 'checklists' as Tab, label: 'Checklists', icon: ClipboardList },
              ]
            ).map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex items-center justify-center gap-2 rounded-full py-2.5 text-sm font-bold transition ${
                    active
                      ? 'bg-grape-600 text-white shadow-lg shadow-grape-600/25'
                      : 'text-ink-300 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {tab === 'shifts' ? (
          <section className="pt-4">
            {/* Week switcher */}
            <div className="flex items-center justify-between rounded-2xl bg-white/[0.06] p-1.5">
              <button
                type="button"
                onClick={() => shiftWeek(-1)}
                aria-label="Previous week"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-300 transition hover:bg-white/10 hover:text-white"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <div className="text-center">
                <p className="text-sm font-bold">{isThisWeek ? 'This Week' : weekLabel}</p>
                <p className="text-[11px] text-ink-400">{weekLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => shiftWeek(1)}
                aria-label="Next week"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-300 transition hover:bg-white/10 hover:text-white"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>

            {/* Hours badge */}
            <div className="mt-4 flex items-center justify-between rounded-2xl border border-grape-500/25 bg-grape-500/10 px-4 py-3">
              <span className="flex items-center gap-2 text-sm font-semibold text-grape-100">
                <Clock className="h-4 w-4" />
                Scheduled hours
              </span>
              <span className="rounded-full bg-grape-600 px-3 py-1 text-sm font-bold">
                {myHours}h
              </span>
            </div>

            {/* Day cards */}
            <div className="mt-4 space-y-3">
              {days.map((date, dayIndex) => {
                const shifts = myByDay[dayIndex];
                const isToday = dateKey(date) === today;
                return (
                  <div
                    key={date.toISOString()}
                    className={`rounded-2xl border p-4 transition ${
                      isToday
                        ? 'border-grape-500/40 bg-grape-500/[0.08]'
                        : 'border-white/10 bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`flex h-9 w-9 items-center justify-center rounded-xl text-xs font-bold ${
                            isToday ? 'bg-grape-600 text-white' : 'bg-white/10 text-ink-300'
                          }`}
                        >
                          {DAY_SHORT[dayIndex]}
                        </span>
                        <div>
                          <p className="text-sm font-bold">{DAY_NAMES[dayIndex]}</p>
                          <p className="text-[11px] text-ink-400">
                            {date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                            {isToday && <span className="ml-1.5 text-grape-300">Today</span>}
                          </p>
                        </div>
                      </div>
                      {shifts.length > 0 && (
                        <span className="text-xs font-semibold text-ink-400">
                          {shifts.reduce((sum, s) => sum + hoursBetween(s.start, s.end), 0)}h
                        </span>
                      )}
                    </div>

                    {shifts.length > 0 ? (
                      <div className="mt-3 space-y-2">
                        {shifts.map((s) => (
                          <div
                            key={s.id}
                            className="flex items-center justify-between rounded-xl bg-ink-900/50 px-3.5 py-2.5"
                          >
                            <div className="flex items-center gap-2.5">
                              <span className="h-8 w-1 rounded-full bg-grape-500" />
                              <div>
                                <p className="text-sm font-bold">
                                  {formatTime12(s.start)} – {formatTime12(s.end)}
                                </p>
                                <p className="text-[11px] text-ink-400">{s.role}</p>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-3 text-xs text-ink-500">No shift scheduled</p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Full team toggle */}
            <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <button
                type="button"
                onClick={() => setShowFullTeam((v) => !v)}
                className="flex w-full items-center justify-between text-left"
              >
                <span className="flex items-center gap-2.5">
                  <Users className="h-4 w-4 text-grape-300" />
                  <span>
                    <span className="block text-sm font-bold">Full Team Schedule</span>
                    <span className="block text-[11px] text-ink-400">
                      {data.teamShifts.length} shift{data.teamShifts.length === 1 ? '' : 's'} this week
                    </span>
                  </span>
                </span>
                <ChevronRight
                  className={`h-4 w-4 text-ink-400 transition ${showFullTeam ? 'rotate-90' : ''}`}
                />
              </button>

              {showFullTeam && (
                <div className="mt-4 space-y-4 border-t border-white/10 pt-4">
                  {days.map((date, dayIndex) => {
                    const shifts = teamByDay[dayIndex];
                    if (shifts.length === 0) return null;
                    return (
                      <div key={date.toISOString()}>
                        <p className="mb-2 text-xs font-bold uppercase tracking-wider text-grape-300">
                          {DAY_SHORT[dayIndex]} · {date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        </p>
                        <div className="space-y-2">
                          {shifts.map((s) => (
                            <div
                              key={s.id}
                              className="flex items-center justify-between rounded-xl bg-ink-900/50 px-3.5 py-2.5"
                            >
                              <div className="flex items-center gap-2.5">
                                <span
                                  className={`flex h-7 w-7 items-center justify-center rounded-lg text-[11px] font-bold ${s.employeeColor}`}
                                >
                                  {s.employeeName.charAt(0).toUpperCase()}
                                </span>
                                <div>
                                  <p className="text-sm font-semibold">{s.employeeName}</p>
                                  <p className="text-[11px] text-ink-400">
                                    {formatTime12(s.start)} – {formatTime12(s.end)}
                                  </p>
                                </div>
                              </div>
                              <span className="text-[11px] font-semibold text-ink-400">{s.role}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                  {data.teamShifts.length === 0 && (
                    <p className="text-center text-xs text-ink-500">
                      No published shifts this week.
                    </p>
                  )}
                </div>
              )}
            </div>
          </section>
        ) : (
          <section className="pt-4">
            {/* Progress */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <div className="flex items-center justify-between text-sm">
                <span className="font-bold">Today's progress</span>
                <span className="font-bold text-grape-300">
                  {doneCount}/{totalItems}
                </span>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-grape-500 transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="mt-2 text-[11px] text-ink-400">
                {new Date().toLocaleDateString('en-US', {
                  weekday: 'long',
                  month: 'long',
                  day: 'numeric',
                })}
              </p>
            </div>

            {/* Category cards */}
            <div className="mt-4 space-y-3">
              {categories.map((category) => {
                const items = data.checklistItems.filter((i) => i.category === category);
                const categoryDone = items.filter((i) => logFor.has(i.id)).length;
                const isOpen = expanded[category] ?? true;

                return (
                  <div
                    key={category}
                    className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04]"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpanded((prev) => ({ ...prev, [category]: !isOpen }))
                      }
                      className="flex w-full items-center justify-between px-4 py-3.5 text-left"
                    >
                      <span className="flex items-center gap-2.5">
                        <ClipboardList className="h-4 w-4 text-grape-300" />
                        <span className="text-sm font-bold">{category}</span>
                      </span>
                      <span className="flex items-center gap-2.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            categoryDone === items.length
                              ? 'bg-grape-600 text-white'
                              : 'bg-white/10 text-ink-300'
                          }`}
                        >
                          {categoryDone}/{items.length}
                        </span>
                        <ChevronRight
                          className={`h-4 w-4 text-ink-400 transition ${isOpen ? 'rotate-90' : ''}`}
                        />
                      </span>
                    </button>

                    {isOpen && (
                      <ul className="border-t border-white/10">
                        {items.map((item) => {
                          const log = logFor.get(item.id);
                          const done = Boolean(log);
                          const busy = pendingItem === item.id;
                          return (
                            <li key={item.id} className="border-b border-white/5 last:border-0">
                              <button
                                type="button"
                                onClick={() => void handleToggle(item.id)}
                                disabled={busy}
                                className="flex w-full items-start gap-3 px-4 py-3 text-left transition active:bg-white/5"
                              >
                                <span
                                  className={`mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md border transition ${
                                    done
                                      ? 'border-grape-500 bg-grape-600'
                                      : 'border-white/25 bg-transparent'
                                  }`}
                                >
                                  {done && (
                                    <svg
                                      viewBox="0 0 20 20"
                                      className="h-3.5 w-3.5 text-white"
                                      fill="currentColor"
                                    >
                                      <path
                                        fillRule="evenodd"
                                        d="M16.7 5.3a1 1 0 010 1.4l-7.5 7.5a1 1 0 01-1.4 0L3.3 9.7a1 1 0 111.4-1.4l3.8 3.8 6.8-6.8a1 1 0 011.4 0z"
                                        clipRule="evenodd"
                                      />
                                    </svg>
                                  )}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span
                                    className={`block text-sm ${
                                      done ? 'text-ink-400 line-through' : 'font-medium text-white'
                                    }`}
                                  >
                                    {item.title}
                                  </span>
                                  {done && log && (
                                    <span className="mt-0.5 block text-[11px] text-grape-300">
                                      Completed by {log.completedBy} •{' '}
                                      {log.completedAt
                                        ? new Date(log.completedAt).toLocaleTimeString('en-US', {
                                            hour: 'numeric',
                                            minute: '2-digit',
                                          })
                                        : ''}
                                    </span>
                                  )}
                                </span>
                                {busy && <Loader2 className="mt-0.5 h-3.5 w-3.5 animate-spin text-ink-400" />}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>

            {totalItems === 0 && (
              <p className="mt-6 text-center text-sm text-ink-500">
                No checklist tasks yet. Ask your manager to add them.
              </p>
            )}
          </section>
        )}
      </main>

      {/* Bottom nav (mobile-first) */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-white/10 bg-ink-950/95 backdrop-blur">
        <div className="mx-auto grid max-w-md grid-cols-2 gap-1 px-4 py-2">
          {(
            [
              { id: 'shifts' as Tab, label: 'My Shifts', icon: CalendarDays },
              { id: 'checklists' as Tab, label: 'Checklists', icon: ClipboardList },
            ]
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-bold transition ${
                  active ? 'bg-grape-600/15 text-grape-300' : 'text-ink-400'
                }`}
              >
                <Icon className="h-5 w-5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
