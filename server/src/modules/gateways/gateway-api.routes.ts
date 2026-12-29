import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { verify } from 'node:crypto';
import {
  commandResultSchema,
  enrollRequestSchema,
  GATEWAY_HEADERS,
  heartbeatSchema,
  keyRotateSchema,
  keyRotationProofString,
  roleHas,
  telemetrySchema,
  SIGNATURE_MAX_SKEW_MS,
  type EnrollResponse,
  type HeartbeatResponse,
} from '@homelink/contracts';
import type { Env } from '../../config/env';
import { sha256Hex } from '../../lib/crypto';
import { badRequest, conflict, HttpError } from '../../lib/errors';
import { inc } from '../../infrastructure/metrics';
import { activeRole } from '../households/member-access';
import { gatewayAuth, ed25519KeyFromBase64, keyFingerprint } from '../../middleware/gateway-auth';
import { objectId, parse } from '../../middleware/validate';
import { claimCommands, GatewayCommand, recordResult } from '../commands/commands';
import { markGatewaySeen } from '../monitoring/incidents';
import { notify } from '../notifications/notifications';
import { isOlderVersion } from './versions';
import { audit } from '../audit/audit';
import { HEARTBEAT_INTERVAL_SEC, TELEMETRY_INTERVAL_SEC } from '../dto';
import { ingestTelemetry } from '../telemetry/ingest';
import { assertRoomForGateway, Gateway, GatewayEnrollment } from './gateway.models';

