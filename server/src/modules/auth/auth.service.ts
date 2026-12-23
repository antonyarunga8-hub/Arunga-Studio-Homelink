import jwt from 'jsonwebtoken';
import type { Types } from 'mongoose';
import type { Env } from '../../config/env';
import { randomToken, sha256Hex } from '../../lib/crypto';
import { unauthorized } from '../../lib/errors';
import { RefreshToken, User, type UserDoc } from './auth.models';

const ISSUER = 'arungastudio-home-link';
const AUDIENCE = 'home-link-api';

export interface AccessClaims {
  sub: string;
  tv: number;
}

export function issueAccessToken(env: Env, user: Pick<UserDoc, '_id' | 'tokenVersion'>) {
  const expiresAt = new Date(Date.now() + env.ACCESS_TOKEN_TTL_SEC * 1000);
  const token = jwt.sign({ tv: user.tokenVersion ?? 0 } satisfies Omit<AccessClaims, 'sub'>, env.JWT_ACCESS_SECRET, {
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
    return { sub: claims.sub, tv: claims.tv };
  } catch {
    throw unauthorized('Invalid or expired access token');
  }
}

export async function issueRefreshToken(env: Env, userId: Types.ObjectId, userAgent?: string, family?: string) {
  const token = randomToken(48);
  await RefreshToken.create({
    userId,
    tokenHash: sha256Hex(token),
    family: family ?? randomToken(16),
    expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400_000),
    userAgent: userAgent?.slice(0, 300),
  });
  return token;
}

/**
 * Rotates a refresh token. Reuse of an already-rotated token is treated as
 * theft: the entire token family is revoked and the caller must sign in again.
 */
export async function rotateRefreshToken(env: Env, presented: string, userAgent?: string) {
  const record = await RefreshToken.findOne({ tokenHash: sha256Hex(presented) });
  if (!record || record.revokedAt || record.expiresAt < new Date()) throw unauthorized('Session expired');
  if (record.rotatedAt) {
    await RefreshToken.updateMany({ family: record.family, revokedAt: null }, { revokedAt: new Date() });
    throw unauthorized('Session expired');
  }
  // Atomic claim prevents two concurrent refreshes both succeeding.
  const claimed = await RefreshToken.findOneAndUpdate(
    { _id: record._id, rotatedAt: null },
    { rotatedAt: new Date() },
  );
  if (!claimed) throw unauthorized('Session expired');

  const user = await User.findById(record.userId);
  if (!user || user.status !== 'active') throw unauthorized('Session expired');
  const refreshToken = await issueRefreshToken(env, user._id, userAgent, record.family);
  return { user, refreshToken };
}

export async function revokeRefreshFamily(presented: string) {
  const record = await RefreshToken.findOne({ tokenHash: sha256Hex(presented) });
  if (record) await RefreshToken.updateMany({ family: record.family, revokedAt: null }, { revokedAt: new Date() });
  return record?.userId ?? null;
}
