import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ROLE_LABELS, type Permission } from '@homelink/contracts';
import { useAuth } from '../lib/auth';
import { useHouseholds, useNotifications } from '../lib/queries';
import { useTheme } from '../lib/theme';
import { Wordmark } from './Logo';
import { ButtonLink, cx, EmptyState, ErrorState } from './ui';

const NAV: { to: string; label: string; end?: boolean; needs?: Permission }[] = [
  { to: '', label: 'Overview', end: true },
  { to: 'network', label: 'Network history', needs: 'network.read' },
  { to: 'diagnostics', label: 'Diagnostics', needs: 'network.read' },
  { to: 'devices', label: 'Devices', needs: 'devices.read' },
  { to: 'gateways', label: 'Gateways', needs: 'gateways.read' },
  { to: 'members', label: 'Members', needs: 'members.read' },
  { to: 'notifications', label: 'Notifications' },
  { to: 'activity', label: 'Activity', needs: 'audit.read' },
  { to: 'settings', label: 'Settings' },
];

function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

export function AppShell() {
  const online = useOnline();
  const { householdId = '' } = useParams();
  const households = useHouseholds();
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const current = households.data?.find((h) => h.id === householdId);
  const unread = useNotifications(householdId, true).data?.first.unread ?? 0;
  const nav = NAV.filter((n) => !n.needs || current?.permissions.includes(n.needs));
  const navRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  // On phones the menu scrolls sideways: keep the current page visible in it.
  useEffect(() => {
    const el = navRef.current;
    const active = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (el && active) el.scrollLeft += active.getBoundingClientRect().left - el.getBoundingClientRect().left - 16;
  }, [pathname, nav.length]);

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1400px] flex-col gap-4 px-4 py-4 md:flex-row md:gap-6 md:px-6 md:py-6">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-white">
        Skip to content
      </a>
      <aside className="glass flex shrink-0 flex-col gap-5 p-4 md:sticky md:top-6 md:h-[calc(100dvh-3rem)] md:w-60">
        <Wordmark />
        {households.data && households.data.length > 0 && (
          <div>
            <label htmlFor="household" className="eyebrow mb-1.5 block">
              Household
            </label>
            <select
              id="household"
              value={householdId}
              onChange={(e) => navigate(`/h/${e.target.value}`)}
              className="min-h-[44px] w-full rounded-xl border border-line/20 bg-surface/5 px-3 text-sm text-ink"
            >
              {households.data.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
            {current && <p className="mt-1.5 text-xs text-muted">
                Your role: {ROLE_LABELS[current.role]}
              </p>}
          </div>
        )}
        <nav ref={navRef} aria-label="Household" className="-mx-1 flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
          {nav.map((n) => (
            <NavLink
              key={n.label}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                cx(
                  'flex min-h-[40px] shrink-0 items-center rounded-xl px-3 text-sm font-medium transition',
                  isActive ? 'bg-accent/15 text-ink shadow-[inset_2px_0_0_rgb(var(--accent))]' : 'text-muted hover:bg-surface/10 hover:text-ink',
                )
              }
            >
              {n.label}
              {n.to === 'notifications' && unread > 0 && (
                <span className="ml-auto rounded-full bg-accent px-1.5 text-xs font-semibold text-white" aria-label={`${unread} unread`}>
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line/10 pt-3 text-sm md:mt-auto md:flex-col md:items-start md:pt-4">
          <Link to="account" className="truncate text-muted hover:text-ink" title={user?.email}>
            {user?.displayName} · Account
          </Link>
          {user && user.platformRole !== 'none' && (
            <Link to="/admin" className="text-muted hover:text-ink">
              Platform admin
            </Link>
          )}
          <div className="flex gap-2">
            <button onClick={toggle} className="rounded-lg px-2 py-1.5 text-muted hover:bg-surface/10 hover:text-ink" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}>
              {theme === 'dark' ? 'Light' : 'Dark'} theme
            </button>
            <button onClick={() => void logout()} className="rounded-lg px-2 py-1.5 text-muted hover:bg-surface/10 hover:text-ink">
              Sign out
            </button>
          </div>
        </div>
      </aside>
      <main id="main" className="min-w-0 flex-1 animate-rise" tabIndex={-1}>
        {!online && (
          <div role="status" className="mb-4 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm">
            You are offline. Showing the last data loaded; it will refresh when your connection returns.
          </div>
        )}
        {households.isLoadingError ? (
          <ErrorState error={households.error} onRetry={() => void households.refetch()} />
        ) : households.data && !current ? (
          <EmptyState title="This household is not available" action={<ButtonLink to="/">Go to your households</ButtonLink>}>
            It may have been deleted, or you may no longer be a member.
          </EmptyState>
        ) : (
          <Outlet />
        )}
      </main>
    </div>
  );
}
