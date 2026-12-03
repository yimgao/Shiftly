import { Star, Quote } from 'lucide-react';
import { useEffect, useState } from 'react';

const testimonials = [
  {
    quote: "We always need covers. So that's my favorite part about Shiftly: if I need a sub or anything, it's super, super easy.",
    name: 'Jasmine Bunn',
    role: 'Coach, Westside Climbing',
    initials: 'JB',
    color: 'bg-brand-600',
    highlight: 'I used to spend 6 hours a month fixing schedules. Now? I spend 6 minutes checking them.',
  },
  {
    quote: "Anything can be done with the right tool, and Shiftly has definitely been a tool that has helped our business grow. It's super versatile.",
    name: 'Eduardo Rodriguez',
    role: 'Owner, Rodriguez & Sons',
    initials: 'ER',
    color: 'bg-coral-500',
  },
  {
    quote: "They clock in, clock out, and then the managers use that data to run reports and build the next schedules. It makes everyone's life much easier.",
    name: 'Calvin Su',
    role: 'Owner, Butter Baker',
    initials: 'CS',
    color: 'bg-ink-700',
  },
  {
    quote: "Even when I'm not in the store, I can track my employees' hours. If someone forgets to clock in, I can fix it from my phone, wherever I am.",
    name: 'Roxana Rodriguez',
    role: 'Owner, Bloom Wellness',
    initials: 'RR',
    color: 'bg-amber2-500',
  },
  {
    quote: 'From clock-in to timesheets to payroll, everything runs seamlessly.',
    name: 'Edward Wang',
    role: 'Owner, Wang’s Kitchen',
    initials: 'EW',
    color: 'bg-brand-700',
    highlight: 'We closed our books two days faster every pay period.',
  },
  {
    quote: 'Shiftly is great! If we didn\'t have it, we would still be doing it the old-school way with paper notes.',
    name: 'Jeremy Peaches',
    role: 'Owner, Peach Orchard Co.',
    initials: 'JP',
    color: 'bg-coral-600',
  },
];

const badges = [
  { year: '2025', label: 'Best employee scheduling software' },
  { year: '2025', label: 'Best time clock software' },
  { year: '2025', label: 'Best HR & employee app' },
  { year: '2025', label: 'Best payroll for automation' },
  { year: '2025', label: 'Best payroll for small business' },
];

export default function Testimonials() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const obs = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), {
      threshold: 0.1,
    });
    const el = document.getElementById('testimonials');
    if (el) obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <section id="testimonials" className="bg-ink-50 py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-bold uppercase tracking-widest text-brand-600">Customers</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-ink-900 sm:text-4xl lg:text-5xl">
            Let the teams do the talking.
          </h2>
          <p className="mt-4 text-lg text-ink-500">
            See how Shiftly changes top local businesses for the better.
          </p>
        </div>

        <div className="mt-14 columns-1 gap-6 sm:columns-2 lg:columns-3">
          {testimonials.map((t, i) => (
            <figure
              key={t.name}
              className={`mb-6 break-inside-avoid rounded-3xl border border-ink-100 bg-white p-6 shadow-sm transition-all duration-500 hover:shadow-lg ${
                visible ? 'translate-y-0 opacity-100' : 'translate-y-8 opacity-0'
              }`}
              style={{ transitionDelay: `${(i % 3) * 100}ms` }}
            >
              <Quote className="h-6 w-6 text-brand-200" />
              <blockquote className="mt-3 text-sm leading-relaxed text-ink-700">
                “{t.quote}”
              </blockquote>
              {t.highlight && (
                <p className="mt-3 rounded-xl bg-brand-50 px-4 py-3 text-sm font-semibold text-brand-700">
                  {t.highlight}
                </p>
              )}
              <figcaption className="mt-5 flex items-center gap-3">
                <span
                  className={`flex h-10 w-10 items-center justify-center rounded-full text-xs font-bold text-white ${t.color}`}
                >
                  {t.initials}
                </span>
                <span>
                  <span className="block text-sm font-bold text-ink-900">{t.name}</span>
                  <span className="block text-xs text-ink-500">{t.role}</span>
                </span>
              </figcaption>
            </figure>
          ))}
        </div>

        <div className="mt-16">
          <p className="text-center text-sm font-semibold text-ink-500">
            Trusted by 150,000+ hourly teams
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {badges.map((b) => (
              <span
                key={b.label}
                className="inline-flex items-center gap-2 rounded-full border border-ink-200 bg-white px-4 py-2 text-xs font-semibold text-ink-700 shadow-sm"
              >
                <Star className="h-3.5 w-3.5 fill-amber2-400 text-amber2-400" />
                {b.year} · {b.label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
