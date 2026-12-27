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
  Megaphone,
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
  avatarColorClass,
} from '@/lib/dashboard';
import {
  loadStaffPortalData,
  completeStaffChecklist,
  uploadStaffPhoto,
  type StaffChecklistItem,
  type StaffChecklistLog,
  type StaffPortalData,
} from '@/lib/staff';
import {
  AnnouncementError,
  listStaffAnnouncements,
  markAnnouncementRead,
  type StaffAnnouncement,
} from '@/lib/announcements';
import ThemeToggle from '@/components/ThemeToggle';

type Tab = 'shifts' | 'checklists' | 'announcements';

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
  const [announcements, setAnnouncements] = useState<StaffAnnouncement[]>([]);
  const [announcementsLoading, setAnnouncementsLoading] = useState(true);
  const [announcementsError, setAnnouncementsError] = useState<string | null>(null);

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

  // Announcements load independently of the schedule, so a broken or slow
  // announcement query never blocks the shift view.
  useEffect(() => {
    let cancelled = false;
    setAnnouncementsLoading(true);
    setAnnouncementsError(null);
    void listStaffAnnouncements(token)
      .then((result) => {
        if (!cancelled) setAnnouncements(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setAnnouncementsError(
            err instanceof AnnouncementError ? err.message : 'Could not load announcements.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setAnnouncementsLoading(false);
      });
    return () => { cancelled = true; };
  }, [token, retry]);

  const unreadCount = announcements.filter((item) => !item.isRead).length;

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

  // Marking as read is tracked per employee, so it never changes what any
  // other staff member sees.
  const markRead = async (id: string) => {
    setAnnouncements((previous) =>
      previous.map((item) =>
        item.id === id ? { ...item, isRead: true } : item,
      ),
    );
    try {
      await markAnnouncementRead(token, id);
    } catch {
      // Re-read on the next load if the receipt did not stick; a lost read
      // marker is not worth interrupting the staff member over.
      setAnnouncements((previous) =>
        previous.map((item) =>
          item.id === id ? { ...item, isRead: false } : item,
        ),
      );
    }
  };

  // --- Error / loading states -------------------------------------------

  if (loading && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bone dark:bg-[#171512] text-coal dark:text-[#F5F0E6]">
        <Loader2 className="h-6 w-6 animate-spin text-indigo2-dark dark:text-[#9DB4FF]" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bone dark:bg-[#171512] px-5 text-coal dark:text-[#F5F0E6]">
        <div className="w-full max-w-sm rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-8 text-center shadow-soft">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-ember-soft dark:bg-[#3A2A1E]">
            <AlertCircle className="h-7 w-7 text-ember-deep dark:text-[#FFB37E]" />
          </div>
          <h1 className="mt-5 font-display text-2xl font-bold">{error?.includes('invalid_access_token') ? 'Link not valid' : 'Could not load your portal'}</h1>
          <p className="mt-2 text-sm leading-relaxed text-coal-soft dark:text-[#C9C0AE]">
            {error?.includes('invalid_access_token')
              ? 'This staff link is no longer active. Ask your manager for a new link, or check that you copied it correctly.'
              : 'Please check your connection and try again. If the problem continues, ask your manager to check your access.'}
          </p>
          <button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-5 min-h-[44px] rounded-full bg-indigo2-dark px-5 py-3 text-sm font-bold text-white">Try again</button>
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
    <div className="min-h-screen bg-bone dark:bg-[#171512] pb-28 font-sans text-coal dark:text-[#F5F0E6] antialiased">
      {/* Header */}
      <header className="relative overflow-hidden pb-6 pt-8">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -top-24 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full bg-pastel-info dark:bg-[#232A44] blur-3xl" />
          <div className="absolute -bottom-20 right-0 h-48 w-48 rounded-full bg-ember-soft/70 dark:bg-[#3A2A1E]/70 blur-3xl" />
        </div>
        <div className="relative mx-auto max-w-md px-5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-indigo2-dark dark:text-[#9DB4FF]">
              Shiftly · Your schedule
            </p>
            <ThemeToggle />
          </div>
          <div className="mt-3 flex items-center gap-3.5">
            <div
              className={`flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl text-xl font-bold shadow-soft ${avatarColorClass(employee.color)}`}
            >
              {employee.name.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <h1 className="truncate font-display text-2xl font-bold tracking-tight">
                {employee.name}
              </h1>
              <p className="mt-0.5 flex items-center gap-1.5 text-sm text-coal-soft dark:text-[#C9C0AE]">
                <ClipboardList className="h-3.5 w-3.5" />
                {employee.role}
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4">
        {tab === 'shifts' ? (
          <section className="pt-4">
            {/* Week switcher */}
            <div className="flex items-center justify-between rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-1.5 shadow-soft">
              <button
                type="button"
                onClick={() => shiftWeek(-1)}
                aria-label="Previous week"
                className="flex h-11 w-11 items-center justify-center rounded-full text-coal-soft dark:text-[#C9C0AE] transition hover:bg-bone dark:hover:bg-[#171512] hover:text-coal dark:hover:text-[#F5F0E6]"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setWeek(thisWeek)}
                aria-label={`Week ${weekNumber(days[0])}. Jump to current week`}
                className="min-h-[44px] rounded-full px-3 py-1 text-center transition hover:bg-bone dark:hover:bg-[#171512] focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo2-dark"
              >
                <span className="block text-sm font-bold">
                  Week {weekNumber(days[0])}
                  {isThisWeek && <span className="ml-2 text-[10px] font-bold text-ember-deep dark:text-[#FFB37E]">Current</span>}
                </span>
                <span className="block text-[11px] text-coal-soft dark:text-[#C9C0AE]">{weekLabel}</span>
              </button>
              <button
                type="button"
                onClick={() => shiftWeek(1)}
                aria-label="Next week"
                className="flex h-11 w-11 items-center justify-center rounded-full text-coal-soft dark:text-[#C9C0AE] transition hover:bg-bone dark:hover:bg-[#171512] hover:text-coal dark:hover:text-[#F5F0E6]"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>

            {/* Hours badge */}
            <div className="mt-4 flex items-center justify-between rounded-card border border-indigo2-soft dark:border-[#2A3358] bg-pastel-info dark:bg-[#232A44] px-4 py-3">
              <span className="flex items-center gap-2 text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                <Clock className="h-4 w-4 text-indigo2-dark dark:text-[#9DB4FF]" />
                Scheduled hours
              </span>
              <span className="rounded-full bg-indigo2-dark px-3 py-1 text-sm font-bold text-white">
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
                    className={`rounded-card border p-4 shadow-soft transition ${
                      isToday
                        ? 'border-indigo2 bg-pastel-info dark:bg-[#232A44]'
                        : 'border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`flex h-9 w-9 items-center justify-center rounded-xl text-xs font-bold ${
                            isToday ? 'bg-indigo2-dark text-white' : 'bg-bone-deep dark:bg-[#26221D] text-coal-soft dark:text-[#C9C0AE]'
                          }`}
                        >
                          {DAY_SHORT[dayIndex]}
                        </span>
                        <div>
                          <p className="text-sm font-bold">{DAY_NAMES[dayIndex]}</p>
                          <p className="text-[11px] text-coal-soft dark:text-[#C9C0AE]">
                            {date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                            {isToday && <span className="ml-1.5 font-bold text-ember-deep dark:text-[#FFB37E]"><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-ember align-middle" aria-hidden="true" />Today</span>}
                          </p>
                        </div>
                      </div>
                      {shifts.length > 0 && (
                        <span className="text-xs font-semibold text-coal-soft dark:text-[#C9C0AE]">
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
                              s.off ? 'bg-bone-deep/60 dark:bg-[#26221D]/60' : 'bg-bone dark:bg-[#171512]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <span
                                className={`h-8 w-1 rounded-full ${
                                  s.off ? 'bg-coal-faint dark:bg-[#9A917F]' : 'bg-ember'
                                }`}
                              />
                              <div>
                                {s.off ? (
                                  <p className="text-sm font-bold text-coal-soft dark:text-[#C9C0AE]">Day off</p>
                                ) : (
                                  <p className="text-sm font-bold">
                                    {formatTime12(s.start)} – {formatTime12(s.end)}
                                  </p>
                                )}
                                <p className="text-[11px] text-coal-soft dark:text-[#C9C0AE]">{s.role}</p>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-3 text-xs text-coal-soft dark:text-[#C9C0AE]">Day off — no shift scheduled</p>
                    )}
                  </div>
                );
              })}
            </div>

          </section>
        ) : (
          <section className="pt-4">
            {/* Progress */}
            <div className="rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-4 shadow-soft">
              <div className="flex items-center justify-between text-sm">
                <span className="font-bold">Today's progress</span>
                <span className="font-bold text-indigo2-dark dark:text-[#9DB4FF]">
                  {doneCount}/{totalItems}
                </span>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-bone-deep dark:bg-[#26221D]">
                <div
                  className="h-full rounded-full bg-indigo2-dark transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="mt-2 text-[11px] text-coal-soft dark:text-[#C9C0AE]">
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
                    className="overflow-hidden rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] shadow-soft"
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setExpanded((prev) => ({ ...prev, [group.key]: !isOpen }))
                      }
                      className="flex min-h-[44px] w-full items-center justify-between px-4 py-3.5 text-left"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <ClipboardList className="h-4 w-4 shrink-0 text-indigo2-dark dark:text-[#9DB4FF]" />
                        <span className="truncate text-sm font-bold">
                          {group.category} • {group.sectionName}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            groupDone === group.items.length
                              ? 'bg-indigo2-dark text-white'
                              : 'bg-bone-deep dark:bg-[#26221D] text-coal-soft dark:text-[#C9C0AE]'
                          }`}
                        >
                          {groupDone}/{group.items.length}
                        </span>
                        <ChevronRight
                          className={`h-4 w-4 text-coal-faint dark:text-[#9A917F] transition ${isOpen ? 'rotate-90' : ''}`}
                        />
                      </span>
                    </button>

                    {isOpen && (
                      <ul className="border-t border-bone-line dark:border-[#35302A]">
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
              <p className="mt-6 rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 text-center text-sm text-coal-soft dark:text-[#C9C0AE] shadow-soft">
                No assigned tasks today. You’re all caught up.
              </p>
            )}
          </section>
        )}

        {tab === 'announcements' && (
          <section aria-label="Announcements">
            <div className="flex items-center gap-2.5">
              <Megaphone className="h-5 w-5 text-indigo2-dark dark:text-[#9DB4FF]" aria-hidden="true" />
              <h2 className="font-display text-xl font-bold">Announcements</h2>
              {unreadCount > 0 && (
                <span className="rounded-full bg-indigo2-dark px-2.5 py-0.5 text-[11px] font-bold text-white">
                  {unreadCount} new
                </span>
              )}
            </div>

            {announcementsLoading ? (
              <p role="status" className="mt-4 flex items-center gap-2 text-sm text-coal-soft dark:text-[#C9C0AE]">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Loading announcements…
              </p>
            ) : announcementsError ? (
              <p role="alert" className="mt-4 rounded-card border border-ember-dark/30 bg-ember-soft dark:bg-[#3A2A1E] p-4 text-sm text-ember-deep dark:text-[#FFB37E]">
                {announcementsError}
              </p>
            ) : announcements.length === 0 ? (
              <p className="mt-4 rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 text-center text-sm text-coal-soft dark:text-[#C9C0AE] shadow-soft">
                No announcements right now. Your manager will post new ones here.
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {announcements.map((item) => (
                  <li
                    key={item.id}
                    className={`overflow-hidden rounded-card border bg-white dark:bg-[#211E1A] shadow-soft ${
                      item.isRead
                        ? 'border-bone-line dark:border-[#35302A]'
                        : 'border-indigo2-dark/40 dark:border-[#3D4877]'
                    }`}
                  >
                    <div className="p-4">
                      <div className="flex items-start gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-coal dark:text-[#F5F0E6]">
                              {item.title}
                            </h3>
                            {!item.isRead && (
                              <span className="rounded-full bg-indigo2-dark px-2 py-0.5 text-[10px] font-bold text-white">
                                New
                              </span>
                            )}
                          </div>
                          {item.body && (
                            <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-coal-soft dark:text-[#C9C0AE]">
                              {item.body}
                            </p>
                          )}
                          <p className="mt-2 text-xs text-coal-faint dark:text-[#9A917F]">
                            {new Date(item.createdAt).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </p>
                        </div>
                      </div>
                    </div>
                    {!item.isRead && (
                      <button
                        type="button"
                        onClick={() => void markRead(item.id)}
                        className="flex min-h-[48px] w-full items-center justify-center gap-2 border-t border-bone-line dark:border-[#35302A] text-sm font-bold text-indigo2-dark dark:text-[#9DB4FF] transition hover:bg-indigo2-soft dark:hover:bg-[#2A3358]"
                      >
                        <Check className="h-4 w-4" aria-hidden="true" />
                        Mark as read
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </main>

      {/* Bottom nav (mobile-first) */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-bone-line dark:border-[#35302A] bg-white/95 dark:bg-[#211E1A]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="mx-auto grid max-w-md grid-cols-3 gap-1 px-4 py-2">
          {(
            [
              { id: 'shifts' as Tab, label: 'My Shifts', icon: CalendarDays },
              { id: 'checklists' as Tab, label: 'Checklists', icon: ClipboardList },
              { id: 'announcements' as Tab, label: 'Notices', icon: Megaphone },
            ]
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl py-2 text-[11px] font-bold transition ${
                  active ? 'bg-indigo2-soft dark:bg-[#2A3358] text-indigo2-dark dark:text-[#9DB4FF]' : 'text-coal-soft dark:text-[#C9C0AE]'
                }`}
              >
                <Icon className="h-5 w-5" />
                {t.label}
                {t.id === 'announcements' && unreadCount > 0 && (
                  <span className="absolute right-3 top-1.5 h-2 w-2 rounded-full bg-ember" />
                )}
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
    <li className="border-b border-bone-line dark:border-[#35302A] last:border-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-[44px] w-full items-center gap-3 px-4 py-4 text-left transition hover:bg-bone dark:hover:bg-[#171512] focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo2-dark"
      >
        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border ${log ? 'border-indigo2-dark bg-indigo2-dark text-white' : 'border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A]'}`}>
          {log && <Check className="h-4 w-4" aria-hidden="true" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{item.title}</span>
          <span className="mt-1 block text-xs text-coal-soft dark:text-[#C9C0AE]">{log ? 'Completed · View proof' : 'Assigned to you · Photo required'}</span>
        </span>
        <ChevronRight className={`h-4 w-4 shrink-0 text-coal-faint dark:text-[#9A917F] transition ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
      </button>
      <div id={panelId} hidden={!open} className="space-y-5 border-t border-bone-line dark:border-[#35302A] bg-bone dark:bg-[#171512] p-4">
        <section aria-labelledby={`${panelId}-details`}>
          <h3 id={`${panelId}-details`} className="text-xs font-bold uppercase tracking-wider text-indigo2-dark dark:text-[#9DB4FF]">Section 1 · Task details</h3>
          <p className="mt-2 text-[11px] font-semibold text-coal-soft dark:text-[#C9C0AE]">{item.category} • {item.sectionName}</p>
          <h4 className="mt-1 text-sm font-bold">{item.title}</h4>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-coal-soft dark:text-[#C9C0AE]">{item.description || 'No additional description provided.'}</p>
          <div className="mt-3 rounded-xl border border-indigo2-soft dark:border-[#2A3358] bg-pastel-info dark:bg-[#232A44] p-3">
            <p className="text-xs font-bold text-indigo2-dark dark:text-[#9DB4FF]">Required standard</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-coal dark:text-[#F5F0E6]">{item.standard || 'Complete the task as instructed by your manager.'}</p>
            {item.standardPhotoUrl && (
              <figure className="mt-3">
                <img
                  src={item.standardPhotoUrl}
                  alt={`How ${item.title} should look when finished`}
                  className="max-h-72 w-full rounded-lg border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] object-contain"
                />
                <figcaption className="mt-1.5 text-xs text-coal-soft dark:text-[#C9C0AE]">Example of a finished {item.title.toLowerCase()}.</figcaption>
              </figure>
            )}
          </div>
        </section>
        <section aria-labelledby={`${panelId}-proof`}>
          <h3 id={`${panelId}-proof`} className="text-xs font-bold uppercase tracking-wider text-indigo2-dark dark:text-[#9DB4FF]">Section 2 · Proof of completion</h3>
          {log ? (
            <div className="mt-3 space-y-3">
              <p className="flex items-center gap-1.5 rounded-xl bg-pastel-info dark:bg-[#232A44] px-3 py-2.5 text-xs font-semibold leading-relaxed text-coal dark:text-[#F5F0E6]">
                <Check className="h-4 w-4 shrink-0 text-indigo2-dark dark:text-[#9DB4FF]" aria-hidden="true" />
                Completed by {log.completedBy} · {new Date(log.completedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
              </p>
              {log.photoUrl ? <img src={log.photoUrl} alt={`Completion proof for ${item.title}`} className="max-h-72 w-full rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] object-contain" /> : <p className="text-sm text-coal-soft dark:text-[#C9C0AE]">No photo recorded.</p>}
              <div>
                <p className="text-xs font-bold text-coal dark:text-[#F5F0E6]">Notes</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-coal-soft dark:text-[#C9C0AE]">{log.notes || 'No notes added.'}</p>
              </div>
            </div>
          ) : (
            <form className="mt-3 space-y-3" onSubmit={(event) => { event.preventDefault(); void complete(); }}>
              <label htmlFor={`${panelId}-photo`} className="block text-sm font-semibold">Photo <span className="text-xs font-normal text-coal-soft dark:text-[#C9C0AE]">(required)</span></label>
              <p id={`${panelId}-photo-help`} className="text-xs text-coal-soft dark:text-[#C9C0AE]">Take or choose a photo showing the finished task. Photos are compressed before attaching.</p>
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
                className="block min-h-[44px] w-full min-w-0 rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-2 text-xs text-coal dark:text-[#F5F0E6] file:mr-3 file:min-h-[44px] file:rounded-full file:border-0 file:bg-indigo2-dark file:px-4 file:py-2 file:font-semibold file:text-white disabled:opacity-50"
              />
              {uploading && <p role="status" className="flex items-center gap-2 text-xs text-coal-soft dark:text-[#C9C0AE]"><Loader2 className="h-4 w-4 animate-spin text-indigo2-dark dark:text-[#9DB4FF]" />Compressing and attaching photo…</p>}
              {uploadError && <div role="alert" className="rounded-xl bg-ember-soft dark:bg-[#3A2A1E] p-3 text-sm text-ember-deep dark:text-[#FFB37E]"><p>{uploadError}</p>{file && <button type="button" disabled={busy} onClick={() => void upload(file)} className="mt-2 min-h-[44px] font-bold underline">Retry photo upload</button>}</div>}
              {photoUrl && <figure><img src={photoUrl} alt={`Attached proof for ${item.title}`} className="max-h-72 w-full rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] object-contain" /><figcaption className="mt-2 text-xs font-semibold text-indigo2-dark dark:text-[#9DB4FF]">Photo attached</figcaption></figure>}
              <label htmlFor={`${panelId}-notes`} className="block text-sm font-semibold">Notes <span className="text-xs font-normal text-coal-soft dark:text-[#C9C0AE]">(optional)</span></label>
              <textarea id={`${panelId}-notes`} rows={3} value={notes} disabled={busy || submitted} onChange={(event) => setNotes(event.target.value)} placeholder="Anything your manager should know?" className="block w-full resize-y rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-3 text-sm text-coal dark:text-[#F5F0E6] placeholder:text-coal-faint dark:placeholder:text-[#9A917F] focus:border-indigo2-dark focus:outline-none focus:ring-2 focus:ring-indigo2/30 disabled:opacity-50" />
              {saveError && <p role="alert" className="rounded-xl bg-ember-soft dark:bg-[#3A2A1E] p-3 text-sm text-ember-deep dark:text-[#FFB37E]">{saveError}</p>}
              {submitted ? (
                <button type="button" disabled={busy} onClick={() => void refresh()} className="min-h-[48px] w-full rounded-full bg-indigo2-dark px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Loading details…' : 'Refresh completion details'}</button>
              ) : (
                <button type="submit" disabled={!photoUrl || busy} className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-indigo2-dark px-4 py-3 text-sm font-bold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">{saving && <Loader2 className="h-4 w-4 animate-spin" />}{saving ? 'Saving completion…' : 'Mark Complete'}</button>
              )}
            </form>
          )}
        </section>
      </div>
    </li>
  );
}
