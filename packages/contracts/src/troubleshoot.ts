import type { DiagnosticCheckResult } from './commands';
import type { GatewayStatus } from './api';
import { ALERT_THRESHOLDS } from './notifications';

/**
 * Rule-based troubleshooting engine (`rules-v1`).
 *
 * It only reasons about measurements Home Link actually holds. Every finding
 * separates the OBSERVATION (a fact with its numbers and time) from the
 * HYPOTHESIS (a likely cause), states a confidence, and lists safe steps a
 * person can take. It never claims a problem is fixed: only a later
 * measurement can show that.
 *
 * An optional language-model provider may rephrase these findings, but it
 * receives only this structured evidence (no identifiers, no secrets) and may
 * not add measurements. See docs/AI_TROUBLESHOOTING.md.
 */

export interface TroubleshootEvidence {
  now: Date;
  gateway: { status: GatewayStatus; lastSeenAt: string | null; isDevelopment: boolean } | null;
  latest: {
    observedAt: string;
    internetReachable: boolean;
    packetLossPct: number;
    medianLatencyMs: number | null;
    dnsOk: boolean;
    dnsLatencyMs: number | null;
    isStale: boolean;
  } | null;
  /** Reports in the last hour and how many of them had internet reachable. */
  lastHour: { reports: number; reachableReports: number };
  /** Most recent completed diagnostics run, if any. */
  diagnostics: { completedAt: string; checks: DiagnosticCheckResult[] } | null;
}

export type FindingConfidence = 'high' | 'medium' | 'low';

export interface TroubleshootFinding {
  id: string;
  severity: 'ok' | 'info' | 'warning' | 'critical';
  title: string;
  observation: string;
  hypothesis: string | null;
  confidence: FindingConfidence;
  steps: string[];
}

export interface TroubleshootReport {
  engine: 'rules-v1';
  generatedAt: string;
  evidenceSufficient: boolean;
  summary: string;
  findings: TroubleshootFinding[];
  limitations: string[];
}

const minutesAgo = (now: Date, iso: string) => Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000));

