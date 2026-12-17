import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Home as HomeIcon,
  Rocket,
  CalendarDays,
  ListChecks,
  Users,
  Bell,
  Search,
  X,
  LogOut,
  Menu,
  ChevronRight,
  Settings2,
  LayoutDashboard,
} from 'lucide-react';
import { useAuth } from '@/lib/useAuth';
import { useStore } from '@/lib/useStore';
import { useQuickStartSteps } from '@/lib/quickStart';
import { SearchProvider } from '@/lib/search';
import { useSearch } from '@/lib/useSearch';
import StoreSwitcher from '@/components/dashboard/StoreSwitcher';
import TrialCard from '@/components/dashboard/TrialCard';
import InvitationPrompt from '@/components/dashboard/InvitationPrompt';

const navItems = [
  { to: '/app/overview', label: 'Overview', icon: LayoutDashboard },
  { to: '/app/quick-start', label: 'Quick Start', icon: Rocket },
  { to: '/app/schedule', label: 'Schedule', icon: CalendarDays },
  { to: '/app/checklists', label: 'Checklists', icon: ListChecks },
  { to: '/app/team', label: 'Team', icon: Users },
  // Profile and Store settings are intentionally absent here: the account
  // avatar in the sidebar footer is the single entry point to both.
];

function SearchBar() {
  const { query, setQuery } = useSearch();

  return (
    <div className="relative w-full max-w-sm min-w-0 flex-1 sm:flex-none">
      <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search employees, shifts…"
        aria-label="Search employees"
        className="w-full rounded-full border border-ink-100 bg-[#F7F8FA] py-2 pl-10 pr-9 text-sm outline-none transition focus:border-brand-400 focus:bg-white focus:ring-2 focus:ring-brand-500/15"
      />
      {query && (
        <button
          onClick={() => setQuery('')}
          aria-label="Clear search"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

function AccountFooter({ onNavigate }: { onNavigate?: () => void }) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  const label = user?.email ?? 'Guest';
  const initials = user?.email ? user.email.slice(0, 2).toUpperCase() : 'GU';
  const { role, activeStore } = useStore();
  const storeName = activeStore
    ? `${activeStore.name} · ${activeStore.role === 'owner' ? 'Owner' : 'Manager'}`
    : role === 'manager'
      ? 'Shared store · Manager'
      : 'Your store · Owner';

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="border-t border-white/10 px-4 py-4">
      {/* The account card. The avatar opens the profile; store settings is a
          row inside the same card so the whole account area is one place.
          Owners only — a manager has no store settings to open. */}
      <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.04]">
        <NavLink
          to="/app/profile"
          onClick={onNavigate}
          className="group flex items-center gap-3 p-3 transition hover:bg-white/5"
          aria-label="Open your profile"
          title="Open your profile"
        >
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-coral-500 text-xs font-bold">
            {initials}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold text-white" title={label}>
              {label}
            </span>
            <span className="block truncate text-[11px] text-brand-200">{storeName}</span>
          </span>
          <ChevronRight
            className="h-4 w-4 flex-shrink-0 text-brand-200/70 transition group-hover:translate-x-0.5 group-hover:text-white"
            aria-hidden="true"
          />
        </NavLink>

        {role === 'owner' && (
          <NavLink
            to="/app/settings"
            onClick={onNavigate}
            className="group flex items-center gap-3 border-t border-white/10 px-3 py-2.5 transition hover:bg-white/5"
            aria-label="Store settings"
            title="Store settings"
          >
            <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-white/10 text-white">
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold text-white">Store settings</span>
              <span className="block truncate text-[11px] text-brand-200">
                Team, access and store details
              </span>
            </span>
            <ChevronRight
              className="h-4 w-4 flex-shrink-0 text-brand-200/70 transition group-hover:translate-x-0.5 group-hover:text-white"
              aria-hidden="true"
            />
          </NavLink>
        )}
      </div>
      <button
        type="button"
        onClick={handleSignOut}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-white/10 py-2 text-xs font-bold text-white transition hover:bg-white/20"
      >
        <LogOut className="h-3.5 w-3.5" />
        Sign out
      </button>
    </div>
  );
}

function Shell() {
  const { remaining, refresh } = useQuickStartSteps();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { pathname } = useLocation();

  // The badge must reflect edits made on other pages (a new employee, a
  // published week). AppLayout stays mounted across routes, so refresh its
  // data snapshot whenever the manager navigates.
  const didMount = useRef(false);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    if (!didMount.current) {
      didMount.current = true;
      return;
    }
    void refreshRef.current().catch(() => undefined);
  }, [pathname]);

  return (
    <div className="flex min-h-screen overflow-x-clip bg-[#F7F8FA] font-sans text-ink-800">
      {sidebarOpen && (
        <div
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-ink-950/50 backdrop-blur-xs lg:hidden"
        />
      )}

      <aside
        id="app-sidebar"
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-brand-900 text-white transition-transform duration-200 lg:z-40 lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center gap-2.5 px-6">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10">
            <HomeIcon className="h-5 w-5 text-white" />
          </span>
          <span className="font-display text-lg font-bold">Shiftly</span>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
            className="ml-auto rounded-lg p-1.5 text-brand-200 transition hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="mt-4 flex-1 space-y-1 px-3">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-white/15 text-white'
                    : 'text-brand-100 hover:bg-white/5 hover:text-white'
                }`
              }
            >
              <item.icon className="h-[18px] w-[18px]" />
              {item.label}
              {item.label === 'Quick Start' && remaining > 0 && (
                <span className="ml-auto rounded-full bg-coral-500 px-2 py-0.5 text-[11px] font-bold">
                  {remaining}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <TrialCard />

        <AccountFooter onNavigate={() => setSidebarOpen(false)} />
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col lg:ml-64">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-ink-100 bg-white/80 px-4 backdrop-blur sm:gap-4 sm:px-6">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={sidebarOpen}
            aria-controls="app-sidebar"
            className="rounded-xl border border-ink-100 p-2 text-ink-600 transition hover:bg-ink-50 lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <SearchBar />
          <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
            <StoreSwitcher />
            <button
              aria-label="Notifications"
              className="relative shrink-0 rounded-full border border-ink-100 p-2.5 text-ink-500 transition hover:bg-ink-50"
            >
              <Bell className="h-5 w-5" />
              <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-coral-500" />
            </button>
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>

      {/* Sits outside the scrolling content so it is reachable from any page. */}
      <InvitationPrompt />
    </div>
  );
}

export default function AppLayout() {
  return (
    <SearchProvider>
      <Shell />
    </SearchProvider>
  );
}
