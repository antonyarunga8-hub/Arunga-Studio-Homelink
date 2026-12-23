import mongoose from 'mongoose';
import { TelemetrySnapshot } from '../modules/telemetry/telemetry.models';
import { logger } from './logger';

export async function connectDatabase(uri: string) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, autoIndex: true });
  logger.info({ host: mongoose.connection.host }, 'connected to MongoDB');
}

/** Creates or updates the telemetry TTL index to match the configured retention. */
export async function ensureRetentionIndexes(telemetryRetentionDays: number) {
  const coll = TelemetrySnapshot.collection;
  const expireAfterSeconds = telemetryRetentionDays * 86400;
  const name = 'telemetry_retention_ttl';
  try {
    await coll.createIndex({ receivedAt: 1 }, { name, expireAfterSeconds });
  } catch (err) {
    const code = (err as { codeName?: string }).codeName;
    if (code === 'IndexOptionsConflict' || code === 'IndexKeySpecsConflict') {
      await mongoose.connection.db!.command({
        collMod: coll.collectionName,
        index: { name, expireAfterSeconds },
      });
    } else {
      throw err;
    }
  }
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}
