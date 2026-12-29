import { useState } from 'react';
import type { IncidentDto } from '@homelink/contracts';
import { LatencyChart } from '../components/LatencyChart';
import { Badge, EmptyState, ErrorState, LoadMore, LoadingState, PageHeader, PermissionDenied, RefreshProblem, Section, cx } from '../components/ui';
import { dateTime, duration, ms, relativeTime } from '../lib/format';
import { useCurrentHousehold } from '../lib/household';
import { useGateways, useIncidents, useNetworkSummary, useTelemetry } from '../lib/queries';

export const INCIDENT_LABELS: Record<IncidentDto['kind'], { title: string; explain: string }> = {
  gateway_offline: { title: 'Gateway offline', explain: 'The gateway stopped reporting to Home Link. Its power, its connection or the agent may be down.' },
  internet_outage: { title: 'Internet outage', explain: 'The gateway could not reach any of the test servers on the internet.' },
  dns_failure: { title: 'DNS failure', explain: 'The gateway could not look up names. Websites may fail to load even though the link is up.' },
  latency_degraded: { title: 'High latency', explain: 'Connections took longer than 250 ms to set up. Calls and games may feel laggy.' },
  packet_loss: { title: 'Probe loss', explain: 'At least 20% of test connections failed. Pages may stall or retry.' },
};

const WINDOWS = [
  { hours: 6, label: '6 h' },
  { hours: 24, label: '24 h' },
  { hours: 72, label: '3 days' },
  { hours: 168, label: '7 days' },
];

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div>
      <p className="eyebrow">{label}</p>
      <p className="num mt-1 text-2xl font-semibold tracking-tight">{value}</p>
      {detail && <p className="mt-0.5 text-xs text-muted">{detail}</p>}
    </div>
  );
}

export function NetworkPage() {
  const { householdId, household, can } = useCurrentHousehold();
  const [hours, setHours] = useState(24);
  const summary = useNetworkSummary(householdId, hours);
  const telemetry = useTelemetry(householdId, hours);
  const incidents = useIncidents(householdId);
  const gateways = useGateways(householdId);

  if (household && !can('network.read')) return <PermissionDenied what="Network history" who="household members" />;
  if (summary.isPending) return <LoadingState label="Loading network history" />;
  if (summary.isLoadingError) return <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />;
  const s = summary.data;
  const gwName = (id: string) => gateways.data?.find((g) => g.id === id)?.name ?? 'Gateway';

  return (
    <>
      <PageHeader
        eyebrow={household?.name}
        title="Network history"
        actions={
          <div role="group" aria-label="Time window" className="flex gap-1 rounded-xl border border-line/15 p-1">
            {WINDOWS.map((w) => (
              <button
                key={w.hours}
                aria-pressed={hours === w.hours}
                onClick={() => setHours(w.hours)}
                className={cx('min-h-[36px] rounded-lg px-3 text-sm', hours === w.hours ? 'bg-accent/20 text-ink' : 'text-muted hover:text-ink')}
              >
                {w.label}
              </button>
            ))}
          </div>
        }
      />

      <RefreshProblem query={summary} />
      {s.reports === 0 ? (
        <EmptyState title="No measurements in this window">
          History appears once a gateway reports. Each report is a real measurement taken by the gateway; nothing is estimated.
        </EmptyState>
      ) : (
        <div className="grid gap-4 lg:grid-cols-12">
          <Section className="grid grid-cols-2 gap-6 md:grid-cols-4 lg:col-span-12">
            <Stat
              label="Internet availability"
              value={s.availabilityPct == null ? '—' : `${s.availabilityPct.toFixed(s.availabilityPct >= 99.95 ? 0 : 1)}%`}
              detail={`${s.reachableReports} of ${s.reports} checks reached the internet`}
            />
            <Stat label="Median latency" value={ms(s.medianLatencyMs)} detail="TCP connect time to test servers" />
            <Stat label="Incidents" value={String(s.incidents)} detail={s.openIncidents ? `${s.openIncidents} still open` : 'None open'} />
            <Stat label="Last successful check" value={relativeTime(s.lastSuccessfulCheckAt)} detail={s.lastCheckAt ? `Last check ${relativeTime(s.lastCheckAt)}` : undefined} />
          </Section>
          <Section className="lg:col-span-12" title="Latency" eyebrow={`Last ${WINDOWS.find((w) => w.hours === hours)?.label}`}>
            {telemetry.isPending ? (
              <div className="h-44 animate-pulse rounded-xl bg-surface/10" />
            ) : telemetry.isLoadingError ? (
              <p className="text-sm text-bad">Could not load latency history.</p>
            ) : (
              <LatencyChart points={telemetry.data} />
            )}
            <p className="mt-3 text-xs text-muted">
              Availability means the gateway could reach the internet test servers. It does not prove every device or every Wi-Fi room
              had a good connection.
            </p>
          </Section>
        </div>
      )}

      <Section className="mt-4" eyebrow="Incidents" title="Outages and degradations">
        {incidents.isPending ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : incidents.isLoadingError ? (
          <p className="text-sm text-bad">Could not load incidents.</p>
        ) : incidents.data.items.length === 0 ? (
          <p className="text-sm text-muted">No incidents recorded. Incidents are kept for 180 days.</p>
        ) : (
          <ol className="divide-y divide-line/10">
            {incidents.data.items.map((i) => (
              <li key={i.id} className="grid gap-1 py-3 md:grid-cols-[1fr_auto] md:items-center">
                <div>
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {INCIDENT_LABELS[i.kind].title}
                    {i.endedAt ? <Badge tone="ok">Recovered</Badge> : <Badge tone="bad">Ongoing</Badge>}
                  </p>
                  <p className="text-sm text-muted">
                    {gwName(i.gatewayId)} · {INCIDENT_LABELS[i.kind].explain}
                    {i.peakValue != null && i.kind === 'latency_degraded' && ` Peak ${Math.round(i.peakValue)} ms.`}
                    {i.peakValue != null && i.kind === 'packet_loss' && ` Peak ${Math.round(i.peakValue)}% loss.`}
                  </p>
                </div>
                <p className="text-sm text-muted">
                  <time dateTime={i.startedAt}>{dateTime(i.startedAt)}</time>
                  {' · '}
                  {i.endedAt ? `lasted ${duration(i.durationSec)}` : `for ${duration(Math.round((Date.now() - new Date(i.startedAt).getTime()) / 1000))}`}
                </p>
              </li>
            ))}
          </ol>
        )}
        <LoadMore list={incidents} />
      </Section>
    </>
  );
}
