import type { Request } from 'express';
import jwt from 'jsonwebtoken';
import type { Types } from 'mongoose';
import type { UserDto } from '@homelink/contracts';
import type { Env } from '../../config/env';
import { randomToken, sha256Hex } from '../../lib/crypto';
import { unauthorized } from '../../lib/errors';
import { audit } from '../audit/audit';
import { AuthToken, RefreshToken, User, type UserDoc } from './auth.models';

const ISSUER = 'arungastudio-home-link';
const AUDIENCE = 'home-link-api';

export interface AccessClaims {
  sub: string;
  /** User token version; bumping it revokes every access token. */
  tv: number;
  /** Session (refresh-token family) id; revoking the session revokes its access tokens. */
  sid?: string;
}

export function issueAccessToken(env: Env, user: Pick<UserDoc, '_id' | 'tokenVersion'>, sid: string) {
  const expiresAt = new Date(Date.now() + env.ACCESS_TOKEN_TTL_SEC * 1000);
  const token = jwt.sign({ tv: user.tokenVersion ?? 0, sid }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    subject: String(user._id),
    issuer: ISSUER,
    audience: AUDIENCE,
    expiresIn: env.ACCESS_TOKEN_TTL_SEC,
  });
  return { token, expiresAt };
}

export function verifyAccessToken(env: Env, token: string): AccessClaims {
  try {
    const claims = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
    }) as jwt.JwtPayload;
    if (typeof claims.sub !== 'string' || typeof claims.tv !== 'number') throw unauthorized();
    if (claims.sid !== undefined && typeof claims.sid !== 'string') throw unauthorized();
    return { sub: claims.sub, tv: claims.tv, sid: claims.sid };
  } catch {
    throw unauthorized('Invalid or expired access token');
  }
}

/** True while the session still has a usable (unrevoked, unexpired) refresh token. */
export async function sessionIsActive(sid: string): Promise<boolean> {
  return !!(await RefreshToken.exists({ family: sid, revokedAt: null, expiresAt: { $gt: new Date() } }));
}

export async function issueRefreshToken(env: Env, userId: Types.ObjectId, userAgent?: string, family?: string) {
  const token = randomToken(48);
  const fam = family ?? randomToken(16);
  await RefreshToken.create({
    userId,
    tokenHash: sha256Hex(token),
    family: fam,
    expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400_000),
    userAgent: userAgent?.slice(0, 300),
  });
  return { token, family: fam };
}

/**
 * Rotates a refresh token. Reuse of an already-rotated token is treated as
 * theft: the entire token family is revoked and the caller must sign in again.
 *
 * There is deliberately no grace period: a client that loses the response to a
 * refresh must sign in again (docs/SECURITY_THREAT_MODEL.md).
 */
export async function rotateRefreshToken(env: Env, presented: string, userAgent?: string, req: Request | null = null) {
  const record = await RefreshToken.findOne({ tokenHash: sha256Hex(presented) });
  if (!record || record.revokedAt || record.expiresAt < new Date()) throw unauthorized('Session expired');
  const reused = async () => {
    await revokeFamily(record.family);
    await audit(req, { actorType: 'user', actorId: record.userId, actorLabel: String(record.userId), action: 'auth.refresh_reuse', outcome: 'denied' });
    return unauthorized('Session expired');
  };
  if (record.rotatedAt) throw await reused();
  // Atomic claim prevents two concurrent refreshes both succeeding.
  const claimed = await RefreshToken.findOneAndUpdate({ _id: record._id, rotatedAt: null, revokedAt: null }, { rotatedAt: new Date() });
  // Losing the claim to another use of the same token is reuse too, just closer together.
  if (!claimed) throw await reused();

  const user = await User.findById(record.userId);
  if (!user || user.status !== 'active') throw unauthorized('Session expired');
  const refresh = await issueRefreshToken(env, user._id, userAgent, record.family);
  // The session may have been revoked between the claim and storing the new
  // token. Revocation marks every token of the family, so the parent tells us.
  if (await RefreshToken.exists({ _id: record._id, revokedAt: { $ne: null } })) {
    await revokeFamily(record.family);
    throw unauthorized('Session expired');
  }
  return { user, refreshToken: refresh.token, family: refresh.family };
}

export async function revokeFamily(family: string) {
  await RefreshToken.updateMany({ family, revokedAt: null }, { revokedAt: new Date() });
}

export async function revokeRefreshFamily(presented: string) {
  const record = await RefreshToken.findOne({ tokenHash: sha256Hex(presented) });
  if (record) await revokeFamily(record.family);
  return record?.userId ?? null;
}

/** Creates a single-use token for password reset / email verification. Returns the raw token. */
export async function createAuthToken(userId: Types.ObjectId, purpose: 'password_reset' | 'email_verify', ttlMs: number) {
  // Only one outstanding token per purpose.
  await AuthToken.deleteMany({ userId, purpose, usedAt: null });
  const token = randomToken(32);
  await AuthToken.create({ userId, purpose, tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + ttlMs) });
  return token;
}

/** Atomically consumes a single-use token. Returns the user id, or null if invalid/used/expired. */
export async function consumeAuthToken(token: string, purpose: 'password_reset' | 'email_verify') {
  const doc = await AuthToken.findOneAndUpdate(
    { tokenHash: sha256Hex(token), purpose, usedAt: null, expiresAt: { $gt: new Date() } },
    { usedAt: new Date() },
  );
  return doc?.userId ?? null;
}

export function userDto(user: Pick<UserDoc, '_id' | 'email' | 'displayName' | 'emailVerifiedAt' | 'platformRole' | 'createdAt'>): UserDto {
  return {
    id: String(user._id),
    email: user.email,
    displayName: user.displayName,
    emailVerified: !!user.emailVerifiedAt,
    platformRole: (user.platformRole ?? 'none') as UserDto['platformRole'],
    createdAt: (user.createdAt ?? new Date(0)).toISOString(),
  };
}
