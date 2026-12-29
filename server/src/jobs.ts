import { registerJob } from './infrastructure/jobs';
import { expireOverdue } from './modules/commands/commands';
import { sweepOfflineGateways } from './modules/monitoring/incidents';

/** All periodic jobs. Each is idempotent and safe to run concurrently with requests. */
export function registerBackgroundJobs() {
  registerJob('gateways.offline_sweep', 60_000, () => sweepOfflineGateways());
  registerJob('commands.expire', 30_000, () => expireOverdue());
}
