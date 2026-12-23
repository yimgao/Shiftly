import { Check, ArrowRight } from 'lucide-react';
import { useEffect, useState } from 'react';

const plans = [
  {
    name: 'Basic',
    price: 'Free trial',
    period: '/ 14 days',
    tagline: 'Software for one store',
    features: [
      'Weekly scheduling by role',
      'Photo-verified opening / closing / sidework checklists',
      'No-login staff portal for employees',
      'Free one-page website for your store, with basic local SEO setup',
      '1 location',
    ],
    cta: 'Start free trial',
    href: '/signup',
    featured: false,
  },
  {
    name: 'Plus',
    price: 'Talk to us',
    period: '',
    tagline: 'Software + AI storefront care',
    features: [
      'Everything in Basic',
      'Daily review monitoring (Google & Yelp)',
      'Reply drafts ready for your approval — nothing posts without you',
      'Business hours & listing consistency checks',
      'Free professional website with local SEO and AI-search optimization',
      'Weekly one-page storefront report',
    ],
    cta: 'Request pilot access',
    href: '#signup',
    featured: true,
    ribbon: 'PILOT',
  },
  {
    name: 'Pro',
    price: 'Talk to us',
    period: '',
    tagline: 'Multi-store + done-for-you service',
    features: [
      'Everything in Plus, across all your locations',
      'Multi-store scheduling & manager permissions',
      'A professional website for every location, kept up to date for you',
      'Guided setup and staff training',
      'Monthly operations review',
      'Priority support',
    ],
    cta: 'Talk to us',
    href: '#signup',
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
    <section id="pricing" className="bg-bone py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-bold uppercase tracking-widest text-indigo2-dark">Pricing</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-coal sm:text-4xl lg:text-5xl">
            Plans that grow with your store.
          </h2>
          <p className="mt-4 text-lg text-coal-soft">
            Start free for 14 days. Upgrade when you want Shiftly — and us — to do more for you.
          </p>
        </div>

        <div className="mt-14 grid gap-6 lg:grid-cols-3">
          {plans.map((p, i) => (
            <div
              key={p.name}
              className={`relative flex flex-col rounded-card border p-8 shadow-soft transition-all duration-500 ${
                p.featured
                  ? 'border-indigo2-dark bg-pastel-info text-coal lg:-translate-y-3'
                  : 'border-bone-line bg-white'
              } ${visible ? 'translate-y-0 opacity-100' : 'translate-y-8 opacity-0'}`}
              style={{ transitionDelay: `${i * 100}ms` }}
            >
              {p.ribbon && (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-ember-soft px-4 py-1 text-[11px] font-bold tracking-widest text-ember-deep">
                  {p.ribbon}
                </span>
              )}
              <h3 className="font-display text-lg font-bold text-coal">
                {p.name}
              </h3>
              <p className="mt-1 text-sm text-coal-soft">
                {p.tagline}
              </p>
              <div className="mt-6 flex items-baseline gap-1">
                <span className="font-display text-4xl font-bold">{p.price}</span>
                <span className="text-sm text-coal-soft">
                  {p.period}
                </span>
              </div>
              <ul className="mt-7 flex-1 space-y-3">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-sm">
                    <Check
className="mt-0.5 h-4 w-4 flex-shrink-0 text-indigo2-dark"
                    />
                    <span className="text-coal-soft">{f}</span>
                  </li>
                ))}
              </ul>
              <a
                href={p.href}
                className={`mt-8 inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold transition active:scale-95 ${
                  p.featured
                    ? 'bg-indigo2-dark text-white hover:bg-indigo2'
                    : 'border border-indigo2-dark bg-white text-indigo2-dark hover:bg-pastel-info'
                }`}
              >
                {p.cta} <ArrowRight className="h-4 w-4" />
              </a>
            </div>
          ))}
        </div>

        <p className="mx-auto mt-10 max-w-3xl text-center text-sm leading-relaxed text-coal-soft">
          Pilot offer: join as a pilot store and we will build your store website for free.
          The free website is delivered once your paid or pilot plan starts; your domain stays
          yours. No credit card required for the trial, and pilot pricing is agreed with you
          directly before you pay anything. Shiftly does not run payroll or a time clock — it
          works alongside the systems you already use.
        </p>
      </div>
    </section>
  );
}
