import { Home as HomeIcon } from 'lucide-react';

const columns = [
  {
    title: 'Product',
    links: ['Scheduling', 'Photo-Verified Checklists', 'Staff Portal', 'Multi-Store'],
  },
  {
    title: 'Get started',
    links: ['Free Trial', 'Pilot Store', 'Pricing', 'FAQs'],
  },
];

export default function Footer() {
  return (
    <footer className="bg-ink-950 pt-16 text-ink-300">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-12 pb-12 lg:grid-cols-[1.4fr_repeat(2,1fr)]">
          <div>
            <a href="#top" className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white">
                <HomeIcon className="h-5 w-5" />
              </span>
              <span className="font-display text-xl font-bold text-white">Shiftly</span>
            </a>
            <p className="mt-4 max-w-xs text-sm leading-relaxed">
              Scheduling and photo-verified checklists for restaurants and hourly teams.
              Schedule. Checklists. Proof.
            </p>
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
          <p>© {new Date().getFullYear()} Shiftly. All rights reserved.</p>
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
