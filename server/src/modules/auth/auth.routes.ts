import { Router, type CookieOptions, type Request, type Response } from 'express';
import {
  changePasswordSchema,
  loginSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  registerSchema,
  updateProfileSchema,
  verifyEmailSchema,
  type AuthResponse,
  type SessionDto,
} from '@homelink/contracts';
import type { Env } from '../../config/env';
import { mailer } from '../../infrastructure/mailer';
import { getDummyHash, hashPassword, needsRehash, verifyPassword } from '../../lib/crypto';
import { badRequest, conflict, HttpError, notFound, unauthorized } from '../../lib/errors';
import { authenticate } from '../../middleware/authenticate';
import { parse } from '../../middleware/validate';
import { audit } from '../audit/audit';
import { RefreshToken, User, type UserDoc } from './auth.models';
import {
  consumeAuthToken,
  createAuthToken,
  issueAccessToken,
  issueRefreshToken,
  revokeFamily,
  revokeRefreshFamily,
  rotateRefreshToken,
  userDto,
} from './auth.service';
import { revokeFirebaseSessions } from './firebase';

const REFRESH_COOKIE = 'hl_refresh';
const RESET_TTL_MS = 30 * 60_000;
const VERIFY_TTL_MS = 48 * 3600_000;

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

async function sendSession(
  env: Env,
  req: Request,
  res: Response,
  user: UserDoc,
  refresh: { token: string; family: string },
  status = 200,
) {
  const access = issueAccessToken(env, user, refresh.family);
  const body: AuthResponse = {
    user: userDto(user),
    accessToken: access.token,
    accessTokenExpiresAt: access.expiresAt.toISOString(),
  };
  if (clientType(req) === 'web') res.cookie(REFRESH_COOKIE, refresh.token, cookieOptions(env));
  else body.refreshToken = refresh.token;
  res.status(status).json(body);
}

async function sendVerificationEmail(env: Env, user: UserDoc) {
  if (!mailer().deliveryAvailable) return false;
  const token = await createAuthToken(user._id, 'email_verify', VERIFY_TTL_MS);
  await mailer().send({
    to: user.email,
    kind: 'email_verify',
    token,
    subject: 'Confirm your email for ArungaStudio Home Link',
    text: `Confirm your email address: ${env.APP_BASE_URL}/verify-email#token=${token}\nThis link expires in 48 hours.`,
  });
  return true;
}

