import { Router, type CookieOptions, type Request, type Response } from 'express';
import { loginSchema, registerSchema, type AuthResponse } from '@homelink/contracts';
import type { Env } from '../../config/env';
import { getDummyHash, hashPassword, verifyPassword } from '../../lib/crypto';
import { badRequest, conflict, unauthorized } from '../../lib/errors';
import { authenticate } from '../../middleware/authenticate';
import { parse } from '../../middleware/validate';
import { audit } from '../audit/audit';
import { RefreshToken, User, type UserDoc } from './auth.models';
import { issueAccessToken, issueRefreshToken, revokeRefreshFamily, rotateRefreshToken } from './auth.service';

const REFRESH_COOKIE = 'hl_refresh';

/**
 * Web clients send `X-HL-Client: web` and receive the refresh token in an
 * httpOnly cookie scoped to /api/v1/auth. Native clients send
 * `X-HL-Client: native` and receive it in the body to store in the
 * Keychain / Android Keystore. The custom header also forces a CORS preflight,
 * which blocks cross-site form posts against the cookie (CSRF).
 */
function clientType(req: Request): 'web' | 'native' {
  const v = req.get('x-hl-client');
  if (v === 'web' || v === 'native') return v;
  throw badRequest('Missing or invalid X-HL-Client header');
}

function cookieOptions(env: Env): CookieOptions {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production' || env.COOKIE_SAMESITE === 'none',
    sameSite: env.COOKIE_SAMESITE,
    path: '/api/v1/auth',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 86400_000,
  };
}

function userDto(user: Pick<UserDoc, '_id' | 'email' | 'displayName'>) {
  return { id: String(user._id), email: user.email, displayName: user.displayName };
}

async function sendSession(env: Env, req: Request, res: Response, user: UserDoc, refreshToken: string, status = 200) {
  const access = issueAccessToken(env, user);
  const body: AuthResponse = {
    user: userDto(user),
    accessToken: access.token,
    accessTokenExpiresAt: access.expiresAt.toISOString(),
  };
  if (clientType(req) === 'web') res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions(env));
  else body.refreshToken = refreshToken;
  res.status(status).json(body);
}

export function authRoutes(env: Env): Router {
  const r = Router();
  const localOnly = (_req: Request) => {
    if (env.AUTH_PROVIDER !== 'local') throw badRequest('Password sign-in is not enabled; use Firebase Authentication');
  };

  r.post('/register', async (req, res) => {
    localOnly(req);
    clientType(req);
    const input = parse(registerSchema, req.body);
    if (await User.exists({ email: input.email })) throw conflict('An account with this email already exists');
    const user = await User.create({
      email: input.email,
      displayName: input.displayName,
      authProvider: 'local',
      passwordHash: await hashPassword(input.password),
    });
    await audit(req, { actorType: 'user', actorId: user._id, actorLabel: user.email, action: 'auth.register', outcome: 'success' });
    const refresh = await issueRefreshToken(env, user._id, req.get('user-agent'));
    await sendSession(env, req, res, user, refresh, 201);
  });

  r.post('/login', async (req, res) => {
    localOnly(req);
    clientType(req);
    const input = parse(loginSchema, req.body);
    const user = await User.findOne({ email: input.email }).select('+passwordHash');
    // Always run scrypt so response time does not reveal whether the email exists.
    const ok = await verifyPassword(input.password, user?.passwordHash ?? (await getDummyHash()));
    if (!user || !ok || user.status !== 'active') {
      await audit(req, {
        actorType: 'user',
        actorId: user?._id,
        actorLabel: input.email,
        action: 'auth.login',
        outcome: 'failure',
      });
      throw unauthorized('Email or password is incorrect');
    }
    user.lastLoginAt = new Date();
    await user.save();
    await audit(req, { actorType: 'user', actorId: user._id, actorLabel: user.email, action: 'auth.login', outcome: 'success' });
    const refresh = await issueRefreshToken(env, user._id, req.get('user-agent'));
    await sendSession(env, req, res, user, refresh);
  });

  r.post('/refresh', async (req, res) => {
    const type = clientType(req);
    const presented: unknown = type === 'web' ? req.cookies?.[REFRESH_COOKIE] : req.body?.refreshToken;
    if (typeof presented !== 'string' || presented.length < 32 || presented.length > 200) throw unauthorized('Session expired');
    const { user, refreshToken } = await rotateRefreshToken(env, presented, req.get('user-agent'));
    await sendSession(env, req, res, user, refreshToken);
  });

  r.post('/logout', async (req, res) => {
    const type = clientType(req);
    const presented: unknown = type === 'web' ? req.cookies?.[REFRESH_COOKIE] : req.body?.refreshToken;
    if (typeof presented === 'string' && presented.length <= 200) {
      const userId = await revokeRefreshFamily(presented);
      if (userId) await audit(req, { actorType: 'user', actorId: userId, actorLabel: String(userId), action: 'auth.logout', outcome: 'success' });
    }
    res.clearCookie(REFRESH_COOKIE, { ...cookieOptions(env), maxAge: undefined });
    res.status(204).end();
  });

  /** Signs the user out everywhere: invalidates all access and refresh tokens. */
  r.post('/sessions/revoke-all', authenticate(env), async (req, res) => {
    const userId = req.auth!.userId;
    await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
    await RefreshToken.updateMany({ userId, revokedAt: null }, { revokedAt: new Date() });
    await audit(req, { actorType: 'user', actorId: userId, actorLabel: req.auth!.email, action: 'auth.revoke_all_sessions', outcome: 'success' });
    res.clearCookie(REFRESH_COOKIE, { ...cookieOptions(env), maxAge: undefined });
    res.status(204).end();
  });

  r.get('/me', authenticate(env), (req, res) => {
    res.json({ user: { id: String(req.auth!.userId), email: req.auth!.email, displayName: req.auth!.displayName } });
  });

  return r;
}
