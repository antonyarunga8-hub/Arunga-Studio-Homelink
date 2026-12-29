import { Schema, model, type InferSchemaType, type Types } from 'mongoose';
import { GATEWAY_CAPABILITIES, GATEWAY_KINDS } from '@homelink/contracts';
import { HttpError } from '../../lib/errors';

const gatewaySchema = new Schema(
  {
    householdId: { type: Schema.Types.ObjectId, ref: 'Household', required: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    kind: { type: String, enum: GATEWAY_KINDS, required: true },
    /** Raw Ed25519 public key (base64). The private key never leaves the gateway. */
    publicKey: { type: String, required: true },
    keyFingerprint: { type: String, required: true },
    agentVersion: { type: String },
    platform: { type: String },
    capabilities: [{ type: String, enum: GATEWAY_CAPABILITIES }],
    enrolledBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    lastSeenAt: { type: Date },
    lastTelemetryAt: { type: Date },
    /** When the device list was last read successfully (unset on older records). */
    lastInventoryAt: { type: Date },
    lastUptimeSec: { type: Number },
    revokedAt: { type: Date },
    revokedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    keyRotatedAt: { type: Date },
    /** Fingerprints of keys this gateway used before rotation (for audit). */
    previousKeyFingerprints: [{ type: String }],
    /** Reports waiting in the agent's offline buffer, as last reported. */
    bufferedReports: { type: Number },
  },
  { timestamps: true },
);
gatewaySchema.index({ householdId: 1, revokedAt: 1 });
gatewaySchema.index({ publicKey: 1 }, { unique: true });
gatewaySchema.index({ revokedAt: 1, lastSeenAt: 1 });

export type GatewayDoc = InferSchemaType<typeof gatewaySchema> & { _id: Types.ObjectId; createdAt: Date };
export const Gateway = model('Gateway', gatewaySchema, 'gateways');

/** Bounds the telemetry one household can store. */
export const MAX_GATEWAYS_PER_HOUSEHOLD = 10;

export async function assertRoomForGateway(householdId: Types.ObjectId) {
  if ((await Gateway.countDocuments({ householdId, revokedAt: null })) >= MAX_GATEWAYS_PER_HOUSEHOLD) {
    throw new HttpError(409, 'limit_reached', `A household can have up to ${MAX_GATEWAYS_PER_HOUSEHOLD} gateways. Remove one first.`);
  }
}

/** One-time, short-lived pairing codes. Stored as hashes only. */
const enrollmentSchema = new Schema(
  {
    householdId: { type: Schema.Types.ObjectId, ref: 'Household', required: true },
    codeHash: { type: String, required: true },
    gatewayName: { type: String, required: true, maxlength: 60 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date },
    gatewayId: { type: Schema.Types.ObjectId, ref: 'Gateway' },
  },
  { timestamps: true },
);
enrollmentSchema.index({ codeHash: 1 }, { unique: true });
// Keep used/expired codes for a day for auditing, then let MongoDB delete them.
enrollmentSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 3600 });

export const GatewayEnrollment = model('GatewayEnrollment', enrollmentSchema, 'gatewayEnrollments');

/** Replay protection: each signed request nonce may be used once. */
const nonceSchema = new Schema({
  gatewayId: { type: Schema.Types.ObjectId, required: true },
  nonce: { type: String, required: true },
  expiresAt: { type: Date, required: true },
});
nonceSchema.index({ gatewayId: 1, nonce: 1 }, { unique: true });
nonceSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GatewayNonce = model('GatewayNonce', nonceSchema, 'gatewayNonces');
