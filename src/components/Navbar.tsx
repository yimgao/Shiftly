import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Menu, X, Home as HomeIcon, LogIn, UserPlus, Sparkles } from 'lucide-react';
import { useAuth } from '@/lib/useAuth';

const navLinks = [
  { label: 'Scheduling', href: '#features' },
  { label: 'Payroll', href: '#features' },
  { label: 'Customers', href: '#testimonials' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'FAQs', href: '#faq' },
];

export default function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { enterDemoMode } = useAuth();
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const solid = scrolled || open;

  const startDemo = () => {
    enterDemoMode();
    setOpen(false);
    navigate('/app/schedule');
  };

  return (
    <header
      ref={headerRef}
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
        solid
          ? 'bg-white/95 backdrop-blur border-b border-ink-100 shadow-[0_1px_0_rgba(0,0,0,0.02)]'
          : 'bg-transparent border-b border-transparent'
      }`}
    >
      <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link to="/" className="flex items-center gap-2">
          <span
            className={`flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white transition-colors ${
              solid ? '' : 'bg-white text-brand-700'
            }`}
          >
            <HomeIcon className="h-5 w-5" />
          </span>
          <span
            className={`font-display text-xl font-800 font-bold tracking-tight transition-colors ${
              solid ? 'text-ink-900' : 'text-white'
            }`}
          >
            Shiftly
          </span>
        </Link>

        <div className="hidden items-center gap-8 lg:flex">
          {navLinks.map((l) => (
            <a
              key={l.label}
              href={l.href}
              className={`text-sm font-medium transition-colors ${
                solid ? 'text-ink-600 hover:text-brand-600' : 'text-white/90 hover:text-white'
              }`}
            >
              {l.label}
            </a>
          ))}
        </div>

        <div className="hidden items-center gap-3 lg:flex">
          <button
            onClick={startDemo}
            className={`flex items-center gap-1.5 text-sm font-semibold transition-colors ${
              solid ? 'text-ink-600 hover:text-brand-600' : 'text-white/90 hover:text-white'
            }`}
          >
            <Sparkles className="h-4 w-4" /> Demo Mode
          </button>
          <Link
            to="/login"
            className={`flex items-center gap-1.5 text-sm font-semibold transition-colors ${
              solid ? 'text-ink-700 hover:text-brand-600' : 'text-white/90 hover:text-white'
            }`}
          >
            <LogIn className="h-4 w-4" /> Sign In
          </Link>
          <Link
            to="/signup"
            className="flex items-center gap-1.5 rounded-full bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 hover:shadow-md active:scale-95"
          >
            <UserPlus className="h-4 w-4" /> Sign Up
          </Link>
        </div>

        <button
          onClick={() => setOpen((v) => !v)}
          aria-label="Toggle menu"
          aria-expanded={open}
          className={`lg:hidden rounded-lg p-2 transition-colors ${
            solid ? 'text-ink-800 hover:bg-ink-100' : 'text-white hover:bg-white/10'
          }`}
        >
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </nav>

      <div
        className={`lg:hidden overflow-hidden transition-[max-height] duration-300 ${
          open ? 'max-h-[32rem]' : 'max-h-0'
        }`}
      >
        <div className="space-y-1 border-t border-ink-100 bg-white px-4 pb-4 pt-2">
          {navLinks.map((l) => (
            <a
              key={l.label}
              href={l.href}
              onClick={() => setOpen(false)}
              className="block rounded-lg px-3 py-2.5 text-sm font-medium text-ink-700 hover:bg-ink-50"
            >
              {l.label}
            </a>
          ))}

          <div className="mt-3 grid grid-cols-2 gap-2">
            <Link
              to="/login"
              onClick={() => setOpen(false)}
              className="flex items-center justify-center gap-1.5 rounded-full border border-ink-200 px-5 py-2.5 text-sm font-semibold text-ink-700"
            >
              <LogIn className="h-4 w-4" /> Sign In
            </Link>
            <Link
              to="/signup"
              onClick={() => setOpen(false)}
              className="flex items-center justify-center gap-1.5 rounded-full bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white"
            >
              <UserPlus className="h-4 w-4" /> Sign Up
            </Link>
          </div>

          <button
            onClick={startDemo}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-full border border-ink-200 px-5 py-2.5 text-center text-sm font-semibold text-ink-600"
          >
            <Sparkles className="h-4 w-4 text-brand-500" /> Continue in Demo Mode
          </button>
        </div>
      </div>
    </header>
  );
}
