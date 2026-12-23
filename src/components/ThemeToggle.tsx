import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

/**
 * Manual theme toggle. Initial theme is set pre-paint by the inline script in
 * index.html (saved 'shiftly-theme' choice, else system preference); this
 * button flips the `dark` class on <html> and persists the choice.
 */
export default function ThemeToggle({ className = '' }: { className?: string }) {
  const [dark, setDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  );

  // Stay in sync if another toggle on the page flips the theme.
  useEffect(() => {
    const observer = new MutationObserver(() =>
      setDark(document.documentElement.classList.contains('dark')),
    );
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  const toggle = () => {
    const next = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', next);
    document.documentElement.style.colorScheme = next ? 'dark' : 'light';
    try {
      localStorage.setItem('shiftly-theme', next ? 'dark' : 'light');
    } catch {
      /* storage unavailable: theme still applies for this session */
    }
    setDark(next);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-pressed={dark}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] text-coal-soft dark:text-[#C9C0AE] transition hover:bg-bone-deep dark:hover:bg-[#26221D] hover:text-coal dark:hover:text-[#F5F0E6] ${className}`}
    >
      {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
    </button>
  );
}
