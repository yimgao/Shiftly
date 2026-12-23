import { useState } from 'react';
import { ChevronDown } from 'lucide-react';

const faqs = [
  {
    q: 'What is Shiftly?',
    a: 'Shiftly is a scheduling and checklist tool for restaurants and other hourly teams. Managers build schedules, assign opening, closing, and sidework checklists, and verify completion with photo evidence.',
  },
  {
    q: 'How does Shiftly work?',
    a: 'You create your store, add your team, and publish the schedule. Employees open a personal staff-portal link — no login needed — to see their shifts and complete assigned checklists with a required photo and note.',
  },
  {
    q: 'Is there a free trial?',
    a: 'Yes. You can try Shiftly free for 14 days with no credit card required. If you continue as a pilot store, pricing is agreed with you directly before you pay anything.',
  },
  {
    q: 'Does Shiftly include payroll or a time clock?',
    a: 'No. Shiftly does not run payroll, file taxes, or track clock-ins. It focuses on scheduling and verified task completion, and works alongside whatever payroll or time-clock system you already use.',
  },
  {
    q: 'Can I run more than one store?',
    a: 'Yes. Shiftly supports multiple stores under one account, each with its own schedule, team, and checklists. Managers are invited with a 6-character code that expires in 7 days and can be revoked.',
  },
];

export default function FAQ() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <section id="faq" className="bg-white dark:bg-[#211E1A] py-20 lg:py-28">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <p className="text-sm font-bold uppercase tracking-widest text-indigo2-dark dark:text-[#9DB4FF]">FAQs</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-coal dark:text-[#F5F0E6] sm:text-4xl">
            Questions, answered.
          </h2>
        </div>

        <div className="mt-12 space-y-3">
          {faqs.map((f, i) => {
            const isOpen = open === i;
            return (
              <div
                key={f.q}
                className={`overflow-hidden rounded-card border bg-bone dark:bg-[#171512] shadow-soft transition-colors ${
                  isOpen ? 'border-indigo2' : 'border-bone-line dark:border-[#35302A]'
                }`}
              >
                <button
                  onClick={() => setOpen(isOpen ? null : i)}
                  className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left"
                  aria-expanded={isOpen}
                >
                  <span className="font-semibold text-coal dark:text-[#F5F0E6]">{f.q}</span>
                  <ChevronDown
                    className={`h-5 w-5 flex-shrink-0 text-indigo2-dark dark:text-[#9DB4FF] transition-transform duration-300 ${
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
                    <p className="px-6 pb-6 text-sm leading-relaxed text-coal-soft dark:text-[#C9C0AE]">{f.a}</p>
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
