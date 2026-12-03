import { Home as HomeIcon, Star } from 'lucide-react';

const columns = [
  {
    title: 'Manage shifts',
    links: ['Scheduling', 'Time Clock', 'Timesheets', 'Team Messaging'],
  },
  {
    title: 'Pay team',
    links: ['Payroll', 'Tip Manager', 'Employee Perks'],
  },
  {
    title: 'Manage HR',
    links: ['Hiring Assistant', 'HR & Onboarding', 'Compliance'],
  },
  {
    title: 'Run operations',
    links: ['Team Communications', 'Task Manager', 'Integrations'],
  },
];

export default function Footer() {
  return (
    <footer className="bg-ink-950 pt-16 text-ink-300">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-12 pb-12 lg:grid-cols-[1.4fr_repeat(4,1fr)]">
          <div>
            <a href="#top" className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white">
                <HomeIcon className="h-5 w-5" />
              </span>
              <span className="font-display text-xl font-bold text-white">Shiftly</span>
            </a>
            <p className="mt-4 max-w-xs text-sm leading-relaxed">
              The everything app for small businesses with hourly teams. Schedule, manage, and pay —
              all in one place.
            </p>
            <div className="mt-5 flex items-center gap-2 text-sm">
              <span className="flex items-center gap-0.5 text-amber2-400">
                {[...Array(5)].map((_, i) => (
                  <Star key={i} className="h-4 w-4 fill-current" />
                ))}
              </span>
              <span>
                <strong className="text-white">4.8</strong> · 94k reviews
              </span>
            </div>
          </div>

          {columns.map((col) => (
            <div key={col.title}>
              <h3 className="text-sm font-bold uppercase tracking-wider text-white">{col.title}</h3>
              <ul className="mt-4 space-y-2.5">
                {col.links.map((l) => (
                  <li key={l}>
                    <a href="#signup" className="text-sm transition-colors hover:text-white">
                      {l}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="flex flex-col items-center justify-between gap-4 border-t border-white/10 py-8 text-xs sm:flex-row">
          <p>© {new Date().getFullYear()} Shiftly, Inc. All rights reserved.</p>
          <div className="flex gap-6">
            <a href="#top" className="transition-colors hover:text-white">
              Privacy
            </a>
            <a href="#top" className="transition-colors hover:text-white">
              Terms
            </a>
            <a href="#top" className="transition-colors hover:text-white">
              Security
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
