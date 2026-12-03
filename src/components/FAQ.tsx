import { useState } from 'react';
import { ChevronDown } from 'lucide-react';

const faqs = [
  {
    q: 'What is Shiftly?',
    a: 'Shiftly is the everything app for small businesses with hourly teams. It connects employee scheduling, time tracking, and payroll in one workflow — plus hiring and onboarding, HR and compliance, and team communication — all in one mobile-first app.',
  },
  {
    q: 'How does Shiftly work?',
    a: 'You build and share employee schedules, your team clocks in and out from any device, and Shiftly tracks hours in real time. It automatically flags missed punches, breaks, and overtime. When it\'s time to pay, those accurate hours flow straight into payroll — no manual re-entry.',
  },
  {
    q: 'Is the free plan really free?',
    a: 'Yes. The Basic plan is genuinely free — no credit card, no trial period. You get scheduling, time tracking, team messaging, and POS connections for up to 10 employees at one location. When you\'re ready for more, paid plans start at $30/month per location.',
  },
  {
    q: 'Does Shiftly include full-service payroll?',
    a: 'Yes. Full-service payroll includes automated tax filing, direct deposit, W-2 and 1099 filing, contractor payments, and tip pooling. Wages, overtime, tips, and taxes are all calculated automatically, and federal, state, and local tax filings are handled for you.',
  },
  {
    q: 'How is Shiftly different from competitors?',
    a: 'Most competitors are point solutions — strong at scheduling or time tracking, but you stitch several tools together. Shiftly combines everything in one app, priced per location instead of per employee, with native payroll built in: hours flow straight from the time clock to a paycheck.',
  },
];

export default function FAQ() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <section id="faq" className="bg-ink-50 py-20 lg:py-28">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <p className="text-sm font-bold uppercase tracking-widest text-brand-600">FAQs</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-ink-900 sm:text-4xl">
            Questions, answered.
          </h2>
        </div>

        <div className="mt-12 space-y-3">
          {faqs.map((f, i) => {
            const isOpen = open === i;
            return (
              <div
                key={f.q}
                className={`overflow-hidden rounded-2xl border bg-white transition-colors ${
                  isOpen ? 'border-brand-300' : 'border-ink-100'
                }`}
              >
                <button
                  onClick={() => setOpen(isOpen ? null : i)}
                  className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left"
                  aria-expanded={isOpen}
                >
                  <span className="font-semibold text-ink-900">{f.q}</span>
                  <ChevronDown
                    className={`h-5 w-5 flex-shrink-0 text-brand-600 transition-transform duration-300 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                <div
                  className={`grid transition-all duration-300 ${
                    isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <p className="px-6 pb-6 text-sm leading-relaxed text-ink-600">{f.a}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
