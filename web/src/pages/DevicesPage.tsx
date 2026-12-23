import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { DEVICE_CATEGORIES, type DeviceDto } from '@homelink/contracts';
import { Badge, Button, EmptyState, ErrorState, Glass, LoadingState, PageHeader, StatusDot, cx } from '../components/ui';
import { CATEGORY_LABELS, dateTime, relativeTime } from '../lib/format';
import { useDevices, useHouseholds, useUpdateDevice } from '../lib/queries';

type Filter = 'all' | 'online' | 'offline' | 'unnamed';

function signalLabel(dbm: number | null) {
  if (dbm == null) return null;
  if (dbm >= -60) return { text: 'Strong', tone: 'ok' as const };
  if (dbm >= -70) return { text: 'Fair', tone: 'warn' as const };
  return { text: 'Weak', tone: 'bad' as const };
}

export function DevicesPage() {
  const { householdId = '' } = useParams();
  const devices = useDevices(householdId);
  const household = useHouseholds().data?.find((h) => h.id === householdId);
  const canEdit = household?.permissions.includes('devices.update') ?? false;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<string | null>(null);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (devices.data ?? []).filter((d) => {
      if (filter === 'online' && !d.online) return false;
      if (filter === 'offline' && d.online) return false;
      if (filter === 'unnamed' && d.label) return false;
      if (!q) return true;
      return [d.displayName, d.hostname, d.ipv4, d.mac].some((v) => v?.toLowerCase().includes(q));
    });
  }, [devices.data, query, filter]);

  if (devices.isPending) return <LoadingState label="Loading devices" />;
  if (devices.isError) return <ErrorState error={devices.error} onRetry={() => void devices.refetch()} />;

  const active = list.find((d) => d.id === selected) ?? null;
  const simulated = devices.data.some((d) => d.source === 'simulated');

  return (
    <>
      <PageHeader eyebrow={household?.name} title="Connected devices" actions={simulated ? <Badge tone="warn">Simulated development data</Badge> : undefined} />
      {devices.data.length === 0 ? (
        <EmptyState title="No devices observed yet">Devices appear here once a paired gateway reports them.</EmptyState>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
          <Glass className="p-4 md:p-5">
            <div className="mb-4 flex flex-wrap gap-3">
              <label className="min-w-[200px] flex-1">
                <span className="sr-only">Search devices</span>
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name, IP or MAC"
                  className="min-h-[44px] w-full rounded-xl border border-line/20 bg-surface/5 px-3.5 text-sm text-ink placeholder:text-muted/70"
                />
              </label>
              <div role="group" aria-label="Filter devices" className="flex gap-1 rounded-xl border border-line/15 p-1">
                {(['all', 'online', 'offline', 'unnamed'] as Filter[]).map((f) => (
                  <button
                    key={f}
                    aria-pressed={filter === f}
                    onClick={() => setFilter(f)}
                    className={cx('rounded-lg px-3 py-1.5 text-sm capitalize', filter === f ? 'bg-accent/20 text-ink' : 'text-muted hover:text-ink')}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
            <ul className="divide-y divide-line/10" aria-label="Devices">
              {list.map((d) => {
                const sig = signalLabel(d.signalDbm);
                return (
                  <li key={d.id}>
                    <button
                      onClick={() => setSelected(d.id)}
                      aria-current={selected === d.id || undefined}
                      className={cx(
                        'grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 rounded-xl px-2 py-3 text-left transition hover:bg-surface/10',
                        selected === d.id && 'bg-accent/10',
                      )}
                    >
                      <StatusDot tone={d.online ? 'ok' : 'neutral'} label={d.online ? 'Online' : 'Offline'} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{d.displayName}</span>
                        <span className="block truncate font-mono text-xs text-muted">
                          {d.ipv4 ?? 'no IP'} · {d.mac}
                        </span>
                      </span>
                      <span className="flex flex-col items-end gap-1 text-xs text-muted">
                        <span>{d.connection === 'wifi' ? `Wi-Fi${d.band ? ` ${d.band}` : ''}` : d.connection === 'ethernet' ? 'Ethernet' : 'Link unknown'}</span>
                        {sig && <Badge tone={sig.tone}>{sig.text}</Badge>}
                      </span>
                    </button>
                  </li>
                );
              })}
              {list.length === 0 && <li className="py-6 text-center text-sm text-muted">No devices match.</li>}
            </ul>
          </Glass>
          {active ? <DeviceDetail key={active.id} device={active} householdId={householdId} canEdit={canEdit} /> : (
            <Glass className="hidden p-6 text-sm text-muted xl:block">Select a device to see its details.</Glass>
          )}
        </div>
      )}
    </>
  );
}

function DeviceDetail({ device, householdId, canEdit }: { device: DeviceDto; householdId: string; canEdit: boolean }) {
  const update = useUpdateDevice(householdId);
  const [label, setLabel] = useState(device.label ?? '');
  const [category, setCategory] = useState(device.category);
  const dirty = label.trim() !== (device.label ?? '') || category !== device.category;

  return (
    <Glass className="p-6" aria-labelledby="device-title">
      <p className="eyebrow">Device</p>
      <h2 id="device-title" className="mt-1 text-xl font-semibold tracking-tight">
        {device.displayName}
      </h2>
      <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-sm">
        <dt className="text-muted">Status</dt>
        <dd>{device.online ? 'Online now' : `Offline · last seen ${relativeTime(device.lastSeenAt)}`}</dd>
        <dt className="text-muted">Reported hostname</dt>
        <dd className="break-all">{device.hostname ?? 'Not reported'}</dd>
        <dt className="text-muted">IPv4</dt>
        <dd className="font-mono">{device.ipv4 ?? '—'}</dd>
        <dt className="text-muted">MAC</dt>
        <dd className="font-mono">
          {device.mac}
          {device.macMasked && <span className="ml-2 text-xs text-muted">(masked for your role)</span>}
        </dd>
        <dt className="text-muted">Signal</dt>
        <dd>{device.signalDbm != null ? `${device.signalDbm} dBm` : 'Not reported'}</dd>
        <dt className="text-muted">Category</dt>
        <dd>
          {CATEGORY_LABELS[device.category]}
          <span className="ml-2 text-xs text-muted">{device.categorySource === 'user' ? '(set by household)' : '(not identified)'}</span>
        </dd>
        <dt className="text-muted">First seen</dt>
        <dd>{dateTime(device.firstSeenAt)}</dd>
        <dt className="text-muted">Data source</dt>
        <dd className="capitalize">{device.source.replace(/_/g, ' ')}</dd>
      </dl>
      <p className="mt-4 text-xs text-muted">
        Home Link does not guess what a device is from its MAC address. Name and categorise it yourself.
      </p>

      {canEdit && (
        <form
          className="mt-6 grid gap-3 border-t border-line/10 pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            update.mutate({ id: device.id, label: label.trim() ? label.trim() : null, category });
          }}
        >
          <label className="text-sm font-medium" htmlFor="device-label">
            Name
          </label>
          <input
            id="device-label"
            value={label}
            maxLength={60}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Living room TV"
            className="min-h-[44px] rounded-xl border border-line/20 bg-surface/5 px-3.5 text-sm text-ink"
          />
          <label className="text-sm font-medium" htmlFor="device-category">
            Category
          </label>
          <select
            id="device-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as DeviceDto['category'])}
            className="min-h-[44px] rounded-xl border border-line/20 bg-surface/5 px-3 text-sm text-ink"
          >
            {DEVICE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
          {update.isError && <p role="alert" className="text-sm text-bad">{update.error.message}</p>}
          {update.isSuccess && !dirty && <p role="status" className="text-sm text-ok">Saved.</p>}
          <Button type="submit" disabled={!dirty} busy={update.isPending}>
            Save changes
          </Button>
        </form>
      )}
    </Glass>
  );
}