export function authRoutes(env: Env): Router {
  const r = Router();
  const localOnly = () => {
    if (env.AUTH_PROVIDER !== 'local') throw badRequest('Password sign-in is not enabled; use Firebase Authentication');
  };

  r.post('/register', async (req, res) => {
    localOnly();
    clientType(req);
    const input = parse(registerSchema, req.body);
    if (await User.exists({ email: input.email })) throw conflict('An account with this email already exists');
    const user = await User.create({
      email: input.email,
      displayName: input.displayName,
      authProvider: 'local',
      passwordHash: await hashPassword(input.password),
      passwordChangedAt: new Date(),
    });
    await audit(req, { actorType: 'user', actorId: user._id, actorLabel: user.email, action: 'auth.register', outcome: 'success' });
    await sendVerificationEmail(env, user);
    const refresh = await issueRefreshToken(env, user._id, req.get('user-agent'));
    await sendSession(env, req, res, user, refresh, 201);
  });

  r.post('/login', async (req, res) => {
    localOnly();
    clientType(req);
    const input = parse(loginSchema, req.body);
    const user = await User.findOne({ email: input.email }).select('+passwordHash');
    const now = new Date();
    const refuseLocked = async (u: UserDoc) => {
      await audit(req, { actorType: 'user', actorId: u._id, actorLabel: input.email, action: 'auth.login', outcome: 'denied', metadata: { reason: 'locked' } });
      throw new HttpError(429, 'too_many_attempts', 'Too many failed sign-in attempts. Try again later or reset your password.');
    };
    if (user?.lockedUntil && user.lockedUntil > now) await refuseLocked(user);
    // Always run scrypt so response time does not reveal whether the email exists.
    const ok = await verifyPassword(input.password, user?.passwordHash ?? (await getDummyHash()));
    if (!user || !ok || user.status !== 'active') {
      if (user) {
        // Atomic, so guesses sent in parallel are all counted.
        await User.updateOne({ _id: user._id }, { $inc: { failedLoginCount: 1 } });
        const locked = await User.updateOne(
          { _id: user._id, failedLoginCount: { $gte: env.LOGIN_LOCKOUT_THRESHOLD } },
          { failedLoginCount: 0, lockedUntil: new Date(now.getTime() + env.LOGIN_LOCKOUT_MINUTES * 60_000) },
        );
        if (locked.modifiedCount) {
          await audit(req, { actorType: 'user', actorId: user._id, actorLabel: input.email, action: 'auth.lockout', outcome: 'denied', metadata: { minutes: env.LOGIN_LOCKOUT_MINUTES } });
        }
      }
      await audit(req, { actorType: 'user', actorId: user?._id, actorLabel: input.email, action: 'auth.login', outcome: 'failure' });
      throw unauthorized('Email or password is incorrect');
    }
    // Refuse if other attempts locked the account while this one was checked.
    const accepted = await User.updateOne(
      { _id: user._id, status: 'active', tokenVersion: user.tokenVersion, $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] },
      { lastLoginAt: now, failedLoginCount: 0, $unset: { lockedUntil: '' } },
    );
    if (accepted.matchedCount === 0) await refuseLocked(user);
    if (needsRehash(user.passwordHash!)) {
      await User.updateOne({ _id: user._id, passwordHash: user.passwordHash }, { passwordHash: await hashPassword(input.password) });
    }
    const refresh = await issueRefreshToken(env, user._id, req.get('user-agent'));
    // A password reset, "sign out everywhere" or account disable that ran meanwhile wins.
    if (!(await User.exists({ _id: user._id, status: 'active', tokenVersion: user.tokenVersion }))) {
      await revokeFamily(refresh.family);
      throw unauthorized('Email or password is incorrect');
    }
    await audit(req, { actorType: 'user', actorId: user._id, actorLabel: user.email, action: 'auth.login', outcome: 'success' });
    await sendSession(env, req, res, user, refresh);
  });

  r.post('/refresh', async (req, res) => {
    const type = clientType(req);
    const presented: unknown = type === 'web' ? req.cookies?.[REFRESH_COOKIE] : req.body?.refreshToken;
    if (typeof presented !== 'string' || presented.length < 32 || presented.length > 200) throw unauthorized('Session expired');
    const { user, refreshToken, family } = await rotateRefreshToken(env, presented, req.get('user-agent'), req);
    await sendSession(env, req, res, user, { token: refreshToken, family });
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

  /* ---------- Password reset (no session required) ---------- */

  r.post('/password/reset/request', async (req, res) => {
    localOnly();
    const input = parse(passwordResetRequestSchema, req.body);
    const user = await User.findOne({ email: input.email, status: 'active', authProvider: 'local' });
    if (user && mailer().deliveryAvailable) {
      const token = await createAuthToken(user._id, 'password_reset', RESET_TTL_MS);
      await mailer().send({
        to: user.email,
        kind: 'password_reset',
        token,
        subject: 'Reset your ArungaStudio Home Link password',
        text: `Reset your password: ${env.APP_BASE_URL}/reset-password#token=${token}\nThis link expires in 30 minutes. If you did not ask for this, ignore this email.`,
      });
      await audit(req, { actorType: 'user', actorId: user._id, actorLabel: user.email, action: 'auth.password_reset.request', outcome: 'success' });
    }
    // Same response whether or not the account exists.
    res.status(202).json({ accepted: true, emailDelivery: mailer().deliveryAvailable ? 'sent_if_account_exists' : 'unavailable' });
  });

  r.post('/password/reset/confirm', async (req, res) => {
    localOnly();
    const input = parse(passwordResetConfirmSchema, req.body);
    const userId = await consumeAuthToken(input.token, 'password_reset');
    if (!userId) throw new HttpError(400, 'invalid_token', 'This reset link is invalid or has expired');
    const user = await User.findOneAndUpdate(
      { _id: userId, status: 'active' },
      {
        passwordHash: await hashPassword(input.newPassword),
        passwordChangedAt: new Date(),
        failedLoginCount: 0,
        $unset: { lockedUntil: '' },
        $inc: { tokenVersion: 1 },
      },
      { returnDocument: 'after' },
    );
    if (!user) throw new HttpError(400, 'invalid_token', 'This reset link is invalid or has expired');
    await RefreshToken.updateMany({ userId, revokedAt: null }, { revokedAt: new Date() });
    await audit(req, { actorType: 'user', actorId: userId, actorLabel: user.email, action: 'auth.password_reset.complete', outcome: 'success' });
    res.status(204).end();
  });

  r.post('/email/verify/confirm', async (req, res) => {
    const input = parse(verifyEmailSchema, req.body);
    const userId = await consumeAuthToken(input.token, 'email_verify');
    if (!userId) throw new HttpError(400, 'invalid_token', 'This verification link is invalid or has expired');
    await User.updateOne({ _id: userId }, { emailVerifiedAt: new Date() });
    await audit(req, { actorType: 'user', actorId: userId, actorLabel: String(userId), action: 'auth.email_verified', outcome: 'success' });
    res.status(204).end();
  });

  /* ---------- Authenticated account security ---------- */

  const authed = authenticate(env);

  r.get('/me', authed, async (req, res) => {
    const user = await User.findById(req.auth!.userId).lean();
    if (!user) throw unauthorized();
    res.json({ user: userDto(user) });
  });

  r.patch('/me', authed, async (req, res) => {
    const input = parse(updateProfileSchema, req.body);
    const user = await User.findByIdAndUpdate(req.auth!.userId, { displayName: input.displayName }, { returnDocument: 'after' }).lean();
    await audit(req, { actorType: 'user', actorId: req.auth!.userId, actorLabel: req.auth!.email, action: 'account.profile.update', outcome: 'success' });
    res.json({ user: userDto(user!) });
  });

  r.post('/email/verify/request', authed, async (req, res) => {
    const user = await User.findById(req.auth!.userId);
    if (!user) throw unauthorized();
    if (user.emailVerifiedAt) return res.json({ emailDelivery: 'already_verified' });
    const sent = await sendVerificationEmail(env, user);
    res.status(202).json({ emailDelivery: sent ? 'sent' : 'unavailable' });
  });

  r.post('/password/change', authed, async (req, res) => {
    localOnly();
    const input = parse(changePasswordSchema, req.body);
    const user = await User.findById(req.auth!.userId).select('+passwordHash');
    if (!user?.passwordHash || !(await verifyPassword(input.currentPassword, user.passwordHash))) {
      await audit(req, { actorType: 'user', actorId: req.auth!.userId, actorLabel: req.auth!.email, action: 'auth.password_change', outcome: 'failure' });
      throw new HttpError(400, 'wrong_password', 'Current password is incorrect');
    }
    if (input.currentPassword === input.newPassword) throw badRequest('Choose a password you have not used here');
    user.passwordHash = await hashPassword(input.newPassword);
    user.passwordChangedAt = new Date();
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    await user.save();
    // Sign out every other session; keep this one.
    await RefreshToken.updateMany(
      { userId: user._id, revokedAt: null, family: { $ne: req.auth!.sessionId } },
      { revokedAt: new Date() },
    );
    await audit(req, { actorType: 'user', actorId: user._id, actorLabel: user.email, action: 'auth.password_change', outcome: 'success' });
    const access = issueAccessToken(env, user, req.auth!.sessionId!);
    res.json({ accessToken: access.token, accessTokenExpiresAt: access.expiresAt.toISOString(), user: userDto(user) });
  });

  r.get('/sessions', authed, async (req, res) => {
    const rows = await RefreshToken.aggregate<{
      _id: string;
      createdAt: Date;
      lastUsedAt: Date;
      expiresAt: Date;
      userAgent: string | null;
    }>([
      { $match: { userId: req.auth!.userId, revokedAt: null, expiresAt: { $gt: new Date() } } },
      { $sort: { createdAt: 1 } },
      {
        $group: {
          _id: '$family',
          createdAt: { $min: '$createdAt' },
          lastUsedAt: { $max: '$createdAt' },
          expiresAt: { $max: '$expiresAt' },
          userAgent: { $last: '$userAgent' },
        },
      },
      { $sort: { lastUsedAt: -1 } },
      { $limit: 50 },
    ]);
    const items: SessionDto[] = rows.map((s) => ({
      id: s._id,
      createdAt: s.createdAt.toISOString(),
      lastUsedAt: s.lastUsedAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      userAgent: s.userAgent ?? null,
      current: s._id === req.auth!.sessionId,
    }));
    res.json({ items });
  });

  r.delete('/sessions/:sessionId', authed, async (req, res) => {
    const sid = String(req.params.sessionId);
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(sid)) throw notFound('Session not found');
    const result = await RefreshToken.updateMany({ userId: req.auth!.userId, family: sid, revokedAt: null }, { revokedAt: new Date() });
    if (result.modifiedCount === 0) throw notFound('Session not found');
    await audit(req, { actorType: 'user', actorId: req.auth!.userId, actorLabel: req.auth!.email, action: 'auth.session.revoke', outcome: 'success' });
    res.status(204).end();
  });

  /** Signs the user out everywhere: invalidates all access and refresh tokens. */
  r.post('/sessions/revoke-all', authed, async (req, res) => {
    const userId = req.auth!.userId;
    const user = await User.findByIdAndUpdate(userId, { $inc: { tokenVersion: 1 } });
    if (env.AUTH_PROVIDER === 'firebase' && user?.firebaseUid) await revokeFirebaseSessions(env, user.firebaseUid);
    await RefreshToken.updateMany({ userId, revokedAt: null }, { revokedAt: new Date() });
    await audit(req, { actorType: 'user', actorId: userId, actorLabel: req.auth!.email, action: 'auth.revoke_all_sessions', outcome: 'success' });
    res.clearCookie(REFRESH_COOKIE, { ...cookieOptions(env), maxAge: undefined });
    res.status(204).end();
  });

  return r;
}
