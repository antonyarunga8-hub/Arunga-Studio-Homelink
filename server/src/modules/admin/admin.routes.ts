import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  adminListQuerySchema,
  adminUserUpdateSchema,
  type AdminGatewayDto,
  type AdminHouseholdDto,
  type AdminUserDto,
} from '@homelink/contracts';
import type { Env } from '../../config/env';
import { jobStatuses, runJob } from '../../infrastructure/jobs';
import { metrics } from '../../infrastructure/metrics';
import { badRequest, notFound } from '../../lib/errors';
import { requirePlatformRole } from '../../middleware/authenticate';
import { objectId, parse } from '../../middleware/validate';
import { audit, AuditEvent } from '../audit/audit';
import { RefreshToken, User } from '../auth/auth.models';
import { GatewayCommand } from '../commands/commands';
import { gatewayStatus } from '../dto';
import { Gateway } from '../gateways/gateway.models';
import { isOlderVersion } from '../gateways/versions';
import { withdrawDelegatedAccess } from '../households/member-access';
import { Household, Membership } from '../households/household.models';
import { Incident } from '../monitoring/incidents';

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const auditQuery = z
  .object({
    category: z.enum(['security', 'admin', 'all']).default('security'),
    limit: z.coerce.number().int().min(1).max(200).default(100),
    before: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

/** Metadata is only shown for platform-level events; household event details stay private. */
const PLATFORM_ACTION = /^(auth\.|admin\.|permission\.|account\.)/;

/**
 * Platform operator console. Independent of household roles: being an owner
 * of a household grants nothing here, and platform admins get no household
 * contents (devices, telemetry, MAC addresses) through these endpoints.
 *
 * `support` can read; `admin` can also change user status and run jobs.
 */
export function adminRoutes(env: Env): Router {
  const r = Router();
  r.use(requirePlatformRole('support'));

  const adminAudit = (req: Express.Request, action: string, metadata: Record<string, unknown> = {}, targetId?: string) =>
    audit(req as never, {
      actorType: 'user',
      actorId: req.auth!.userId,
      actorLabel: req.auth!.email,
      action,
      targetType: targetId ? 'user' : undefined,
      targetId,
      outcome: 'success',
      metadata,
    });

  r.get('/overview', async (_req, res) => {
    const now = new Date();
    const onlineCutoff = new Date(now.getTime() - 180_000);
    const [users, disabled, households, gateways, gatewaysOnline, openIncidents, queuedCommands, failedCommands24h, security24h] =
      await Promise.all([
        User.countDocuments(),
        User.countDocuments({ status: 'disabled' }),
        Household.countDocuments({ status: 'active' }),
        Gateway.countDocuments({ revokedAt: null }),
        Gateway.countDocuments({ revokedAt: null, lastSeenAt: { $gte: onlineCutoff } }),
        Incident.countDocuments({ open: true }),
        GatewayCommand.countDocuments({ status: { $in: ['queued', 'delivered'] } }),
        GatewayCommand.countDocuments({ status: { $in: ['failed', 'timed_out', 'expired'] }, createdAt: { $gte: new Date(now.getTime() - 86400_000) } }),
        AuditEvent.countDocuments({ outcome: { $in: ['denied', 'failure'] }, at: { $gte: new Date(now.getTime() - 86400_000) } }),
      ]);
    const mem = process.memoryUsage();
    res.json({
      generatedAt: now.toISOString(),
      counts: { users, disabledUsers: disabled, households, gateways, gatewaysOnline, openIncidents, queuedCommands, failedCommands24h, securityEvents24h: security24h },
      system: {
        database: mongoose.connection.readyState === 1 ? 'up' : 'down',
        uptimeSec: Math.round(process.uptime()),
        nodeVersion: process.version,
        rssMb: Math.round(mem.rss / 1048576),
        heapUsedMb: Math.round(mem.heapUsed / 1048576),
      },
      metrics: { ...metrics, startedAt: metrics.startedAt.toISOString() },
      jobs: jobStatuses(),
      config: {
        nodeEnv: env.NODE_ENV,
        authProvider: env.AUTH_PROVIDER,
        mailProvider: env.MAIL_PROVIDER,
        aiProvider: env.AI_PROVIDER,
        allowDevGateways: env.ALLOW_DEV_GATEWAYS,
        latestAgentVersion: env.LATEST_AGENT_VERSION ?? null,
        telemetryRetentionDays: env.TELEMETRY_RETENTION_DAYS,
        auditRetentionDays: env.AUDIT_RETENTION_DAYS,
        deviceRetentionDays: env.DEVICE_RETENTION_DAYS,
        jobsEnabled: env.JOBS_ENABLED,
        paymentsEnabled: false,
      },
    });
  });

  r.get('/users', async (req, res) => {
    const q = parse(adminListQuerySchema, req.query);
    const filter: Record<string, unknown> = {};
    if (q.q) filter.$or = [{ email: new RegExp(escapeRegex(q.q), 'i') }, { displayName: new RegExp(escapeRegex(q.q), 'i') }];
    if (q.before) filter.createdAt = { $lt: new Date(q.before) };
    const users = await User.find(filter).sort({ createdAt: -1 }).limit(q.limit).lean();
    const counts = await Membership.aggregate<{ _id: mongoose.Types.ObjectId; n: number }>([
      { $match: { userId: { $in: users.map((u) => u._id) }, status: 'active' } },
      { $group: { _id: '$userId', n: { $sum: 1 } } },
    ]);
    const countBy = new Map(counts.map((c) => [String(c._id), c.n]));
    const items: AdminUserDto[] = users.map((u) => ({
      id: String(u._id),
      email: u.email,
      displayName: u.displayName,
      status: u.status as AdminUserDto['status'],
      platformRole: (u.platformRole ?? 'none') as AdminUserDto['platformRole'],
      emailVerified: !!u.emailVerifiedAt,
      householdCount: countBy.get(String(u._id)) ?? 0,
      createdAt: u.createdAt.toISOString(),
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      lockedUntil: u.lockedUntil && u.lockedUntil > new Date() ? u.lockedUntil.toISOString() : null,
    }));
    if (q.q) await adminAudit(req, 'admin.users.search', { queryLength: q.q.length });
    res.json({ items, nextBefore: items.length === q.limit ? items[items.length - 1]!.createdAt : null });
  });

  r.patch('/users/:userId', requirePlatformRole('admin'), async (req, res) => {
    const input = parse(adminUserUpdateSchema, req.body);
    const userId = objectId(req.params.userId);
    if (String(userId) === String(req.auth!.userId)) throw badRequest('You cannot change your own status');
    const user = await User.findByIdAndUpdate(
      userId,
      input.status === 'disabled' ? { status: 'disabled', $inc: { tokenVersion: 1 } } : { status: 'active', failedLoginCount: 0, $unset: { lockedUntil: '' } },
      { returnDocument: 'after' },
    ).lean();
    if (!user) throw notFound('User not found');
    if (input.status === 'disabled') {
      await RefreshToken.updateMany({ userId, revokedAt: null }, { revokedAt: new Date() });
      // Whoever took over the account may have left invitations, pairing codes or commands behind.
      const memberships = await Membership.find({ userId, status: 'active' }).select('householdId').lean();
      for (const m of memberships) await withdrawDelegatedAccess(m.householdId, userId, null);
    }
    await adminAudit(req, `admin.user.${input.status === 'disabled' ? 'disable' : 'enable'}`, { reason: input.reason }, String(userId));
    res.json({ id: String(user._id), status: user.status });
  });

  r.get('/households', async (req, res) => {
    const q = parse(adminListQuerySchema, req.query);
    const filter: Record<string, unknown> = {};
    if (q.q) filter.name = new RegExp(escapeRegex(q.q), 'i');
    if (q.before) filter.createdAt = { $lt: new Date(q.before) };
    const households = await Household.find(filter).sort({ createdAt: -1 }).limit(q.limit).lean();
    const ids = households.map((h) => h._id);
    const [members, gateways] = await Promise.all([
      Membership.aggregate<{ _id: mongoose.Types.ObjectId; n: number }>([
        { $match: { householdId: { $in: ids }, status: 'active' } },
        { $group: { _id: '$householdId', n: { $sum: 1 } } },
      ]),
      Gateway.aggregate<{ _id: mongoose.Types.ObjectId; n: number }>([
        { $match: { householdId: { $in: ids }, revokedAt: null } },
        { $group: { _id: '$householdId', n: { $sum: 1 } } },
      ]),
    ]);
    const m = new Map(members.map((x) => [String(x._id), x.n]));
    const g = new Map(gateways.map((x) => [String(x._id), x.n]));
    const items: AdminHouseholdDto[] = households.map((h) => ({
      id: String(h._id),
      name: h.name,
      status: h.status as AdminHouseholdDto['status'],
      memberCount: m.get(String(h._id)) ?? 0,
      gatewayCount: g.get(String(h._id)) ?? 0,
      createdAt: h.createdAt.toISOString(),
    }));
    res.json({ items, nextBefore: items.length === q.limit ? items[items.length - 1]!.createdAt : null });
  });

  r.get('/gateways', async (req, res) => {
    const q = parse(adminListQuerySchema, req.query);
    const filter: Record<string, unknown> = { revokedAt: null };
    if (q.q) filter.$or = [{ agentVersion: new RegExp(escapeRegex(q.q), 'i') }, { platform: new RegExp(escapeRegex(q.q), 'i') }, { kind: q.q }];
    if (q.before) filter.createdAt = { $lt: new Date(q.before) };
    const gateways = await Gateway.find(filter).sort({ createdAt: -1 }).limit(q.limit).lean();
    const now = new Date();
    const items: AdminGatewayDto[] = gateways.map((g) => ({
      id: String(g._id),
      householdId: String(g.householdId),
      kind: g.kind,
      status: gatewayStatus(g, now),
      agentVersion: g.agentVersion ?? null,
      platform: g.platform ?? null,
      lastSeenAt: g.lastSeenAt?.toISOString() ?? null,
      bufferedReports: g.bufferedReports ?? null,
      updateAvailable: !!env.LATEST_AGENT_VERSION && !!g.agentVersion && isOlderVersion(g.agentVersion, env.LATEST_AGENT_VERSION),
      createdAt: g.createdAt.toISOString(),
    }));
    const versions = await Gateway.aggregate<{ _id: string | null; n: number }>([
      { $match: { revokedAt: null } },
      { $group: { _id: '$agentVersion', n: { $sum: 1 } } },
      { $sort: { n: -1 } },
    ]);
    res.json({ items, versions: versions.map((v) => ({ version: v._id, count: v.n })), nextBefore: items.length === q.limit ? items[items.length - 1]!.createdAt : null });
  });

  r.get('/audit', async (req, res) => {
    const q = parse(auditQuery, req.query);
    const filter: Record<string, unknown> = {};
    if (q.category === 'security') filter.outcome = { $in: ['denied', 'failure'] };
    if (q.category === 'admin') filter.action = /^admin\./;
    if (q.before) filter.at = { $lt: new Date(q.before) };
    const events = await AuditEvent.find(filter).sort({ at: -1 }).limit(q.limit).lean();
    const items = events.map((e) => ({
      id: String(e._id),
      at: e.at.toISOString(),
      actorType: e.actorType,
      actorLabel: PLATFORM_ACTION.test(e.action) ? e.actorLabel : e.actorType,
      action: e.action,
      outcome: e.outcome,
      householdId: e.householdId ? String(e.householdId) : null,
      metadata: PLATFORM_ACTION.test(e.action) ? e.metadata : {},
      requestId: e.requestId ?? null,
    }));
    res.json({ items, nextBefore: items.length === q.limit ? items[items.length - 1]!.at : null });
  });

  r.get('/jobs', (_req, res) => {
    res.json({ items: jobStatuses() });
  });

  r.post('/jobs/:name/run', requirePlatformRole('admin'), async (req, res) => {
    const name = String(req.params.name);
    if (!jobStatuses().some((j) => j.name === name)) throw notFound('Unknown job');
    await runJob(name);
    await adminAudit(req, 'admin.job.run', { job: name });
    res.json({ items: jobStatuses() });
  });

  return r;
}
