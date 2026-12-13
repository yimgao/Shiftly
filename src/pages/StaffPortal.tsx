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
  Check,
} from 'lucide-react';
import {
  DAY_NAMES,
  DAY_SHORT,
  dateKey,
  formatTime12,
  hoursBetween,
  sundayOf,
  weekKey,
  weekNumber,
  weekDates,
} from '@/lib/dashboard';
import {
  loadStaffPortalData,
  completeStaffChecklist,
  uploadStaffPhoto,
  type StaffChecklistItem,
  type StaffChecklistLog,
  type StaffPortalData,
} from '@/lib/staff';

type Tab = 'shifts' | 'checklists';

export default function StaffPortal() {
  const { token = '' } = useParams();
  return <StaffPortalContent key={token} token={token} />;
}

function StaffPortalContent({ token }: { token: string }) {
  const [retry, setRetry] = useState(0);
  const today = dateKey(new Date());
  const thisWeek = weekKey(sundayOf(new Date()));

  const [week, setWeek] = useState(thisWeek);
  const [tab, setTab] = useState<Tab>('shifts');
  const [data, setData] = useState<StaffPortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);
    void loadStaffPortalData(token, week, today).then((result) => {
      if (!cancelled) setData(result);
    }).catch((err: unknown) => {
      if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load your schedule.');
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [token, week, today, retry]);

  const shiftWeek = useCallback((delta: number) => {
    const [y, m, d] = week.split('-').map(Number);
    const base = new Date(y, m - 1, d);
    base.setDate(base.getDate() + delta * 7);
    setWeek(weekKey(base));
  }, [week]);

  const logFor = useMemo(() => {
    const map = new Map<string, StaffChecklistLog>();
    for (const log of data?.checklistLogs ?? []) {
      if (log.completedDate === today) map.set(log.itemId, log);
    }
    return map;
  }, [data, today]);

  const myHours = useMemo(
    () =>
      (data?.myShifts ?? []).filter((shift) => shift.employeeId === data?.employee.id).reduce(
        (sum, s) => sum + hoursBetween(s.start, s.end),
        0,
      ),
    [data],
  );

  const refreshChecklist = async () => {
    const refreshed = await loadStaffPortalData(token, week, today);
    setData((previous) => previous ? {
      ...previous,
      checklistItems: refreshed.checklistItems,
      checklistLogs: refreshed.checklistLogs,
    } : previous);
    return refreshed;
  };

  // --- Error / loading states -------------------------------------------

  if (loading && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-950 text-white">
        <Loader2 className="h-6 w-6 animate-spin text-brand-400" />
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
          <h1 className="mt-5 font-display text-2xl font-bold">{error?.includes('invalid_access_token') ? 'Link not valid' : 'Could not load your portal'}</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-300">
            {error?.includes('invalid_access_token')
              ? 'This staff link is no longer active. Ask your manager for a new link, or check that you copied it correctly.'
              : 'Please check your connection and try again. If the problem continues, ask your manager to check your access.'}
          </p>
          <button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-5 rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold">Try again</button>
        </div>
      </div>
    );
  }

  const employee = data.employee;
  const days = weekDates(week);
  const sectionGroups = (() => {
    const groups = new Map<string, { key: string; category: string; sectionName: string; items: StaffChecklistItem[] }>();
    for (const item of data.checklistItems) {
      const key = `${item.category}:${item.sectionId}`;
      const group = groups.get(key) ?? {
        key,
        category: item.category,
        sectionName: item.sectionName,
        items: [],
      };
      group.items.push(item);
      groups.set(key, group);
    }
    return Array.from(groups.values());
  })();
  const totalItems = data.checklistItems.length;
  const doneCount = data.checklistItems.filter((i) => logFor.has(i.id)).length;
  const progress = totalItems === 0 ? 0 : Math.round((doneCount / totalItems) * 100);
  const isThisWeek = week === thisWeek;

  const weekLabel = `${days[0].toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${days[6].toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;

  const myByDay = days.map((_, dayIndex) =>
    data.myShifts.filter((s) => s.employeeId === employee.id && s.day === dayIndex).sort((a, b) => a.start.localeCompare(b.start)),
  );


  return (
    <div className="min-h-screen bg-ink-950 pb-28 font-sans text-white antialiased">
      {/* Header */}
      <header className="relative overflow-hidden bg-brand-700 pb-10 pt-8">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -top-24 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full bg-brand-500/40 blur-3xl" />
          <div className="absolute -bottom-20 right-0 h-48 w-48 rounded-full bg-brand-500/30 blur-3xl" />
        </div>
        <div className="relative mx-auto max-w-md px-5">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-200">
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
              <p className="mt-0.5 flex items-center gap-1.5 text-sm text-brand-100">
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
                      ? 'bg-brand-600 text-white shadow-lg shadow-brand-600/25'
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
              <button
                type="button"
                onClick={() => setWeek(thisWeek)}
                aria-label={`Week ${weekNumber(days[0])}. Jump to current week`}
                className="rounded-xl px-3 py-1 text-center transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-300"
              >
                <span className="block text-sm font-bold">
                  Week {weekNumber(days[0])}
                  {isThisWeek && <span className="ml-2 text-[10px] font-medium text-brand-200">Current</span>}
                </span>
                <span className="block text-[11px] text-ink-300">{weekLabel}</span>
              </button>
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
            <div className="mt-4 flex items-center justify-between rounded-2xl border border-brand-500/25 bg-brand-500/10 px-4 py-3">
              <span className="flex items-center gap-2 text-sm font-semibold text-brand-100">
                <Clock className="h-4 w-4" />
                Scheduled hours
              </span>
              <span className="rounded-full bg-brand-600 px-3 py-1 text-sm font-bold">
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
                        ? 'border-brand-500/40 bg-brand-500/[0.08]'
                        : 'border-white/10 bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`flex h-9 w-9 items-center justify-center rounded-xl text-xs font-bold ${
                            isToday ? 'bg-brand-600 text-white' : 'bg-white/10 text-ink-300'
                          }`}
                        >
                          {DAY_SHORT[dayIndex]}
                        </span>
                        <div>
                          <p className="text-sm font-bold">{DAY_NAMES[dayIndex]}</p>
                          <p className="text-[11px] text-ink-400">
                            {date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                            {isToday && <span className="ml-1.5 text-brand-300">Today</span>}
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
                            className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 ${
                              s.off ? 'bg-white/5' : 'bg-ink-900/50'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <span
                                className={`h-8 w-1 rounded-full ${
                                  s.off ? 'bg-ink-600' : 'bg-brand-500'
                                }`}
                              />
                              <div>
                                {s.off ? (
                                  <p className="text-sm font-bold text-ink-300">Day off</p>
                                ) : (
                                  <p className="text-sm font-bold">
                                    {formatTime12(s.start)} – {formatTime12(s.end)}
                                  </p>
                                )}
                                <p className="text-[11px] text-ink-400">{s.role}</p>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-3 text-xs text-ink-500">Day off — no shift scheduled</p>
                    )}
                  </div>
                );
              })}
            </div>

          </section>
        ) : (
          <section className="pt-4">
            {/* Progress */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <div className="flex items-center justify-between text-sm">
                <span className="font-bold">Today's progress</span>
                <span className="font-bold text-brand-300">
                  {doneCount}/{totalItems}
                </span>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-brand-500 transition-all duration-300"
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

            {/* Section cards */}
            <div className="mt-4 space-y-3">
              {sectionGroups.map((group) => {
                const groupDone = group.items.filter((i) => logFor.has(i.id)).length;
                const isOpen = expanded[group.key] ?? true;

                return (
                  <div
                    key={group.key}
                    className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04]"
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setExpanded((prev) => ({ ...prev, [group.key]: !isOpen }))
                      }
                      className="flex w-full items-center justify-between px-4 py-3.5 text-left"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <ClipboardList className="h-4 w-4 shrink-0 text-brand-300" />
                        <span className="truncate text-sm font-bold">
                          {group.category} • {group.sectionName}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            groupDone === group.items.length
                              ? 'bg-brand-600 text-white'
                              : 'bg-white/10 text-ink-300'
                          }`}
                        >
                          {groupDone}/{group.items.length}
                        </span>
                        <ChevronRight
                          className={`h-4 w-4 text-ink-400 transition ${isOpen ? 'rotate-90' : ''}`}
                        />
                      </span>
                    </button>

                    {isOpen && (
                      <ul className="border-t border-white/10">
                        {group.items.map((item) => (
                          <AssignedTask
                            key={`${token}:${today}:${item.id}`}
                            item={item}
                            log={logFor.get(item.id)}
                            token={token}
                            date={today}
                            onRefresh={refreshChecklist}
                          />
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>

            {totalItems === 0 && (
              <p className="mt-6 rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-center text-sm text-ink-300">
                No assigned tasks today. You’re all caught up.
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
                  active ? 'bg-brand-600/15 text-brand-300' : 'text-ink-400'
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


type AssignedTaskProps = {
  item: StaffChecklistItem;
  log?: StaffChecklistLog;
  token: string;
  date: string;
  onRefresh: () => Promise<StaffPortalData>;
};

function AssignedTask({ item, log, token, date, onRefresh }: AssignedTaskProps) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const busy = uploading || saving;
  const panelId = `task-${item.id}`;

  const upload = async (selected: File) => {
    setFile(selected);
    setPhotoUrl('');
    setUploadError('');
    setSaveError('');
    if (!selected.type.startsWith('image/')) {
      setUploadError('Choose an image file to attach proof.');
      return;
    }
    setUploading(true);
    try {
      const url = await uploadStaffPhoto(token, item.id, date, selected);
      if (!url) throw new Error('No photo was saved. Please retry.');
      setPhotoUrl(url);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Photo upload failed. Please retry.');
    } finally {
      setUploading(false);
    }
  };

  const complete = async () => {
    if (!photoUrl || busy || log || submitted) return;
    setSaving(true);
    setSaveError('');
    let confirmed = false;
    try {
      const result = await completeStaffChecklist(token, item.id, date, photoUrl, notes.trim());
      if (!result.completed) throw new Error('Completion was not saved. Please try again.');
      confirmed = true;
      setSubmitted(true);
      const refreshed = await onRefresh();
      if (!refreshed.checklistLogs.some((entry) => entry.itemId === item.id && entry.completedDate === date)) {
        throw new Error('Completion details are not available yet.');
      }
    } catch (err) {
      setSaveError(confirmed
        ? 'Completion saved, but the latest details could not be loaded. Refresh details below.'
        : err instanceof Error ? err.message : 'Could not save completion. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const refresh = async () => {
    setSaving(true);
    setSaveError('');
    try {
      const refreshed = await onRefresh();
      if (!refreshed.checklistLogs.some((entry) => entry.itemId === item.id && entry.completedDate === date)) {
        throw new Error('Completion details are not available yet. Please refresh again.');
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not refresh details. Please retry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className="border-b border-white/5 last:border-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-3 px-4 py-4 text-left transition hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-300"
      >
        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border ${log ? 'border-brand-500 bg-brand-600' : 'border-white/25'}`}>
          {log && <Check className="h-4 w-4" aria-hidden="true" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{item.title}</span>
          <span className="mt-1 block text-xs text-ink-300">{log ? 'Completed · View proof' : 'Assigned to you · Photo required'}</span>
        </span>
        <ChevronRight className={`h-4 w-4 shrink-0 text-ink-300 transition ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
      </button>
      <div id={panelId} hidden={!open} className="space-y-5 border-t border-white/10 p-4">
        <section aria-labelledby={`${panelId}-details`}>
          <h3 id={`${panelId}-details`} className="text-xs font-bold uppercase tracking-wider text-brand-200">Section 1 · Task details</h3>
          <p className="mt-2 text-[11px] font-semibold text-brand-200">{item.category} • {item.sectionName}</p>
          <h4 className="mt-1 text-sm font-bold">{item.title}</h4>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-300">{item.description || 'No additional description provided.'}</p>
          <div className="mt-3 rounded-xl border border-brand-500/30 bg-brand-500/10 p-3">
            <p className="text-xs font-bold text-brand-200">Required standard</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-200">{item.standard || 'Complete the task as instructed by your manager.'}</p>
            {item.standardPhotoUrl && (
              <figure className="mt-3">
                <img
                  src={item.standardPhotoUrl}
                  alt={`How ${item.title} should look when finished`}
                  className="max-h-72 w-full rounded-lg border border-white/10 bg-ink-900 object-contain"
                />
                <figcaption className="mt-1.5 text-xs text-ink-300">Example of a finished {item.title.toLowerCase()}.</figcaption>
              </figure>
            )}
          </div>
        </section>
        <section aria-labelledby={`${panelId}-proof`}>
          <h3 id={`${panelId}-proof`} className="text-xs font-bold uppercase tracking-wider text-brand-200">Section 2 · Proof of completion</h3>
          {log ? (
            <div className="mt-3 space-y-3">
              <p className="text-xs leading-relaxed text-brand-200">
                Completed by {log.completedBy} · {new Date(log.completedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
              </p>
              {log.photoUrl ? <img src={log.photoUrl} alt={`Completion proof for ${item.title}`} className="max-h-72 w-full rounded-xl object-contain bg-ink-900" /> : <p className="text-sm text-ink-300">No photo recorded.</p>}
              <div>
                <p className="text-xs font-bold text-ink-200">Notes</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-300">{log.notes || 'No notes added.'}</p>
              </div>
            </div>
          ) : (
            <form className="mt-3 space-y-3" onSubmit={(event) => { event.preventDefault(); void complete(); }}>
              <label htmlFor={`${panelId}-photo`} className="block text-sm font-semibold">Photo <span className="text-xs font-normal text-ink-300">(required)</span></label>
              <p id={`${panelId}-photo-help`} className="text-xs text-ink-300">Take or choose a photo showing the finished task. Photos are compressed before attaching.</p>
              <input
                id={`${panelId}-photo`}
                type="file"
                accept="image/*"
                capture="environment"
                required
                disabled={busy || submitted}
                aria-describedby={`${panelId}-photo-help`}
                onChange={(event) => {
                  const selected = event.currentTarget.files?.[0];
                  if (selected) void upload(selected);
                  else { setFile(null); setPhotoUrl(''); setUploadError(''); }
                }}
                className="block w-full min-w-0 rounded-xl border border-white/15 bg-ink-900 p-2 text-xs text-ink-200 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-600 file:px-3 file:py-2 file:font-semibold file:text-white disabled:opacity-50"
              />
              {uploading && <p role="status" className="flex items-center gap-2 text-xs text-brand-200"><Loader2 className="h-4 w-4 animate-spin" />Compressing and attaching photo…</p>}
              {uploadError && <div role="alert" className="rounded-xl bg-coral-500/10 p-3 text-sm text-coral-200"><p>{uploadError}</p>{file && <button type="button" disabled={busy} onClick={() => void upload(file)} className="mt-2 font-bold underline">Retry photo upload</button>}</div>}
              {photoUrl && <figure><img src={photoUrl} alt={`Attached proof for ${item.title}`} className="max-h-72 w-full rounded-xl object-contain bg-ink-900" /><figcaption className="mt-2 text-xs text-brand-200">Photo attached</figcaption></figure>}
              <label htmlFor={`${panelId}-notes`} className="block text-sm font-semibold">Notes <span className="text-xs font-normal text-ink-300">(optional)</span></label>
              <textarea id={`${panelId}-notes`} rows={3} value={notes} disabled={busy || submitted} onChange={(event) => setNotes(event.target.value)} placeholder="Anything your manager should know?" className="block w-full resize-y rounded-xl border border-white/15 bg-ink-900 p-3 text-sm text-white placeholder:text-ink-400 focus:border-brand-300 focus:outline-none disabled:opacity-50" />
              {saveError && <p role="alert" className="rounded-xl bg-coral-500/10 p-3 text-sm text-coral-200">{saveError}</p>}
              {submitted ? (
                <button type="button" disabled={busy} onClick={() => void refresh()} className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold disabled:opacity-50">{saving ? 'Loading details…' : 'Refresh completion details'}</button>
              ) : (
                <button type="submit" disabled={!photoUrl || busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold transition hover:bg-brand-500 disabled:cursor-not-allowed disabled:opacity-40">{saving && <Loader2 className="h-4 w-4 animate-spin" />}{saving ? 'Saving completion…' : 'Mark Complete'}</button>
              )}
            </form>
          )}
        </section>
      </div>
    </li>
  );
}
