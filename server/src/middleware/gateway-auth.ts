import { createPublicKey, verify } from 'node:crypto';
import type { RequestHandler } from 'express';
import { Types } from 'mongoose';
import { canonicalSigningString, GATEWAY_HEADERS, SIGNATURE_MAX_SKEW_MS } from '@homelink/contracts';
import type { Env } from '../config/env';
import { sha256Hex } from '../lib/crypto';
import { HttpError, unauthorized } from '../lib/errors';
import { Gateway, GatewayNonce } from '../modules/gateways/gateway.models';
import { logger } from '../infrastructure/logger';

export function ed25519KeyFromBase64(publicKeyB64: string) {
  const raw = Buffer.from(publicKeyB64, 'base64');
  if (raw.length !== 32) throw new Error('Ed25519 public key must be 32 bytes');
  return createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') }, format: 'jwk' });
}

export function keyFingerprint(publicKeyB64: string): string {
  const hex = sha256Hex(Buffer.from(publicKeyB64, 'base64')).slice(0, 32);
  return hex.match(/.{4}/g)!.join(':');
}

/**
 * Authenticates a gateway request signed with its Ed25519 device key.
 *
 * Checks, in order: header shape → gateway exists and is not revoked →
 * timestamp within ±5 min → signature over method, path, timestamp, nonce
 * and body hash → nonce never seen before (replay protection).
 *
 * The nonce is recorded only after the signature verifies, so unauthenticated
 * callers cannot fill the nonce store.
 */
export function gatewayAuth(env: Env): RequestHandler {
  return async (req, _res, next) => {
    const gatewayIdRaw = req.get(GATEWAY_HEADERS.gatewayId);
    const timestamp = req.get(GATEWAY_HEADERS.timestamp);
    const nonce = req.get(GATEWAY_HEADERS.nonce);
    const signature = req.get(GATEWAY_HEADERS.signature);

    if (!gatewayIdRaw || !/^[a-f0-9]{24}$/.test(gatewayIdRaw)) throw unauthorized('Missing gateway identity');
    if (!timestamp || !/^\d{13}$/.test(timestamp)) throw unauthorized('Invalid timestamp');
    if (!nonce || !/^[A-Za-z0-9_-]{22,64}$/.test(nonce)) throw unauthorized('Invalid nonce');
    if (!signature || signature.length > 200) throw unauthorized('Invalid signature');

    const skew = Math.abs(Date.now() - Number(timestamp));
    if (skew > SIGNATURE_MAX_SKEW_MS) throw new HttpError(401, 'clock_skew', 'Request timestamp outside allowed window');

    const gateway = await Gateway.findById(new Types.ObjectId(gatewayIdRaw)).lean();
    if (!gateway) throw unauthorized('Unknown gateway');
    if (gateway.revokedAt) throw new HttpError(401, 'gateway_revoked', 'This gateway has been removed from its household');
    if (gateway.kind === 'development' && !env.ALLOW_DEV_GATEWAYS) {
      throw new HttpError(403, 'dev_gateway_disabled', 'Development gateways are disabled in this environment');
    }

    const body = req.rawBody ?? Buffer.alloc(0);
    const message = canonicalSigningString({
      method: req.method,
      path: req.originalUrl,
      timestamp,
      nonce,
      bodySha256Hex: sha256Hex(body),
    });

    let valid = false;
    try {
      valid = verify(null, Buffer.from(message), ed25519KeyFromBase64(gateway.publicKey), Buffer.from(signature, 'base64'));
    } catch {
      valid = false;
    }
    if (!valid) {
      logger.warn({ gatewayId: gatewayIdRaw, requestId: req.id }, 'gateway signature rejected');
      throw unauthorized('Signature verification failed');
    }

    try {
      await GatewayNonce.create({
        gatewayId: gateway._id,
        nonce,
        expiresAt: new Date(Number(timestamp) + SIGNATURE_MAX_SKEW_MS * 2),
      });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) throw new HttpError(401, 'replay', 'Nonce already used');
      throw err;
    }

    req.gateway = { id: gateway._id, householdId: gateway.householdId, name: gateway.name, kind: gateway.kind };
    next();
  };
}
