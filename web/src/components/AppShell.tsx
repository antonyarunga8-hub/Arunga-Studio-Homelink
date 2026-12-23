import { NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useHouseholds } from '../lib/queries';
import { useTheme } from '../lib/theme';
import { Wordmark } from './Logo';
import { cx } from './ui';

const NAV = [
  { to: '', label: 'Overview', end: true },
  { to: 'devices', label: 'Devices' },
  { to: 'gateways', label: 'Gateways' },
  { to: 'activity', label: 'Activity' },
  { to: 'settings', label: 'Settings' },
];

export function AppShell() {
  const { householdId = '' } = useParams();
  const households = useHouseholds();
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const current = households.data?.find((h) => h.id === householdId);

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
                Your role: <span className="capitalize">{current.role}</span>
              </p>}
          </div>
        )}
        <nav aria-label="Household" className="-mx-1 flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
          {NAV.map((n) => (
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
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto hidden flex-col gap-2 border-t border-line/10 pt-4 text-sm md:flex">
          <p className="truncate text-muted" title={user?.email}>
            {user?.displayName}
          </p>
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
        <Outlet />
      </main>
    </div>
  );
}
