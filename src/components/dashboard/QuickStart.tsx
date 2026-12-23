import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  Camera,
  CheckCircle2,
  ChevronDown,
  Link2,
  ListChecks,
  PartyPopper,
  Rocket,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Users,
} from 'lucide-react';
import { useQuickStartSteps, type QuickStartStepId } from '@/lib/quickStart';

const stepIcons = {
  team: Users,
  schedule: CalendarDays,
  checklists: ListChecks,
  share: Link2,
} satisfies Record<QuickStartStepId, typeof Users>;

const tips = [
  {
    icon: ShieldCheck,
    title: 'Private Schedules',
    body: 'Staff only ever see their own published shifts.',
  },
  {
    icon: Camera,
    title: 'Photo Proof',
    body: 'Every checklist item requires a real photo + optional notes.',
  },
  {
    icon: Shuffle,
    title: 'Fair Auto-Split',
    body: 'Sections shuffle evenly; heavy sections split automatically when 4+ staff are on shift.',
  },
];

export default function QuickStart() {
  const {
    steps,
    total,
    completed,
    remaining,
    minutesLeft,
    percent,
    allDone,
    markShared,
  } = useQuickStartSteps();
  const navigate = useNavigate();

  // Manual overrides let the manager open any card. Without an override, the
  // first unfinished step is open and completed steps stay collapsed.
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const firstIncomplete = steps.find((step) => !step.done)?.id;

  const isOpen = (id: string, done: boolean) =>
    overrides[id] ?? (!done && id === firstIncomplete);

  const toggle = (id: string, done: boolean) => {
    setOverrides((prev) => ({ ...prev, [id]: !isOpen(id, done) }));
  };

  return (
    <div className="mx-auto max-w-4xl">
      <section className="relative overflow-hidden rounded-plate border border-bone-line dark:border-[#35302A] bg-pastel-info dark:bg-[#232A44] p-6 text-coal dark:text-[#F5F0E6] shadow-soft sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-indigo2-soft/70 dark:bg-[#2A3358]/70 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-ember-soft/80 dark:bg-[#3A2A1E]/80 blur-3xl" />

        <div className="relative flex flex-wrap items-start justify-between gap-6">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <span
                className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-card ${
                  allDone ? 'bg-white dark:bg-[#211E1A] text-indigo2-dark dark:text-[#9DB4FF]' : 'bg-white dark:bg-[#211E1A] text-indigo2-dark dark:text-[#9DB4FF]'
                }`}
              >
                {allDone ? (
                  <PartyPopper className="h-5 w-5" />
                ) : (
                  <Rocket className="h-5 w-5" />
                )}
              </span>
              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                {allDone ? 'All set! Your store is ready.' : 'Welcome to Shiftly'}
              </h1>
            </div>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-coal-soft dark:text-[#C9C0AE]">
              {allDone
                ? 'Your team, schedule and checklists are live. Revisit any step below whenever you need a refresher.'
                : `${completed} of ${total} steps completed. About ${minutesLeft} min left to finish setup.`}
            </p>
          </div>

          <div className="w-full max-w-xs">
            <div className="flex items-center justify-between text-xs font-semibold text-coal-soft dark:text-[#C9C0AE]">
              <span>{percent}% complete</span>
              <span>
                {completed} of {total}
              </span>
            </div>
            <div
              className="mt-2 h-2.5 overflow-hidden rounded-full bg-white dark:bg-[#211E1A]"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={completed}
              aria-label="Setup progress"
            >
              <div
                className="h-full rounded-full bg-indigo2-dark transition-all duration-500"
                style={{ width: `${percent}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-coal-soft dark:text-[#C9C0AE]">
              {allDone
                ? 'Every onboarding step is complete.'
                : `Estimated ${minutesLeft} min remaining`}
            </p>
          </div>
        </div>
      </section>

      <section className="mt-6">
        <div className="mb-3 flex items-center justify-between px-1">
          <h2 className="font-display text-lg font-bold text-coal dark:text-[#F5F0E6]">Getting started</h2>
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${
              allDone ? 'bg-pastel-info dark:bg-[#232A44] text-indigo2-dark dark:text-[#9DB4FF]' : 'bg-ember-soft dark:bg-[#3A2A1E] text-ember-deep dark:text-[#FFB37E]'
            }`}
          >
            {allDone
              ? 'All steps complete'
              : `${remaining} step${remaining === 1 ? '' : 's'} left`}
          </span>
        </div>

        <div className="space-y-3">
          {steps.map((step, index) => {
            const Icon = stepIcons[step.id];
            const open = isOpen(step.id, step.done);
            const panelId = `quick-start-panel-${step.id}`;

            return (
              <div
                key={step.id}
                className={`overflow-hidden rounded-card border bg-white dark:bg-[#211E1A] shadow-soft transition-colors ${
                  step.done ? 'border-indigo2-soft dark:border-[#2A3358]' : 'border-bone-line dark:border-[#35302A]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggle(step.id, step.done)}
                  aria-expanded={open}
                  aria-controls={panelId}
                  className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-bone dark:hover:bg-[#171512] sm:px-6"
                >
                  <span
                    className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl ${
                      step.done
                        ? 'bg-pastel-info dark:bg-[#232A44] text-indigo2-dark dark:text-[#9DB4FF]'
                        : 'bg-ember-soft dark:bg-[#3A2A1E] text-ember-deep dark:text-[#FFB37E]'
                    }`}
                  >
                    {step.done ? (
                      <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    )}
                  </span>

                  <span className="min-w-0 flex-1">
                    <span
                      className={`block text-sm font-bold ${
                        step.done ? 'text-coal-soft dark:text-[#C9C0AE]' : 'text-coal dark:text-[#F5F0E6]'
                      }`}
                    >
                      {step.title}
                    </span>
                    <span className="mt-0.5 block text-xs text-coal-soft dark:text-[#C9C0AE]">
                      {step.done
                        ? 'Completed — open to review'
                        : `Step ${index + 1} · about ${step.minutes} min`}
                    </span>
                  </span>

                  {step.done && (
                    <span className="hidden rounded-full bg-pastel-info dark:bg-[#232A44] px-3 py-1 text-[11px] font-bold text-indigo2-dark dark:text-[#9DB4FF] sm:inline">
                      Done
                    </span>
                  )}

                  <ChevronDown
                    className={`h-5 w-5 flex-shrink-0 text-coal-soft dark:text-[#C9C0AE] transition-transform duration-300 ${
                      open ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                <div
                  id={panelId}
                  aria-hidden={!open}
                  className={`grid transition-all duration-300 ${
                    open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                  }`}
                >
                  <div className="overflow-hidden">
                    <div className="border-t border-bone-line dark:border-[#35302A] px-5 py-4 sm:px-6 sm:pl-20">
                      <p className="text-sm leading-relaxed text-coal-soft dark:text-[#C9C0AE]">{step.guide}</p>

                      <div className="mt-4 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          tabIndex={open ? 0 : -1}
                          onClick={() => navigate(step.to)}
                          className="flex min-h-[44px] items-center gap-2 rounded-full bg-indigo2-dark px-4 py-2.5 text-xs font-bold text-white transition hover:bg-indigo2-dark/90 active:scale-95"
                        >
                          {step.cta}
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>

                        {step.id === 'share' && !step.done && (
                          <button
                            type="button"
                            tabIndex={open ? 0 : -1}
                            onClick={markShared}
                            className="text-xs font-semibold text-coal-soft dark:text-[#C9C0AE] underline decoration-bone-line dark:decoration-[#35302A] underline-offset-4 transition hover:text-indigo2-dark dark:hover:text-[#9DB4FF]"
                          >
                            Mark done
                          </button>
                        )}

                        {step.id === 'share' && step.done && (
                          <span className="text-xs font-medium text-indigo2-dark dark:text-[#9DB4FF]">
                            Portal link shared
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="mt-6 rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-5 shadow-soft sm:p-6">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-indigo2-dark dark:text-[#9DB4FF]" aria-hidden="true" />
          <h2 className="font-display text-base font-bold text-coal dark:text-[#F5F0E6]">How Shiftly works</h2>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {tips.map((tip) => (
            <div key={tip.title} className="rounded-xl bg-bone dark:bg-[#171512] p-4">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white dark:bg-[#211E1A] text-indigo2-dark dark:text-[#9DB4FF] shadow-sm">
                <tip.icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="mt-3 text-sm font-bold text-coal dark:text-[#F5F0E6]">{tip.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-coal-soft dark:text-[#C9C0AE]">{tip.body}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
