/**
 * Minimal in-process operational counters, exposed only to platform admins.
 * They reset when the process restarts (Render Free restarts often); they are
 * for spotting abuse and errors, not for billing or SLAs.
 */
export const metrics = {
  startedAt: new Date(),
  requests: 0,
  serverErrors: 0,
  clientErrors: 0,
  rateLimited: 0,
  authFailures: 0,
  gatewaySignatureRejected: 0,
};

export type MetricName = Exclude<keyof typeof metrics, 'startedAt'>;

export function inc(name: MetricName, by = 1) {
  metrics[name] += by;
}
