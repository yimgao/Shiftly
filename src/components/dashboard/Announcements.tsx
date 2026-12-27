import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Bell,
  CalendarClock,
  Check,
  Loader2,
  Megaphone,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import {
  AnnouncementError,
  createStoreAnnouncement,
  deleteStoreAnnouncement,
  listStoreAnnouncements,
  toLocalInputValue,
  updateStoreAnnouncement,
  type AnnouncementStatus,
  type StoreAnnouncement,
} from '@/lib/announcements';
import { useStore } from '@/lib/useStore';

type Draft = {
  id: string | null;
  title: string;
  body: string;
  status: AnnouncementStatus;
  expiresAt: string;
};

const EMPTY_DRAFT: Draft = {
  id: null,
  title: '',
  body: '',
  status: 'published',
  expiresAt: '',
};

const card = 'rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] shadow-soft';
const input =
  'min-h-[44px] w-full rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] px-3 py-2 text-sm text-coal dark:text-[#F5F0E6] outline-none focus:border-indigo2-dark focus:ring-2 focus:ring-indigo2/30 disabled:opacity-50';

/** "Expires in 3 days" style label for the manager list. */
function expiryLabel(announcement: StoreAnnouncement): string | null {
  if (!announcement.expiresAt) return null;
  const date = new Date(announcement.expiresAt);
  if (Number.isNaN(date.getTime())) return null;
  return `Expires ${date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })}`;
}

function statusLabel(announcement: StoreAnnouncement): { text: string; className: string } {
  if (announcement.status === 'draft') {
    return { text: 'Draft', className: 'bg-bone-deep dark:bg-[#26221D] text-coal-soft dark:text-[#C9C0AE]' };
  }
  if (announcement.isExpired) {
    return { text: 'Expired', className: 'bg-ember-soft dark:bg-[#3A2A1E] text-ember-deep dark:text-[#FFB37E]' };
  }
  return { text: 'Published', className: 'bg-indigo2-dark text-white' };
}

