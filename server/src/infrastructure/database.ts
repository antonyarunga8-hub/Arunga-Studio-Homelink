import mongoose from 'mongoose';
import { AuditEvent } from '../modules/audit/audit';
import { DeviceEvent, NetworkDevice, TelemetrySnapshot } from '../modules/telemetry/telemetry.models';
import { logger } from './logger';

export async function connectDatabase(uri: string) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, autoIndex: true });
  logger.info({ host: mongoose.connection.host }, 'connected to MongoDB');
}

/** Creates or updates a TTL index so retention follows configuration on every start. */
interface TtlCollection {
  collectionName: string;
  createIndex(spec: Record<string, 1>, options: { name: string; expireAfterSeconds: number }): Promise<unknown>;
}

async function ensureTtl(coll: TtlCollection, field: string, name: string, expireAfterSeconds: number) {
  try {
    await coll.createIndex({ [field]: 1 }, { name, expireAfterSeconds });
  } catch (err) {
    const code = (err as { codeName?: string }).codeName;
    if (code === 'IndexOptionsConflict' || code === 'IndexKeySpecsConflict') {
      await mongoose.connection.db!.command({ collMod: coll.collectionName, index: { name, expireAfterSeconds } });
    } else {
      throw err;
    }
  }
}

export async function ensureRetentionIndexes(telemetryRetentionDays: number, auditRetentionDays = 365, deviceRetentionDays = 90) {
  const telemetry = telemetryRetentionDays * 86400;
  // Devices not seen for this long are forgotten (names and labels included).
  await ensureTtl(NetworkDevice.collection, 'lastSeenAt', 'device_retention_ttl', deviceRetentionDays * 86400);
  await ensureTtl(TelemetrySnapshot.collection, 'receivedAt', 'telemetry_retention_ttl', telemetry);
  await ensureTtl(DeviceEvent.collection, 'at', 'device_event_retention_ttl', telemetry);
  await ensureTtl(AuditEvent.collection, 'at', 'audit_retention_ttl', auditRetentionDays * 86400);
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}
