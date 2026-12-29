import { createApp } from './app';
import { loadEnv } from './config/env';
import { connectDatabase, disconnectDatabase, ensureRetentionIndexes, ensureSchemaIndexes } from './infrastructure/database';
import { registerBackgroundJobs } from './jobs';
import { startJobs, stopJobs } from './infrastructure/jobs';
import { logger } from './infrastructure/logger';

async function main() {
  const env = loadEnv();
  await connectDatabase(env.MONGODB_URI);
  await ensureSchemaIndexes();
  await ensureRetentionIndexes(env.TELEMETRY_RETENTION_DAYS, env.AUDIT_RETENTION_DAYS, env.DEVICE_RETENTION_DAYS);
  const app = createApp(env);
  registerBackgroundJobs();
  if (env.JOBS_ENABLED) startJobs();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, authProvider: env.AUTH_PROVIDER, devGateways: env.ALLOW_DEV_GATEWAYS }, 'Home Link API listening');
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'shutting down');
    stopJobs();
    server.close(() => {
      void disconnectDatabase().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});
