import { useState } from 'react';
import type { AdminUserDto } from '@homelink/contracts';
import { Wordmark } from '../components/Logo';
import { Badge, Button, ButtonLink, Dialog, EmptyState, ErrorState, InlineError, Input, LoadMore, LoadingState, Section, cx } from '../components/ui';
import { useAuth } from '../lib/auth';
import { dateTime, duration, relativeTime } from '../lib/format';
import {
  useAdminAudit,
  useAdminGateways,
  useAdminHouseholds,
  useAdminOverview,
  useAdminRunJob,
  useAdminSetUserStatus,
  useAdminUsers,
} from '../lib/queries';

type Tab = 'overview' | 'users' | 'households' | 'gateways' | 'audit';
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Service health' },
  { id: 'users', label: 'Users' },
  { id: 'households', label: 'Households' },
  { id: 'gateways', label: 'Gateways' },
  { id: 'audit', label: 'Security & audit' },
];

const COUNT_LABELS: Record<string, string> = {
  users: 'Users',
  disabledUsers: 'Disabled users',
  households: 'Households',
  gateways: 'Active gateways',
  gatewaysOnline: 'Gateways online',
  openIncidents: 'Open incidents',
  queuedCommands: 'Commands in flight',
  failedCommands24h: 'Failed commands (24 h)',
  securityEvents24h: 'Denied/failed actions (24 h)',
};

