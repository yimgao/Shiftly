import { useEffect, useState } from 'react';
import { Star, Check, Sparkles } from 'lucide-react';

const calendarDays = [
  { day: 'Mon', shifts: [{ name: 'Ava M.', role: 'Barista', color: 'bg-brand-500' }, { name: 'Leo K.', role: 'Cashier', color: 'bg-coral-400' }] },
  { day: 'Tue', shifts: [{ name: 'Nia P.', role: 'Barista', color: 'bg-brand-500' }, { name: 'Sam T.', role: 'Baker', color: 'bg-amber2-400' }] },
  { day: 'Wed', shifts: [{ name: 'Leo K.', role: 'Cashier', color: 'bg-coral-400' }] },
  { day: 'Thu', shifts: [{ name: 'Ava M.', role: 'Barista', color: 'bg-brand-500' }, { name: 'Sam T.', role: 'Baker', color: 'bg-amber2-400' }] },
  { day: 'Fri', shifts: [{ name: 'Nia P.', role: 'Barista', color: 'bg-brand-500' }, { name: 'Leo K.', role: 'Cashier', color: 'bg-coral-400' }] },
];

const phoneNotifications = [
  { icon: 'clock', text: 'Ava clocked in at 7:02 AM', sub: '2 min early', accent: 'text-brand-600' },
  { icon: 'swap', text: 'Leo requested a shift swap', sub: 'Friday 4–9 PM', accent: 'text-coral-500' },
  { icon: 'star', text: 'Schedule published', sub: '6 teammates notified', accent: 'text-amber2-500' },
];

export default function Hero() {
  const [mount, setMount] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setMount(true), 60);
    return () => clearTimeout(t);
  }, []);

  return (
    <section id="top" className="relative overflow-hidden bg-ink-950 text-white">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 left-1/2 h-[36rem] w-[60rem] -translate-x-1/2 rounded-full bg-brand-600/30 blur-3xl" />
        <div className="absolute -bottom-52 right-0 h-96 w-96 rounded-full bg-coral-500/20 blur-3xl" />
        <div
          className="absolute inset-0 opacity-[0.15]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(255,255,255,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.07) 1px, transparent 1px)',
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
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-1.5 text-xs font-semibold tracking-wide backdrop-blur">
              <Sparkles className="h-3.5 w-3.5 text-amber2-400" />
              NEW: AI SCHEDULING ASSISTANT
            </div>
            <h1 className="mt-6 font-display text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl lg:text-6xl">
              Schedule. Manage. <span className="text-brand-400">Pay.</span>
            </h1>
            <p className="mt-3 font-display text-3xl font-bold leading-[1.15] tracking-tight text-white/90 sm:text-4xl">
              All from one easy app.
            </p>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-200">
              Put payroll, scheduling, time tracking, and HR all in one place with Shiftly — built
              for hourly teams.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <a
                href="#signup"
                className="rounded-full bg-brand-500 px-7 py-3.5 text-base font-semibold text-white shadow-lg shadow-brand-500/30 transition hover:bg-brand-400 hover:shadow-brand-400/40 active:scale-95"
              >
                Get started for free
              </a>
              <a
                href="#features"
                className="rounded-full border border-white/20 bg-white/5 px-7 py-3.5 text-base font-semibold text-white backdrop-blur transition hover:bg-white/10 active:scale-95"
              >
                See how it works
              </a>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-ink-300">
              <span className="flex items-center gap-1.5">
                <span className="flex items-center gap-0.5 text-amber2-400">
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} className="h-4 w-4 fill-current" />
                  ))}
                </span>
                <strong className="text-white">4.8</strong> · 94k App Store reviews
              </span>
              <span className="flex items-center gap-1.5">
                <Check className="h-4 w-4 text-brand-400" />
                No credit card required
              </span>
            </div>
          </div>

          <div
            className={`relative mx-auto w-full max-w-lg transition-all delay-150 duration-700 lg:ml-auto ${
              mount ? 'translate-y-0 opacity-100' : 'translate-y-8 opacity-0'
            }`}
          >
            <div className="rounded-3xl border border-white/10 bg-white/[0.06] p-5 shadow-2xl backdrop-blur-xl">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold">This week's schedule</p>
                  <p className="text-xs text-ink-300">Rosedale Café · Nov 4 – Nov 9</p>
                </div>
                <span className="rounded-full bg-brand-500/20 px-3 py-1 text-xs font-semibold text-brand-300">
                  22 shifts
                </span>
              </div>
              <div className="space-y-2.5">
                {calendarDays.map((d, i) => (
                  <div
                    key={d.day}
                    className={`rounded-2xl bg-white/[0.06] p-3 transition-all duration-500 ${
                      mount ? 'translate-x-0 opacity-100' : 'translate-x-6 opacity-0'
                    }`}
                    style={{ transitionDelay: `${300 + i * 90}ms` }}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-ink-300">
                        {d.day}
                      </span>
                      <span className="text-[11px] text-ink-400">
                        {d.shifts.reduce((a, s) => a + 1, 0)} on shift
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {d.shifts.map((s) => (
                        <span
                          key={s.name}
                          className="inline-flex items-center gap-1.5 rounded-full bg-ink-900/70 py-1 pl-1.5 pr-3 text-xs font-medium"
                        >
                          <span className={`h-5 w-5 rounded-full ${s.color} flex items-center justify-center text-[10px] font-bold text-white`}>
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
              className={`absolute -bottom-8 -left-4 w-64 rounded-2xl border border-white/10 bg-ink-900/90 p-3.5 shadow-xl backdrop-blur transition-all delay-500 duration-500 sm:-left-10 ${
                mount ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'
              }`}
            >
              <div className="space-y-2.5">
                {phoneNotifications.map((n) => (
                  <div key={n.text} className="flex items-start gap-2.5">
                    <span className={`mt-0.5 ${n.accent}`}>
                      {n.icon === 'clock' ? '⏱' : n.icon === 'swap' ? '🔄' : '⭐'}
                    </span>
                    <span className="text-xs">
                      <span className="font-semibold text-white">{n.text}</span>
                      <span className="block text-ink-400">{n.sub}</span>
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
