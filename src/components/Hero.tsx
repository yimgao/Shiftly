import { useEffect, useState } from 'react';
import { Check, Sparkles, Camera, UserPlus, CalendarCheck } from 'lucide-react';

const calendarDays = [
  { day: 'Mon', shifts: [{ name: 'Ava M.', role: 'Barista', color: 'bg-indigo2-dark text-white' }, { name: 'Leo K.', role: 'Cashier', color: 'bg-ember-soft text-ember-deep' }] },
  { day: 'Tue', shifts: [{ name: 'Nia P.', role: 'Barista', color: 'bg-indigo2-dark text-white' }, { name: 'Sam T.', role: 'Baker', color: 'bg-pastel-info text-indigo2-dark' }] },
  { day: 'Wed', shifts: [{ name: 'Leo K.', role: 'Cashier', color: 'bg-ember-soft text-ember-deep' }] },
  { day: 'Thu', shifts: [{ name: 'Ava M.', role: 'Barista', color: 'bg-indigo2-dark text-white' }, { name: 'Sam T.', role: 'Baker', color: 'bg-pastel-info text-indigo2-dark' }] },
  { day: 'Fri', shifts: [{ name: 'Nia P.', role: 'Barista', color: 'bg-indigo2-dark text-white' }, { name: 'Leo K.', role: 'Cashier', color: 'bg-ember-soft text-ember-deep' }] },
];

const phoneNotifications = [
  { icon: Camera, text: 'Opening checklist submitted', sub: 'Photo proof attached', accent: 'text-indigo2-dark' },
  { icon: UserPlus, text: 'Manager invite sent', sub: '6-character code, expires in 7 days', accent: 'text-ember-deep' },
  { icon: CalendarCheck, text: 'Schedule published', sub: 'Visible in the staff portal', accent: 'text-indigo2-dark' },
];

export default function Hero() {
  const [mount, setMount] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setMount(true), 60);
    return () => clearTimeout(t);
  }, []);

  return (
    <section id="top" className="relative overflow-hidden bg-bone text-coal">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 left-1/2 h-[36rem] w-[60rem] -translate-x-1/2 rounded-full bg-pastel-info blur-3xl" />
        <div className="absolute -bottom-52 right-0 h-96 w-96 rounded-full bg-ember-soft blur-3xl" />
        <div
          className="absolute inset-0 opacity-[0.15]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(28,26,23,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(28,26,23,0.05) 1px, transparent 1px)',
            backgroundSize: '56px 56px',
          }}
        />
      </div>

      <div className="relative mx-auto max-w-7xl px-4 pb-20 pt-32 sm:px-6 lg:px-8 lg:pb-28 lg:pt-40">
        <div className="grid items-center gap-14 lg:grid-cols-2">
          <div
            className={`transition-all duration-700 ${
              mount ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0'
            }`}
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-bone-line bg-white px-4 py-1.5 text-xs font-semibold tracking-wide text-coal-soft shadow-soft">
              <Sparkles className="h-3.5 w-3.5 text-ember" />
              BUILT FOR RESTAURANTS & HOURLY TEAMS
            </div>
            <h1 className="mt-6 font-display text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl lg:text-6xl">
              Schedule. Checklists. <span className="text-indigo2-dark underline decoration-ember decoration-4 underline-offset-8">Proof.</span>
            </h1>
            <p className="mt-3 font-display text-3xl font-bold leading-[1.15] tracking-tight text-coal sm:text-4xl">
              Know the work actually got done.
            </p>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-coal-soft">
              Shiftly combines multi-store scheduling with photo-verified checklists, so owners
              and managers can see who is working and confirm opening, closing, and sidework
              tasks were completed.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <a
                href="/signup"
                className="rounded-full bg-indigo2-dark px-7 py-3.5 text-base font-semibold text-white shadow-soft transition hover:bg-indigo2 active:scale-95"
              >
                Get started for free
              </a>
              <a
                href="#features"
                className="rounded-full border border-bone-line bg-white px-7 py-3.5 text-base font-semibold text-coal shadow-soft transition hover:bg-pastel-info active:scale-95"
              >
                See how it works
              </a>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-coal-soft">
              <span className="flex items-center gap-1.5">
                <Check className="h-4 w-4 text-indigo2-dark" />
                14-day free trial
              </span>
              <span className="flex items-center gap-1.5">
                <Check className="h-4 w-4 text-indigo2-dark" />
                No credit card required
              </span>
            </div>
          </div>

          <div
            className={`relative mx-auto w-full max-w-lg transition-all delay-150 duration-700 lg:ml-auto ${
              mount ? 'translate-y-0 opacity-100' : 'translate-y-8 opacity-0'
            }`}
          >
            <div className="rounded-plate border border-bone-line bg-white p-5 shadow-soft">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold">This week's schedule</p>
                  <p className="text-xs text-coal-soft">Sample schedule · Nov 4 – Nov 9</p>
                </div>
                <span className="rounded-full bg-indigo2-soft px-3 py-1 text-xs font-semibold text-indigo2-dark">
                  22 shifts
                </span>
              </div>
              <div className="space-y-2.5">
                {calendarDays.map((d, i) => (
                  <div
                    key={d.day}
                    className={`rounded-card bg-bone p-3 transition-all duration-500 ${
                      mount ? 'translate-x-0 opacity-100' : 'translate-x-6 opacity-0'
                    }`}
                    style={{ transitionDelay: `${300 + i * 90}ms` }}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-coal-soft">
                        {d.day}
                      </span>
                      <span className="text-[11px] text-coal-soft">
                        {d.shifts.length} on shift
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {d.shifts.map((s) => (
                        <span
                          key={s.name}
                          className="inline-flex items-center gap-1.5 rounded-full border border-bone-line bg-white py-1 pl-1.5 pr-3 text-xs font-medium text-coal"
                        >
                          <span className={`h-5 w-5 rounded-full ${s.color} flex items-center justify-center text-[10px] font-bold`}>
                            {s.name[0]}
                          </span>
                          {s.name} · {s.role}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div
              className={`static mt-4 w-full rounded-card border border-bone-line bg-white p-3.5 shadow-soft transition-all delay-500 duration-500 sm:absolute sm:-bottom-8 sm:-left-10 sm:mt-0 sm:w-64 ${
                mount ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'
              }`}
            >
              <div className="space-y-2.5">
                {phoneNotifications.map((n) => (
                  <div key={n.text} className="flex items-start gap-2.5">
                    <n.icon className={`mt-0.5 h-4 w-4 flex-shrink-0 ${n.accent}`} />
                    <span className="text-xs">
                      <span className="font-semibold text-coal">{n.text}</span>
                      <span className="block text-coal-soft">{n.sub}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
