import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { COMMAND_DEFINITIONS, type CommandType, type EnrollmentDto, type GatewayDto } from '@homelink/contracts';
import { Badge, Button, Dialog, EmptyState, ErrorState, Glass, InlineError, Input, LoadingState, PageHeader, RefreshProblem, Select, StatusDot } from '../components/ui';
import { dateTime, relativeTime } from '../lib/format';
import { useCreateEnrollment, useGateways, useHouseholds, useQueueCommand, useRenameGateway, useRevokeGateway } from '../lib/queries';
import { CommandHistory } from './DiagnosticsPage';
import { gatewayTone } from './OverviewPage';

/** Without a configured address the web app and the API share one origin, except on a developer's machine. */
const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL as string | undefined) || (import.meta.env.DEV ? 'http://localhost:4000' : window.location.origin);

/** Re-renders every so often so that "3 minutes ago" keeps counting. */
function useTick(ms = 15_000) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

function PairingPanel({ householdId, onClose }: { householdId: string; onClose: () => void }) {
  const create = useCreateEnrollment(householdId);
  const [name, setName] = useState('Home gateway');
  const [enrollment, setEnrollment] = useState<EnrollmentDto | null>(null);
  const [copied, setCopied] = useState(false);
  const [adapter, setAdapter] = useState<'openwrt' | 'linux'>('openwrt');
  const expired = !!enrollment && new Date(enrollment.expiresAt).getTime() <= Date.now();

  const command = enrollment
    ? `homelink-agent enroll --api ${API_ORIGIN} --code ${enrollment.enrollmentCode} --adapter ${adapter}`
    : '';

  return (
    <Glass className="mb-6 p-6" aria-labelledby="pair-title">
      <p className="eyebrow">Gateway pairing</p>
      <h2 id="pair-title" className="mt-1 text-xl font-semibold tracking-tight">
        Pair a gateway
      </h2>
      {!enrollment ? (
        <form
          className="mt-4 grid max-w-md gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setEnrollment(await create.mutateAsync(name.trim()));
          }}
        >
          <Input label="Gateway name" name="gatewayName" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <Select label="Where will the agent run?" name="adapter" value={adapter} onChange={(e) => setAdapter(e.target.value as 'openwrt' | 'linux')}>
            <option value="openwrt">OpenWrt router</option>
            <option value="linux">Linux computer or Raspberry Pi</option>
          </Select>
          <p className="text-sm text-muted">
            Once paired, members of this household can see the devices on this network, including devices used by other people at home. Let them know, and use Home Link only on networks you are responsible for.
          </p>
          {create.isError && <p role="alert" className="text-sm text-bad">{create.error.message}</p>}
          <div className="flex gap-3">
            <Button type="submit" busy={create.isPending} disabled={!name.trim()}>
              Generate one-time code
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      ) : expired ? (
        <div className="mt-4 grid justify-items-start gap-4">
          <p role="status">This code has expired. If your gateway is already paired, it appears below.</p>
          <div className="flex gap-3">
            <Button onClick={() => setEnrollment(null)}>Get a new code</Button>
            <Button variant="ghost" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 grid gap-4">
          <div>
            <p className="text-sm text-muted">One-time code · expires {relativeTime(enrollment.expiresAt)}</p>
            <p className="num mt-1 font-mono text-3xl font-semibold tracking-[0.12em]" aria-live="polite">
              {enrollment.enrollmentCode}
            </p>
          </div>
          <ol className="grid max-w-prose list-decimal gap-2 pl-5 text-sm text-muted">
            <li>Install the Home Link agent on your OpenWrt router or Linux gateway.</li>
            <li>Run this command on the gateway. It creates a device key that never leaves the gateway.</li>
          </ol>
          <div className="flex flex-wrap items-center gap-3">
            <code className="block max-w-full overflow-x-auto rounded-xl border border-line/15 bg-black/30 px-3 py-2.5 font-mono text-xs text-ink">{command}</code>
            <Button
              variant="ghost"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(command);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <p className="text-xs text-muted">
            For local development without router hardware use <code className="font-mono">--adapter development</code>. That gateway is
            clearly marked and its device list is simulated.
          </p>
          <div>
            <Button variant="ghost" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      )}
    </Glass>
  );
}

function ConfirmRevoke({ gateway, onConfirm, onCancel, busy, error }: { gateway: GatewayDto; onConfirm: () => void; onCancel: () => void; busy: boolean; error: unknown }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={onCancel}
      aria-labelledby="revoke-title"
      className="glass m-auto max-w-md p-6 text-ink backdrop:bg-black/60 backdrop:backdrop-blur-sm"
    >
      <h2 id="revoke-title" className="text-lg font-semibold">
        Remove “{gateway.name}”?
      </h2>
      <p className="mt-2 text-sm text-muted">
        Its device key is revoked immediately and it can no longer send data. Existing history stays until it expires. To use the
        gateway again, decommission it locally and pair it with a new code.
      </p>
      <InlineError error={error} />
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="ghost" onClick={onCancel} autoFocus>
          Keep gateway
        </Button>
        <Button variant="danger" onClick={onConfirm} busy={busy}>
          Remove gateway
        </Button>
      </div>
    </dialog>
  );
}