/** Machine-to-machine API used only by Home Link gateway agents. */
export function gatewayApiRoutes(env: Env): Router {
  const r = Router();
  /** Runs after the signature check, so nobody can use up another gateway's allowance. */
  const perGateway: RequestHandler = rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => env.RATE_LIMIT_DISABLED,
    keyGenerator: (req) => String(req.gateway!.id),
    handler: (req, res) => {
      inc('rateLimited');
      res.status(429).json({ error: { code: 'rate_limited', message: 'Too many requests, try again later', requestId: String(req.id) } });
    },
  });
  const signed = [gatewayAuth(env), perGateway];

  r.post('/enroll', async (req, res) => {
    const input = parse(enrollRequestSchema, req.body);
    if (input.kind === 'development' && !env.ALLOW_DEV_GATEWAYS) {
      throw new HttpError(403, 'dev_gateway_disabled', 'Development gateways are disabled in this environment');
    }
    try {
      ed25519KeyFromBase64(input.publicKey);
    } catch {
      throw badRequest('Invalid public key');
    }

    // Checked before the one-time code is spent, so the code stays usable.
    if (await Gateway.exists({ publicKey: input.publicKey })) throw conflict('This device key is already enrolled');

    const now = new Date();
    const offered = await GatewayEnrollment.findOne({ codeHash: sha256Hex(input.enrollmentCode), usedAt: null, expiresAt: { $gt: now } }).select('householdId').lean();
    if (offered) await assertRoomForGateway(offered.householdId);
    const enrollment = await GatewayEnrollment.findOneAndUpdate(
      // Brute force is bounded by ~60 bits of code entropy, a 15-minute lifetime
      // and the per-IP enrollment rate limit.
      { codeHash: sha256Hex(input.enrollmentCode), usedAt: null, expiresAt: { $gt: now } },
      { usedAt: now },
      { returnDocument: 'after' },
    );
    if (!enrollment) {
      await audit(req, { actorType: 'gateway', actorLabel: `unenrolled (${input.platform})`, action: 'gateway.enroll', outcome: 'failure', metadata: { reason: 'invalid_or_expired_code' } });
      throw new HttpError(401, 'invalid_enrollment_code', 'Enrollment code is invalid, used or expired');
    }

    // A code is only as good as its creator's current authority.
    const creatorRole = await activeRole(enrollment.householdId, enrollment.createdBy);
    if (!creatorRole || !roleHas(creatorRole, 'gateways.enroll')) {
      await audit(req, { householdId: enrollment.householdId, actorType: 'gateway', actorLabel: `unenrolled (${input.platform})`, action: 'gateway.enroll', outcome: 'denied', metadata: { reason: 'creator_lost_access' } });
      throw new HttpError(401, 'invalid_enrollment_code', 'Enrollment code is invalid, used or expired');
    }

    const gateway = await Gateway.create({
      householdId: enrollment.householdId,
      name: enrollment.gatewayName,
      kind: input.kind,
      publicKey: input.publicKey,
      keyFingerprint: keyFingerprint(input.publicKey),
      agentVersion: input.agentVersion,
      platform: input.platform,
      capabilities: input.capabilities,
      enrolledBy: enrollment.createdBy,
      lastSeenAt: now,
    });
    enrollment.gatewayId = gateway._id;
    await enrollment.save();

    await audit(req, {
      householdId: enrollment.householdId,
      actorType: 'gateway',
      actorId: gateway._id,
      actorLabel: gateway.name,
      action: 'gateway.enroll',
      targetType: 'gateway',
      targetId: String(gateway._id),
      outcome: 'success',
      metadata: { kind: input.kind, platform: input.platform, keyFingerprint: gateway.keyFingerprint, agentVersion: input.agentVersion },
    });

    await notify({
      householdId: enrollment.householdId,
      type: 'security.gateway',
      title: 'Gateway paired',
      body: `${gateway.name} was paired and can now report on this network. Key ${gateway.keyFingerprint.slice(0, 19)}…`,
      link: `/h/${enrollment.householdId}/gateways`,
      dedupeKey: `enroll:${gateway._id}`,
    });

    const body: EnrollResponse = {
      gatewayId: String(gateway._id),
      householdId: String(enrollment.householdId),
      heartbeatIntervalSec: HEARTBEAT_INTERVAL_SEC,
      telemetryIntervalSec: TELEMETRY_INTERVAL_SEC,
    };
    res.status(201).json(body);
  });

  r.post('/heartbeat', ...signed, async (req, res) => {
    const input = parse(heartbeatSchema, req.body);
    const now = new Date();
    const gw = req.gateway!;
    await Gateway.updateOne(
      { _id: gw.id, revokedAt: null },
      {
        lastSeenAt: now,
        agentVersion: input.agentVersion,
        ...(input.uptimeSec !== undefined ? { lastUptimeSec: input.uptimeSec } : {}),
        ...(input.bufferedReports !== undefined ? { bufferedReports: input.bufferedReports } : {}),
        ...(input.capabilities ? { capabilities: input.capabilities } : {}),
      },
    );
    await markGatewaySeen({ id: gw.id, householdId: gw.householdId, name: gw.name }, now);
    if (env.LATEST_AGENT_VERSION && isOlderVersion(input.agentVersion, env.LATEST_AGENT_VERSION)) {
      await notify({
        householdId: gw.householdId,
        type: 'gateway.update_available',
        title: 'Gateway agent update available',
        body: `${gw.name} runs agent ${input.agentVersion}; version ${env.LATEST_AGENT_VERSION} is available.`,
        link: `/h/${gw.householdId}/gateways`,
        dedupeKey: `update:${gw.id}:${env.LATEST_AGENT_VERSION}`,
      });
    }
    const pendingCommands = await GatewayCommand.countDocuments({ gatewayId: gw.id, status: 'queued', expiresAt: { $gt: now } });
    const body: HeartbeatResponse = {
      ok: true,
      serverTime: now.toISOString(),
      pendingCommands,
      latestAgentVersion: env.LATEST_AGENT_VERSION ?? null,
    };
    res.json(body);
  });

  /* ---------- Commands (allowlisted; see contracts/commands.ts) ---------- */

  r.post('/commands/poll', ...signed, async (req, res) => {
    const items = await claimCommands(req.gateway!.id);
    for (const c of items) {
      await audit(req, {
        householdId: req.gateway!.householdId,
        actorType: 'gateway',
        actorId: req.gateway!.id,
        actorLabel: req.gateway!.name,
        action: 'command.delivered',
        targetType: 'command',
        targetId: c.id,
        outcome: 'success',
        metadata: { type: c.type },
      });
    }
    // The agent judges expiry by this clock, not by the router's, which is often wrong.
    res.json({ items, serverTime: new Date().toISOString() });
  });

  r.post('/commands/:commandId/result', ...signed, async (req, res) => {
    const input = parse(commandResultSchema, req.body);
    const updated = await recordResult(req.gateway!.id, objectId(req.params.commandId), input);
    await audit(req, {
      householdId: req.gateway!.householdId,
      actorType: 'gateway',
      actorId: req.gateway!.id,
      actorLabel: req.gateway!.name,
      action: 'command.result',
      targetType: 'command',
      targetId: String(updated._id),
      outcome: updated.status === 'succeeded' ? 'success' : 'failure',
      metadata: { type: updated.type, status: updated.status },
    });
    res.json({ ok: true, status: updated.status });
  });

  /* ---------- Key rotation ---------- */

  r.post('/keys/rotate', ...signed, async (req, res) => {
    const input = parse(keyRotateSchema, req.body);
    const gw = req.gateway!;
    let newKey;
    try {
      newKey = ed25519KeyFromBase64(input.newPublicKey);
    } catch {
      throw badRequest('Invalid public key');
    }
    const proofMessage = keyRotationProofString(String(gw.id), input.newPublicKey, req.get(GATEWAY_HEADERS.timestamp)!);
    let proofOk = false;
    try {
      proofOk = verify(null, Buffer.from(proofMessage), newKey, Buffer.from(input.proof, 'base64'));
    } catch {
      proofOk = false;
    }
    if (!proofOk) throw badRequest('Proof of possession for the new key failed');
    if (await Gateway.exists({ publicKey: input.newPublicKey })) throw conflict('This key is already in use');

    const current = await Gateway.findById(gw.id).lean();
    const now = new Date();
    const updated = await Gateway.findOneAndUpdate(
      { _id: gw.id, revokedAt: null, publicKey: current!.publicKey },
      {
        publicKey: input.newPublicKey,
        keyFingerprint: keyFingerprint(input.newPublicKey),
        keyRotatedAt: now,
        $push: { previousKeyFingerprints: { $each: [current!.keyFingerprint], $slice: -10 } },
      },
      { returnDocument: 'after' },
    ).lean();
    if (!updated) throw conflict('Key rotation conflicted with another change; try again');
    await audit(req, {
      householdId: gw.householdId,
      actorType: 'gateway',
      actorId: gw.id,
      actorLabel: gw.name,
      action: 'gateway.key_rotated',
      targetType: 'gateway',
      targetId: String(gw.id),
      outcome: 'success',
      metadata: { previous: current!.keyFingerprint, current: updated.keyFingerprint },
    });
    await notify({
      householdId: gw.householdId,
      type: 'security.gateway',
      title: 'Gateway key rotated',
      body: `${gw.name} replaced its device key. New fingerprint ${updated.keyFingerprint.slice(0, 19)}…`,
      link: `/h/${gw.householdId}/gateways`,
      dedupeKey: `keyrotate:${gw.id}:${now.getTime()}`,
    });
    res.json({ ok: true, keyFingerprint: updated.keyFingerprint, rotatedAt: now.toISOString() });
  });

  r.post('/telemetry', ...signed, async (req, res) => {
    const input = parse(telemetrySchema, req.body);
    const observedAt = new Date(input.observedAt);
    const now = Date.now();
    if (observedAt.getTime() > now + SIGNATURE_MAX_SKEW_MS) throw badRequest('observedAt is in the future');
    if (observedAt.getTime() < now - 24 * 3600_000) throw badRequest('observedAt is older than 24 hours');

    const isDev = req.gateway!.kind === 'development';
    // A real gateway may never submit simulated data, and a development gateway
    // must label its device inventory as simulated.
    if (!isDev && (input.devices.source === 'simulated' || input.gateway.source === 'simulated')) {
      throw badRequest('Only development gateways may submit simulated data');
    }
    if (isDev && input.devices.source !== 'simulated') {
      throw badRequest('Development gateways must label device data as simulated');
    }

    const result = await ingestTelemetry(req, input);
    res.status(202).json({ accepted: true, ...result });
  });

  return r;
}
