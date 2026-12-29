/**
 * Network health score — deterministic and explainable (first-release rules,
 * no statistical or ML inference). Every deduction produces a human-readable
 * reason so the UI can show exactly why a score is what it is.
 */
import { ALERT_THRESHOLDS } from './notifications';

export const TELEMETRY_STALE_AFTER_MS = 5 * 60 * 1000;

export interface HealthInput {
  observedAt: Date;
  now: Date;
  internetReachable: boolean;
  packetLossPct: number;
  medianLatencyMs: number | null;
  dnsOk: boolean;
}

export interface HealthResult {
  score: number | null;
  status: 'healthy' | 'degraded' | 'down' | 'unknown';
  reasons: string[];
}

export function computeHealth(input: HealthInput | null): HealthResult {
  if (!input) {
    return { score: null, status: 'unknown', reasons: ['No telemetry has been received yet.'] };
  }
  const ageMs = input.now.getTime() - input.observedAt.getTime();
  if (ageMs > TELEMETRY_STALE_AFTER_MS) {
    const minutes = Math.round(ageMs / 60000);
    return {
      score: null,
      status: 'unknown',
      reasons: [`Latest telemetry is ${minutes} minutes old, so current health cannot be confirmed.`],
    };
  }
  if (!input.internetReachable) {
    return { score: 0, status: 'down', reasons: ['No internet reachability probe succeeded.'] };
  }

  let score = 100;
  const reasons: string[] = [];

  if (input.packetLossPct > 0) {
    const deduction = Math.min(40, Math.round(input.packetLossPct * 1.5));
    score -= deduction;
    reasons.push(`${input.packetLossPct.toFixed(0)}% probe loss (−${deduction}).`);
  }
  if (input.medianLatencyMs !== null && input.medianLatencyMs > 100) {
    const deduction = Math.min(30, Math.round((input.medianLatencyMs - 100) / 10));
    if (deduction > 0) {
      score -= deduction;
      reasons.push(`Median latency ${Math.round(input.medianLatencyMs)} ms is above 100 ms (−${deduction}).`);
    }
  }
  if (!input.dnsOk) {
    score -= 25;
    reasons.push('DNS resolution failed (−25).');
  }
  if (reasons.length === 0) reasons.push('Internet reachable, no probe loss, latency within 100 ms, DNS resolving.');

  score = Math.max(0, score);
  // Never "healthy" while the same reading raises a slow-connection alert.
  const slow = (input.medianLatencyMs ?? 0) > ALERT_THRESHOLDS.latencyDegradedMs;
  return { score, status: score >= 80 && !slow ? 'healthy' : 'degraded', reasons };
}