export function GatewaysPage() {
  const { householdId = '' } = useParams();
  useTick();
  const [params, setParams] = useSearchParams();
  const gateways = useGateways(householdId);
  const household = useHouseholds().data?.find((h) => h.id === householdId);
  const revoke = useRevokeGateway(householdId);
  const [confirming, setConfirming] = useState<GatewayDto | null>(null);
  const canPair = household?.permissions.includes('gateways.enroll') ?? false;
  const canRemove = household?.permissions.includes('gateways.remove') ?? false;
  const pairing = params.get('pair') === '1' && canPair;

  if (gateways.isPending) return <LoadingState label="Loading gateways" />;
  if (gateways.isLoadingError) return <ErrorState error={gateways.error} onRetry={() => void gateways.refetch()} />;

  return (
    <>
      <PageHeader
        eyebrow={household?.name}
        title="Gateways"
        actions={canPair && !pairing ? <Button onClick={() => setParams({ pair: '1' })}>Pair a gateway</Button> : undefined}
      />
      <RefreshProblem query={gateways} />
      {pairing && <PairingPanel householdId={householdId} onClose={() => setParams({})} />}
      {gateways.data.length === 0 && !pairing ? (
        <EmptyState title="No gateways yet">A gateway is the secure bridge between your router and Home Link.</EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {gateways.data.map((g) => (
            <GatewayCard
              key={g.id}
              g={g}
              householdId={householdId}
              canRemove={canRemove}
              canManage={household?.permissions.includes('gateways.manage') ?? false}
              can={(p) => household?.permissions.includes(p as never) ?? false}
              onRemove={() => {
                revoke.reset();
                setConfirming(g);
              }}
            />
          ))}
        </div>
      )}
      {confirming && (
        <ConfirmRevoke
          gateway={confirming}
          busy={revoke.isPending}
          onCancel={() => setConfirming(null)}
          error={revoke.error}
          onConfirm={() => revoke.mutate(confirming.id, { onSuccess: () => setConfirming(null) })}
        />
      )}
    </>
  );
}

const QUICK_ACTIONS: CommandType[] = ['status.refresh', 'inventory.refresh', 'agent.version', 'agent.restart'];