export default function Announcements() {
  const { activeStore, role } = useStore();
  const [announcements, setAnnouncements] = useState<StoreAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [editing, setEditing] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setAnnouncements(await listStoreAnnouncements());
    } catch (err) {
      setError(err instanceof AnnouncementError ? err.message : 'Could not load announcements.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Switching stores must swap the list, not leave the old store's rows on
  // screen.
  useEffect(() => {
    setDraft(EMPTY_DRAFT);
    setEditing(false);
    setConfirmDeleteId(null);
    setMessage('');
  }, [activeStore?.owner_user_id]);

  const sorted = useMemo(() => {
    return [...announcements].sort((a, b) => {
      // Drafts first, then live, then expired; newest first inside each group.
      const rank = (item: StoreAnnouncement) =>
        item.status === 'draft' ? 0 : item.isExpired ? 2 : 1;
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [announcements]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const title = draft.title.trim();
    if (!title) {
      setError('A title is required.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage('');
    try {
      const expiresAt = draft.expiresAt
        ? new Date(draft.expiresAt).toISOString()
        : null;
      if (draft.id) {
        await updateStoreAnnouncement(draft.id, {
          title,
          body: draft.body,
          status: draft.status,
          expiresAt,
        });
        setMessage('Announcement updated.');
      } else {
        await createStoreAnnouncement({
          title,
          body: draft.body,
          status: draft.status,
          expiresAt,
        });
        setMessage(draft.status === 'draft' ? 'Draft saved.' : 'Announcement published.');
      }
      setDraft(EMPTY_DRAFT);
      setEditing(false);
      await load();
    } catch (err) {
      setError(err instanceof AnnouncementError ? err.message : 'Could not save the announcement.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setMessage('');
    try {
      await deleteStoreAnnouncement(id);
      setConfirmDeleteId(null);
      setMessage('Announcement deleted.');
      await load();
    } catch (err) {
      setError(err instanceof AnnouncementError ? err.message : 'Could not delete the announcement.');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (announcement: StoreAnnouncement) => {
    setEditing(true);
    setError(null);
    setMessage('');
    setDraft({
      id: announcement.id,
      title: announcement.title,
      body: announcement.body,
      status: announcement.status,
      expiresAt: toLocalInputValue(announcement.expiresAt),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelEdit = () => {
    setEditing(false);
    setDraft(EMPTY_DRAFT);
  };

  const publishDraft = async (announcement: StoreAnnouncement) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setMessage('');
    try {
      await updateStoreAnnouncement(announcement.id, {
        title: announcement.title,
        body: announcement.body,
        status: 'published',
        expiresAt: announcement.expiresAt,
      });
      setMessage('Announcement published.');
      await load();
    } catch (err) {
      setError(err instanceof AnnouncementError ? err.message : 'Could not publish the announcement.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-coal dark:text-[#F5F0E6]">
          Announcements
        </h1>
        <p className="mt-2 text-sm text-coal-soft dark:text-[#C9C0AE]">
          Post a notice for{' '}
          <span className="font-semibold text-coal dark:text-[#F5F0E6]">
            {activeStore?.name ?? 'this store'}
          </span>
          . Everyone on your team sees it in their staff portal as soon as it is published.
        </p>
      </header>

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-xl bg-ember-soft dark:bg-[#3A2A1E] p-4 text-sm text-ember-deep dark:text-[#FFB37E]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      {message && (
        <p role="status" className="rounded-xl bg-pastel-info dark:bg-[#232A44] p-4 text-sm text-indigo2-dark dark:text-[#9DB4FF]">
          {message}
        </p>
      )}

      <section className={`${card} p-6`}>
        <div className="flex items-center gap-2">
          <Megaphone className="h-5 w-5 text-indigo2-dark dark:text-[#9DB4FF]" aria-hidden="true" />
          <h2 className="font-display text-lg font-bold">
            {editing ? 'Edit announcement' : 'New announcement'}
          </h2>
        </div>

        <form onSubmit={(event) => void save(event)} className="mt-5 space-y-4">
          <div>
            <label htmlFor="announcement-title" className="block text-sm font-semibold">
              Title
            </label>
            <input
              id="announcement-title"
              type="text"
              required
              maxLength={140}
              value={draft.title}
              disabled={busy}
              onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
              placeholder="Kitchen closed this Monday"
              className={`${input} mt-1`}
            />
          </div>

          <div>
            <label htmlFor="announcement-body" className="block text-sm font-semibold">
              Message
            </label>
            <textarea
              id="announcement-body"
              rows={4}
              maxLength={2000}
              value={draft.body}
              disabled={busy}
              onChange={(event) => setDraft((prev) => ({ ...prev, body: event.target.value }))}
              placeholder="Share the details your team needs to know."
              className="mt-1 block w-full resize-y rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-3 text-sm text-coal dark:text-[#F5F0E6] outline-none focus:border-indigo2-dark focus:ring-2 focus:ring-indigo2/30 disabled:opacity-50"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="announcement-status" className="block text-sm font-semibold">
                Visibility
              </label>
              <select
                id="announcement-status"
                value={draft.status}
                disabled={busy}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, status: event.target.value as AnnouncementStatus }))
                }
                className={`${input} mt-1`}
              >
                <option value="published">Published — visible to everyone</option>
                <option value="draft">Draft — only you can see it</option>
              </select>
            </div>
            <div>
              <label htmlFor="announcement-expiry" className="block text-sm font-semibold">
                Expires <span className="text-xs font-normal text-coal-soft dark:text-[#C9C0AE]">(optional)</span>
              </label>
              <input
                id="announcement-expiry"
                type="datetime-local"
                value={draft.expiresAt}
                disabled={busy}
                onChange={(event) => setDraft((prev) => ({ ...prev, expiresAt: event.target.value }))}
                className={`${input} mt-1`}
              />
              <p className="mt-1 text-xs text-coal-soft dark:text-[#C9C0AE]">
                Leave empty to keep it visible until you remove it.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={busy || !draft.title.trim()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-indigo2-dark px-5 py-2 text-sm font-bold text-white transition hover:bg-indigo2-dark/90 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
              {editing ? 'Save changes' : draft.status === 'draft' ? 'Save draft' : 'Publish'}
            </button>
            {editing && (
              <button
                type="button"
                onClick={cancelEdit}
                disabled={busy}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-bone-line dark:border-[#35302A] px-5 py-2 text-sm font-bold text-coal-soft dark:text-[#C9C0AE]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                Cancel
              </button>
            )}
          </div>
        </form>
      </section>

      <section className={`${card} p-6`}>
        <div className="flex items-center gap-2">
          <Bell className="h-5 w-5 text-indigo2-dark dark:text-[#9DB4FF]" aria-hidden="true" />
          <h2 className="font-display text-lg font-bold">Posted announcements</h2>
          <button
            type="button"
            disabled={busy || loading}
            onClick={() => void load()}
            className="ml-auto min-h-[44px] text-sm font-semibold text-indigo2-dark dark:text-[#9DB4FF]"
          >
            Refresh
          </button>
        </div>

        {loading ? (
          <p role="status" className="mt-4 flex items-center gap-2 text-sm text-coal-soft dark:text-[#C9C0AE]">
            <Loader2 className="h-4 w-4 animate-spin text-indigo2-dark dark:text-[#9DB4FF]" aria-hidden="true" />
            Loading announcements…
          </p>
        ) : sorted.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-bone-line dark:border-[#35302A] p-6 text-center text-sm text-coal-soft dark:text-[#C9C0AE]">
            Nothing posted yet. Your first announcement will appear here and in every staff portal.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {sorted.map((announcement) => {
              const status = statusLabel(announcement);
              const expiry = expiryLabel(announcement);
              return (
                <li
                  key={announcement.id}
                  className="rounded-xl border border-bone-line dark:border-[#35302A] p-4"
                >
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-coal dark:text-[#F5F0E6]">
                          {announcement.title}
                        </h3>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${status.className}`}
                        >
                          {status.text}
                        </span>
                      </div>
                      {announcement.body && (
                        <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-coal-soft dark:text-[#C9C0AE]">
                          {announcement.body}
                        </p>
                      )}
                      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-coal-soft dark:text-[#C9C0AE]">
                        {expiry && (
                          <span className="inline-flex items-center gap-1">
                            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                            {expiry}
                          </span>
                        )}
                        <span>
                          {announcement.readCount === 0
                            ? 'Not read yet'
                            : `Read by ${announcement.readCount}`}
                        </span>
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {announcement.status === 'draft' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void publishDraft(announcement)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-indigo2-dark px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Publish
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => startEdit(announcement)}
                        aria-label={`Edit ${announcement.title}`}
                        className="flex h-11 w-11 items-center justify-center rounded-full text-coal-soft dark:text-[#C9C0AE] transition hover:bg-bone-deep dark:hover:bg-[#26221D] disabled:opacity-50"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      {confirmDeleteId === announcement.id ? (
                        <span className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void remove(announcement.id)}
                            className="min-h-[44px] rounded-full bg-ember-deep px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[44px] px-2 text-xs font-semibold text-coal-soft dark:text-[#C9C0AE]"
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(announcement.id)}
                          aria-label={`Delete ${announcement.title}`}
                          className="flex h-11 w-11 items-center justify-center rounded-full text-ember-deep dark:text-[#FFB37E] transition hover:bg-ember-soft dark:hover:bg-[#3A2A1E] disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {role === 'owner' && (
        <p className="text-xs text-coal-soft dark:text-[#C9C0AE]">
          Managers of this store can read and post announcements too.
        </p>
      )}
    </div>
  );
}
