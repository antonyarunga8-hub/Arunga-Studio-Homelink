import { Schema, model, type InferSchemaType, type Types } from 'mongoose';
import { DATA_SOURCES, DEVICE_CATEGORIES } from '@homelink/contracts';

const probeSchema = new Schema(
  { target: String, ok: Boolean, latencyMs: Number, error: String },
  { _id: false },
);

/** Telemetry retention is enforced by a TTL index created at startup (see ensureIndexes). */
const telemetrySnapshotSchema = new Schema({
  householdId: { type: Schema.Types.ObjectId, required: true },
  gatewayId: { type: Schema.Types.ObjectId, required: true },
  observedAt: { type: Date, required: true },
  receivedAt: { type: Date, required: true },
  gateway: {
    uptimeSec: Number,
    load1: Number,
    memoryUsedPct: Number,
    source: { type: String, enum: DATA_SOURCES },
  },
  internet: {
    reachable: Boolean,
    dns: probeSchema,
    probes: [probeSchema],
    packetLossPct: Number,
    medianLatencyMs: Number,
  },
  deviceCount: Number,
  onlineDeviceCount: Number,
  /** False when the gateway could not read its device list for this report. */
  devicesAvailable: Boolean,
  devicesSource: { type: String, enum: DATA_SOURCES },
});
telemetrySnapshotSchema.index({ householdId: 1, observedAt: -1 });
telemetrySnapshotSchema.index({ gatewayId: 1, observedAt: -1 });

export type TelemetrySnapshotDoc = InferSchemaType<typeof telemetrySnapshotSchema> & { _id: Types.ObjectId };
export const TelemetrySnapshot = model('TelemetrySnapshot', telemetrySnapshotSchema, 'telemetrySnapshots');

/**
 * Live inventory of devices observed on a household network.
 * MAC addresses are personal data: the API masks them for roles without
 * `devices.read_identifiers`, and `macKey` (HMAC) is used for lookups.
 */
const networkDeviceSchema = new Schema(
  {
    householdId: { type: Schema.Types.ObjectId, required: true },
    gatewayId: { type: Schema.Types.ObjectId, required: true },
    macKey: { type: String, required: true },
    mac: { type: String, required: true },
    ipv4: String,
    hostname: String,
    connection: { type: String, enum: ['wifi', 'ethernet', 'unknown'], default: 'unknown' },
    band: String,
    signalDbm: Number,
    online: { type: Boolean, default: false },
    label: { type: String, maxlength: 60 },
    /** User-defined group such as "Living room" or "Kids". */
    group: { type: String, maxlength: 40 },
    /** Free-text note on whose device this is, entered by the household. Never inferred. */
    ownerLabel: { type: String, maxlength: 40 },
    /** When true, only roles with devices.read_identifiers can see this device. */
    restricted: { type: Boolean, default: false },
    category: { type: String, enum: DEVICE_CATEGORIES, default: 'unknown' },
    categorySource: { type: String, enum: ['user', 'unclassified'], default: 'unclassified' },
    source: { type: String, enum: DATA_SOURCES, required: true },
    firstSeenAt: { type: Date, required: true },
    lastSeenAt: { type: Date, required: true },
  },
  { timestamps: true },
);
networkDeviceSchema.index({ gatewayId: 1, macKey: 1 }, { unique: true });
networkDeviceSchema.index({ householdId: 1, online: -1, lastSeenAt: -1 });
networkDeviceSchema.index({ householdId: 1, group: 1 });

export type NetworkDeviceDoc = InferSchemaType<typeof networkDeviceSchema> & { _id: Types.ObjectId };
export const NetworkDevice = model('NetworkDevice', networkDeviceSchema, 'networkDevices');

/**
 * Device connection history: discovered / online / offline transitions.
 * Retained for the telemetry retention period (TTL index set at startup).
 */
const deviceEventSchema = new Schema({
  householdId: { type: Schema.Types.ObjectId, required: true },
  gatewayId: { type: Schema.Types.ObjectId, required: true },
  deviceId: { type: Schema.Types.ObjectId, required: true },
  type: { type: String, enum: ['discovered', 'online', 'offline'], required: true },
  at: { type: Date, required: true },
});
deviceEventSchema.index({ deviceId: 1, at: -1 });
deviceEventSchema.index({ householdId: 1, at: -1 });

export const DeviceEvent = model('DeviceEvent', deviceEventSchema, 'deviceEvents');