function GatewayCard({
  g,
  householdId,
  canRemove,
  canManage,
  can,
  onRemove,
}: {
  g: GatewayDto;
  householdId: string;
  canRemove: boolean;
  canManage: boolean;
  can: (p: string) => boolean;
  onRemove: () => void;
}) {
  const rename = useRenameGateway(householdId);
  const queue = useQueueCommand(householdId);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(g.name);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const supportsCommands = g.capabilities.includes('commands.v1');
  const actions = QUICK_ACTIONS.filter((t) => can(COMMAND_DEFINITIONS[t].permission) && g.capabilities.includes(COMMAND_DEFINITIONS[t].capability as never));

  return (
    <Glass className="p-6">
      <div className="flex flex-wrap-reverse items-start justify-between gap-3">
        <div className="min-w-[12rem] flex-1">
          {editing ? (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                await rename.mutateAsync({ id: g.id, name: name.trim() });
                setEditing(false);
              }}
            >
              <Input label="Gateway name" name={`name-${g.id}`} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="min-w-[200px] flex-1" />
              <Button type="submit" busy={rename.isPending} disabled={!name.trim() || name.trim() === g.name}>
                Save
              </Button>
              <Button type="button" variant="ghost" onClick={() => { setEditing(false); setName(g.name); }}>
                Cancel
              </Button>
              <div className="w-full"><InlineError error={rename.error} /></div>
            </form>
          ) : (
            <h2 className="flex flex-wrap items-center gap-x-2 text-lg font-semibold">
              <span className="break-words">{g.name}</span>
              {canManage && (
                <button className="rounded-lg px-2 py-0.5 text-sm font-normal text-accent hover:bg-surface/10" onClick={() => setEditing(true)} aria-label={`Rename ${g.name}`}>
                  Rename
                </button>
              )}
            </h2>
          )}
          <p className="mt-0.5 flex items-center gap-2 text-sm text-muted">
            <StatusDot tone={gatewayTone(g.status)} pulse={g.status === 'online'} label={g.status} />
            <span>
              <span className="capitalize">{g.status}</span> · seen {relativeTime(g.lastSeenAt)}
            </span>
          </p>
        </div>
        {g.isDevelopment ? <Badge tone="warn" className="shrink-0">Development · simulated devices</Badge> : <Badge tone="accent" className="shrink-0">{g.kind}</Badge>}
      </div>
      {g.status === 'offline' && (
        <p role="status" className="mt-4 rounded-xl border border-bad/30 bg-bad/10 px-3 py-2 text-sm">
          Home Link has not heard from this gateway since {g.lastSeenAt ? dateTime(g.lastSeenAt) : 'it was paired'}. Check that it has power and
          an internet connection. Data shown elsewhere is the last known state.
        </p>
      )}
      {g.updateAvailable && (
        <p className="mt-4 rounded-xl border border-accent/30 bg-accent/10 px-3 py-2 text-sm">
          A newer Home Link agent is available. Updates are installed on the gateway by its owner; Home Link never pushes software
          remotely.
        </p>
      )}
      <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted">Agent</dt>
        <dd>{g.agentVersion ?? '—'} · {g.platform ?? 'unknown platform'}</dd>
        <dt className="text-muted">Key fingerprint</dt>
        <dd className="break-all font-mono text-xs">{g.keyFingerprint}</dd>
        <dt className="text-muted">Key rotated</dt>
        <dd>{g.keyRotatedAt ? dateTime(g.keyRotatedAt) : 'Never (original pairing key)'}</dd>
        <dt className="text-muted">Waiting to upload</dt>
        <dd>{g.bufferedReports == null ? 'Not reported' : g.bufferedReports === 0 ? 'Nothing — up to date' : `${g.bufferedReports} report(s) saved while offline`}</dd>
        <dt className="text-muted">Capabilities</dt>
        <dd className="flex flex-wrap gap-1.5">
          {g.capabilities.map((c) => (
            <Badge key={c}>{c}</Badge>
          ))}
        </dd>
        <dt className="text-muted">Paired</dt>
        <dd>{dateTime(g.createdAt)}</dd>
      </dl>

      {supportsCommands && actions.length > 0 && g.status !== 'revoked' && (
        <div className="mt-5 border-t border-line/10 pt-4">
          <p className="eyebrow mb-2">Actions</p>
          <div className="flex flex-wrap gap-2">
            {actions.map((t) => (
              <Button
                key={t}
                variant={COMMAND_DEFINITIONS[t].disruptive ? 'danger' : 'ghost'}
                busy={queue.isPending && queue.variables?.type === t}
                onClick={() => (COMMAND_DEFINITIONS[t].disruptive ? setConfirmRestart(true) : queue.mutate({ gatewayId: g.id, type: t, params: {} }))}
              >
                {COMMAND_DEFINITIONS[t].label}
              </Button>
            ))}
          </div>
          <InlineError error={queue.error} />
          {queue.isSuccess && <p role="status" className="mt-2 text-sm text-muted">{g.status === 'online' ? 'Sent. The gateway picks it up within about 30 seconds.' : `Saved. The gateway is ${g.status}; if it does not reconnect within 10 minutes the request expires.`}</p>}
        </div>
      )}
      {!supportsCommands && g.status !== 'revoked' && (
        <p className="mt-5 border-t border-line/10 pt-4 text-sm text-muted">This agent version does not support remote actions. Update the agent to 0.2.0 or newer.</p>
      )}

      {supportsCommands && (
        <div className="mt-4">
          <button className="text-sm font-medium text-accent underline-offset-4 hover:underline" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
            {showHistory ? 'Hide' : 'Show'} recent actions
          </button>
          {showHistory && (
            <div className="mt-2">
              <CommandHistory householdId={householdId} gatewayId={g.id} canRun={can('commands.run')} />
            </div>
          )}
        </div>
      )}

      {canRemove && (
        <div className="mt-5 border-t border-line/10 pt-4">
          <Button variant="danger" onClick={onRemove}>
            Remove gateway
          </Button>
        </div>
      )}

      {confirmRestart && (
        <Dialog
          title={`Restart the agent on “${g.name}”?`}
          labelId={`restart-${g.id}`}
          onClose={() => setConfirmRestart(false)}
          actions={
            <>
              <Button variant="ghost" onClick={() => setConfirmRestart(false)} autoFocus>
                Cancel
              </Button>
              <Button
                variant="danger"
                busy={queue.isPending}
                onClick={() => queue.mutate({ gatewayId: g.id, type: 'agent.restart', params: {}, confirm: true }, { onSuccess: () => setConfirmRestart(false) })}
              >
                Restart agent
              </Button>
            </>
          }
        >
          Only the Home Link monitoring agent restarts. Your router and internet connection are not restarted, but monitoring pauses for a
          few seconds. This is recorded in the activity log.
          <InlineError error={queue.error} />
        </Dialog>
      )}
    </Glass>
  );
}
