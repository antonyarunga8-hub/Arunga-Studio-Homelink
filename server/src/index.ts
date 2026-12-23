import { createApp } from './app';
import { loadEnv } from './config/env';
import { connectDatabase, disconnectDatabase, ensureRetentionIndexes } from './infrastructure/database';
import { logger } from './infrastructure/logger';

async function main() {
  const env = loadEnv();
  await connectDatabase(env.MONGODB_URI);
  await ensureRetentionIndexes(env.TELEMETRY_RETENTION_DAYS);
  const app = createApp(env);
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, authProvider: env.AUTH_PROVIDER, devGateways: env.ALLOW_DEV_GATEWAYS }, 'Home Link API listening');
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'shutting down');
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
