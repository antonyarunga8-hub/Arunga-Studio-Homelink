import { Schema, model, type Types } from 'mongoose';
import type { Request } from 'express';
import { logger } from '../../infrastructure/logger';

/**
 * Append-only audit trail. The application never updates or deletes audit
 * events; retention is a documented operational policy (see docs).
 */
const auditEventSchema = new Schema({
  at: { type: Date, required: true, default: () => new Date() },
  householdId: { type: Schema.Types.ObjectId },
  actorType: { type: String, enum: ['user', 'gateway', 'system'], required: true },
  actorId: { type: Schema.Types.ObjectId },
  actorLabel: { type: String, required: true },
  action: { type: String, required: true },
  targetType: String,
  targetId: String,
  outcome: { type: String, enum: ['success', 'denied', 'failure'], required: true },
  requestId: String,
  ip: String,
  metadata: { type: Schema.Types.Mixed, default: {} },
});
auditEventSchema.index({ householdId: 1, at: -1 });
auditEventSchema.index({ actorId: 1, at: -1 });

export const AuditEvent = model('AuditEvent', auditEventSchema, 'auditEvents');

export interface AuditInput {
  householdId?: Types.ObjectId | string;
  actorType: 'user' | 'gateway' | 'system';
  actorId?: Types.ObjectId | string;
  actorLabel: string;
  action: string;
  targetType?: string;
  targetId?: string;
  outcome: 'success' | 'denied' | 'failure';
  metadata?: Record<string, unknown>;
}

export async function audit(req: Request | null, input: AuditInput): Promise<void> {
  try {
    await AuditEvent.create({
      ...input,
      requestId: req?.id ? String(req.id) : undefined,
      ip: req?.ip,
    });
  } catch (err) {
    // Audit failure must be visible to operators but must not leak to clients.
    logger.error({ err, action: input.action }, 'audit write failed');
  }
}
