import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import type { EnrollmentDto, GatewayDto } from '@homelink/contracts';
import { Badge, Button, EmptyState, ErrorState, Glass, Input, LoadingState, PageHeader, StatusDot } from '../components/ui';
import { dateTime, relativeTime } from '../lib/format';
import { useCreateEnrollment, useGateways, useHouseholds, useRevokeGateway } from '../lib/queries';
import { gatewayTone } from './OverviewPage';

const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL as string | undefined) || 'http://localhost:4000';

function PairingPanel({ householdId, onClose }: { householdId: string; onClose: () => void }) {
  const create = useCreateEnrollment(householdId);
  const [name, setName] = useState('Home gateway');
  const [enrollment, setEnrollment] = useState<EnrollmentDto | null>(null);
  const [copied, setCopied] = useState(false);

  const command = enrollment
    ? `homelink-agent enroll --api ${API_ORIGIN} --code ${enrollment.enrollmentCode} --adapter openwrt`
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
            <code className="block max-w-full overflow-x-auto rounded-xl border border-line/15 bg-black/30 px-3 py-2.5 font-mono text-xs text-brand-sky">{command}</code>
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

function ConfirmRevoke({ gateway, onConfirm, onCancel, busy }: { gateway: GatewayDto; onConfirm: () => void; onCancel: () => void; busy: boolean }) {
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
  const [params, setParams] = useSearchParams();
  const gateways = useGateways(householdId);
  const household = useHouseholds().data?.find((h) => h.id === householdId);
  const revoke = useRevokeGateway(householdId);
  const [confirming, setConfirming] = useState<GatewayDto | null>(null);
  const canPair = household?.permissions.includes('gateways.enroll') ?? false;
  const canRemove = household?.permissions.includes('gateways.remove') ?? false;
  const pairing = params.get('pair') === '1' && canPair;

  if (gateways.isPending) return <LoadingState label="Loading gateways" />;
  if (gateways.isError) return <ErrorState error={gateways.error} onRetry={() => void gateways.refetch()} />;

  return (
    <>
      <PageHeader
        eyebrow={household?.name}
        title="Gateways"
        actions={canPair && !pairing ? <Button onClick={() => setParams({ pair: '1' })}>Pair a gateway</Button> : undefined}
      />
      {pairing && <PairingPanel householdId={householdId} onClose={() => setParams({})} />}
      {gateways.data.length === 0 && !pairing ? (
        <EmptyState title="No gateways yet">A gateway is the secure bridge between your router and Home Link.</EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {gateways.data.map((g) => (
            <Glass key={g.id} className="p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-semibold">{g.name}</h2>
                  <p className="mt-0.5 flex items-center gap-2 text-sm capitalize text-muted">
                    <StatusDot tone={gatewayTone(g.status)} pulse={g.status === 'online'} label={g.status} />
                    {g.status} · seen {relativeTime(g.lastSeenAt)}
                  </p>
                </div>
                {g.isDevelopment ? <Badge tone="warn">Development · simulated devices</Badge> : <Badge tone="accent">{g.kind}</Badge>}
              </div>
              <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted">Agent</dt>
                <dd>{g.agentVersion ?? '—'} · {g.platform ?? 'unknown platform'}</dd>
                <dt className="text-muted">Key fingerprint</dt>
                <dd className="break-all font-mono text-xs">{g.keyFingerprint}</dd>
                <dt className="text-muted">Capabilities</dt>
                <dd className="flex flex-wrap gap-1.5">
                  {g.capabilities.map((c) => (
                    <Badge key={c}>{c}</Badge>
                  ))}
                </dd>
                <dt className="text-muted">Paired</dt>
                <dd>{dateTime(g.createdAt)}</dd>
              </dl>
              {canRemove && (
                <div className="mt-5 border-t border-line/10 pt-4">
                  <Button variant="danger" onClick={() => setConfirming(g)}>
                    Remove gateway
                  </Button>
                </div>
              )}
            </Glass>
          ))}
        </div>
      )}
      {confirming && (
        <ConfirmRevoke
          gateway={confirming}
          busy={revoke.isPending}
          onCancel={() => setConfirming(null)}
          onConfirm={async () => {
            await revoke.mutateAsync(confirming.id);
            setConfirming(null);
          }}
        />
      )}
    </>
  );
}
