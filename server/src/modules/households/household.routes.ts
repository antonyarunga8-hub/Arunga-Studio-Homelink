import { Router } from 'express';
import type { ClientSession, Types } from 'mongoose';
import { z } from 'zod';
import {
  computeHealth,
  createEnrollmentSchema,
  createHouseholdSchema,
  deleteHouseholdSchema,
  deviceListQuerySchema,
  gatewayUpdateSchema,
  roleHas,
  telemetryQuerySchema,
  transferOwnershipSchema,
  troubleshoot,
  updateDeviceSchema,
  updateHouseholdSchema,
  TELEMETRY_STALE_AFTER_MS,
  type AuditEventDto,
  type DiagnosticCheckResult,
  type EnrollmentDto,
  type HouseholdRole,
  type IncidentDto,
  type NetworkSummaryDto,
  type OverviewDto,
} from '@homelink/contracts';
import type { Env } from '../../config/env';
import { aiProvider } from '../ai/provider';
import { generateEnrollmentCode, sha256Hex } from '../../lib/crypto';
import { inTransaction } from '../../infrastructure/transaction';
import { badRequest, conflict, HttpError, notFound } from '../../lib/errors';
import { requireHousehold } from '../../middleware/household-access';
import { objectId, parse } from '../../middleware/validate';
import { audit, AuditEvent } from '../audit/audit';
import { cancelOpenCommands, GatewayCommand } from '../commands/commands';
import { deviceDto, gatewayDto, hasFreshInventory, gatewayStatus, householdDto, telemetryPointDto } from '../dto';
import { assertRoomForGateway, Gateway, GatewayEnrollment } from '../gateways/gateway.models';
import { Incident } from '../monitoring/incidents';
import { notify } from '../notifications/notifications';
import { DeviceEvent, NetworkDevice, TelemetrySnapshot } from '../telemetry/telemetry.models';
import { deleteHouseholdData } from './household.lifecycle';
import { Household, Membership } from './household.models';
import { withdrawDelegatedAccess } from './member-access';
import { User } from '../auth/auth.models';

const ENROLLMENT_TTL_MS = 15 * 60 * 1000;
/** An on-demand test describes the network then, not now; older ones stay in the command history only. */
const DIAGNOSTICS_CURRENT_MS = 24 * 3600 * 1000;

export const auditQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    before: z.string().datetime({ offset: true }).optional(),
    targetId: z.string().regex(/^[a-f0-9]{24}$/).optional(),
    actionPrefix: z.string().regex(/^[a-z_.]{1,40}$/).optional(),
  })
  .strict();

const MAX_TELEMETRY_SCAN = 20_000;

type Snapshot = { observedAt: Date; internet?: { reachable?: boolean | null; medianLatencyMs?: number | null } | null };
export function downsample<T extends Snapshot>(points: T[], limit: number): T[] {
  if (points.length <= limit) return points;
  const t0 = points[0]!.observedAt.getTime();
  const span = Math.max(1, points[points.length - 1]!.observedAt.getTime() - t0 + 1);
  const buckets: T[][] = Array.from({ length: limit }, () => []);
  for (const p of points) buckets[Math.min(limit - 1, Math.floor(((p.observedAt.getTime() - t0) / span) * limit))]!.push(p);
  const out: T[] = [];
  for (const b of buckets) {
    if (b.length === 0) continue;
    const down = b.find((p) => p.internet?.reachable === false);
    if (down) {
      out.push(down);
      continue;
    }
    const sorted = [...b].sort((a, c) => (a.internet?.medianLatencyMs ?? 0) - (c.internet?.medianLatencyMs ?? 0));
    out.push(sorted[Math.floor(sorted.length / 2)]!);
  }
  return out;
}

export const summaryQuerySchema = z.object({ hours: z.coerce.number().int().min(1).max(24 * 30).default(24) }).strict();
export const incidentQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    before: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

async function freshGatewayIds(householdId: Types.ObjectId) {
  const gateways = await Gateway.find({ householdId, revokedAt: null }).select('revokedAt lastInventoryAt lastTelemetryAt').lean();
  return gateways.filter((g) => hasFreshInventory(g)).map((g) => g._id);
}

