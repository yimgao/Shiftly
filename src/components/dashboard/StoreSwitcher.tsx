import { useEffect, useRef, useState } from 'react';
import { Building2, Check, ChevronDown, Loader2 } from 'lucide-react';
import { useStore } from '@/lib/useStore';
import { storeLabel } from '@/lib/store-state';

/**
 * Store switcher. Shown only when the account can open more than one store
 * (e.g. a manager who also owns their own store).
 */
export default function StoreSwitcher() {
  const { stores, activeStore, switchStore, switching } = useStore();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (stores.length < 2) return null;

  const current = activeStore ?? stores[0];

  const choose = async (ownerUserId: string) => {
    setOpen(false);
    if (ownerUserId === current?.owner_user_id) return;
    try {
      await switchStore(ownerUserId);
    } catch {
      // The store context surfaces the failure; keep the switcher closed.
    }
  };

  return (
    <div ref={wrapRef} className="relative min-w-0 shrink">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Current store: ${current?.name ?? 'Unknown'}. Change store`}
        className="flex max-w-[9.5rem] shrink items-center gap-2 min-h-[44px] rounded-full border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-3 py-2 text-sm font-medium text-coal dark:text-[#F5F0E6] transition hover:bg-bone-deep dark:hover:bg-[#26221D] disabled:opacity-60 sm:max-w-[13rem] sm:px-3"
      >
        {switching ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo2-dark dark:text-[#9DB4FF]" />
        ) : (
          <Building2 className="h-4 w-4 shrink-0 text-indigo2-dark dark:text-[#9DB4FF]" />
        )}
        <span className="min-w-0 flex-1 truncate text-left">{current?.name ?? 'Store'}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-coal-faint dark:text-[#9A917F]" />
      </button>

      {open && (
        <ul
          role="listbox"
          aria-label="Stores"
          className="absolute left-0 z-50 mt-2 w-[min(18rem,calc(100vw-2rem))] overflow-hidden rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] py-1 shadow-soft"
        >
          {stores.map((store) => {
            const selected = store.owner_user_id === current?.owner_user_id;
            return (
              <li key={store.owner_user_id} role="option" aria-selected={selected}>
                <button
                  type="button"
                  onClick={() => void choose(store.owner_user_id)}
                  className="flex min-h-[44px] w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-bone dark:hover:bg-[#171512]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-coal dark:text-[#F5F0E6]">{storeLabel(store)}</span>
                    <span className="block truncate text-xs capitalize text-coal-soft dark:text-[#C9C0AE]">
                      {store.role === 'owner' ? 'You own this store' : 'Manager access'}
                    </span>
                  </span>
                  {selected && <Check className="h-4 w-4 shrink-0 text-indigo2-dark dark:text-[#9DB4FF]" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
