import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
};

const emptyForm: FormState = {
  businessName: '',
  email: '',
  teamSize: teamSizes[0],
  industry: industries[0],
};

export default function SignupForm() {
  const [form, setForm] = useState<FormState>(emptyForm);
  const [status, setStatus] = useState<'idle' | 'submitting' | 'done' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const navigate = useNavigate();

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

    const { error } = await supabase.from('signups').insert({
      business_name: form.businessName.trim(),
      email: form.email.trim(),
      team_size: form.teamSize,
      industry: form.industry,
    });

    if (error) {
      setStatus('error');
      setErrorMsg('Something went wrong saving your info. Please try again.');
      return;
    }
    setStatus('done');
  };

  return (
    <section id="signup" className="relative overflow-hidden bg-ink-950 py-20 lg:py-28">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-24 left-1/4 h-80 w-80 rounded-full bg-brand-600/25 blur-3xl" />
        <div className="absolute bottom-0 right-1/4 h-72 w-72 rounded-full bg-coral-500/20 blur-3xl" />
      </div>

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl rounded-[2rem] border border-white/10 bg-white/[0.06] p-8 shadow-2xl backdrop-blur-xl sm:p-12">
          {status === 'done' ? (
            <div className="py-8 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-brand-500/20">
                <CheckCircle className="h-9 w-9 text-brand-400" />
              </div>
              <h2 className="mt-6 font-display text-2xl font-bold text-white sm:text-3xl">
                You're on the list!
              </h2>
              <p className="mx-auto mt-3 max-w-md text-ink-300">
                Thanks, {form.businessName}. We'll email <strong className="text-white">{form.email}</strong> with
                your free account setup link shortly.
              </p>
              <button
                onClick={() => {
                  setForm(emptyForm);
                  setStatus('idle');
                }}
                className="mt-8 text-sm font-semibold text-brand-400 underline-offset-4 hover:underline"
              >
                Sign up another business
              </button>
            </div>
          ) : (
            <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
              <div>
                <h2 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
                  Join 150k small businesses.
                </h2>
                <p className="mt-4 leading-relaxed text-ink-300">
                  Stop juggling platforms. Start running your team with confidence — scheduling,
                  time clocks, and payroll in one app.
                </p>
                <ul className="mt-8 space-y-3">
                  {[
                    'Free 14-day trial of the full plan',
                    'No credit card required',
                    'Set up in minutes, not days',
                  ].map((item) => (
                    <li key={item} className="flex items-center gap-3 text-sm text-ink-200">
                      <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-brand-500/20">
                        <CheckCircle className="h-3.5 w-3.5 text-brand-400" />
                      </span>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>

              <form
                onSubmit={handleSubmit}
                className="space-y-4 rounded-2xl bg-white p-6 shadow-xl sm:p-7"
              >
                <div>
                  <label htmlFor="businessName" className="mb-1.5 block text-sm font-semibold text-ink-800">
                    Business name
                  </label>
                  <input
                    id="businessName"
                    type="text"
                    required
                    value={form.businessName}
                    onChange={(e) => update('businessName', e.target.value)}
                    placeholder="Rosedale Café"
                    className="w-full rounded-xl border border-ink-200 bg-white px-4 py-2.5 text-sm text-ink-900 placeholder-ink-300 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
                  />
                </div>
                <div>
                  <label htmlFor="email" className="mb-1.5 block text-sm font-semibold text-ink-800">
                    Work email
                  </label>
                  <input
                    id="email"
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => update('email', e.target.value)}
                    placeholder="you@business.com"
                    className="w-full rounded-xl border border-ink-200 bg-white px-4 py-2.5 text-sm text-ink-900 placeholder-ink-300 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="teamSize" className="mb-1.5 block text-sm font-semibold text-ink-800">
                      Team size
                    </label>
                    <select
                      id="teamSize"
                      value={form.teamSize}
                      onChange={(e) => update('teamSize', e.target.value)}
                      className="w-full rounded-xl border border-ink-200 bg-white px-3.5 py-2.5 text-sm text-ink-900 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
                    >
                      {teamSizes.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="industry" className="mb-1.5 block text-sm font-semibold text-ink-800">
                      Industry
                    </label>
                    <select
                      id="industry"
                      value={form.industry}
                      onChange={(e) => update('industry', e.target.value)}
                      className="w-full rounded-xl border border-ink-200 bg-white px-3.5 py-2.5 text-sm text-ink-900 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
                    >
                      {industries.map((ind) => (
                        <option key={ind}>{ind}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {status === 'error' && (
                  <p className="rounded-xl bg-coral-50 px-4 py-3 text-sm font-medium text-coral-600">
                    {errorMsg}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={status === 'submitting'}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-brand-600 px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-brand-600/25 transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {status === 'submitting' ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Getting you set up…
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" /> Get Shiftly for free
                    </>
                  )}
                </button>
                <p className="flex items-center justify-center gap-1.5 text-xs text-ink-400">
                  <ShieldCheck className="h-3.5 w-3.5 text-brand-500" />
                  We'll never share your info. No credit card required.
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/app/schedule')}
                  className="w-full rounded-full border border-ink-200 py-2.5 text-sm font-semibold text-ink-700 transition hover:border-grape-400 hover:text-grape-700"
                >
                  Or try the Demo Login
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
