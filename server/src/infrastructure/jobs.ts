import { logger } from './logger';

/**
 * In-process periodic jobs with visible status.
 *
 * Hosting limitation: on Render Free the process sleeps when idle, so jobs do
 * not run while it sleeps. Offline detection therefore also happens lazily
 * (gateway status is computed from last-seen time on every read). A paid
 * always-on worker or external scheduler would remove this gap; see
 * docs/KNOWN_LIMITATIONS.md.
 */
export interface JobStatus {
  name: string;
  intervalSec: number;
  running: boolean;
  runs: number;
  failures: number;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastDurationMs: number | null;
  lastError: string | null;
  lastResult: unknown;
}

interface Job {
  name: string;
  intervalMs: number;
  fn: () => Promise<unknown>;
  status: JobStatus;
  timer?: NodeJS.Timeout;
}

const jobs = new Map<string, Job>();

export function registerJob(name: string, intervalMs: number, fn: () => Promise<unknown>) {
  jobs.set(name, {
    name,
    intervalMs,
    fn,
    status: {
      name,
      intervalSec: Math.round(intervalMs / 1000),
      running: false,
      runs: 0,
      failures: 0,
      lastStartedAt: null,
      lastFinishedAt: null,
      lastDurationMs: null,
      lastError: null,
      lastResult: null,
    },
  });
}

export async function runJob(name: string) {
  const job = jobs.get(name);
  if (!job) throw new Error(`Unknown job ${name}`);
  if (job.status.running) return; // never overlap runs
  const started = Date.now();
  job.status.running = true;
  job.status.lastStartedAt = new Date(started).toISOString();
  try {
    job.status.lastResult = await job.fn();
    job.status.lastError = null;
  } catch (err) {
    job.status.failures++;
    job.status.lastError = err instanceof Error ? err.message.slice(0, 300) : 'unknown error';
    logger.error({ err, job: name }, 'background job failed');
  } finally {
    job.status.runs++;
    job.status.running = false;
    job.status.lastFinishedAt = new Date().toISOString();
    job.status.lastDurationMs = Date.now() - started;
  }
}

export function startJobs() {
  for (const job of jobs.values()) {
    if (job.timer) continue;
    job.timer = setInterval(() => void runJob(job.name), job.intervalMs);
    job.timer.unref();
  }
}

export function stopJobs() {
  for (const job of jobs.values()) {
    if (job.timer) clearInterval(job.timer);
    job.timer = undefined;
  }
}

export function jobStatuses(): JobStatus[] {
  return [...jobs.values()].map((j) => ({ ...j.status }));
}
