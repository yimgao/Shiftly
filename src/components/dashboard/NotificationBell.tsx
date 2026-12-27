import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Loader2, Megaphone } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  AnnouncementError,
  listStoreAnnouncements,
  type StoreAnnouncement,
} from '@/lib/announcements';

/**
 * The header notification bell. It surfaces the store's announcements:
 * drafts and expired notices stay visible here so a manager can find
 * something they started and never published, and published notices show
 * how many of the team have read them.
 *
 * The bell is a shortcut into the Announcements page, not a separate inbox:
 * every action (publish, edit, delete) lives on that page.
 */
export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<StoreAnnouncement[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await listStoreAnnouncements());
    } catch (err) {
      setError(err instanceof AnnouncementError ? err.message : 'Could not load notifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Load on the first open so the badge is cheap to render but still fresh.
  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  // Close on an outside click or Escape, so the panel never traps the page.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const drafts = items.filter((item) => item.status === 'draft');
  const live = items.filter((item) => item.status === 'published' && !item.isExpired);
  const unreadByTeam = live.filter((item) => item.readCount === 0);
  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        aria-label="Notifications"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((prev) => !prev)}
        className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-2.5 text-coal-soft dark:text-[#C9C0AE] transition hover:bg-bone-deep dark:hover:bg-[#26221D]"
      >
        <Bell className="h-5 w-5" />
        {drafts.length > 0 && (
          <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-ember" />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 top-full z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] shadow-card"
        >
          <div className="flex items-center gap-2 border-b border-bone-line dark:border-[#35302A] px-4 py-3">
            <Megaphone className="h-4 w-4 text-indigo2-dark dark:text-[#9DB4FF]" aria-hidden="true" />
            <h2 className="text-sm font-bold">Announcements</h2>
            {unreadByTeam.length > 0 && (
              <span className="rounded-full bg-ember-soft dark:bg-[#3A2A1E] px-2 py-0.5 text-[11px] font-bold text-ember-deep dark:text-[#FFB37E]">
                {unreadByTeam.length} unread
              </span>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto">
            {loading ? (
              <p role="status" className="flex items-center gap-2 px-4 py-6 text-sm text-coal-soft dark:text-[#C9C0AE]">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Loading…
              </p>
            ) : error ? (
              <p role="alert" className="px-4 py-6 text-sm text-ember-deep dark:text-[#FFB37E]">
                {error}
              </p>
            ) : items.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-coal-soft dark:text-[#C9C0AE]">
                No announcements yet.
              </p>
            ) : (
              <ul className="divide-y divide-bone-line dark:divide-[#35302A]">
                {items.slice(0, 8).map((item) => (
                  <li key={item.id} className="px-4 py-3">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                          {item.title}
                        </p>
                        <p className="mt-0.5 text-xs text-coal-soft dark:text-[#C9C0AE]">
                          {item.status === 'draft'
                            ? 'Draft — not visible to the team yet'
                            : item.isExpired
                              ? 'Expired'
                              : item.readCount === 0
                                ? 'Nobody has read this yet'
                                : `Read by ${item.readCount}`}
                        </p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-bone-line dark:border-[#35302A] px-4 py-2.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/app/announcements');
              }}
              className="min-h-[44px] w-full rounded-full text-sm font-bold text-indigo2-dark dark:text-[#9DB4FF] transition hover:bg-bone-deep dark:hover:bg-[#26221D]"
            >
              Manage announcements
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
