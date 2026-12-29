import { Link, useParams } from 'react-router-dom';
import type { GatewayDto } from '@homelink/contracts';
import { HealthRing } from '../components/HealthRing';
import { LatencyChart } from '../components/LatencyChart';
import { Badge, ButtonLink, DevDataBanner, EmptyState, ErrorState, Glass, LoadingState, PageHeader, RefreshProblem, StatusDot } from '../components/ui';
import { duration, ms, relativeTime } from '../lib/format';
import { useOverview, useTelemetry } from '../lib/queries';

export const gatewayTone = (s: GatewayDto['status']) =>
  s === 'online' ? 'ok' : s === 'stale' ? 'warn' : s === 'offline' ? 'bad' : 'neutral';

function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div>
      <p className="eyebrow">{label}</p>
      <p className="num mt-1 text-2xl font-semibold tracking-tight">{value}</p>
      {detail && <p className="mt-0.5 text-xs text-muted">{detail}</p>}
    </div>
  );
}

export function OverviewPage() {
  const { householdId = '' } = useParams();
  const overview = useOverview(householdId);
  const telemetry = useTelemetry(householdId);

  if (overview.isPending) return <LoadingState label="Loading network overview" />;
  if (overview.isLoadingError) return <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />;
  const o = overview.data;
  const canPair = o.household.permissions.includes('gateways.enroll');

  if (o.gateways.length === 0) {
    return (
      <>
        <PageHeader eyebrow={o.household.name} title="Network overview" />
        <EmptyState
          title="No gateway connected yet"
          action={
            canPair ? (
              <ButtonLink to="gateways?pair=1">Pair a gateway</ButtonLink>
            ) : undefined
          }
        >
          Home Link reads your network through a gateway agent running on your router or a small Linux device. Nothing is shown until
          a gateway sends real measurements.
          {!canPair && ' Ask the household owner to pair one.'}
        </EmptyState>
      </>
    );
  }

  const latest = o.latest;
  return (
    <>
      <PageHeader
        eyebrow={o.household.name}
        title="Network overview"
        actions={<p className="text-sm text-muted">Last report {relativeTime(latest?.observedAt)}</p>}
      />
      <RefreshProblem query={overview} />
      {o.hasDevelopmentData && <DevDataBanner />}
      {latest?.isStale && (
        <div role="status" className="mb-6 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm">
          The latest telemetry is out of date. Values below show the last known state, not the current one.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        <Glass className="flex flex-col gap-6 p-6 sm:flex-row sm:items-center lg:col-span-7">
          <HealthRing health={o.health} />
          <div className="min-w-0">
            <p className="eyebrow">Network health</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight">
              {o.health.status === 'healthy' && 'Everything looks good'}
              {o.health.status === 'degraded' && 'Your connection is degraded'}
              {o.health.status === 'down' && 'Internet is unreachable'}
              {o.health.status === 'unknown' && 'Health cannot be confirmed'}
            </h2>
            <ul className="mt-3 grid gap-1.5 text-sm text-muted">
              {o.health.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <details className="mt-3 text-xs text-muted">
              <summary className="cursor-pointer hover:text-ink">How is this calculated?</summary>
              <p className="mt-2 max-w-prose">
                Starts at 100. Probe loss deducts 1.5 points per percent (max 40), median latency above 100 ms deducts 1 point per 10 ms
                (max 30), and a DNS failure deducts 25. No internet reachability scores 0. Telemetry older than 5 minutes is not scored.
              </p>
            </details>
          </div>
        </Glass>

        <Glass className="grid grid-cols-2 gap-6 p-6 lg:col-span-5">
          <Metric label="Latency" value={ms(latest?.medianLatencyMs)} detail="Median TCP connect" />
          <Metric label="Probe loss" value={latest ? `${Math.round(latest.packetLossPct)}%` : '—'} detail="Failed probes" />
          <Metric label="DNS" value={latest ? (latest.dnsOk ? 'Resolving' : 'Failing') : '—'} detail={latest?.dnsLatencyMs != null ? ms(latest.dnsLatencyMs) : undefined} />
          <Metric label="Gateway uptime" value={duration(latest?.gatewayUptimeSec)} detail={latest?.gatewayUptimeSec == null ? 'Not reported' : undefined} />
        </Glass>

        <Glass className="p-6 lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">Internet latency · last 24 hours</h2>
            <span className="text-xs text-muted">Dots mark failed probes</span>
          </div>
          {telemetry.isPending ? (
            <div className="h-44 animate-pulse rounded-xl bg-surface/10" />
          ) : telemetry.isLoadingError ? (
            <p className="text-sm text-bad">Could not load history.</p>
          ) : (
            <LatencyChart points={telemetry.data} />
          )}
        </Glass>

        <div className="grid gap-4 lg:col-span-4">
          <Glass className="p-6">
            <div className="flex items-start justify-between">
              <p className="eyebrow">Devices</p>
              {o.devices.source === 'simulated' && <Badge tone="warn">Simulated</Badge>}
            </div>
            <p className="num mt-2 text-4xl font-semibold tracking-tight">
              {o.devices.online}
              <span className="text-lg font-medium text-muted"> / {o.devices.total} online</span>
              {o.devices.unknown > 0 && (
                <span className="mt-1 block text-xs font-normal text-muted">{o.devices.unknown} not confirmed: no recent device list from the gateway.</span>
              )}
            </p>
            <Link to="devices" className="mt-3 inline-block text-sm font-medium text-accent underline-offset-4 hover:underline">
              Explore devices
            </Link>
          </Glass>
          <Glass className="p-6">
            <p className="eyebrow mb-3">Gateways</p>
            <ul className="grid gap-3">
              {o.gateways.map((g) => (
                <li key={g.id} className="flex min-w-0 items-start gap-2.5">
                  <span className="mt-2">
                    <StatusDot tone={gatewayTone(g.status)} pulse={g.status === 'online'} label={g.status} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium" title={g.name}>
                      {g.name}
                    </span>
                    <span className="block text-xs text-muted">
                      <span className="capitalize">{g.status}</span> · {relativeTime(g.lastSeenAt)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </Glass>
        </div>
      </div>
    </>
  );
}
