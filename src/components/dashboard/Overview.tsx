import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  CircleDashed,
  Clock3,
  Sparkles,
  Users,
} from 'lucide-react';
import { useDashboard, avatarColorClass } from '@/lib/dashboard';
import {
  buildMetrics,
  buildRoster,
  buildSideWork,
  storeDayIndex,
  storeTodayKey,
  type OverviewShift,
} from '@/lib/overview';

/**
 * Manager Overview.
 *
 * A read-only landing page: what is true today in this store, and how far
 * the day's side work has progressed. Every number comes from published
 * shifts only — a draft week is a plan, and the Overview reports facts.
 *
 * The page is deliberately read-only in this release. The AI report is
 * reserved as a slot rather than a half-built feature.
 */

function formatHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  return `${rounded}h`;
}

/** Formats a "09:00"-style clock value as 12-hour time. */
function formatClock(value: string): string {
  const [h, m] = value.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return value;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr}:${String(m).padStart(2, '0')} ${ampm}`;
}

export default function Overview() {
  const { data, loading, error } = useDashboard();
  const [photo, setPhoto] = useState<{ url: string; label: string } | null>(null);

  const today = storeTodayKey();
  const dayIndex = storeDayIndex(today);

  const weekShifts = useMemo(() => {
    const sunday = new Date(`${today}T12:00:00`);
    sunday.setDate(sunday.getDate() - sunday.getDay());
    const key = `${sunday.getFullYear()}-${String(sunday.getMonth() + 1).padStart(2, '0')}-${String(sunday.getDate()).padStart(2, '0')}`;
    return data.shifts.filter((shift) => shift.week === key);
  }, [data.shifts, today]);

  const overviewShifts: OverviewShift[] = useMemo(
    () =>
      weekShifts.map((shift) => ({
        employeeId: shift.employeeId,
        day: shift.day,
        start: shift.start,
        end: shift.end,
        status: shift.status,
        off: shift.off,
      })),
    [weekShifts],
  );

  const metrics = useMemo(
    () => buildMetrics(data.employees, overviewShifts, today, dayIndex),
    [data.employees, overviewShifts, today, dayIndex],
  );

  const roster = useMemo(
    () => buildRoster(data.employees, overviewShifts, today, dayIndex),
    [data.employees, overviewShifts, today, dayIndex],
  );

  const sideWork = useMemo(() => {
    const sections = data.checklists.flatMap((list) =>
      list.sections.map((section) => ({
        id: section.id,
        name: section.name,
        category: list.title,
      })),
    );
    const tasks = data.checklists.flatMap((list) =>
      list.items.map((item) => ({
        id: item.id,
        label: item.label,
        sectionId: item.sectionId,
        standard: item.standard,
        standardPhotoUrl: item.standardPhotoUrl,
        completedOn: item.completedOn,
      })),
    );
    return buildSideWork(sections, tasks, data.checklistAssignments, data.employees, today);
  }, [data.checklists, data.checklistAssignments, data.employees, today]);

  const sideWorkDone = sideWork.reduce((total, entry) => total + entry.completedCount, 0);
  const sideWorkTotal = sideWork.reduce((total, entry) => total + entry.tasks.length, 0);

  if (loading) {
    return <div className="text-sm text-coal-soft dark:text-[#C9C0AE]">Loading the store overview…</div>;
  }

  if (error) {
    return (
      <div role="alert" className="rounded-card bg-ember-soft dark:bg-[#3A2A1E] p-4 text-sm text-ember-deep dark:text-[#FFB37E]">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-coal dark:text-[#F5F0E6]">Overview</h1>
        <p className="mt-1 text-sm text-coal-soft dark:text-[#C9C0AE]">
          {new Date(`${today}T12:00:00`).toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
          })}{' '}
          · published shifts only
        </p>
      </header>

      {metrics.unpublishedDays > 0 && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-card border border-ember/40 bg-pastel-invite dark:bg-[#3A2A1E] p-4 text-sm text-coal dark:text-[#F5F0E6]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-ember-deep dark:text-[#FFB37E]" aria-hidden="true" />
          <p>
            <span className="font-semibold">
              {metrics.unpublishedDays} {metrics.unpublishedDays === 1 ? 'day is' : 'days are'} still
              unpublished.
            </span>{' '}
            The numbers below count published shifts only, so they will grow once you publish the week.
          </p>
        </div>
      )}

      <section aria-label="Today's numbers">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricCard
            icon={<Users className="h-4 w-4" aria-hidden="true" />}
            label="On shift"
            value={String(metrics.onShift)}
            tone="brand"
          />
          <MetricCard
            icon={<Clock3 className="h-4 w-4" aria-hidden="true" />}
            label="Hours today"
            value={formatHours(metrics.hoursToday)}
            tone="brand"
          />
          <MetricCard
            icon={<CircleDashed className="h-4 w-4" aria-hidden="true" />}
            label="Day off"
            value={String(metrics.offToday)}
            tone="muted"
          />
          <MetricCard
            icon={<CalendarDays className="h-4 w-4" aria-hidden="true" />}
            label="Not scheduled"
            value={String(metrics.unscheduled)}
            tone="muted"
          />
        </div>
      </section>

      <section aria-labelledby="overview-roster">
        <h2 id="overview-roster" className="text-sm font-bold uppercase tracking-wide text-coal-soft dark:text-[#C9C0AE]">
          Today's roster
        </h2>
        {roster.length === 0 ? (
          <p className="mt-3 rounded-card border border-dashed border-bone-line dark:border-[#35302A] p-6 text-center text-sm text-coal-soft dark:text-[#C9C0AE]">
            No team members yet. Add staff on the Team tab to see them here.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-bone-line dark:divide-[#35302A] overflow-hidden rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A]">
            {roster.map((entry) => (
              <li key={entry.employeeId} className="flex items-center gap-3 px-4 py-3">
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${avatarColorClass(entry.color)} text-sm font-bold`}
                  aria-hidden="true"
                >
                  {entry.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-coal dark:text-[#F5F0E6]">{entry.name}</span>
                  <span className="block truncate text-xs text-coal-soft dark:text-[#C9C0AE]">{entry.role}</span>
                </span>
                <span className="shrink-0 text-right">
                  {entry.unscheduled ? (
                    <span className="rounded-full bg-bone dark:bg-[#171512] px-2.5 py-1 text-xs font-semibold text-coal-soft dark:text-[#C9C0AE]">
                      Not scheduled
                    </span>
                  ) : entry.off ? (
                    <span className="rounded-full bg-bone dark:bg-[#171512] px-2.5 py-1 text-xs font-semibold text-coal-soft dark:text-[#C9C0AE]">
                      Day off
                    </span>
                  ) : (
                    <>
                      <span className="block text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                        {formatHours(entry.hours)}
                      </span>
                      <span className="block text-xs text-coal-soft dark:text-[#C9C0AE]">
                        {entry.times
                          .map(([start, end]) => `${formatClock(start)} – ${formatClock(end)}`)
                          .join(' · ')}
                      </span>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="overview-sidework">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="overview-sidework" className="text-sm font-bold uppercase tracking-wide text-coal-soft dark:text-[#C9C0AE]">
            Side work today
          </h2>
          {sideWorkTotal > 0 && (
            <span className="text-xs font-semibold text-coal-soft dark:text-[#C9C0AE]">
              {sideWorkDone} of {sideWorkTotal} done
            </span>
          )}
        </div>

        {sideWork.length === 0 ? (
          <p className="mt-3 rounded-card border border-dashed border-bone-line dark:border-[#35302A] p-6 text-center text-sm text-coal-soft dark:text-[#C9C0AE]">
            No side work assigned for today. Assign sections on the Checklists tab.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            {sideWork.map((entry) => (
              <article
                key={`${entry.sectionId}-${entry.employeeId}`}
                className="overflow-hidden rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A]"
              >
                <header className="flex items-center justify-between gap-3 border-b border-bone-line dark:border-[#35302A] px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-coal dark:text-[#F5F0E6]">{entry.sectionName}</p>
                    <p className="truncate text-xs text-coal-soft dark:text-[#C9C0AE]">
                      {entry.category} · {entry.employeeName}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-bone dark:bg-[#171512] px-2.5 py-1 text-xs font-semibold text-coal-soft dark:text-[#C9C0AE]">
                    {entry.completedCount}/{entry.tasks.length}
                  </span>
                </header>
                <ul className="divide-y divide-bone-line dark:divide-[#35302A]">
                  {entry.tasks.map((task) => (
                    <li key={task.taskId} className="flex items-start gap-3 px-4 py-3">
                      {task.completed ? (
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0 text-indigo2-dark dark:text-[#9DB4FF]"
                          aria-hidden="true"
                        />
                      ) : (
                        <CircleDashed
                          className="mt-0.5 h-4 w-4 shrink-0 text-coal-faint dark:text-[#9A917F]"
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p
                          className={`break-words text-sm ${task.completed ? 'text-coal-soft dark:text-[#C9C0AE] line-through' : 'text-coal dark:text-[#F5F0E6]'}`}
                        >
                          {task.label}
                        </p>
                        {task.standard && (
                          <p className="mt-0.5 break-words text-xs text-coal-soft dark:text-[#C9C0AE]">{task.standard}</p>
                        )}
                      </div>
                      {task.standardPhotoUrl && (
                        <button
                          type="button"
                          onClick={() => setPhoto({ url: task.standardPhotoUrl, label: task.label })}
                          aria-label={`View reference photo for ${task.label}`}
                          className="shrink-0 overflow-hidden rounded-lg border border-bone-line dark:border-[#35302A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo2-dark"
                        >
                          <img
                            src={task.standardPhotoUrl}
                            alt={`Reference for ${task.label}`}
                            className="h-12 w-16 object-cover"
                            loading="lazy"
                          />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        )}
      </section>

      <section aria-label="AI report">
        <div className="rounded-card border border-dashed border-indigo2-soft dark:border-[#2A3358] bg-pastel-info dark:bg-[#232A44] p-5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-coal-soft dark:text-[#C9C0AE]" aria-hidden="true" />
            <h2 className="text-sm font-bold text-coal dark:text-[#F5F0E6]">AI report</h2>
          </div>
          <p className="mt-1.5 text-sm text-coal-soft dark:text-[#C9C0AE]">
            A plain-language summary of the week — staffing gaps, side work that slipped, and what
            to fix first — is on the way.
          </p>
        </div>
      </section>

      {photo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Reference photo for ${photo.label}`}
          onClick={() => setPhoto(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-coal/80 p-4"
        >
          <div className="max-h-full w-full max-w-2xl">
            <img
              src={photo.url}
              alt={`Reference for ${photo.label}`}
              className="max-h-[75dvh] w-full rounded-card bg-white dark:bg-[#211E1A] object-contain"
            />
            <p className="mt-3 text-center text-sm text-white/80">{photo.label}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function MetricCard({
  icon,
  label,
  value,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone: 'brand' | 'muted';
}) {
  return (
    <div className="rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-4">
      <div
        className={`flex items-center gap-1.5 text-xs font-semibold ${tone === 'brand' ? 'text-indigo2-dark dark:text-[#9DB4FF]' : 'text-coal-soft dark:text-[#C9C0AE]'}`}
      >
        {icon}
        {label}
      </div>
      <p className="mt-1.5 font-display text-2xl font-bold text-coal dark:text-[#F5F0E6]">{value}</p>
    </div>
  );
}
