import { Router } from 'express';
import {
  enrollRequestSchema,
  heartbeatSchema,
  telemetrySchema,
  SIGNATURE_MAX_SKEW_MS,
  type EnrollResponse,
} from '@homelink/contracts';
import type { Env } from '../../config/env';
import { sha256Hex } from '../../lib/crypto';
import { badRequest, conflict, HttpError } from '../../lib/errors';
import { gatewayAuth, ed25519KeyFromBase64, keyFingerprint } from '../../middleware/gateway-auth';
import { parse } from '../../middleware/validate';
import { audit } from '../audit/audit';
import { HEARTBEAT_INTERVAL_SEC, TELEMETRY_INTERVAL_SEC } from '../dto';
import { ingestTelemetry } from '../telemetry/ingest';
import { Gateway, GatewayEnrollment } from './gateway.models';

/** Machine-to-machine API used only by Home Link gateway agents. */
export function gatewayApiRoutes(env: Env): Router {
  const r = Router();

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

    const now = new Date();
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

    if (await Gateway.exists({ publicKey: input.publicKey })) {
      throw conflict('This device key is already enrolled');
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

    const body: EnrollResponse = {
      gatewayId: String(gateway._id),
      householdId: String(enrollment.householdId),
      heartbeatIntervalSec: HEARTBEAT_INTERVAL_SEC,
      telemetryIntervalSec: TELEMETRY_INTERVAL_SEC,
    };
    res.status(201).json(body);
  });

  r.post('/heartbeat', gatewayAuth(env), async (req, res) => {
    const input = parse(heartbeatSchema, req.body);
    await Gateway.updateOne(
      { _id: req.gateway!.id, revokedAt: null },
      { lastSeenAt: new Date(), agentVersion: input.agentVersion, ...(input.uptimeSec !== undefined ? { lastUptimeSec: input.uptimeSec } : {}) },
    );
    res.json({ ok: true, serverTime: new Date().toISOString() });
  });

  r.post('/telemetry', gatewayAuth(env), async (req, res) => {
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
