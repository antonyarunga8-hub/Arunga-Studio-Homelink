import { Router } from 'express';
import { commandListQuerySchema, createCommandSchema, roleHas } from '@homelink/contracts';
import { badRequest, notFound } from '../../lib/errors';
import { requireHousehold } from '../../middleware/household-access';
import { objectId, parse } from '../../middleware/validate';
import { audit } from '../audit/audit';
import { commandDto, expireOverdue, GatewayCommand, queueCommand } from './commands';

/**
 * User-facing command API. `requireHousehold('gateways.read')` establishes
 * membership; the specific permission for each command type is checked in
 * `queueCommand` against the allowlist.
 */
export function commandRoutes(): Router {
  const r = Router();

  r.post('/households/:householdId/gateways/:gatewayId/commands', requireHousehold('gateways.read'), async (req, res) => {
    const input = parse(createCommandSchema, req.body);
    const idem = req.get('idempotency-key');
    if (idem !== undefined && !/^[A-Za-z0-9_-]{8,64}$/.test(idem)) throw badRequest('Idempotency-Key must be 8–64 URL-safe characters');
    try {
      const { command, created } = await queueCommand({
        householdId: req.household!.id,
        gatewayId: objectId(req.params.gatewayId),
        role: req.household!.role,
        userId: req.auth!.userId,
        userLabel: req.auth!.displayName,
        type: input.type,
        params: input.params,
        confirm: input.confirm,
        idempotencyKey: idem,
      });
      if (created) {
        await audit(req, {
          householdId: req.household!.id,
          actorType: 'user',
          actorId: req.auth!.userId,
          actorLabel: req.auth!.email,
          action: 'command.queue',
          targetType: 'command',
          targetId: String(command._id),
          outcome: 'success',
          metadata: { type: input.type, gatewayId: String(command.gatewayId), disruptive: command.disruptive },
        });
      }
      res.status(created ? 202 : 200).json(commandDto(command));
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 403 || status === 409 || status === 428) {
        await audit(req, {
          householdId: req.household!.id,
          actorType: 'user',
          actorId: req.auth!.userId,
          actorLabel: req.auth!.email,
          action: 'command.queue',
          targetType: 'gateway',
          targetId: String(req.params.gatewayId),
          outcome: status === 403 ? 'denied' : 'failure',
          metadata: { type: input.type, reason: (err as Error).message },
        });
      }
      throw err;
    }
  });

  r.get('/households/:householdId/commands', requireHousehold('gateways.read'), async (req, res) => {
    const q = parse(commandListQuerySchema, req.query);
    await expireOverdue();
    const filter: Record<string, unknown> = {
      householdId: req.household!.id,
      ...(q.gatewayId ? { gatewayId: objectId(q.gatewayId) } : {}),
      ...(q.type ? { type: q.type } : {}),
      ...(q.before ? { createdAt: { $lt: new Date(q.before) } } : {}),
    };
    const items = await GatewayCommand.find(filter)
      .sort({ createdAt: -1 })
      .limit(q.limit)
      .lean();
    const dtos = items.map(commandDto);
    res.json({ items: dtos, nextBefore: dtos.length === q.limit ? dtos[dtos.length - 1]!.createdAt : null });
  });

  r.get('/households/:householdId/commands/:commandId', requireHousehold('gateways.read'), async (req, res) => {
    await expireOverdue();
    const c = await GatewayCommand.findOne({ _id: objectId(req.params.commandId), householdId: req.household!.id }).lean();
    if (!c) throw notFound('Command not found');
    res.json(commandDto(c));
  });

  r.post('/households/:householdId/commands/:commandId/cancel', requireHousehold('gateways.read'), async (req, res) => {
    const filter: Record<string, unknown> = {
      _id: objectId(req.params.commandId),
      householdId: req.household!.id,
      status: 'queued',
      // Members may cancel their own commands; managers may cancel any.
      ...(roleHas(req.household!.role, 'commands.run') ? {} : { requestedBy: req.auth!.userId }),
    };
    const c = await GatewayCommand.findOneAndUpdate(
      filter,
      { status: 'cancelled', completedAt: new Date(), error: `Cancelled by ${req.auth!.displayName}` },
      { returnDocument: 'after' },
    ).lean();
    if (!c) throw notFound('No waiting command to cancel');
    await audit(req, {
      householdId: req.household!.id,
      actorType: 'user',
      actorId: req.auth!.userId,
      actorLabel: req.auth!.email,
      action: 'command.cancel',
      targetType: 'command',
      targetId: String(c._id),
      outcome: 'success',
    });
    res.json(commandDto(c));
  });

  return r;
}
