import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { DEVICE_CATEGORIES, type DeviceDto } from '@homelink/contracts';
import { Badge, Button, Dialog, EmptyState, ErrorState, Glass, LoadingState, PageHeader, RefreshProblem, StatusDot, cx } from '../components/ui';
import { CATEGORY_LABELS, dateTime, relativeTime } from '../lib/format';
import { useDevice, useDevices, useHouseholds, useRemoveDevice, useUpdateDevice } from '../lib/queries';

const PRESENCE_TEXT = { online: 'Online', offline: 'Offline', unknown: 'Not confirmed' } as const;
const PRESENCE_TONE = { online: 'ok', offline: 'neutral', unknown: 'warn' } as const;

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
  const canSeeIds = household?.permissions.includes('devices.read_identifiers') ?? false;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [params, setParams] = useSearchParams();
  const selected = params.get('device');
  const setSelected = (id: string) => setParams({ device: id }, { replace: true });

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (devices.data ?? []).filter((d) => {
      if (filter === 'online' && d.presence !== 'online') return false;
      if (filter === 'offline' && d.presence !== 'offline') return false;
      if (filter === 'unnamed' && d.label) return false;
      if (!q) return true;
      return [d.displayName, d.hostname, d.ipv4, d.group, d.ownerLabel, d.macMasked ? null : d.mac].some((v) => v?.toLowerCase().includes(q));
    });
  }, [devices.data, query, filter]);

  if (devices.isPending) return <LoadingState label="Loading devices" />;
  if (devices.isLoadingError) return <ErrorState error={devices.error} onRetry={() => void devices.refetch()} />;

  const active = devices.data.find((d) => d.id === selected) ?? null;
  const unconfirmed = devices.data.some((d) => d.presence === 'unknown');
  const simulated = devices.data.some((d) => d.source === 'simulated');

  return (
    <>
      <PageHeader eyebrow={household?.name} title="Connected devices" actions={simulated ? <Badge tone="warn">Simulated development data</Badge> : undefined} />
      <RefreshProblem query={devices} />
      {unconfirmed && (
        <div role="status" className="mb-4 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm">
          Some devices are not confirmed: their gateway has not sent a recent device list, so Home Link cannot say whether they are connected.
        </div>
      )}
      {selected && !active && (
        <p role="status" className="mb-4 rounded-xl border border-line/15 px-4 py-3 text-sm text-muted">
          That device is no longer in your list. It may have been removed or made private.
        </p>
      )}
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
                      <StatusDot tone={PRESENCE_TONE[d.presence]} label={PRESENCE_TEXT[d.presence]} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-2 truncate font-medium">
                          {d.displayName}
                          {d.restricted && <Badge tone="warn">Private</Badge>}
                          {d.group && <span className="text-xs font-normal text-muted">{d.group}</span>}
                        </span>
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
          {active ? <DeviceDetail key={active.id} device={active} householdId={householdId} canEdit={canEdit} canRestrict={canSeeIds} onRemoved={() => setParams({}, { replace: true })} /> : (
            <Glass className="hidden p-6 text-sm text-muted xl:block">Select a device to see its details.</Glass>
          )}
        </div>
      )}
    </>
  );
}

const IDENTITY_TEXT: Record<DeviceDto['identity'], string> = {
  simulated: 'Simulated development device — not a real device on your network.',
  labelled: 'Named by someone in your household.',
  discovered: 'Only what the router reported. Home Link does not guess who owns it.',
};

