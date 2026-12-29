import { Schema, model, type Types } from 'mongoose';
import {
  COMMAND_DEFINITIONS,
  COMMAND_DELIVERY_WINDOW_SEC,
  COMMAND_RESULT_SCHEMAS,
  COMMAND_STATUSES,
  COMMAND_TYPES,
  roleHas,
  type CommandDto,
  type CommandResultInput,
  type CommandStatus,
  type CommandType,
  type GatewayCapability,
  type GatewayCommandEnvelope,
  type HouseholdRole,
} from '@homelink/contracts';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../../lib/errors';
import { Gateway } from '../gateways/gateway.models';
import { notify } from '../notifications/notifications';

/**
 * Gateway commands. Lifecycle:
 *
 *   queued ──poll──▶ delivered ──result──▶ succeeded | failed | rejected
 *     │                  │
 *     ├─ not polled within 10 min ─▶ expired
 *     ├─ user cancels ─▶ cancelled
 *     └──────────────────┴─ no result within timeout ─▶ timed_out
 *
 * Each transition is a conditional update on the current status, so a result
 * can be recorded only once (replay-safe) and never after expiry.
 */
const commandSchema = new Schema(
  {
    householdId: { type: Schema.Types.ObjectId, required: true },
    gatewayId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: COMMAND_TYPES, required: true },
    params: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: COMMAND_STATUSES, required: true, default: 'queued' },
    disruptive: { type: Boolean, required: true },
    requestedBy: { type: Schema.Types.ObjectId, required: true },
    requestedByLabel: { type: String, required: true },
    idempotencyKey: { type: String },
    expiresAt: { type: Date, required: true },
    timeoutSec: { type: Number, required: true },
    deliveredAt: { type: Date },
    deadlineAt: { type: Date },
    completedAt: { type: Date },
    result: { type: Schema.Types.Mixed },
    error: { type: String, maxlength: 300 },
  },
  { timestamps: true },
);
commandSchema.index({ gatewayId: 1, status: 1, createdAt: 1 });
commandSchema.index({ householdId: 1, createdAt: -1 });
// For the job that expires and times out commands every minute.
commandSchema.index({ status: 1, expiresAt: 1 });
commandSchema.index({ status: 1, deadlineAt: 1 });
commandSchema.index(
  { householdId: 1, requestedBy: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);
// Command history is kept for 90 days.
commandSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 86400 });

export const GatewayCommand = model('GatewayCommand', commandSchema, 'gatewayCommands');

export function commandDto(c: {
  _id: Types.ObjectId;
  gatewayId: Types.ObjectId;
  type: string;
  params?: unknown;
  status: string;
  disruptive: boolean;
  requestedByLabel: string;
  createdAt: Date;
  expiresAt: Date;
  deliveredAt?: Date | null;
  completedAt?: Date | null;
  result?: unknown;
  error?: string | null;
}): CommandDto {
  const type = c.type as CommandType;
  return {
    id: String(c._id),
    gatewayId: String(c.gatewayId),
    type,
    label: COMMAND_DEFINITIONS[type]?.label ?? type,
    params: (c.params as Record<string, unknown>) ?? {},
    status: c.status as CommandStatus,
    disruptive: c.disruptive,
    requestedBy: c.requestedByLabel,
    createdAt: c.createdAt.toISOString(),
    expiresAt: c.expiresAt.toISOString(),
    deliveredAt: c.deliveredAt ? c.deliveredAt.toISOString() : null,
    completedAt: c.completedAt ? c.completedAt.toISOString() : null,
    result: (c.result as Record<string, unknown>) ?? null,
    error: c.error ?? null,
  };
}

export interface QueueCommandInput {
  householdId: Types.ObjectId;
  gatewayId: Types.ObjectId;
  role: HouseholdRole;
  userId: Types.ObjectId;
  userLabel: string;
  type: CommandType;
  params: Record<string, unknown>;
  confirm?: boolean;
  idempotencyKey?: string;
}

/** Validates and queues a command. All checks run server-side. */
export async function queueCommand(input: QueueCommandInput) {
  const def = COMMAND_DEFINITIONS[input.type];
  if (!roleHas(input.role, def.permission)) throw forbidden(`Your role cannot run "${def.label}"`);

  const gateway = await Gateway.findOne({ _id: input.gatewayId, householdId: input.householdId }).lean();
  if (!gateway) throw notFound('Gateway not found');
  if (gateway.revokedAt) throw new HttpError(409, 'gateway_revoked', 'This gateway has been removed');
  const caps = (gateway.capabilities ?? []) as GatewayCapability[];
  if (!caps.includes('commands.v1')) {
    throw new HttpError(409, 'unsupported', 'This gateway’s agent does not support commands. Update the agent.');
  }
  if (!caps.includes(def.capability)) {
    throw new HttpError(409, 'unsupported', `This gateway does not support "${def.label}"`);
  }
  const parsed = def.params.safeParse(input.params);
  if (!parsed.success) throw badRequest('Invalid command parameters', parsed.error.issues);
  if (def.disruptive && input.confirm !== true) {
    throw new HttpError(428, 'confirmation_required', `"${def.label}" interrupts monitoring briefly. Confirm to continue.`);
  }

  if (input.idempotencyKey) {
    const existing = await GatewayCommand.findOne({
      householdId: input.householdId,
      requestedBy: input.userId,
      idempotencyKey: input.idempotencyKey,
    }).lean();
    if (existing) {
      if (existing.type !== input.type || String(existing.gatewayId) !== String(input.gatewayId)) {
        throw conflict('Idempotency-Key was already used for a different command');
      }
      return { command: existing, created: false };
    }
  }

  // At most 5 unfinished commands per gateway, to bound queue growth.
  const open = await GatewayCommand.countDocuments({ gatewayId: input.gatewayId, status: { $in: ['queued', 'delivered'] } });
  if (open >= 5) throw new HttpError(429, 'queue_full', 'This gateway already has several commands waiting. Try again shortly.');

  const now = Date.now();
  try {
    const command = await GatewayCommand.create({
      householdId: input.householdId,
      gatewayId: input.gatewayId,
      type: input.type,
      params: parsed.data,
      status: 'queued',
      disruptive: def.disruptive,
      requestedBy: input.userId,
      requestedByLabel: input.userLabel,
      idempotencyKey: input.idempotencyKey,
      expiresAt: new Date(now + COMMAND_DELIVERY_WINDOW_SEC * 1000),
      timeoutSec: def.timeoutSec,
    });
    return { command: command.toObject(), created: true };
  } catch (err) {
    if ((err as { code?: number }).code === 11000 && input.idempotencyKey) {
      const existing = await GatewayCommand.findOne({ householdId: input.householdId, requestedBy: input.userId, idempotencyKey: input.idempotencyKey }).lean();
      if (existing) return { command: existing, created: false };
    }
    throw err;
  }
}

