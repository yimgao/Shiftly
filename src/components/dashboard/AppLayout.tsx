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
import ThemeToggle from '@/components/ThemeToggle';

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
      <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-coal-faint dark:text-[#9A917F]" />
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search employees, shifts…"
        aria-label="Search employees"
        className="w-full rounded-full min-h-[44px] border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] py-2 pl-10 pr-9 text-sm text-coal dark:text-[#F5F0E6] outline-none transition placeholder:text-coal-faint dark:placeholder:text-[#9A917F] focus:border-indigo2 focus:ring-2 focus:ring-indigo2/25"
      />
      {query && (
        <button
          onClick={() => setQuery('')}
          aria-label="Clear search"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full text-coal-faint dark:text-[#9A917F] transition hover:bg-bone-deep dark:hover:bg-[#26221D] hover:text-coal dark:hover:text-[#F5F0E6]"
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
    <div className="border-t border-bone-line dark:border-[#35302A] px-4 py-4">
      {/* The account card. The avatar opens the profile; store settings is a
          row inside the same card so the whole account area is one place.
          Owners only — a manager has no store settings to open. */}
      <div className="overflow-hidden rounded-card border border-bone-line dark:border-[#35302A] bg-bone-deep dark:bg-[#26221D]">
        <NavLink
          to="/app/profile"
          onClick={onNavigate}
          className="group flex min-h-[44px] items-center gap-3 p-3 transition hover:bg-white/60 dark:hover:bg-[#211E1A]/60"
          aria-label="Open your profile"
          title="Open your profile"
        >
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-indigo2-dark text-xs font-bold text-white">
            {initials}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold text-coal dark:text-[#F5F0E6]" title={label}>
              {label}
            </span>
            <span className="block truncate text-[11px] text-coal-soft dark:text-[#C9C0AE]">{storeName}</span>
          </span>
          <ChevronRight
            className="h-4 w-4 flex-shrink-0 text-coal-faint dark:text-[#9A917F] transition group-hover:translate-x-0.5 group-hover:text-indigo2-dark dark:group-hover:text-[#9DB4FF]"
            aria-hidden="true"
          />
        </NavLink>

        {role === 'owner' && (
          <NavLink
            to="/app/settings"
            onClick={onNavigate}
            className="group flex min-h-[44px] items-center gap-3 border-t border-bone-line dark:border-[#35302A] px-3 py-2.5 transition hover:bg-white/60 dark:hover:bg-[#211E1A]/60"
            aria-label="Store settings"
            title="Store settings"
          >
            <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-white dark:bg-[#211E1A] text-indigo2-dark dark:text-[#9DB4FF]">
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold text-coal dark:text-[#F5F0E6]">Store settings</span>
              <span className="block truncate text-[11px] text-coal-soft dark:text-[#C9C0AE]">
                Team, access and store details
              </span>
            </span>
            <ChevronRight
              className="h-4 w-4 flex-shrink-0 text-coal-faint dark:text-[#9A917F] transition group-hover:translate-x-0.5 group-hover:text-indigo2-dark dark:group-hover:text-[#9DB4FF]"
              aria-hidden="true"
            />
          </NavLink>
        )}
      </div>
      <button
        type="button"
        onClick={handleSignOut}
        className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] py-2 text-xs font-bold text-coal dark:text-[#F5F0E6] transition hover:bg-bone-deep dark:hover:bg-[#26221D]"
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
    <div className="flex min-h-screen overflow-x-clip bg-bone dark:bg-[#171512] font-sans text-coal dark:text-[#F5F0E6]">
      {sidebarOpen && (
        <div
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-coal/50 backdrop-blur-xs lg:hidden"
        />
      )}

      <aside
        id="app-sidebar"
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-bone-line dark:border-[#35302A] bg-bone dark:bg-[#171512] text-coal dark:text-[#F5F0E6] transition-transform duration-200 lg:z-40 lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center gap-2.5 px-6">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo2-dark">
            <HomeIcon className="h-5 w-5 text-white" />
          </span>
          <span className="font-display text-lg font-bold">Shiftly</span>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
            className="ml-auto flex h-11 w-11 items-center justify-center rounded-lg text-coal-soft dark:text-[#C9C0AE] transition hover:bg-bone-deep dark:hover:bg-[#26221D] hover:text-coal dark:hover:text-[#F5F0E6] lg:hidden"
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
                `flex min-h-[44px] items-center gap-3 rounded-full px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-indigo2-soft dark:bg-[#2A3358] font-semibold text-indigo2-dark dark:text-[#9DB4FF]'
                    : 'text-coal-soft dark:text-[#C9C0AE] hover:bg-bone-deep dark:hover:bg-[#26221D] hover:text-coal dark:hover:text-[#F5F0E6]'
                }`
              }
            >
              <item.icon className="h-[18px] w-[18px]" />
              {item.label}
              {item.label === 'Quick Start' && remaining > 0 && (
                <span className="ml-auto rounded-full bg-ember-soft dark:bg-[#3A2A1E] px-2 py-0.5 text-[11px] font-bold text-ember-deep dark:text-[#FFB37E]">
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
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-bone-line dark:border-[#35302A] bg-bone/90 dark:bg-[#171512]/90 px-4 backdrop-blur sm:gap-4 sm:px-6">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={sidebarOpen}
            aria-controls="app-sidebar"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-2 text-coal-soft dark:text-[#C9C0AE] transition hover:bg-bone-deep dark:hover:bg-[#26221D] lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <SearchBar />
          <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
            <StoreSwitcher />
            <ThemeToggle />
            <button
              aria-label="Notifications"
              className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-bone-line dark:border-[#35302A] bg-white dark:bg-[#211E1A] p-2.5 text-coal-soft dark:text-[#C9C0AE] transition hover:bg-bone-deep dark:hover:bg-[#26221D]"
            >
              <Bell className="h-5 w-5" />
              <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-ember" />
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