function Overview({ isAdmin }: { isAdmin: boolean }) {
  const o = useAdminOverview(true);
  const run = useAdminRunJob();
  if (o.isPending) return <LoadingState label="Loading service health" />;
  if (o.isError) return <ErrorState error={o.error} onRetry={() => void o.refetch()} />;
  const d = o.data;
  return (
    <div className="grid gap-4">
      <Section eyebrow={`Updated ${relativeTime(d.generatedAt)}`} title="Platform">
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
          {Object.entries(d.counts).map(([k, v]) => (
            <div key={k}>
              <dt className="eyebrow">{COUNT_LABELS[k] ?? k}</dt>
              <dd className="num mt-1 text-2xl font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section eyebrow="This API instance" title="System">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">Database</dt>
            <dd>{d.system.database === 'up' ? <Badge tone="ok">Connected</Badge> : <Badge tone="bad">Down</Badge>}</dd>
            <dt className="text-muted">Uptime</dt>
            <dd>{duration(d.system.uptimeSec)}</dd>
            <dt className="text-muted">Memory</dt>
            <dd>
              {d.system.rssMb} MB resident · {d.system.heapUsedMb} MB heap
            </dd>
            <dt className="text-muted">Node.js</dt>
            <dd>{d.system.nodeVersion}</dd>
            {Object.entries(d.metrics)
              .filter(([k]) => k !== 'startedAt')
              .map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted">{k.replace(/([A-Z])/g, ' $1').toLowerCase()}</dt>
                  <dd className="num">{String(v)}</dd>
                </div>
              ))}
          </dl>
          <p className="mt-3 text-xs text-muted">Counters reset when the API restarts (Render Free instances sleep when idle).</p>
        </Section>
        <Section eyebrow="Configuration" title="Feature configuration (read-only)">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {Object.entries(d.config).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted">{k}</dt>
                <dd className="font-mono text-xs">{String(v)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-muted">Changed only through the deployment's environment variables, never from this console.</p>
        </Section>
      </div>
      <Section eyebrow="Background jobs" title="Jobs">
        <ul className="divide-y divide-line/10">
          {d.jobs.map((j) => (
            <li key={j.name} className="grid gap-2 py-3 text-sm md:grid-cols-[1fr_auto] md:items-center">
              <div>
                <p className="font-mono">{j.name}</p>
                <p className="text-muted">
                  Every {j.intervalSec}s · {j.runs} runs · {j.failures} failures · last {relativeTime(j.lastFinishedAt)}
                  {j.lastDurationMs != null && ` (${j.lastDurationMs} ms)`}
                </p>
                {j.lastError && <p className="text-bad">Last error: {j.lastError}</p>}
              </div>
              {isAdmin && (
                <Button variant="ghost" busy={run.isPending && run.variables === j.name} disabled={j.running} onClick={() => run.mutate(j.name)}>
                  Run now
                </Button>
              )}
            </li>
          ))}
        </ul>
        <InlineError error={run.error} />
      </Section>
    </div>
  );
}

function Users({ isAdmin }: { isAdmin: boolean }) {
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const users = useAdminUsers(search, true);
  const setStatus = useAdminSetUserStatus();
  const [target, setTarget] = useState<AdminUserDto | null>(null);
  const [reason, setReason] = useState('');
  return (
    <Section title="Users" eyebrow="Account administration">
      <form
        className="mb-4 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q.trim());
        }}
      >
        <Input label="Search by email or name" name="q" value={q} onChange={(e) => setQ(e.target.value)} className="min-w-[240px] flex-1" hint="Searches are recorded in the audit log." />
        <Button type="submit" className="mb-[1.6rem]">
          Search
        </Button>
      </form>
      {users.isPending ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : users.isLoadingError ? (
        <InlineError error={users.error} />
      ) : users.data.items.length === 0 ? (
        <p className="text-sm text-muted">No users found.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="py-2 font-medium">User</th>
                <th className="font-medium">Status</th>
                <th className="font-medium">Households</th>
                <th className="font-medium">Last sign-in</th>
                <th className="font-medium">Created</th>
                {isAdmin && <th className="sr-only">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line/10">
              {users.data.items.map((u) => (
                <tr key={u.id}>
                  <td className="py-2.5">
                    <span className="block font-medium">{u.displayName}</span>
                    <span className="block text-muted">{u.email}</span>
                  </td>
                  <td>
                    <span className="flex flex-wrap gap-1">
                      <Badge tone={u.status === 'active' ? 'ok' : 'bad'}>{u.status}</Badge>
                      {u.platformRole !== 'none' && <Badge tone="accent">{u.platformRole}</Badge>}
                      {!u.emailVerified && <Badge>unverified</Badge>}
                      {u.lockedUntil && new Date(u.lockedUntil) > new Date() && <Badge tone="warn">locked</Badge>}
                    </span>
                  </td>
                  <td className="num">{u.householdCount}</td>
                  <td>{relativeTime(u.lastLoginAt)}</td>
                  <td>{dateTime(u.createdAt)}</td>
                  {isAdmin && (
                    <td className="text-right">
                      <Button
                        variant={u.status === 'active' ? 'danger' : 'ghost'}
                        className="min-h-[36px]"
                        onClick={() => {
                          setReason('');
                          setTarget(u);
                        }}
                      >
                        {u.status === 'active' ? 'Disable' : 'Re-enable'}
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <LoadMore list={users} />
      {target && (
        <Dialog
          title={`${target.status === 'active' ? 'Disable' : 'Re-enable'} ${target.email}?`}
          onClose={() => setTarget(null)}
          actions={
            <>
              <Button variant="ghost" onClick={() => setTarget(null)} autoFocus>
                Cancel
              </Button>
              <Button
                variant="danger"
                busy={setStatus.isPending}
                disabled={reason.trim().length < 3}
                onClick={async () => {
                  await setStatus.mutateAsync({ id: target.id, status: target.status === 'active' ? 'disabled' : 'active', reason: reason.trim() });
                  setTarget(null);
                }}
              >
                Confirm
              </Button>
            </>
          }
        >
          {target.status === 'active' ? 'They are signed out everywhere and cannot sign in until re-enabled.' : 'They will be able to sign in again.'}
          <div className="mt-4 text-ink">
            <Input label="Reason (recorded in the audit log)" name="reason" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
            <InlineError error={setStatus.error} />
          </div>
        </Dialog>
      )}
    </Section>
  );
}

function Households() {
  const h = useAdminHouseholds(true);
  return (
    <Section title="Households" eyebrow="Inventory">
      <p className="mb-4 text-sm text-muted">Household names and counts only. Platform staff cannot see devices, telemetry or members' network data.</p>
      {h.isPending ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : h.isLoadingError ? (
        <InlineError error={h.error} />
      ) : (
        <ul className="divide-y divide-line/10 text-sm">
          {h.data.items.map((x) => (
            <li key={x.id} className="flex flex-wrap justify-between gap-2 py-2.5">
              <span>
                <span className="font-medium">{x.name}</span> {x.status === 'deleted' && <Badge tone="bad">deleted</Badge>}
              </span>
              <span className="text-muted">
                {x.memberCount} members · {x.gatewayCount} gateways · created {dateTime(x.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <LoadMore list={h} />
    </Section>
  );
}

function Gateways() {
  const g = useAdminGateways(true);
  return (
    <Section title="Gateways" eyebrow="Fleet health">
      {g.isPending ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : g.isLoadingError ? (
        <InlineError error={g.error} />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            {g.data.first.versions.map((v) => (
              <Badge key={v.version ?? 'unknown'}>
                agent {v.version ?? 'unknown'}: {v.count}
              </Badge>
            ))}
          </div>
          <ul className="divide-y divide-line/10 text-sm">
            {g.data.items.map((x) => (
              <li key={x.id} className="flex flex-wrap justify-between gap-2 py-2.5">
                <span className="font-mono text-xs">
                  {x.id} · {x.kind} · {x.platform ?? 'unknown'}
                </span>
                <span className="flex flex-wrap items-center gap-2 text-muted">
                  <Badge tone={x.status === 'online' ? 'ok' : x.status === 'offline' ? 'bad' : 'neutral'}>{x.status}</Badge>
                  {x.updateAvailable && <Badge tone="accent">update available</Badge>}
                  {x.bufferedReports ? <Badge tone="warn">{x.bufferedReports} buffered</Badge> : null}
                  seen {relativeTime(x.lastSeenAt)}
                </span>
              </li>
            ))}
          </ul>
          <LoadMore list={g} />
        </>
      )}
    </Section>
  );
}

function Audit() {
  const [category, setCategory] = useState<'security' | 'admin' | 'all'>('security');
  const a = useAdminAudit(category, true);
  return (
    <Section
      title="Security & audit events"
      actions={
        <div role="group" aria-label="Category" className="flex gap-1 rounded-xl border border-line/15 p-1">
          {(['security', 'admin', 'all'] as const).map((c) => (
            <button key={c} aria-pressed={category === c} onClick={() => setCategory(c)} className={cx('rounded-lg px-3 py-1.5 text-sm capitalize', category === c ? 'bg-accent/20' : 'text-muted')}>
              {c}
            </button>
          ))}
        </div>
      }
    >
      <p className="mb-3 text-xs text-muted">Household actions show the actor type only; details are visible for platform actions.</p>
      {a.isPending ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : a.isLoadingError ? (
        <InlineError error={a.error} />
      ) : a.data.items.length === 0 ? (
        <p className="text-sm text-muted">No events.</p>
      ) : (
        <ol className="divide-y divide-line/10 text-sm">
          {a.data.items.map((e) => (
            <li key={e.id} className="grid gap-1 py-2.5 md:grid-cols-[1fr_auto]">
              <span>
                <span className="font-mono text-xs">{e.action}</span> <span className="text-muted">by {e.actorLabel}</span>
                {e.outcome !== 'success' && (
                  <Badge tone={e.outcome === 'denied' ? 'warn' : 'bad'} className="ml-2">
                    {e.outcome}
                  </Badge>
                )}
              </span>
              <time className="text-muted" dateTime={e.at}>
                {dateTime(e.at)}
              </time>
            </li>
          ))}
        </ol>
      )}
      <LoadMore list={a} />
    </Section>
  );
}

export function AdminPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('overview');
  const role = user?.platformRole ?? 'none';
  const isAdmin = role === 'admin';

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Wordmark />
          <Badge tone="accent">Platform {role}</Badge>
        </div>
        <ButtonLink to="/" variant="ghost">
          Back to Home Link
        </ButtonLink>
      </header>
      {role === 'none' ? (
        <EmptyState title="Platform administration">This area is for ArungaStudio operators. Your account does not have a platform role.</EmptyState>
      ) : (
        <>
          <nav aria-label="Admin sections" className="mb-4 flex gap-1 overflow-x-auto">
            {TABS.map((t) => (
              <button
                key={t.id}
                aria-current={tab === t.id ? 'page' : undefined}
                onClick={() => setTab(t.id)}
                className={cx('min-h-[40px] shrink-0 rounded-xl px-3 text-sm font-medium', tab === t.id ? 'bg-accent/15 text-ink' : 'text-muted hover:bg-surface/10')}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <main id="main" className="animate-rise">
            {tab === 'overview' && <Overview isAdmin={isAdmin} />}
            {tab === 'users' && <Users isAdmin={isAdmin} />}
            {tab === 'households' && <Households />}
            {tab === 'gateways' && <Gateways />}
            {tab === 'audit' && <Audit />}
          </main>
        </>
      )}
    </div>
  );
}