export function troubleshoot(e: TroubleshootEvidence): TroubleshootReport {
  const findings: TroubleshootFinding[] = [];
  const limitations = [
    'Measurements come from the gateway, not from individual phones or laptops. A good result here does not prove every device has good Wi-Fi.',
    'Wi-Fi radio quality is only included when the router reports it.',
  ];
  if (e.gateway?.isDevelopment) {
    limitations.unshift('This household uses a development gateway: device data is simulated, while internet checks are real measurements from the computer running the agent.');
  }

  const done = (summary: string, evidenceSufficient: boolean): TroubleshootReport => ({
    engine: 'rules-v1',
    generatedAt: e.now.toISOString(),
    evidenceSufficient,
    summary,
    findings,
    limitations,
  });

  if (!e.gateway) {
    findings.push({
      id: 'no_gateway',
      severity: 'info',
      title: 'No gateway connected',
      observation: 'This household has no active gateway, so Home Link has no measurements.',
      hypothesis: null,
      confidence: 'high',
      steps: ['Pair a gateway from the Gateways page.'],
    });
    return done('There is not enough evidence to troubleshoot yet.', false);
  }

  if (e.gateway.status === 'offline' || e.gateway.status === 'stale') {
    const ago = e.gateway.lastSeenAt ? `${minutesAgo(e.now, e.gateway.lastSeenAt)} minutes ago` : 'never';
    findings.push({
      id: 'gateway_unreachable',
      severity: e.gateway.status === 'offline' ? 'critical' : 'warning',
      title: e.gateway.status === 'offline' ? 'Gateway is offline' : 'Gateway reports are late',
      observation: `The gateway last contacted Home Link ${ago}.`,
      hypothesis:
        'The gateway may be powered off, its agent may have stopped, or the home internet connection may be down (the gateway reaches Home Link over that same connection).',
      confidence: 'medium',
      steps: [
        'Check that the router or gateway device has power and its lights look normal.',
        'If other devices at home also cannot reach the internet, check the modem and your provider.',
        'If only Home Link is affected, restart the Home Link agent on the gateway.',
      ],
    });
    return done('Home Link cannot see the network right now because the gateway is not reporting.', false);
  }

  if (!e.latest) {
    findings.push({
      id: 'no_telemetry',
      severity: 'info',
      title: 'Waiting for the first report',
      observation: 'The gateway is connected but has not sent a network report yet.',
      hypothesis: null,
      confidence: 'high',
      steps: ['Wait a minute for the first report to arrive.'],
    });
    return done('There is not enough evidence to troubleshoot yet.', false);
  }

  const l = e.latest;
  const at = `${minutesAgo(e.now, l.observedAt)} min ago`;
  if (l.isStale) {
    findings.push({
      id: 'stale',
      severity: 'warning',
      title: 'Latest report is old',
      observation: `The newest report was measured ${at}.`,
      hypothesis: 'Findings below may no longer describe the network.',
      confidence: 'high',
      steps: ['Check that the gateway is still running, then look again.'],
    });
  }

  if (!l.internetReachable) {
    findings.push({
      id: 'internet_down',
      severity: 'critical',
      title: 'Internet unreachable from the gateway',
      observation: `All internet test connections from the gateway failed (${at}).${l.dnsOk ? '' : ' Name lookups (DNS) also failed.'}`,
      hypothesis: 'The connection between your router and your internet provider is likely down. Local Wi-Fi may still work.',
      confidence: 'medium',
      steps: [
        'Check the modem or fibre box lights for an error state.',
        'Check your internet provider for a reported outage.',
        'Restart the modem, wait two minutes, then run diagnostics again.',
      ],
    });
  } else if (!l.dnsOk) {
    findings.push({
      id: 'dns_failure',
      severity: 'warning',
      title: 'Name lookups are failing',
      observation: `The gateway could reach internet addresses directly, but looking up a domain name failed (${at}).`,
      hypothesis: 'The DNS server your router uses is not answering. Websites may fail to open even though the connection is up.',
      confidence: 'high',
      steps: [
        'In your router settings, check which DNS servers are configured.',
        'Try a different DNS server (for example your provider’s, or a public resolver) and run diagnostics again.',
      ],
    });
  }

  if (l.internetReachable && l.medianLatencyMs !== null && l.medianLatencyMs > 100) {
    const severe = l.medianLatencyMs > ALERT_THRESHOLDS.latencyDegradedMs;
    findings.push({
      id: 'latency_high',
      severity: severe ? 'warning' : 'info',
      title: severe ? 'Internet responses are slow' : 'Internet responses are slower than ideal',
      observation: `Median time to open a test connection was ${Math.round(l.medianLatencyMs)} ms (${at}). Under 100 ms is typical for a healthy connection.`,
      hypothesis: 'The connection may be busy (large downloads, video calls, backups) or the provider’s network is congested.',
      confidence: 'low',
      steps: [
        'Pause large downloads or uploads and run diagnostics again.',
        'If it stays high at quiet times, contact your provider with these measurements.',
      ],
    });
  }

  if (l.packetLossPct > 0) {
    const severe = l.packetLossPct >= ALERT_THRESHOLDS.packetLossHighPct;
    findings.push({
      id: 'packet_loss',
      severity: severe ? 'warning' : 'info',
      title: 'Some test connections failed',
      observation: `${Math.round(l.packetLossPct)}% of test connections failed in the latest report (${at}).`,
      hypothesis: 'An unstable link between the router and the provider, or a busy connection.',
      confidence: 'low',
      steps: ['Run diagnostics a few times to see whether the failures continue.', 'Check modem cables and connectors.'],
    });
  }

  if (e.lastHour.reports >= 5) {
    const down = e.lastHour.reports - e.lastHour.reachableReports;
    if (down > 0 && down < e.lastHour.reports) {
      findings.push({
        id: 'intermittent',
        severity: 'warning',
        title: 'Connection dropped on and off',
        observation: `The internet was unreachable in ${down} of ${e.lastHour.reports} reports in the last hour.`,
        hypothesis: 'An intermittent problem between the router and the provider.',
        confidence: 'medium',
        steps: ['Note the times of the drops and share them with your provider.'],
      });
    }
  }

  const gw = e.diagnostics?.checks.find((c) => c.check === 'gateway');
  if (gw?.outcome === 'fail') {
    findings.push({
      id: 'local_gateway',
      severity: 'warning',
      title: 'Local network check failed',
      observation: `The last diagnostics run could not confirm the local network path: ${gw.detail}`,
      hypothesis: 'A problem on the home network side (router interface or cabling) rather than the provider.',
      confidence: 'low',
      steps: ['Check cables between the modem, router and gateway device.', 'Run diagnostics again after checking.'],
    });
  }

  if (!findings.some((f) => f.severity !== 'ok' && f.severity !== 'info') && !l.isStale) {
    findings.push({
      id: 'no_problems',
      severity: 'ok',
      title: 'No problems found in the available measurements',
      observation: `Internet and name lookups worked in the latest report (${at}).`,
      hypothesis: null,
      confidence: 'medium',
      steps: ['If one device still has trouble, move it closer to the router or restart that device.'],
    });
    return done('The gateway’s measurements look normal.', true);
  }

  const worst = findings.find((f) => f.severity === 'critical') ?? findings.find((f) => f.severity === 'warning');
  return done(worst ? worst.title : 'Minor issues found.', true);
}
