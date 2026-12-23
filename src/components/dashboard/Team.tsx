import { useMemo, useState } from 'react';
import { Plus, Trash2, X, Pencil, Users, SearchX, Link2, Check } from 'lucide-react';
import { useDashboard, AVATAR_COLORS, avatarColorClass, makeAccessToken, type Employee } from '@/lib/dashboard';
import { useSearch } from '@/lib/useSearch';
import { matchesEmployee } from '@/lib/searchUtils';
import { useStore } from '@/lib/useStore';
import { markStaffLinkShared, staffLinkScope } from '@/lib/quickStart';

type Draft = { id: string | null; name: string; role: string; color: string };

const emptyDraft: Draft = { id: null, name: '', role: '', color: AVATAR_COLORS[0] };

export default function Team() {
  const { data, update, uid, loading: dataLoading, error: dataError } = useDashboard();
  const { ownerUserId } = useStore();
  const { query, isEmpty } = useSearch();
  const shareScope = staffLinkScope(ownerUserId);
  const [showModal, setShowModal] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const visibleEmployees = useMemo(
    () => data.employees.filter((e) => matchesEmployee(e, query)),
    [data.employees, query]
  );

  const openAdd = () => {
    setDraft({ ...emptyDraft, color: AVATAR_COLORS[data.employees.length % AVATAR_COLORS.length] });
    setError('');
    setShowModal(true);
  };

  const openEdit = (id: string) => {
    const emp = data.employees.find((e) => e.id === id);
    if (!emp) return;
    setDraft({ id: emp.id, name: emp.name, role: emp.role, color: avatarColorClass(emp.color) });
    setError('');
    setShowModal(true);
  };

  const save = () => {
    if (!draft.name.trim() || !draft.role.trim()) {
      setError('Please enter a name and a role.');
      return;
    }
    update((d) => {
      if (draft.id) {
        return {
          ...d,
          employees: d.employees.map((e) =>
            e.id === draft.id
              ? { ...e, name: draft.name.trim(), role: draft.role.trim(), color: draft.color }
              : e
          ),
        };
      }
      return {
        ...d,
        employees: [
          ...d.employees,
          { id: uid(), name: draft.name.trim(), role: draft.role.trim(), color: draft.color, accessToken: makeAccessToken() },
        ],
      };
    });
    setShowModal(false);
  };

  const remove = (id: string) =>
    update((d) => ({
      ...d,
      employees: d.employees.filter((e) => e.id !== id),
      shifts: d.shifts.filter((s) => s.employeeId !== id),
    }));

  const copyStaffLink = async (emp: Employee) => {
    const url = `${window.location.origin}/staff/${emp.accessToken}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        // Fallback for browsers without the async clipboard API.
        const field = document.createElement('textarea');
        field.value = url;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        field.select();
        document.execCommand('copy');
        document.body.removeChild(field);
      }
      setCopiedId(emp.id);
      setCopiedUrl(url);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === emp.id ? null : prev));
        setCopiedUrl((prev) => (prev === url ? null : prev));
      }, 2000);
    } catch {
      // Clipboard blocked (insecure context / permissions) — surface the URL
      // on screen so it can still be copied by hand.
      setCopiedId(emp.id);
      setCopiedUrl(url);
    }
    // Copying a portal link counts as sharing it, even if the clipboard API
    // was blocked and the manager has to copy the visible URL manually.
    markStaffLinkShared(shareScope);
  };

  if (dataLoading || dataError) return <section className="rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-6 shadow-soft"><p role={dataError ? 'alert' : 'status'} className="text-sm text-coal dark:text-[#F5F0E6]">{dataError || 'Loading store data…'}</p>{dataError && <button onClick={() => window.location.reload()} className="mt-4 rounded-xl bg-indigo2-dark px-4 py-2 text-sm font-semibold text-white">Reload store data</button>}</section>;

  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-coal dark:text-[#F5F0E6]">Team</h1>
          <p className="mt-0.5 text-sm text-coal-soft dark:text-[#C9C0AE]">
            {isEmpty
              ? `${data.employees.length} employee${data.employees.length !== 1 ? 's' : ''}`
              : `${visibleEmployees.length} of ${data.employees.length} employee${data.employees.length !== 1 ? 's' : ''} matching “${query.trim()}”`}
          </p>
        </div>
        <button
          onClick={openAdd}
          className="flex min-h-[44px] items-center gap-2 rounded-full bg-indigo2-dark px-5 py-2.5 text-sm font-bold text-white transition hover:bg-indigo2-dark/90 active:scale-95"
        >
          <Plus className="h-4 w-4" /> Add employee
        </button>
      </div>

      <div className="mt-6 rounded-card border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] shadow-soft">
        {visibleEmployees.length === 0 ? (
          <div className="flex flex-col items-center py-16 text-center">
            {isEmpty ? (
              <>
                <span className="flex h-14 w-14 items-center justify-center rounded-card bg-pastel-info dark:bg-[#232A44]">
                  <Users className="h-7 w-7 text-indigo2-dark dark:text-[#9DB4FF]" />
                </span>
                <p className="mt-4 font-display font-bold text-coal dark:text-[#F5F0E6]">No team members yet</p>
                <p className="mt-1 text-sm text-coal-soft dark:text-[#C9C0AE]">
                  Add your first employee to start scheduling.
                </p>
                <button
                  onClick={openAdd}
                  className="mt-5 min-h-[44px] rounded-full bg-indigo2-dark px-5 py-2.5 text-sm font-bold text-white"
                >
                  Add employee
                </button>
              </>
            ) : (
              <>
                <span className="flex h-14 w-14 items-center justify-center rounded-card bg-bone dark:bg-[#171512]">
                  <SearchX className="h-7 w-7 text-coal-soft dark:text-[#C9C0AE]" />
                </span>
                <p className="mt-4 font-display font-bold text-coal dark:text-[#F5F0E6]">No matches found</p>
                <p className="mt-1 text-sm text-coal-soft dark:text-[#C9C0AE]">
                  No team member matches “{query.trim()}”. Try a different name or role.
                </p>
              </>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-bone-line dark:divide-[#35302A]">
            {visibleEmployees.map((emp) => {
              const shiftCount = data.shifts.filter((s) => s.employeeId === emp.id).length;
              return (
                <li key={emp.id} className="group flex items-center gap-4 px-6 py-4">
                  <span
                    className={`flex h-11 w-11 items-center justify-center rounded-full text-xs font-bold ${avatarColorClass(emp.color)}`}
                  >
                    {emp.name
                      .split(' ')
                      .map((n) => n[0])
                      .join('')
                      .slice(0, 2)
                      .toUpperCase()}
                  </span>
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-coal dark:text-[#F5F0E6]">{emp.name}</p>
                    <p className="text-xs text-coal-soft dark:text-[#C9C0AE]">{emp.role}</p>
                  </div>
                  <span className="hidden rounded-full bg-bone dark:bg-[#171512] px-3 py-1 text-xs font-semibold text-coal-soft dark:text-[#C9C0AE] sm:block">
                    {shiftCount} shift{shiftCount !== 1 ? 's' : ''}
                  </span>
                  <button
                    onClick={() => void copyStaffLink(emp)}
                    className={`flex items-center gap-1.5 min-h-[44px] rounded-lg px-2.5 py-2 text-xs font-bold transition ${
                      copiedId === emp.id
                        ? 'bg-pastel-info dark:bg-[#232A44] text-indigo2-dark dark:text-[#9DB4FF]'
                        : 'text-coal-soft dark:text-[#C9C0AE] hover:bg-pastel-info dark:hover:bg-[#232A44] hover:text-indigo2-dark dark:hover:text-[#9DB4FF]'
                    }`}
                    aria-label={`Copy staff link for ${emp.name}`}
                    title={`Copy staff link for ${emp.name}`}
                  >
                    {copiedId === emp.id ? (
                      <>
                        <Check className="h-4 w-4" />
                        Copied!
                      </>
                    ) : (
                      <>
                        <Link2 className="h-4 w-4" />
                        <span className="hidden sm:inline">Copy Staff Link</span>
                        <span className="sm:hidden">Link</span>
                      </>
                    )}
                  </button>
                  <button
                    onClick={() => openEdit(emp.id)}
                    className="flex h-11 w-11 items-center justify-center rounded-lg text-coal-soft dark:text-[#C9C0AE] transition hover:bg-pastel-info dark:hover:bg-[#232A44] hover:text-indigo2-dark dark:hover:text-[#9DB4FF]"
                    aria-label={`Edit ${emp.name}`}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => remove(emp.id)}
                    className="flex h-11 w-11 items-center justify-center rounded-lg text-coal-soft dark:text-[#C9C0AE] transition hover:bg-ember-soft dark:hover:bg-[#3A2A1E] hover:text-ember-deep dark:hover:text-[#FFB37E]"
                    aria-label={`Remove ${emp.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {copiedUrl && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-50 flex w-[min(92vw,28rem)] -translate-x-1/2 items-center gap-3 rounded-card border border-indigo2-soft dark:border-[#2A3358] bg-white dark:bg-[#211E1A] px-4 py-3 shadow-soft"
        >
          <Check className="h-4 w-4 shrink-0 text-indigo2-dark dark:text-[#9DB4FF]" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-coal dark:text-[#F5F0E6]">Staff link copied</p>
            <p className="truncate text-[11px] text-coal-soft dark:text-[#C9C0AE]">{copiedUrl}</p>
          </div>
        </div>
      )}

      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-coal/50 p-4 backdrop-blur-sm"
          onClick={() => setShowModal(false)}
        >
          <div
            className="w-full max-w-md rounded-plate bg-white dark:bg-[#211E1A] p-7 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-coal dark:text-[#F5F0E6]">
                {draft.id ? 'Edit employee' : 'Add employee'}
              </h3>
              <button
                onClick={() => setShowModal(false)}
                className="rounded-full p-1.5 text-coal-soft dark:text-[#C9C0AE] transition hover:bg-bone dark:hover:bg-[#171512]"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label htmlFor="emp-name" className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                  Name
                </label>
                <input
                  id="emp-name"
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Ava Martinez"
                  className="w-full rounded-xl border border-bone-line dark:border-[#35302A] px-3.5 py-2.5 text-sm outline-none transition focus:border-indigo2-dark focus:ring-2 focus:ring-indigo2/30"
                />
              </div>
              <div>
                <label htmlFor="emp-role" className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">
                  Role
                </label>
                <input
                  id="emp-role"
                  type="text"
                  value={draft.role}
                  onChange={(e) => setDraft((p) => ({ ...p, role: e.target.value }))}
                  placeholder="Barista"
                  className="w-full rounded-xl border border-bone-line dark:border-[#35302A] px-3.5 py-2.5 text-sm outline-none transition focus:border-indigo2-dark focus:ring-2 focus:ring-indigo2/30"
                />
              </div>
              <div>
                <span className="mb-1.5 block text-sm font-semibold text-coal dark:text-[#F5F0E6]">Color</span>
                <div className="flex gap-2">
                  {AVATAR_COLORS.map((c) => (
                    <button
                      key={c}
                      onClick={() => setDraft((p) => ({ ...p, color: c }))}
                      aria-label={`Pick color ${c}`}
                      className={`h-11 w-11 rounded-full transition ${c} ${
                        draft.color === c
                          ? 'ring-2 ring-coal dark:ring-[#F5F0E6] ring-offset-2 dark:ring-offset-[#211E1A]'
                          : 'opacity-60 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
              </div>
              {error && (
                <p className="rounded-xl bg-ember-soft dark:bg-[#3A2A1E] px-4 py-3 text-sm font-medium text-ember-deep dark:text-[#FFB37E]">
                  {error}
                </p>
              )}
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setShowModal(false)}
                className="min-h-[44px] rounded-full border border-bone-line dark:border-[#35302A] px-5 py-2.5 text-sm font-semibold text-coal dark:text-[#F5F0E6] transition hover:bg-bone dark:hover:bg-[#171512]"
              >
                Cancel
              </button>
              <button
                onClick={save}
                className="min-h-[44px] rounded-full bg-indigo2-dark px-6 py-2.5 text-sm font-bold text-white transition hover:bg-indigo2-dark/90 active:scale-95"
              >
                {draft.id ? 'Save changes' : 'Add employee'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