function DeviceDetail({
  device,
  householdId,
  canEdit,
  canRestrict,
  onRemoved,
}: {
  device: DeviceDto;
  householdId: string;
  canEdit: boolean;
  canRestrict: boolean;
  onRemoved: () => void;
}) {
  const remove = useRemoveDevice(householdId);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  // On narrow screens the details sit below the list: bring them into view.
  useEffect(() => {
    if (window.matchMedia?.('(max-width: 1279px)').matches) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView?.({ block: 'center' });
    }
  }, []);
  const update = useUpdateDevice(householdId);
  const detail = useDevice(householdId, device.id);
  // What the form was filled from. Only fields the person changed are sent, so an
  // open form never undoes what someone else saved meanwhile (such as "Private").
  const [base, setBase] = useState(device);
  const [label, setLabel] = useState(device.label ?? '');
  const [category, setCategory] = useState(device.category);
  const [group, setGroup] = useState(device.group ?? '');
  const [ownerLabel, setOwnerLabel] = useState(device.ownerLabel ?? '');
  const [restricted, setRestricted] = useState(device.restricted);
  const dirty =
    label.trim() !== (base.label ?? '') ||
    category !== base.category ||
    group.trim() !== (base.group ?? '') ||
    ownerLabel.trim() !== (base.ownerLabel ?? '') ||
    restricted !== base.restricted;

  return (
    <Glass className="p-6" aria-labelledby="device-title">
      <p className="eyebrow">Device</p>
      <h2 id="device-title" ref={heading} tabIndex={-1} className="outline-none mt-1 text-xl font-semibold tracking-tight">
        {device.displayName}
      </h2>
      <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-sm">
        <dt className="text-muted">Status</dt>
        <dd>{device.presence === 'online' ? 'Online now' : `${PRESENCE_TEXT[device.presence]} · last seen ${relativeTime(device.lastSeenAt)}`}</dd>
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
        <dt className="text-muted">Identity</dt>
        <dd>{IDENTITY_TEXT[device.identity]}</dd>
        {device.group && (
          <>
            <dt className="text-muted">Group</dt>
            <dd>{device.group}</dd>
          </>
        )}
        {device.ownerLabel && (
          <>
            <dt className="text-muted">Belongs to</dt>
            <dd>{device.ownerLabel}</dd>
          </>
        )}
      </dl>
      {device.randomizedMac && (
        <p className="mt-3 text-xs text-muted">
          This device uses a private (randomised) Wi-Fi address, common on phones. It may appear as a new device if that address changes.
        </p>
      )}
      <div className="mt-5">
        <p className="eyebrow mb-2">Recent connection history</p>
        {detail.isPending ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : detail.isLoadingError ? (
          <p className="text-sm text-bad">Could not load history.</p>
        ) : detail.data.events.length === 0 ? (
          <p className="text-sm text-muted">No changes recorded yet.</p>
        ) : (
          <ol className="grid gap-1 text-sm">
            {detail.data.events.slice(0, 12).map((e) => (
              <li key={e.at + e.type} className="flex justify-between gap-3">
                <span>{e.type === 'discovered' ? 'First seen' : e.type === 'online' ? 'Came online' : 'Went offline'}</span>
                <time className="text-muted" dateTime={e.at}>{dateTime(e.at)}</time>
              </li>
            ))}
          </ol>
        )}
      </div>
      <p className="mt-4 text-xs text-muted">
        Home Link does not guess what a device is from its MAC address. Name and categorise it yourself.
      </p>

      {canEdit && (
        <form
          className="mt-6 grid gap-3 border-t border-line/10 pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            update.mutate(
              {
                id: device.id,
                ...(label.trim() !== (base.label ?? '') ? { label: label.trim() || null } : {}),
                ...(category !== base.category ? { category } : {}),
                ...(group.trim() !== (base.group ?? '') ? { group: group.trim() || null } : {}),
                ...(ownerLabel.trim() !== (base.ownerLabel ?? '') ? { ownerLabel: ownerLabel.trim() || null } : {}),
                ...(canRestrict && restricted !== base.restricted ? { restricted } : {}),
              },
              {
                onSuccess: (saved) => {
                  setBase(saved);
                  setRestricted(saved.restricted);
                },
              },
            );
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
          <label className="text-sm font-medium" htmlFor="device-group">
            Group
          </label>
          <input id="device-group" value={group} maxLength={40} onChange={(e) => setGroup(e.target.value)} placeholder="e.g. Kids, Office, Guests" className="min-h-[44px] rounded-xl border border-line/20 bg-surface/5 px-3.5 text-sm text-ink" />
          <label className="text-sm font-medium" htmlFor="device-owner">
            Belongs to (optional)
          </label>
          <input id="device-owner" value={ownerLabel} maxLength={40} onChange={(e) => setOwnerLabel(e.target.value)} placeholder="A name you choose" className="min-h-[44px] rounded-xl border border-line/20 bg-surface/5 px-3.5 text-sm text-ink" />
          {canRestrict && (
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[rgb(var(--accent))]" checked={restricted} onChange={(e) => setRestricted(e.target.checked)} />
              <span>
                <span className="block font-medium">Private device</span>
                <span className="block text-muted">Hide it from members and guests. Owners, administrators and network managers still see it.</span>
              </span>
            </label>
          )}
          {update.isError && <p role="alert" className="text-sm text-bad">{update.error.message}</p>}
          {update.isSuccess && !dirty && <p role="status" className="text-sm text-ok">Saved.</p>}
          <Button type="submit" disabled={!dirty} busy={update.isPending}>
            Save changes
          </Button>
          <Button type="button" variant="danger" onClick={() => setConfirmRemove(true)}>
            Remove from list
          </Button>
        </form>
      )}
      {confirmRemove && (
        <Dialog
          title={`Remove ${device.displayName}?`}
          onClose={() => setConfirmRemove(false)}
          actions={
            <>
              <Button variant="ghost" onClick={() => setConfirmRemove(false)} autoFocus>
                Cancel
              </Button>
              <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate(device.id, { onSuccess: onRemoved })}>
                Remove device
              </Button>
            </>
          }
        >
          This deletes its name, settings and connection history from Home Link. It does not disconnect or block the device: if it is still on
          your network it will appear again as a new device.
          {remove.isError && (
            <p role="alert" className="mt-3 text-bad">
              {remove.error.message}
            </p>
          )}
        </Dialog>
      )}
    </Glass>
  );
}