/** Gateway poll: atomically claims up to `max` queued, unexpired commands. */
export async function claimCommands(gatewayId: Types.ObjectId, max = 5): Promise<GatewayCommandEnvelope[]> {
  const out: GatewayCommandEnvelope[] = [];
  for (let i = 0; i < max; i++) {
    const now = new Date();
    const c = await GatewayCommand.findOneAndUpdate(
      { gatewayId, status: 'queued', expiresAt: { $gt: now } },
      [
        {
          $set: {
            status: 'delivered',
            deliveredAt: now,
            deadlineAt: { $add: [now, { $multiply: ['$timeoutSec', 1000] }] },
          },
        },
      ],
      { sort: { createdAt: 1 }, returnDocument: 'after', updatePipeline: true },
    ).lean();
    if (!c) break;
    out.push({
      id: String(c._id),
      type: c.type as CommandType,
      params: (c.params as Record<string, unknown>) ?? {},
      issuedAt: c.createdAt.toISOString(),
      expiresAt: (c.deadlineAt ?? c.expiresAt).toISOString(),
      timeoutSec: c.timeoutSec,
    });
  }
  return out;
}

/** Records a gateway's result once. Late, duplicate or foreign results are refused. */
export async function recordResult(gatewayId: Types.ObjectId, commandId: Types.ObjectId, input: CommandResultInput) {
  const current = await GatewayCommand.findOne({ _id: commandId, gatewayId }).lean();
  if (!current) throw notFound('Command not found');
  if (current.status !== 'delivered') {
    throw new HttpError(409, 'command_closed', `Command is already ${current.status}`);
  }
  let result: Record<string, unknown> | undefined;
  if (input.status === 'succeeded') {
    const schema = COMMAND_RESULT_SCHEMAS[current.type as CommandType];
    const parsed = schema.safeParse(input.result ?? {});
    if (!parsed.success) throw badRequest('Result does not match the command result schema', parsed.error.issues);
    result = parsed.data as Record<string, unknown>;
  } else if (input.result) {
    // Failed diagnostics may still carry partial results; validate the same way.
    const parsed = COMMAND_RESULT_SCHEMAS[current.type as CommandType].safeParse(input.result);
    if (parsed.success) result = parsed.data as Record<string, unknown>;
  }
  const now = new Date();
  const updated = await GatewayCommand.findOneAndUpdate(
    { _id: commandId, gatewayId, status: 'delivered', deadlineAt: { $gt: now } },
    { status: input.status, completedAt: now, result, error: input.error },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) {
    await expireOverdue(now);
    throw new HttpError(409, 'command_closed', 'The command timed out before the result arrived');
  }
  await notify({
    householdId: updated.householdId,
    type: 'command.completed',
    severity: updated.status === 'succeeded' ? 'info' : 'warning',
    title: `${COMMAND_DEFINITIONS[updated.type as CommandType].label}: ${updated.status}`,
    body: updated.error ?? (updated.status === 'succeeded' ? 'Finished successfully.' : 'The gateway could not complete the command.'),
    link: `/h/${updated.householdId}/diagnostics`,
    dedupeKey: `command:${updated._id}:done`,
    recipients: [updated.requestedBy],
  });
  return updated;
}

/** Background job: expires undelivered commands and times out unanswered ones. */
export async function expireOverdue(now = new Date()) {
  const expired = await GatewayCommand.updateMany(
    { status: 'queued', expiresAt: { $lte: now } },
    { status: 'expired', completedAt: now, error: 'The gateway did not pick up this command in time' },
  );
  const timedOut = await GatewayCommand.updateMany(
    { status: 'delivered', deadlineAt: { $lte: now } },
    { status: 'timed_out', completedAt: now, error: 'The gateway did not report a result in time' },
  );
  return { expired: expired.modifiedCount, timedOut: timedOut.modifiedCount };
}

export async function cancelOpenCommands(gatewayId: Types.ObjectId, reason: string) {
  await GatewayCommand.updateMany(
    { gatewayId, status: { $in: ['queued', 'delivered'] } },
    { status: 'cancelled', completedAt: new Date(), error: reason },
  );
}

