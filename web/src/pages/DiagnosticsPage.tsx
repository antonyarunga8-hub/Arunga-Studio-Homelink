import { useState } from 'react';
import { DIAGNOSTIC_CHECKS, type CommandDto, type DiagnosticCheck, type TroubleshootFinding } from '@homelink/contracts';
import { Badge, Button, EmptyState, ErrorState, InlineError, Input, LoadMore, LoadingState, PageHeader, PermissionDenied, RefreshProblem, Section, Select } from '../components/ui';
import { dateTime, ms, relativeTime } from '../lib/format';
import { useCurrentHousehold } from '../lib/household';
import { useCancelCommand, useCommands, useGateways, useQueueCommand, useTroubleshoot } from '../lib/queries';

const CHECK_LABELS: Record<DiagnosticCheck, { label: string; help: string }> = {
  gateway: { label: 'Local gateway', help: 'Is the gateway’s own LAN link up?' },
  dns: { label: 'DNS lookup', help: 'Can the gateway turn names into addresses?' },
  internet: { label: 'Internet reachability', help: 'Can the gateway open connections to public test servers?' },
  latency: { label: 'Latency', help: 'How long do connections take to set up (3 attempts per server)?' },
};

const STATUS_TEXT: Record<CommandDto['status'], { text: string; tone: 'ok' | 'warn' | 'bad' | 'neutral' | 'accent' }> = {
  queued: { text: 'Waiting for gateway', tone: 'accent' },
  delivered: { text: 'Running on gateway', tone: 'accent' },
  succeeded: { text: 'Completed', tone: 'ok' },
  failed: { text: 'Finished with problems', tone: 'warn' },
  rejected: { text: 'Refused by gateway', tone: 'bad' },
  expired: { text: 'Gateway did not pick it up', tone: 'bad' },
  timed_out: { text: 'Timed out', tone: 'bad' },
  cancelled: { text: 'Cancelled', tone: 'neutral' },
};

const FINDING_TONE: Record<TroubleshootFinding['severity'], 'ok' | 'accent' | 'warn' | 'bad'> = { ok: 'ok', info: 'accent', warning: 'warn', critical: 'bad' };

interface CheckResult {
  check: DiagnosticCheck;
  outcome: 'pass' | 'fail' | 'unsupported';
  target?: string;
  latencyMs?: number;
  packetLossPct?: number;
  detail: string;
  measuredAt: string;
}

function CommandResult({ c }: { c: CommandDto }) {
  const checks = (c.result?.checks as CheckResult[] | undefined) ?? null;
  if (checks) {
    return (
      <ul className="mt-3 grid gap-2">
        {checks.map((r) => (
          <li key={r.check} className="grid gap-0.5 rounded-xl border border-line/10 bg-surface/5 px-3 py-2 text-sm sm:grid-cols-[180px_1fr_auto] sm:items-center">
            <span className="font-medium">{CHECK_LABELS[r.check]?.label ?? r.check}</span>
            <span className="text-muted">{r.detail}</span>
            <span className="flex items-center gap-2">
              {r.latencyMs != null && <span className="num text-muted">{ms(r.latencyMs)}</span>}
              <Badge tone={r.outcome === 'pass' ? 'ok' : r.outcome === 'fail' ? 'bad' : 'neutral'}>
                {r.outcome === 'pass' ? 'Pass' : r.outcome === 'fail' ? 'Fail' : 'Not supported'}
              </Badge>
            </span>
          </li>
        ))}
      </ul>
    );
  }
  if (c.result && typeof c.result.message === 'string') return <p className="mt-2 text-sm text-muted">{c.result.message}</p>;
  if (c.result?.agentVersion) {
    return (
      <p className="mt-2 text-sm text-muted">
        Agent {String(c.result.agentVersion)} on {String(c.result.platform ?? 'unknown platform')}
      </p>
    );
  }
  return null;
}

