import { CalendarDays, Clock, Banknote, UserPlus, ArrowRight } from 'lucide-react';
import { useEffect, useState } from 'react';

const features = [
  {
    icon: CalendarDays,
    title: 'Scheduling App',
    desc: "Save time with automated scheduling. Set your team's availability and see every shift mapped out.",
    tint: 'bg-brand-50 text-brand-600',
  },
  {
    icon: Clock,
    title: 'Time Clock',
    desc: 'Clock in and out with any device. Hours, breaks, and overtime flow into payroll-ready timesheets.',
    tint: 'bg-coral-50 text-coral-500',
  },
  {
    icon: Banknote,
    title: 'Payroll',
    desc: 'Go from timesheets to paychecks in a few clicks, with wages, taxes, and tips calculated for you.',
    tint: 'bg-amber2-100 text-amber2-500',
  },
  {
    icon: UserPlus,
    title: 'Hiring',
    desc: 'All-in-one hiring help that does the work for you: job posts, candidate screening, and interview booking.',
    tint: 'bg-ink-100 text-ink-600',
  },
];

const stats = [
  { value: '20 hrs', label: 'Saved monthly', desc: 'Managers save 20 hours per month on average with scheduling, time tracking, and payroll in one app.' },
  { value: '85%', label: 'Rated very easy to use', desc: '85% of customers rated Shiftly as extremely easy to use, helping teams stay organized with less manual admin.' },
  { value: '3.5M', label: 'Workers supported', desc: 'Over 3.5 million hourly employees made their work easier this year, logging over 1.2 billion hours.' },
];

export default function Features() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const obs = new IntersectionObserver(
      ([e]) => e.isIntersecting && setVisible(true),
      { threshold: 0.15 }
    );
    const el = document.getElementById('features');
    if (el) obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <section id="features" className="bg-white py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-bold uppercase tracking-widest text-brand-600">Features</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-ink-900 sm:text-4xl lg:text-5xl">
            Team management that runs itself.
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-ink-500">
            Everything to keep your hourly team on track — off your plate.
          </p>
        </div>

        <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((f, i) => (
            <div
              key={f.title}
              className={`group rounded-3xl border border-ink-100 bg-white p-6 shadow-sm transition-all duration-500 hover:-translate-y-1.5 hover:shadow-xl hover:shadow-ink-900/5 ${
                visible ? 'translate-y-0 opacity-100' : 'translate-y-8 opacity-0'
              }`}
              style={{ transitionDelay: `${i * 100}ms` }}
            >
              <div
                className={`inline-flex h-12 w-12 items-center justify-center rounded-2xl ${f.tint} transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3`}
              >
                <f.icon className="h-6 w-6" />
              </div>
              <h3 className="mt-5 font-display text-lg font-bold text-ink-900">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-500">{f.desc}</p>
              <a
                href="#signup"
                className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-600 transition group-hover:gap-2"
              >
                Learn more <ArrowRight className="h-4 w-4" />
              </a>
            </div>
          ))}
        </div>

        <div className="mt-20 rounded-[2rem] bg-ink-950 px-6 py-12 lg:px-14 lg:py-16">
          <h3 className="text-center font-display text-2xl font-bold text-white sm:text-3xl">
            Real results in every shift.
          </h3>
          <div className="mt-10 grid gap-10 sm:grid-cols-3">
            {stats.map((s) => (
              <div key={s.label} className="text-center sm:text-left">
                <p className="font-display text-4xl font-bold text-brand-400 sm:text-5xl">
                  {s.value}
                </p>
                <p className="mt-1 font-semibold text-white">{s.label}</p>
                <p className="mt-2 text-sm leading-relaxed text-ink-300">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
