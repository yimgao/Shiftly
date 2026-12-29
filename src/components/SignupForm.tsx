import { useState } from 'react';
import { CheckCircle, Loader2, Send, ShieldCheck } from 'lucide-react';
import { getSupabase } from '@/lib/supabase';

const teamSizes = ['1–5 people', '6–15 people', '16–50 people', '50+ people'];
const industries = [
  'Restaurant / Food',
  'Retail',
  'Beauty & Wellness',
  'Healthcare',
  'Home Services',
  'Other',
];

type FormState = {
  businessName: string;
  email: string;
  teamSize: string;
  industry: string;
  /** Honeypot: must stay empty for a real human. Bots that fill every field get caught. */
  website: string;
};

const emptyForm: FormState = {
  businessName: '',
  email: '',
  teamSize: teamSizes[0],
  industry: industries[0],
  website: '',
};

export default function SignupForm() {
  const [form, setForm] = useState<FormState>(emptyForm);
  const [status, setStatus] = useState<'idle' | 'submitting' | 'done' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const update = (key: keyof FormState, value: string) =>
    setForm((f) => ({ ...f, [key]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.businessName.trim() || !form.email.trim()) {
      setStatus('error');
      setErrorMsg('Please fill in your business name and email.');
      return;
    }
    setStatus('submitting');
    setErrorMsg('');

    const supabase = getSupabase();
    if (!supabase) {
      setStatus('error');
      setErrorMsg('Signups are temporarily unavailable. Please try again later.');
      return;
    }

    const payload = {
      business_name: form.businessName.trim(),
      email: form.email.trim(),
      team_size: form.teamSize,
      industry: form.industry,
      honeypot: form.website.trim(),
    };

    // The `honeypot` column ships with the notification migration. If the
    // migration has not been applied to the target database yet, PostgREST
    // rejects the whole insert, so retry without the column rather than
    // losing the lead.
    let { error } = await supabase.from('signups').insert(payload);
    if (error && /honeypot/i.test(error.message)) {
      const retry = await supabase
        .from('signups')
        .insert({
          business_name: payload.business_name,
          email: payload.email,
          team_size: payload.team_size,
          industry: payload.industry,
        });
      error = retry.error;
    }

    if (error) {
      setStatus('error');
      setErrorMsg('Something went wrong saving your info. Please try again.');
      return;
    }
    setStatus('done');
  };

  return (
    <section id="signup" className="relative overflow-hidden bg-bone dark:bg-[#171512] py-20 lg:py-28">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-24 left-1/4 h-80 w-80 rounded-full bg-pastel-info dark:bg-[#232A44] blur-3xl" />
        <div className="absolute bottom-0 right-1/4 h-72 w-72 rounded-full bg-ember-soft dark:bg-[#3A2A1E] blur-3xl" />
      </div>

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl rounded-plate border border-bone-line dark:border-[#35302A] bg-pastel-invite dark:bg-[#3A2A1E] p-8 shadow-soft sm:p-12">
          {status === 'done' ? (
            <div className="py-8 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-indigo2-soft dark:bg-[#2A3358]">
                <CheckCircle className="h-9 w-9 text-indigo2-dark dark:text-[#9DB4FF]" />
              </div>
              <h2 className="mt-6 font-display text-2xl font-bold text-coal dark:text-[#F5F0E6] sm:text-3xl">
                You're on the list!
              </h2>
              <p className="mx-auto mt-3 max-w-md text-coal-soft dark:text-[#C9C0AE]">
                Thanks, {form.businessName}. We'll be in touch at <strong className="text-coal dark:text-[#F5F0E6]">{form.email}</strong> about
                setting up your pilot store.
              </p>
              <button
                onClick={() => {
                  setForm(emptyForm);
                  setStatus('idle');
                }}
                className="mt-8 text-sm font-semibold text-indigo2-dark dark:text-[#9DB4FF] underline-offset-4 hover:underline"
              >
                Sign up another business
              </button>
            </div>
          ) : (
            <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
              <div>
                <h2 className="font-display text-3xl font-bold tracking-tight text-coal dark:text-[#F5F0E6] sm:text-4xl">
                  Want the pilot service?
                </h2>
                <p className="mt-4 leading-relaxed text-coal-soft dark:text-[#C9C0AE]">
                  Tell us about your store and we will set up the pilot with you — scheduling,
                  photo-verified checklists, AI storefront care, and your free store website.
                </p>
                <ul className="mt-8 space-y-3">
                  {[
                    'Free store website with SEO & AI-search setup',
                    'Guided setup — we configure it with you',
                    'Nothing posts or changes without your approval',
                  ].map((item) => (
                    <li key={item} className="flex items-center gap-3 text-sm text-coal dark:text-[#F5F0E6]">
                      <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-indigo2-soft dark:bg-[#2A3358]">
                        <CheckCircle className="h-3.5 w-3.5 text-indigo2-dark dark:text-[#9DB4FF]" />
                      </span>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>

              <form
                onSubmit={handleSubmit}
                className="space-y-4 rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft sm:p-7"
              >
                <div>
                  <label htmlFor="businessName" className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                    Business name
                  </label>
                  <input
                    id="businessName"
                    type="text"
                    required
                    value={form.businessName}
                    onChange={(e) => update('businessName', e.target.value)}
                    placeholder="Your Restaurant"
                    className="w-full rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-4 py-2.5 text-sm text-coal dark:text-[#F5F0E6] placeholder-coal-faint dark:placeholder-[#9A917F] outline-none transition focus:border-indigo2 focus:ring-2 focus:ring-indigo2/25"
                  />
                </div>
                <div>
                  <label htmlFor="email" className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                    Work email
                  </label>
                  <input
                    id="email"
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => update('email', e.target.value)}
                    placeholder="you@business.com"
                    className="w-full rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-4 py-2.5 text-sm text-coal dark:text-[#F5F0E6] placeholder-coal-faint dark:placeholder-[#9A917F] outline-none transition focus:border-indigo2 focus:ring-2 focus:ring-indigo2/25"
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="teamSize" className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                      Team size
                    </label>
                    <select
                      id="teamSize"
                      value={form.teamSize}
                      onChange={(e) => update('teamSize', e.target.value)}
                      className="w-full rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-3.5 py-2.5 text-sm text-coal dark:text-[#F5F0E6] outline-none transition focus:border-indigo2 focus:ring-2 focus:ring-indigo2/25"
                    >
                      {teamSizes.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="industry" className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                      Industry
                    </label>
                    <select
                      id="industry"
                      value={form.industry}
                      onChange={(e) => update('industry', e.target.value)}
                      className="w-full rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-3.5 py-2.5 text-sm text-coal dark:text-[#F5F0E6] outline-none transition focus:border-indigo2 focus:ring-2 focus:ring-indigo2/25"
                    >
                      {industries.map((ind) => (
                        <option key={ind}>{ind}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Honeypot — hidden from humans, reachable by bots. A filled
                    value is stored but never emailed (see the DB trigger). */}
                <div aria-hidden="true" className="absolute left-[-9999px] top-auto h-0 w-0 overflow-hidden">
                  <label htmlFor="website">Website</label>
                  <input
                    id="website"
                    name="website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={form.website}
                    onChange={(e) => update('website', e.target.value)}
                  />
                </div>

                {status === 'error' && (
                  <p className="rounded-xl bg-ember-soft dark:bg-[#3A2A1E] px-4 py-3 text-sm font-medium text-ember-deep dark:text-[#FFB37E]">
                    {errorMsg}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={status === 'submitting'}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-indigo2-dark px-6 py-3.5 text-sm font-bold text-white shadow-soft transition hover:bg-indigo2 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {status === 'submitting' ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Getting you set up…
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" /> Request pilot access
                    </>
                  )}
                </button>
                <p className="text-center text-xs text-coal-soft dark:text-[#C9C0AE]">
                  Prefer to start on your own?{' '}
                  <a href="/signup" className="font-semibold text-indigo2-dark dark:text-[#9DB4FF] hover:underline">
                    Create your free account
                  </a>
                </p>
                <p className="flex items-center justify-center gap-1.5 text-xs text-coal-soft dark:text-[#C9C0AE]">
                  <ShieldCheck className="h-3.5 w-3.5 text-indigo2-dark dark:text-[#9DB4FF]" />
                  We'll never share your info. No credit card required.
                </p>
              </form>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