async function gatewayIsFresh(gatewayId: Types.ObjectId) {
  const g = await Gateway.findById(gatewayId).select('revokedAt lastInventoryAt lastTelemetryAt').lean();
  return !!g && hasFreshInventory(g);
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function incidentDto(i: {
  _id: Types.ObjectId;
  gatewayId: Types.ObjectId;
  kind: string;
  startedAt: Date;
  endedAt?: Date | null;
  peakValue?: number | null;
}): IncidentDto {
  return {
    id: String(i._id),
    gatewayId: String(i.gatewayId),
    kind: i.kind as IncidentDto['kind'],
    startedAt: i.startedAt.toISOString(),
    endedAt: i.endedAt ? i.endedAt.toISOString() : null,
    durationSec: i.endedAt ? Math.round((i.endedAt.getTime() - i.startedAt.getTime()) / 1000) : null,
    peakValue: i.peakValue ?? null,
  };
}

export function householdRoutes(env: Env): Router {
  const r = Router();
  const actor = (req: Express.Request) => ({
    actorType: 'user' as const,
    actorId: req.auth!.userId,
    actorLabel: req.auth!.email,
  });

  /* ---------- Households ---------- */

  r.get('/households', async (req, res) => {
    const memberships = await Membership.find({ userId: req.auth!.userId, status: 'active' }).lean();
    const households = await Household.find({
      _id: { $in: memberships.map((m) => m.householdId) },
      status: 'active',
    }).lean();
    const roleById = new Map(memberships.map((m) => [String(m.householdId), m.role as HouseholdRole]));
    res.json({ items: households.map((h) => householdDto(h, roleById.get(String(h._id))!)) });
  });

  r.post('/households', async (req, res) => {
    const input = parse(createHouseholdSchema, req.body);
    const owned = await Household.countDocuments({ ownerId: req.auth!.userId, status: 'active' });
    if (owned >= 10) throw new HttpError(409, 'limit_reached', 'You can own up to 10 households');
    const household = await inTransaction((session) => createHousehold(input, req.auth!.userId, session));
    await audit(req, {
      ...actor(req),
      householdId: household._id,
      action: 'household.create',
      targetType: 'household',
      targetId: String(household._id),
      outcome: 'success',
    });
    res.status(201).json(householdDto(household, 'owner'));
  });

  r.get('/households/:householdId', requireHousehold('household.read'), async (req, res) => {
    const h = await Household.findById(req.household!.id).lean();
    res.json(householdDto(h!, req.household!.role));
  });

  r.patch('/households/:householdId', requireHousehold('household.update'), async (req, res) => {
    const input = parse(updateHouseholdSchema, req.body);
    const h = await Household.findByIdAndUpdate(req.household!.id, input, { returnDocument: 'after' }).lean();
    await audit(req, {
      ...actor(req),
      householdId: req.household!.id,
      action: 'household.update',
      targetType: 'household',
      targetId: String(req.household!.id),
      outcome: 'success',
      metadata: { fields: Object.keys(input) },
    });
    res.json(householdDto(h!, req.household!.role));
  });

  r.delete('/households/:householdId', requireHousehold('household.delete'), async (req, res) => {
    const input = parse(deleteHouseholdSchema, req.body ?? {});
    if (input.confirmName.trim() !== req.household!.name) {
      throw badRequest('Type the household name exactly to confirm deletion');
    }
    await deleteHouseholdData(req.household!.id);
    await audit(req, {
      ...actor(req),
      householdId: req.household!.id,
      action: 'household.delete',
      targetType: 'household',
      targetId: String(req.household!.id),
      outcome: 'success',
    });
    res.status(204).end();
  });

  r.post('/households/:householdId/transfer-ownership', requireHousehold('household.transfer'), async (req, res) => {
    const input = parse(transferOwnershipSchema, req.body);
    if (input.confirmName.trim() !== req.household!.name) throw badRequest('Type the household name exactly to confirm');
    const newOwnerId = objectId(input.newOwnerUserId);
    if (String(newOwnerId) === String(req.auth!.userId)) throw badRequest('You already own this household');
    await inTransaction((session) => transferOwnership(req.household!.id, req.auth!.userId, newOwnerId, session));
    await withdrawDelegatedAccess(req.household!.id, req.auth!.userId, 'admin');
    await audit(req, {
      ...actor(req),
      householdId: req.household!.id,
      action: 'household.transfer_ownership',
      targetType: 'user',
      targetId: String(newOwnerId),
      outcome: 'success',
    });
    await notify({
      householdId: req.household!.id,
      type: 'member.changed',
      title: 'Household ownership transferred',
      body: `${req.auth!.displayName} transferred ownership of ${req.household!.name}.`,
      dedupeKey: `transfer:${req.household!.id}:${Date.now()}`,
    });
    res.status(204).end();
  });

  /* ---------- Overview & network monitoring ---------- */

  r.get('/households/:householdId/overview', requireHousehold('network.read'), async (req, res) => {
    const householdId = req.household!.id;
    const now = new Date();
    const canSeeRestricted = roleHas(req.household!.role, 'devices.read_identifiers');
    const deviceFilter = { householdId, ...(canSeeRestricted ? {} : { restricted: { $ne: true } }) };
    // Only paired gateways count: a removed gateway must not hide newer data.
    const gateways = await Gateway.find({ householdId, revokedAt: null }).sort({ createdAt: 1 }).lean();
    const freshIds = gateways.filter((g) => hasFreshInventory(g, now)).map((g) => g._id);
    const [h, usableLatest, total, online, unknown, anyDevice] = await Promise.all([
      Household.findById(householdId).lean(),
      TelemetrySnapshot.findOne({ householdId, gatewayId: { $in: gateways.map((g) => g._id) } }).sort({ observedAt: -1 }).lean(),
      NetworkDevice.countDocuments(deviceFilter),
      NetworkDevice.countDocuments({ ...deviceFilter, online: true, gatewayId: { $in: freshIds } }),
      NetworkDevice.countDocuments({ ...deviceFilter, gatewayId: { $nin: freshIds } }),
      NetworkDevice.findOne({ householdId }).sort({ lastSeenAt: -1 }).select('source').lean(),
    ]);

    const health = computeHealth(
      usableLatest
        ? {
            observedAt: usableLatest.observedAt,
            now,
            internetReachable: !!usableLatest.internet?.reachable,
            packetLossPct: usableLatest.internet?.packetLossPct ?? 100,
            medianLatencyMs: usableLatest.internet?.medianLatencyMs ?? null,
            dnsOk: !!usableLatest.internet?.dns?.ok,
          }
        : null,
    );

    const body: OverviewDto = {
      household: householdDto(h!, req.household!.role),
      generatedAt: now.toISOString(),
      gateways: gateways.map((g) => gatewayDto(g, now)),
      latest: usableLatest
        ? {
            ...telemetryPointDto(usableLatest),
            gatewayUptimeSec: usableLatest.gateway?.uptimeSec ?? null,
            isStale: now.getTime() - usableLatest.observedAt.getTime() > TELEMETRY_STALE_AFTER_MS,
          }
        : null,
      devices: { total, online, unknown, source: (anyDevice?.source as OverviewDto['devices']['source']) ?? null },
      health,
      hasDevelopmentData: gateways.some((g) => g.kind === 'development'),
    };
    res.json(body);
  });

  r.get('/households/:householdId/network/summary', requireHousehold('network.read'), async (req, res) => {
    const q = parse(summaryQuerySchema, req.query);
    const householdId = req.household!.id;
    const since = new Date(Date.now() - q.hours * 3600_000);
    const activeGatewayIds = (await Gateway.find({ householdId, revokedAt: null }).select('_id').lean()).map((g) => g._id);
    const [agg] = await TelemetrySnapshot.aggregate<{ reports: number; reachable: number; latencies: number[] }>([
      { $match: { householdId, gatewayId: { $in: activeGatewayIds }, observedAt: { $gte: since } } },
      {
        $group: {
          _id: null,
          reports: { $sum: 1 },
          reachable: { $sum: { $cond: ['$internet.reachable', 1, 0] } },
          latencies: { $push: '$internet.medianLatencyMs' },
        },
      },
    ]);
    const [lastCheck, lastOk, openIncidents, incidents] = await Promise.all([
      TelemetrySnapshot.findOne({ householdId, gatewayId: { $in: activeGatewayIds } }).sort({ observedAt: -1 }).select('observedAt').lean(),
      TelemetrySnapshot.findOne({ householdId, gatewayId: { $in: activeGatewayIds }, 'internet.reachable': true })
        .sort({ observedAt: -1 })
        .select('observedAt')
        .lean(),
      Incident.countDocuments({ householdId, open: true }),
      Incident.countDocuments({ householdId, startedAt: { $gte: since } }),
    ]);
    const lat = (agg?.latencies ?? []).filter((v): v is number => typeof v === 'number').sort((a, b) => a - b);
    const body: NetworkSummaryDto = {
      windowHours: q.hours,
      reports: agg?.reports ?? 0,
      reachableReports: agg?.reachable ?? 0,
      availabilityPct: agg?.reports ? Math.round((agg.reachable / agg.reports) * 1000) / 10 : null,
      medianLatencyMs: lat.length ? lat[Math.floor(lat.length / 2)]! : null,
      lastCheckAt: lastCheck?.observedAt.toISOString() ?? null,
      lastSuccessfulCheckAt: lastOk?.observedAt.toISOString() ?? null,
      openIncidents,
      incidents,
    };
    res.json(body);
  });

  r.get('/households/:householdId/incidents', requireHousehold('network.read'), async (req, res) => {
    const q = parse(incidentQuerySchema, req.query);
    const items = await Incident.find({
      householdId: req.household!.id,
      ...(q.before ? { startedAt: { $lt: new Date(q.before) } } : {}),
    })
      .sort({ startedAt: -1 })
      .limit(q.limit)
      .lean();
    const dtos = items.map(incidentDto);
    res.json({ items: dtos, nextBefore: dtos.length === q.limit ? dtos[dtos.length - 1]!.startedAt : null });
  });

  r.get('/households/:householdId/troubleshoot', requireHousehold('network.read'), async (req, res) => {
    const householdId = req.household!.id;
    const now = new Date();
    const gateway = await Gateway.findOne({ householdId, revokedAt: null }).sort({ lastSeenAt: -1 }).lean();
    const latest = gateway ? await TelemetrySnapshot.findOne({ gatewayId: gateway._id }).sort({ observedAt: -1 }).lean() : null;
    const hourAgo = new Date(now.getTime() - 3600_000);
    const [hour] = gateway
      ? await TelemetrySnapshot.aggregate<{ reports: number; reachable: number }>([
          { $match: { gatewayId: gateway._id, observedAt: { $gte: hourAgo } } },
          { $group: { _id: null, reports: { $sum: 1 }, reachable: { $sum: { $cond: ['$internet.reachable', 1, 0] } } } },
        ])
      : [];
    const lastDiag = gateway
      ? await GatewayCommand.findOne({ gatewayId: gateway._id, type: 'diagnostics.run', status: { $in: ['succeeded', 'failed'] }, completedAt: { $gte: new Date(now.getTime() - DIAGNOSTICS_CURRENT_MS) } })
          .sort({ completedAt: -1 })
          .lean()
      : null;
    const report = troubleshoot({
      now,
      gateway: gateway
        ? { status: gatewayStatus(gateway, now), lastSeenAt: gateway.lastSeenAt?.toISOString() ?? null, isDevelopment: gateway.kind === 'development' }
        : null,
      latest: latest
        ? {
            observedAt: latest.observedAt.toISOString(),
            internetReachable: !!latest.internet?.reachable,
            packetLossPct: latest.internet?.packetLossPct ?? 0,
            medianLatencyMs: latest.internet?.medianLatencyMs ?? null,
            dnsOk: !!latest.internet?.dns?.ok,
            dnsLatencyMs: latest.internet?.dns?.latencyMs ?? null,
            isStale: now.getTime() - latest.observedAt.getTime() > TELEMETRY_STALE_AFTER_MS,
          }
        : null,
      lastHour: { reports: hour?.reports ?? 0, reachableReports: hour?.reachable ?? 0 },
      diagnostics:
        lastDiag?.result && Array.isArray((lastDiag.result as { checks?: unknown }).checks)
          ? { completedAt: lastDiag.completedAt!.toISOString(), checks: (lastDiag.result as { checks: DiagnosticCheckResult[] }).checks }
          : null,
    });
    const ai = aiProvider();
    res.json({ report, ai: { available: ai.available, provider: ai.name, reason: ai.unavailableReason } });
  });

  /* ---------- Gateways ---------- */

  r.get('/households/:householdId/gateways', requireHousehold('gateways.read'), async (req, res) => {
    const includeRevoked = req.query.includeRevoked === 'true';
    const gateways = await Gateway.find({
      householdId: req.household!.id,
      ...(includeRevoked ? {} : { revokedAt: null }),
    })
      .sort({ createdAt: 1 })
      .lean();
    res.json({ items: gateways.map((g) => gatewayDto(g)) });
  });

  r.get('/households/:householdId/gateways/:gatewayId', requireHousehold('gateways.read'), async (req, res) => {
    const g = await Gateway.findOne({ _id: objectId(req.params.gatewayId), householdId: req.household!.id }).lean();
    if (!g) throw notFound('Gateway not found');
    res.json(gatewayDto(g));
  });

  r.patch('/households/:householdId/gateways/:gatewayId', requireHousehold('gateways.manage'), async (req, res) => {
    const input = parse(gatewayUpdateSchema, req.body);
    const g = await Gateway.findOneAndUpdate(
      { _id: objectId(req.params.gatewayId), householdId: req.household!.id, revokedAt: null },
      { name: input.name },
      { returnDocument: 'after' },
    ).lean();
    if (!g) throw notFound('Gateway not found');
    await audit(req, { ...actor(req), householdId: req.household!.id, action: 'gateway.rename', targetType: 'gateway', targetId: String(g._id), outcome: 'success', metadata: { name: input.name } });
    res.json(gatewayDto(g));
  });

  r.post('/households/:householdId/gateways/enrollments', requireHousehold('gateways.enroll'), async (req, res) => {
    const input = parse(createEnrollmentSchema, req.body);
    await assertRoomForGateway(req.household!.id);
    const pending = await GatewayEnrollment.countDocuments({ householdId: req.household!.id, usedAt: null, expiresAt: { $gt: new Date() } });
    if (pending >= 5) throw new HttpError(429, 'too_many_codes', 'Several pairing codes are still active. Use one or wait for them to expire.');
    const code = generateEnrollmentCode();
    const expiresAt = new Date(Date.now() + ENROLLMENT_TTL_MS);
    const enrollment = await GatewayEnrollment.create({
      householdId: req.household!.id,
      codeHash: sha256Hex(code),
      gatewayName: input.gatewayName,
      createdBy: req.auth!.userId,
      expiresAt,
    });
    await audit(req, {
      ...actor(req),
      householdId: req.household!.id,
      action: 'gateway.enrollment.create',
      targetType: 'enrollment',
      targetId: String(enrollment._id),
      outcome: 'success',
      metadata: { gatewayName: input.gatewayName, expiresAt: expiresAt.toISOString() },
    });
    const body: EnrollmentDto = { enrollmentCode: code, gatewayName: input.gatewayName, expiresAt: expiresAt.toISOString() };
    res.status(201).json(body);
  });

  r.delete('/households/:householdId/gateways/:gatewayId', requireHousehold('gateways.remove'), async (req, res) => {
    const gatewayId = objectId(req.params.gatewayId);
    const g = await Gateway.findOneAndUpdate(
      { _id: gatewayId, householdId: req.household!.id, revokedAt: null },
      { revokedAt: new Date(), revokedBy: req.auth!.userId },
      { returnDocument: 'after' },
    ).lean();
    if (!g) throw notFound('Gateway not found');
    await NetworkDevice.updateMany({ gatewayId, householdId: req.household!.id }, { online: false });
    await cancelOpenCommands(gatewayId, 'Gateway was removed');
    await Incident.updateMany({ gatewayId, open: true }, { endedAt: new Date(), $unset: { open: '' } });
    await audit(req, {
      ...actor(req),
      householdId: req.household!.id,
      action: 'gateway.revoke',
      targetType: 'gateway',
      targetId: String(gatewayId),
      outcome: 'success',
      metadata: { name: g.name, keyFingerprint: g.keyFingerprint },
    });
    await notify({
      householdId: req.household!.id,
      type: 'security.gateway',
      title: 'Gateway removed',
      body: `${req.auth!.displayName} removed ${g.name}. Its key can no longer send data.`,
      link: `/h/${req.household!.id}/gateways`,
      dedupeKey: `revoke:${gatewayId}`,
    });
    res.json(gatewayDto(g));
  });

  /* ---------- Devices ---------- */

  r.get('/households/:householdId/devices', requireHousehold('devices.read'), async (req, res) => {
    const q = parse(deviceListQuerySchema, req.query);
    const canSeeIds = roleHas(req.household!.role, 'devices.read_identifiers');
    const filter: Record<string, unknown> = { householdId: req.household!.id };
    if (!canSeeIds) filter.restricted = { $ne: true };
    const freshIds = await freshGatewayIds(req.household!.id);
    if (q.online === 'true') Object.assign(filter, { online: true, $and: [{ gatewayId: { $in: freshIds } }] });
    // "Not known to be online": offline, or its gateway has gone quiet.
    if (q.online === 'false') filter.$and = [{ $or: [{ online: false }, { gatewayId: { $nin: freshIds } }] }];
    if (q.gatewayId) filter.gatewayId = objectId(q.gatewayId);
    if (q.category) filter.category = q.category;
    if (q.group) filter.group = q.group;
    if (q.q) {
      const rx = new RegExp(escapeRegex(q.q), 'i');
      const or: Record<string, unknown>[] = [{ label: rx }, { hostname: rx }, { ipv4: rx }, { group: rx }, { ownerLabel: rx }];
      // Only people allowed to see identifiers may search by them.
      if (canSeeIds) or.push({ mac: rx });
      filter.$or = or;
    }
    const devices = await NetworkDevice.find(filter).sort({ online: -1, lastSeenAt: -1 }).limit(1000).lean();
    const groups = await NetworkDevice.distinct('group', {
      householdId: req.household!.id,
      group: { $type: 'string' },
      ...(canSeeIds ? {} : { restricted: { $ne: true } }),
    });
    const fresh = new Set(freshIds.map(String));
    res.json({ items: devices.map((d) => deviceDto(d, canSeeIds, fresh.has(String(d.gatewayId)))), groups });
  });

  r.get('/households/:householdId/devices/:deviceId', requireHousehold('devices.read'), async (req, res) => {
    const canSeeIds = roleHas(req.household!.role, 'devices.read_identifiers');
    const d = await NetworkDevice.findOne({
      _id: objectId(req.params.deviceId),
      householdId: req.household!.id,
      ...(canSeeIds ? {} : { restricted: { $ne: true } }),
    }).lean();
    if (!d) throw notFound('Device not found');
    const events = await DeviceEvent.find({ deviceId: d._id, householdId: req.household!.id }).sort({ at: -1 }).limit(50).lean();
    res.json({
      device: deviceDto(d, canSeeIds, await gatewayIsFresh(d.gatewayId)),
      events: events.map((e) => ({ type: e.type, at: e.at.toISOString() })),
    });
  });

  r.patch('/households/:householdId/devices/:deviceId', requireHousehold('devices.update'), async (req, res) => {
    const input = parse(updateDeviceSchema, req.body);
    const set: Record<string, unknown> = {};
    const unset: Record<string, ''> = {};
    for (const key of ['label', 'group', 'ownerLabel'] as const) {
      if (input[key] === null) unset[key] = '';
      else if (input[key] !== undefined) set[key] = input[key];
    }
    if (input.restricted !== undefined) set.restricted = input.restricted;
    if (input.category !== undefined) {
      set.category = input.category;
      set.categorySource = input.category === 'unknown' ? 'unclassified' : 'user';
    }
    const d = await NetworkDevice.findOneAndUpdate(
      { _id: objectId(req.params.deviceId), householdId: req.household!.id },
      { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
      { returnDocument: 'after' },
    ).lean();
    if (!d) throw notFound('Device not found');
    await audit(req, {
      ...actor(req),
      householdId: req.household!.id,
      action: 'device.update',
      targetType: 'device',
      targetId: String(d._id),
      outcome: 'success',
      metadata: { fields: Object.keys(input) },
    });
    res.json(deviceDto(d, roleHas(req.household!.role, 'devices.read_identifiers'), await gatewayIsFresh(d.gatewayId)));
  });

  /**
   * Forgets a device: its name, notes and connection history. This does not
   * block it; if it is still on the network it is discovered again.
   */
  r.delete('/households/:householdId/devices/:deviceId', requireHousehold('devices.update'), async (req, res) => {
    const d = await NetworkDevice.findOneAndDelete({ _id: objectId(req.params.deviceId), householdId: req.household!.id }).lean();
    if (!d) throw notFound('Device not found');
    await DeviceEvent.deleteMany({ deviceId: d._id, householdId: req.household!.id });
    await audit(req, {
      ...actor(req),
      householdId: req.household!.id,
      action: 'device.remove',
      targetType: 'device',
      targetId: String(d._id),
      outcome: 'success',
    });
    res.status(204).end();
  });

  /* ---------- Telemetry history ---------- */

  r.get('/households/:householdId/telemetry', requireHousehold('telemetry.read'), async (req, res) => {
    const q = parse(telemetryQuerySchema, req.query);
    const since = new Date(Date.now() - q.hours * 3600_000);
    const filter: Record<string, unknown> = { householdId: req.household!.id, observedAt: { $gte: since } };
    if (q.gatewayId) filter.gatewayId = objectId(q.gatewayId);
    // Like the summary, leave out gateways that were removed.
    else filter.gatewayId = { $in: (await Gateway.find({ householdId: req.household!.id, revokedAt: null }).select('_id').lean()).map((g) => g._id) };
    // Cover the WHOLE window: when there are more reports than `limit`, split
    // the window into `limit` time buckets and keep one representative per
    // bucket (an unreachable report if the bucket has one, so outages are never
    // hidden; otherwise the report with the bucket's median latency).
    // Newest first so that, if the scan cap is hit, it is the oldest part of the window that is cut (reported as `truncated`).
    const newestFirst = await TelemetrySnapshot.find(filter).select('-internet.probes').sort({ observedAt: -1 }).limit(MAX_TELEMETRY_SCAN).lean();
    const points = newestFirst.reverse();
    res.json({
      items: downsample(points, q.limit).map(telemetryPointDto),
      sampled: points.length > q.limit,
      truncated: points.length === MAX_TELEMETRY_SCAN,
    });
  });

  /* ---------- Audit ---------- */

  r.get('/households/:householdId/audit', requireHousehold('audit.read'), async (req, res) => {
    const q = parse(auditQuerySchema, req.query);
    const events = await AuditEvent.find({
      householdId: req.household!.id,
      ...(q.before ? { at: { $lt: new Date(q.before) } } : {}),
      ...(q.targetId ? { targetId: q.targetId } : {}),
      ...(q.actionPrefix ? { action: new RegExp(`^${escapeRegex(q.actionPrefix)}`) } : {}),
    })
      .sort({ at: -1 })
      .limit(q.limit)
      .lean();
    // Only people who manage members see email addresses (same rule as the member list).
    const names = roleHas(req.household!.role, 'members.manage')
      ? null
      : new Map(
          (await User.find({ _id: { $in: events.filter((e) => e.actorType === 'user').map((e) => e.actorId) } }).select('displayName').lean()).map(
            (u) => [String(u._id), u.displayName],
          ),
        );
    const items: AuditEventDto[] = events.map((e) => ({
      id: String(e._id),
      at: e.at.toISOString(),
      actorType: e.actorType as AuditEventDto['actorType'],
      actorLabel: names && e.actorType === 'user' ? (names.get(String(e.actorId)) ?? 'Former user') : e.actorLabel,
      action: e.action,
      targetType: e.targetType ?? null,
      targetId: e.targetId ?? null,
      outcome: e.outcome as AuditEventDto['outcome'],
      metadata: (e.metadata as Record<string, unknown>) ?? {},
    }));
    res.json({ items, nextBefore: items.length === q.limit ? items[items.length - 1]!.at : null });
  });

  void env;
  return r;
}

async function createHousehold(
  input: { name: string; timezone: string },
  ownerId: Types.ObjectId,
  session: ClientSession | null,
) {
  const [household] = await Household.create([{ name: input.name, timezone: input.timezone, ownerId }], { session: session ?? undefined });
  await Membership.create([{ householdId: household!._id, userId: ownerId, role: 'owner' }], { session: session ?? undefined });
  return household!.toObject();
}

/**
 * Moves ownership atomically. `Household.ownerId` is the lock: only the request
 * that still finds the current owner there may continue, so concurrent
 * transfers and removals can never leave zero or two owners.
 */
async function transferOwnership(householdId: Types.ObjectId, from: Types.ObjectId, to: Types.ObjectId, session: ClientSession | null) {
  const moved = await Household.updateOne({ _id: householdId, status: 'active', ownerId: from }, { ownerId: to }, { session: session ?? undefined });
  if (moved.matchedCount === 0) throw conflict('Ownership changed at the same time. Reload and try again');
  const promoted = await Membership.updateOne({ householdId, userId: to, status: 'active' }, { role: 'owner' }, { session: session ?? undefined });
  if (promoted.matchedCount === 0) {
    // The transaction rolls this back; undo it by hand on a standalone server.
    if (!session) await Household.updateOne({ _id: householdId, ownerId: to }, { ownerId: from });
    throw notFound('That person is not a member of this household');
  }
  await Membership.updateOne({ householdId, userId: from }, { role: 'admin' }, { session: session ?? undefined });
}
