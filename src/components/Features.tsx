import { CalendarDays, Camera, Smartphone, Building2, ArrowRight } from 'lucide-react';
import { useEffect, useState } from 'react';

const features = [
  {
    icon: CalendarDays,
    title: 'Scheduling',
    desc: 'Build weekly schedules by store and role, publish them, and keep every shift in one place.',
    tint: 'bg-pastel-info dark:bg-[#232A44] text-indigo2-dark dark:text-[#9DB4FF]',
  },
  {
    icon: Camera,
    title: 'Photo-Verified Checklists',
    desc: 'Opening, closing, and sidework checklists require a photo and note, so completion comes with evidence.',
    tint: 'bg-pastel-invite dark:bg-[#3A2A1E] text-ember-deep dark:text-[#FFB37E]',
  },
  {
    icon: Smartphone,
    title: 'No-Login Staff Portal',
    desc: 'Employees open a personal link to see their published shifts and complete the checklists assigned to them.',
    tint: 'bg-pastel-info dark:bg-[#232A44] text-indigo2-dark dark:text-[#9DB4FF]',
  },
  {
    icon: Building2,
    title: 'Multi-Store & Managers',
    desc: 'Run more than one location, switch between stores, and invite managers with a short, expiring code.',
    tint: 'bg-pastel-info dark:bg-[#232A44] text-indigo2-dark dark:text-[#9DB4FF]',
  },
];

const stats = [
  { value: '14 days', label: 'Free trial', desc: 'Try the full scheduling and checklist workflow before you decide. No credit card required.' },
  { value: 'Photo + note', label: 'Required for checklist proof', desc: 'Staff cannot mark a checklist item done without attaching evidence of the finished work.' },
  { value: '6-char code', label: 'Manager invitations', desc: 'Invite codes are email-bound, expire in 7 days, can be revoked, and work only once.' },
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
    <section id="features" className="bg-white dark:bg-[#211E1A] py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-bold uppercase tracking-widest text-indigo2-dark dark:text-[#9DB4FF]">Features</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-coal dark:text-[#F5F0E6] sm:text-4xl lg:text-5xl">
            Scheduling plus proof the work got done.
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-coal-soft dark:text-[#C9C0AE]">
            A focused tool for restaurants and hourly teams — no payroll, time-clock, or HR
            promises we do not deliver.
          </p>
        </div>

        <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((f, i) => (
            <div
              key={f.title}
              className={`group rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft transition-all duration-500 hover:-translate-y-1.5 ${
                visible ? 'translate-y-0 opacity-100' : 'translate-y-8 opacity-0'
              }`}
              style={{ transitionDelay: `${i * 100}ms` }}
            >
              <div
                className={`inline-flex h-12 w-12 items-center justify-center rounded-2xl ${f.tint} transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3`}
              >
                <f.icon className="h-6 w-6" />
              </div>
              <h3 className="mt-5 font-display text-lg font-bold text-coal dark:text-[#F5F0E6]">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-coal-soft dark:text-[#C9C0AE]">{f.desc}</p>
              <a
                href="#pricing"
                className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-indigo2-dark dark:text-[#9DB4FF] transition group-hover:gap-2"
              >
                Learn more <ArrowRight className="h-4 w-4" />
              </a>
            </div>
          ))}
        </div>

        <div className="mt-20 rounded-plate border border-bone-line dark:border-[#35302A] bg-pastel-info dark:bg-[#232A44] px-6 py-12 lg:px-14 lg:py-16">
          <h3 className="text-center font-display text-2xl font-bold text-coal dark:text-[#F5F0E6] sm:text-3xl">
            Built around proof, not promises.
          </h3>
          <div className="mt-10 grid gap-10 sm:grid-cols-3">
            {stats.map((s) => (
              <div key={s.label} className="text-center sm:text-left">
                <p className="font-display text-4xl font-bold text-indigo2-dark dark:text-[#9DB4FF] sm:text-5xl">
                  {s.value}
                </p>
                <p className="mt-1 font-semibold text-coal dark:text-[#F5F0E6]">{s.label}</p>
                <p className="mt-2 text-sm leading-relaxed text-coal-soft dark:text-[#C9C0AE]">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
