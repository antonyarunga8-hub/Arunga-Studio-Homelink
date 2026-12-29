import mongoose from 'mongoose';
import { AuditEvent } from '../modules/audit/audit';
import { Incident } from '../modules/monitoring/incidents';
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

/**
 * Waits for every index declared in the schemas. Unique indexes enforce
 * one-time codes, replay protection and pairing, so the server must not accept
 * requests before they exist, and must not start if one cannot be built.
 */
export async function ensureSchemaIndexes() {
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}

export async function ensureRetentionIndexes(telemetryRetentionDays: number, auditRetentionDays = 365, deviceRetentionDays = 90) {
  const telemetry = telemetryRetentionDays * 86400;
  // Devices not seen for this long are forgotten (names and labels included).
  await ensureTtl(NetworkDevice.collection, 'lastSeenAt', 'device_retention_ttl', deviceRetentionDays * 86400);
  await ensureTtl(TelemetrySnapshot.collection, 'receivedAt', 'telemetry_retention_ttl', telemetry);
  await ensureTtl(DeviceEvent.collection, 'at', 'device_event_retention_ttl', telemetry);
  await ensureTtl(AuditEvent.collection, 'at', 'audit_retention_ttl', auditRetentionDays * 86400);
  // Earlier versions expired incidents by start time, which deleted ones still open.
  const old = (await Incident.collection.indexes()).find((i) => i.name === 'startedAt_1' && i.expireAfterSeconds !== undefined);
  if (old) await Incident.collection.dropIndex('startedAt_1');
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}
