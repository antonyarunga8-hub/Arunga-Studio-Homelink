import type { RequestHandler } from 'express';
import type { Env } from '../config/env';
import { forbidden, unauthorized } from '../lib/errors';
import { User, type PlatformRole } from '../modules/auth/auth.models';
import { sessionIsActive, verifyAccessToken } from '../modules/auth/auth.service';
import { verifyFirebaseIdToken } from '../modules/auth/firebase';

function bearer(header: string | undefined): string {
  if (!header?.startsWith('Bearer ')) throw unauthorized();
  const token = header.slice(7).trim();
  if (!token || token.length > 4096) throw unauthorized();
  return token;
}

/**
 * Authenticates the caller and loads the user on every request, so disabling
 * a user, bumping their tokenVersion or revoking a session takes effect
 * immediately rather than when the access token expires.
 */
export function authenticate(env: Env): RequestHandler {
  return async (req, _res, next) => {
    const token = bearer(req.headers.authorization);

    if (env.AUTH_PROVIDER === 'firebase') {
      const identity = await verifyFirebaseIdToken(env, token);
      const user = await User.findOneAndUpdate(
        { firebaseUid: identity.uid },
        {
          $setOnInsert: {
            firebaseUid: identity.uid,
            email: identity.email,
            displayName: identity.name?.slice(0, 80) || identity.email.split('@')[0],
            authProvider: 'firebase',
            // Firebase tokens are only accepted for verified emails (see firebase.ts).
            emailVerifiedAt: new Date(),
          },
        },
        { upsert: true, returnDocument: 'after' },
      );
      if (user.status !== 'active') throw unauthorized('Account disabled');
      req.auth = {
        userId: user._id,
        email: user.email,
        displayName: user.displayName,
        platformRole: (user.platformRole ?? 'none') as PlatformRole,
        sessionId: null,
      };
      return next();
    }

    const claims = verifyAccessToken(env, token);
    const user = await User.findById(claims.sub);
    if (!user || user.status !== 'active' || (user.tokenVersion ?? 0) !== claims.tv) {
      throw unauthorized('Session is no longer valid');
    }
    if (!claims.sid || !(await sessionIsActive(claims.sid))) throw unauthorized('Session is no longer valid');
    req.auth = {
      userId: user._id,
      email: user.email,
      displayName: user.displayName,
      platformRole: (user.platformRole ?? 'none') as PlatformRole,
      sessionId: claims.sid,
    };
    next();
  };
}

/** Platform operator authorisation. Independent of household roles. */
export function requirePlatformRole(min: Exclude<PlatformRole, 'none'>): RequestHandler {
  const rank: Record<PlatformRole, number> = { none: 0, support: 1, admin: 2 };
  return (req, _res, next) => {
    if (!req.auth) throw unauthorized();
    if (rank[req.auth.platformRole] < rank[min]) throw forbidden('Platform administrator access required');
    next();
  };
}
