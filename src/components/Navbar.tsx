import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Menu, X, Home as HomeIcon, LogIn, UserPlus } from 'lucide-react';

const navLinks = [
  { label: 'Features', href: '#features' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'FAQs', href: '#faq' },
];

export default function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const solid = scrolled || open;

  return (
    <header
      ref={headerRef}
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
        solid
          ? 'bg-bone/95 backdrop-blur border-b border-bone-line shadow-soft'
          : 'bg-bone/80 backdrop-blur border-b border-transparent'
      }`}
    >
      <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link to="/" className="flex items-center gap-2">
          <span
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo2-dark text-white transition-colors"
          >
            <HomeIcon className="h-5 w-5" />
          </span>
          <span
            className="font-display text-xl font-800 font-bold tracking-tight transition-colors text-coal"
          >
            Shiftly
          </span>
        </Link>

        <div className="hidden items-center gap-8 lg:flex">
          {navLinks.map((l) => (
            <a
              key={l.label}
              href={l.href}
              className="text-sm font-medium transition-colors text-coal-soft hover:text-indigo2-dark"
            >
              {l.label}
            </a>
          ))}
        </div>

        <div className="hidden items-center gap-3 lg:flex">
          <Link
            to="/login"
            className="flex items-center gap-1.5 text-sm font-semibold transition-colors text-coal hover:text-indigo2-dark"
          >
            <LogIn className="h-4 w-4" /> Sign In
          </Link>
          <Link
            to="/signup"
            className="flex items-center gap-1.5 rounded-full bg-indigo2-dark px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo2 hover:shadow-md active:scale-95"
          >
            <UserPlus className="h-4 w-4" /> Sign Up
          </Link>
        </div>

        <button
          onClick={() => setOpen((v) => !v)}
          aria-label="Toggle menu"
          aria-expanded={open}
          className="lg:hidden rounded-lg p-2 transition-colors text-coal hover:bg-bone-deep"
        >
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </nav>

      <div
        className={`lg:hidden overflow-hidden transition-[max-height] duration-300 ${
          open ? 'max-h-[32rem]' : 'max-h-0'
        }`}
      >
        <div className="space-y-1 border-t border-bone-line bg-bone px-4 pb-4 pt-2">
          {navLinks.map((l) => (
            <a
              key={l.label}
              href={l.href}
              onClick={() => setOpen(false)}
              className="block rounded-lg px-3 py-2.5 text-sm font-medium text-coal hover:bg-bone"
            >
              {l.label}
            </a>
          ))}

          <div className="mt-3 grid grid-cols-2 gap-2">
            <Link
              to="/login"
              onClick={() => setOpen(false)}
              className="flex items-center justify-center gap-1.5 rounded-full border border-bone-line px-5 py-2.5 text-sm font-semibold text-coal"
            >
              <LogIn className="h-4 w-4" /> Sign In
            </Link>
            <Link
              to="/signup"
              onClick={() => setOpen(false)}
              className="flex items-center justify-center gap-1.5 rounded-full bg-indigo2-dark px-5 py-2.5 text-sm font-semibold text-white"
            >
              <UserPlus className="h-4 w-4" /> Sign Up
            </Link>
          </div>
        </div>
      </div>
    </header>
  );
}
