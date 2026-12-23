import { Router } from 'express';
import mongoose from 'mongoose';
import {
  computeHealth,
  createEnrollmentSchema,
  createHouseholdSchema,
  paginationQuerySchema,
  roleHas,
  telemetryQuerySchema,
  updateDeviceSchema,
  TELEMETRY_STALE_AFTER_MS,
  type AuditEventDto,
  type EnrollmentDto,
  type HouseholdRole,
  type OverviewDto,
} from '@homelink/contracts';
import type { Env } from '../../config/env';
import { generateEnrollmentCode, sha256Hex } from '../../lib/crypto';
import { notFound } from '../../lib/errors';
import { requireHousehold } from '../../middleware/household-access';
import { objectId, parse } from '../../middleware/validate';
import { audit, AuditEvent } from '../audit/audit';
import { deviceDto, gatewayDto, householdDto, telemetryPointDto } from '../dto';
import { Gateway, GatewayEnrollment } from '../gateways/gateway.models';
import { NetworkDevice, TelemetrySnapshot } from '../telemetry/telemetry.models';
import { Household, Membership } from './household.models';

const ENROLLMENT_TTL_MS = 15 * 60 * 1000;

export function householdRoutes(env: Env): Router {
  const r = Router();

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
    const session = await mongoose.startSession();
    let household;
    try {
      // Transactions need a replica set (Atlas provides one). Fall back for standalone dev servers.
      household = await createHousehold(input, req.auth!.userId, session).catch(async (err) => {
        if (String(err?.message).includes('Transaction numbers are only allowed')) {
          return createHousehold(input, req.auth!.userId, null);
        }
        throw err;
      });
    } finally {
      await session.endSession();
    }
    await audit(req, {
      householdId: household._id,
      actorType: 'user',
      actorId: req.auth!.userId,
      actorLabel: req.auth!.email,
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

  /* ---------- Overview ---------- */

  r.get('/households/:householdId/overview', requireHousehold('network.read'), async (req, res) => {
    const householdId = req.household!.id;
    const now = new Date();
    const [h, gateways, latest, total, online, anyDevice] = await Promise.all([
      Household.findById(householdId).lean(),
      Gateway.find({ householdId, revokedAt: null }).sort({ createdAt: 1 }).lean(),
      TelemetrySnapshot.findOne({ householdId }).sort({ observedAt: -1 }).lean(),
      NetworkDevice.countDocuments({ householdId }),
      NetworkDevice.countDocuments({ householdId, online: true }),
      NetworkDevice.findOne({ householdId }).sort({ lastSeenAt: -1 }).select('source').lean(),
    ]);
    const activeGatewayIds = new Set(gateways.map((g) => String(g._id)));
    const usableLatest = latest && activeGatewayIds.has(String(latest.gatewayId)) ? latest : null;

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
      devices: { total, online, source: (anyDevice?.source as OverviewDto['devices']['source']) ?? null },
      health,
      hasDevelopmentData: gateways.some((g) => g.kind === 'development'),
    };
    res.json(body);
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

  r.post('/households/:householdId/gateways/enrollments', requireHousehold('gateways.enroll'), async (req, res) => {
    const input = parse(createEnrollmentSchema, req.body);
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
      householdId: req.household!.id,
      actorType: 'user',
      actorId: req.auth!.userId,
      actorLabel: req.auth!.email,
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
    await audit(req, {
      householdId: req.household!.id,
      actorType: 'user',
      actorId: req.auth!.userId,
      actorLabel: req.auth!.email,
      action: 'gateway.revoke',
      targetType: 'gateway',
      targetId: String(gatewayId),
      outcome: 'success',
      metadata: { name: g.name, keyFingerprint: g.keyFingerprint },
    });
    res.json(gatewayDto(g));
  });

  /* ---------- Devices ---------- */

  r.get('/households/:householdId/devices', requireHousehold('devices.read'), async (req, res) => {
    const canSeeIds = roleHas(req.household!.role, 'devices.read_identifiers');
    const devices = await NetworkDevice.find({ householdId: req.household!.id })
      .sort({ online: -1, lastSeenAt: -1 })
      .limit(1000)
      .lean();
    res.json({ items: devices.map((d) => deviceDto(d, canSeeIds)) });
  });

  r.patch('/households/:householdId/devices/:deviceId', requireHousehold('devices.update'), async (req, res) => {
    const input = parse(updateDeviceSchema, req.body);
    const update: Record<string, unknown> = {};
    const unset: Record<string, ''> = {};
    if (input.label === null) unset.label = '';
    else if (input.label !== undefined) update.label = input.label;
    if (input.category !== undefined) {
      update.category = input.category;
      update.categorySource = input.category === 'unknown' ? 'unclassified' : 'user';
    }
    const d = await NetworkDevice.findOneAndUpdate(
      { _id: objectId(req.params.deviceId), householdId: req.household!.id },
      { $set: update, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
      { returnDocument: 'after' },
    ).lean();
    if (!d) throw notFound('Device not found');
    await audit(req, {
      householdId: req.household!.id,
      actorType: 'user',
      actorId: req.auth!.userId,
      actorLabel: req.auth!.email,
      action: 'device.update',
      targetType: 'device',
      targetId: String(d._id),
      outcome: 'success',
      metadata: { fields: Object.keys(input) },
    });
    res.json(deviceDto(d, roleHas(req.household!.role, 'devices.read_identifiers')));
  });

  /* ---------- Telemetry history ---------- */

  r.get('/households/:householdId/telemetry', requireHousehold('telemetry.read'), async (req, res) => {
    const q = parse(telemetryQuerySchema, req.query);
    const since = new Date(Date.now() - q.hours * 3600_000);
    const filter: Record<string, unknown> = { householdId: req.household!.id, observedAt: { $gte: since } };
    if (q.gatewayId) filter.gatewayId = objectId(q.gatewayId);
    const points = await TelemetrySnapshot.find(filter).sort({ observedAt: -1 }).limit(q.limit).lean();
    res.json({ items: points.reverse().map(telemetryPointDto) });
  });

  /* ---------- Audit ---------- */

  r.get('/households/:householdId/audit', requireHousehold('audit.read'), async (req, res) => {
    const q = parse(paginationQuerySchema, req.query);
    const events = await AuditEvent.find({
      householdId: req.household!.id,
      ...(q.before ? { at: { $lt: new Date(q.before) } } : {}),
    })
      .sort({ at: -1 })
      .limit(q.limit)
      .lean();
    const items: AuditEventDto[] = events.map((e) => ({
      id: String(e._id),
      at: e.at.toISOString(),
      actorType: e.actorType as AuditEventDto['actorType'],
      actorLabel: e.actorLabel,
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
  ownerId: mongoose.Types.ObjectId,
  session: mongoose.ClientSession | null,
) {
  const run = async () => {
    const [household] = await Household.create([{ name: input.name, timezone: input.timezone, ownerId }], { session });
    await Membership.create([{ householdId: household!._id, userId: ownerId, role: 'owner' }], { session });
    return household!;
  };
  if (!session) return (await run()).toObject();
  let created!: Awaited<ReturnType<typeof run>>;
  await session.withTransaction(async () => {
    created = await run();
  });
  return created.toObject();
}