export function CommandHistory({ householdId, gatewayId, canRun }: { householdId: string; gatewayId?: string; canRun: boolean }) {
  const commands = useCommands(householdId, gatewayId);
  const cancel = useCancelCommand(householdId);
  if (commands.isPending) return <p className="text-sm text-muted">Loading…</p>;
  if (commands.isLoadingError) return <InlineError error={commands.error} />;
  if (commands.data.items.length === 0) return <p className="text-sm text-muted">No diagnostics or commands yet.</p>;
  return (
    <>
    <ol className="divide-y divide-line/10" aria-live="polite">
      {commands.data.items.map((c) => {
        const st = STATUS_TEXT[c.status];
        const open = c.status === 'queued' || c.status === 'delivered';
        return (
          <li key={c.id} className="py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                {c.label}
                <span className="ml-2 text-sm font-normal text-muted">
                  by {c.requestedBy} · <time dateTime={c.createdAt} title={dateTime(c.createdAt)}>{relativeTime(c.createdAt)}</time>
                </span>
              </p>
              <span className="flex items-center gap-2">
                {open && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-accent border-t-transparent" aria-hidden />}
                <Badge tone={st.tone}>{st.text}</Badge>
                {c.status === 'queued' && canRun && (
                  <Button variant="ghost" className="min-h-[36px]" busy={cancel.isPending && cancel.variables === c.id} onClick={() => cancel.mutate(c.id)}>
                    Cancel
                  </Button>
                )}
              </span>
            </div>
            {c.error && c.status !== 'failed' && <p className="mt-1 text-sm text-bad">{c.error}</p>}
            <CommandResult c={c} />
          </li>
        );
      })}
    </ol>
    <InlineError error={cancel.error} />
    <LoadMore list={commands} />
    </>
  );
}

function RunDiagnostics({ householdId }: { householdId: string }) {
  const gateways = useGateways(householdId);
  const queue = useQueueCommand(householdId);
  const usable = (gateways.data ?? []).filter((g) => g.status !== 'revoked' && g.capabilities.includes('commands.v1'));
  const [gatewayId, setGatewayId] = useState('');
  const [checks, setChecks] = useState<DiagnosticCheck[]>([...DIAGNOSTIC_CHECKS]);
  const [dnsName, setDnsName] = useState('');
  const selected = gatewayId || usable[0]?.id || '';
  const gw = usable.find((g) => g.id === selected);

  if (gateways.isPending) return <p className="text-sm text-muted">Loading gateways…</p>;
  if (gateways.isLoadingError) return <InlineError error={gateways.error} />;
  if (usable.length === 0) {
    return (
      <p className="text-sm text-muted">
        No gateway can run on-demand diagnostics yet. This needs agent version 0.2.0 or newer; Home Link keeps measuring automatically in
        the meantime.
      </p>
    );
  }
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        queue.mutate({ gatewayId: selected, type: 'diagnostics.run', params: { checks, ...(dnsName.trim() ? { dnsName: dnsName.trim().toLowerCase() } : {}) } });
      }}
    >
      {usable.length > 1 && (
        <Select label="Gateway" name="gateway" value={selected} onChange={(e) => setGatewayId(e.target.value)}>
          {usable.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </Select>
      )}
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Checks</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {DIAGNOSTIC_CHECKS.map((c) => (
            <label key={c} className="flex items-start gap-3 rounded-xl px-2 py-1.5 text-sm hover:bg-surface/10">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[rgb(var(--accent))]"
                checked={checks.includes(c)}
                onChange={() => setChecks((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]))}
              />
              <span>
                <span className="block font-medium">{CHECK_LABELS[c].label}</span>
                <span className="block text-muted">{CHECK_LABELS[c].help}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {checks.includes('dns') && (
        <Input label="Name to look up (optional)" name="dnsName" value={dnsName} placeholder="example.com" onChange={(e) => setDnsName(e.target.value)} className="max-w-sm" hint="A public domain name, e.g. a site that will not load." />
      )}
      {gw?.status !== 'online' && gw && (
        <p className="text-sm text-warn">“{gw.name}” is {gw.status}. The request waits up to 10 minutes for it to reconnect, then expires.</p>
      )}
      <InlineError error={queue.error} />
      <div>
        <Button type="submit" busy={queue.isPending} disabled={checks.length === 0}>
          Run diagnostics
        </Button>
      </div>
    </form>
  );
}

export function DiagnosticsPage() {
  const { householdId, household, can } = useCurrentHousehold();
  const report = useTroubleshoot(householdId);

  if (household && !can('network.read')) return <PermissionDenied what="Diagnostics" who="household members" />;
  if (report.isPending) return <LoadingState label="Analysing your network" />;
  if (report.isLoadingError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  const { report: r, ai } = report.data;

  return (
    <>
      <PageHeader
        eyebrow={household?.name}
        title="Diagnostics"
        actions={
          <Button variant="ghost" busy={report.isFetching} onClick={() => void report.refetch()}>
            Re-check
          </Button>
        }
      />
      <RefreshProblem query={report} />
      <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
        <Section eyebrow="Guided troubleshooting" title={r.summary}>
          {r.findings.length === 0 ? (
            <EmptyState title="Nothing to analyse yet">Pair a gateway so Home Link has real measurements to work from.</EmptyState>
          ) : (
            <ol className="grid gap-3">
              {r.findings.map((f) => (
                <li key={f.id} className="rounded-xl border border-line/10 bg-surface/5 p-4">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    <Badge tone={FINDING_TONE[f.severity]}>{f.severity === 'ok' ? 'OK' : f.severity}</Badge>
                    {f.title}
                  </p>
                  <p className="mt-2 text-sm">
                    <span className="text-muted">Observed: </span>
                    {f.observation}
                  </p>
                  {f.hypothesis && (
                    <p className="mt-1 text-sm">
                      <span className="text-muted">Likely cause ({f.confidence} confidence): </span>
                      {f.hypothesis}
                    </p>
                  )}
                  {f.steps.length > 0 && (
                    <ol className="mt-2 list-decimal pl-5 text-sm text-muted">
                      {f.steps.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ol>
                  )}
                </li>
              ))}
            </ol>
          )}
          <details className="mt-4 text-xs text-muted">
            <summary className="cursor-pointer hover:text-ink">What this can and cannot tell you</summary>
            <ul className="mt-2 grid list-disc gap-1 pl-5">
              {r.limitations.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </details>
          <p className="mt-3 text-xs text-muted">
            Built-in rules engine ({r.engine}), generated {relativeTime(r.generatedAt)}. AI assistance:{' '}
            {ai.available ? `available (${ai.provider})` : 'not available'} — {ai.available ? 'used only to explain results.' : (ai.reason ?? 'no AI provider is configured.')}
          </p>
        </Section>

        <div className="grid content-start gap-4">
          {can('diagnostics.run') && (
            <Section eyebrow="On demand" title="Run diagnostics now">
              <RunDiagnostics householdId={householdId} />
            </Section>
          )}
          <Section eyebrow="History" title="Recent diagnostics and commands">
            <CommandHistory householdId={householdId} canRun={can('commands.run') || can('diagnostics.run')} />
            <p className="mt-3 text-xs text-muted">Each result is a single test at the time shown, not continuous monitoring.</p>
          </Section>
        </div>
      </div>
    </>
  );
}
