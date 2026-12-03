import { Check, ArrowRight } from 'lucide-react';
import { useEffect, useState } from 'react';

const plans = [
  {
    name: 'Basic',
    price: '$0',
    period: '/mo',
    tagline: 'For small teams just getting started',
    features: [
      'Scheduling & time tracking',
      'Team messaging',
      'POS integrations',
      'Up to 10 employees, 1 location',
    ],
    cta: 'Start free',
    featured: false,
  },
  {
    name: 'Plus',
    price: '$30',
    period: '/mo + $5/user',
    tagline: 'For growing teams that need more',
    features: [
      'Everything in Basic',
      'AI-powered scheduling',
      'GPS time tracking & geofencing',
      'Advanced PTO tracking',
      'Labor cost forecasting',
    ],
    cta: 'Try 14 days free',
    featured: true,
    ribbon: 'MOST POPULAR',
  },
  {
    name: 'All-in-One',
    price: '$65',
    period: '/mo + $9/user',
    tagline: 'For teams that want it all',
    features: [
      'Everything in Plus',
      'Full-service payroll ($39/mo base)',
      'HR & onboarding tools',
      'Compliance & labor law alerts',
      'Dedicated support',
    ],
    cta: 'Try 14 days free',
    featured: false,
  },
];

export default function Pricing() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const obs = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), {
      threshold: 0.1,
    });
    const el = document.getElementById('pricing');
    if (el) obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <section id="pricing" className="bg-white py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-bold uppercase tracking-widest text-brand-600">Pricing</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-ink-900 sm:text-4xl lg:text-5xl">
            Plans that scale with your team.
          </h2>
          <p className="mt-4 text-lg text-ink-500">
            Start free, upgrade when you're ready. No credit card required, ever.
          </p>
        </div>

        <div className="mt-14 grid gap-6 lg:grid-cols-3">
          {plans.map((p, i) => (
            <div
              key={p.name}
              className={`relative flex flex-col rounded-3xl border p-8 transition-all duration-500 ${
                p.featured
                  ? 'border-brand-600 bg-ink-950 text-white shadow-2xl shadow-brand-600/20 lg:-translate-y-3'
                  : 'border-ink-100 bg-white shadow-sm hover:shadow-lg'
              } ${visible ? 'translate-y-0 opacity-100' : 'translate-y-8 opacity-0'}`}
              style={{ transitionDelay: `${i * 100}ms` }}
            >
              {p.ribbon && (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-coral-500 px-4 py-1 text-[11px] font-bold tracking-widest text-white">
                  {p.ribbon}
                </span>
              )}
              <h3 className={`font-display text-lg font-bold ${p.featured ? 'text-white' : 'text-ink-900'}`}>
                {p.name}
              </h3>
              <p className={`mt-1 text-sm ${p.featured ? 'text-ink-300' : 'text-ink-500'}`}>
                {p.tagline}
              </p>
              <div className="mt-6 flex items-baseline gap-1">
                <span className="font-display text-4xl font-bold">{p.price}</span>
                <span className={`text-sm ${p.featured ? 'text-ink-300' : 'text-ink-500'}`}>
                  {p.period}
                </span>
              </div>
              <ul className="mt-7 flex-1 space-y-3">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-sm">
                    <Check
                      className={`mt-0.5 h-4 w-4 flex-shrink-0 ${
                        p.featured ? 'text-brand-400' : 'text-brand-600'
                      }`}
                    />
                    <span className={p.featured ? 'text-ink-200' : 'text-ink-600'}>{f}</span>
                  </li>
                ))}
              </ul>
              <a
                href="#signup"
                className={`mt-8 inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold transition active:scale-95 ${
                  p.featured
                    ? 'bg-brand-500 text-white hover:bg-brand-400'
                    : 'border border-ink-200 text-ink-800 hover:border-brand-600 hover:text-brand-600'
                }`}
              >
                {p.cta} <ArrowRight className="h-4 w-4" />
              </a>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
