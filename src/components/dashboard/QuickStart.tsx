import { useNavigate } from 'react-router-dom';
import {
  Users,
  CalendarDays,
  Clock,
  Send,
  CheckCircle2,
  Circle,
  ChevronDown,
  ArrowRight,
} from 'lucide-react';
import { useState } from 'react';
import { useDashboard } from '@/lib/dashboard';

const taskIcons = [Users, CalendarDays, Clock, Send];

export default function QuickStart() {
  const { data, update } = useDashboard();
  const [open, setOpen] = useState(true);
  const navigate = useNavigate();

  const total = data.onboarding.length;
  const done = data.onboarding.filter((t) => t.done).length;
  const minutesLeft = data.onboarding
    .filter((t) => !t.done)
    .reduce((a, t) => a + t.minutes, 0);
  const pct = Math.round((done / total) * 100);
  const allDone = done === total;

  const toggle = (id: string) =>
    update((d) => ({
      ...d,
      onboarding: d.onboarding.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
    }));

  return (
    <div className="mx-auto max-w-4xl">
      <div className="rounded-3xl bg-grape-900 p-8 text-white">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold">Welcome to Shiftly, Jordan</h1>
            <p className="mt-1 text-sm text-grape-100">
              {allDone
                ? 'All set — your workspace is fully configured.'
                : `You're ${pct}% of the way there. ${minutesLeft} min to finish setup.`}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right text-xs font-semibold text-grape-100">
              {done} of {total} tasks
            </div>
            <div className="h-2.5 w-32 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-brand-400 transition-all duration-500"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="mt-6 rounded-2xl border border-ink-100 bg-white shadow-card">
        <button
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center justify-between px-6 py-5 text-left"
          aria-expanded={open}
        >
          <div className="flex items-center gap-4">
            <h2 className="font-display text-lg font-bold text-ink-900">Getting started</h2>
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                allDone ? 'bg-brand-50 text-brand-600' : 'bg-grape-50 text-grape-700'
              }`}
            >
              {done} tasks · {allDone ? 'complete' : `${minutesLeft} min left`}
            </span>
          </div>
          <ChevronDown
            className={`h-5 w-5 text-ink-400 transition-transform duration-300 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </button>

        <div
          className={`grid transition-all duration-300 ${
            open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
          }`}
        >
          <div className="overflow-hidden">
            <ul className="divide-y divide-ink-50 border-t border-ink-50">
              {data.onboarding.map((task, i) => {
                const Icon = taskIcons[i % taskIcons.length];
                return (
                  <li key={task.id} className="flex items-center gap-4 px-6 py-4 transition-colors hover:bg-[#F7F8FA]">
                    <button onClick={() => toggle(task.id)} aria-label={task.label}>
                      {task.done ? (
                        <CheckCircle2 className="h-6 w-6 text-brand-500" />
                      ) : (
                        <Circle className="h-6 w-6 text-ink-300 transition hover:text-grape-500" />
                      )}
                    </button>
                    <span
                      className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                        task.done ? 'bg-brand-50 text-brand-600' : 'bg-grape-50 text-grape-600'
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="flex-1">
                      <p
                        className={`text-sm font-semibold ${
                          task.done ? 'text-ink-400 line-through' : 'text-ink-900'
                        }`}
                      >
                        {task.label}
                      </p>
                      <p className="text-xs text-ink-400">About {task.minutes} min</p>
                    </div>
                    {!task.done && (
                      <button
                        onClick={() => {
                          toggle(task.id);
                          if (i === 0) navigate('/app/team');
                          if (i === 1) navigate('/app/schedule');
                          if (i === 2) navigate('/app/checklists');
                          if (i === 3) navigate('/app/team');
                        }}
                        className="flex items-center gap-1 rounded-full bg-grape-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-grape-800"
                      >
                        Start <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>

      {allDone && (
        <div className="mt-6 rounded-2xl border border-brand-200 bg-brand-50 p-6 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-brand-500" />
          <p className="mt-2 font-display font-bold text-ink-900">Setup complete!</p>
          <p className="mt-1 text-sm text-ink-500">
            You're ready to run your team. Head to your schedule to get started.
          </p>
        </div>
      )}
    </div>
  );
}
