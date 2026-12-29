import { Router } from 'express';
import { deleteAccountSchema } from '@homelink/contracts';
import type { Env } from '../../config/env';
import { verifyPassword } from '../../lib/crypto';
import { HttpError } from '../../lib/errors';
import { parse } from '../../middleware/validate';
import { audit, AuditEvent } from '../audit/audit';
import { AuthToken, RefreshToken, User } from '../auth/auth.models';
import { GatewayCommand } from '../commands/commands';
import { userDto } from '../auth/auth.service';
import { deleteHouseholdData } from '../households/household.lifecycle';
import { Household, Invitation, Membership } from '../households/household.models';
import { withdrawDelegatedAccess } from '../households/member-access';
import { Notification, NotificationPreference } from '../notifications/notifications';

/**
 * Data subject rights (Kenya Data Protection Act 2019, ss. 26 & 40):
 * access via export, and erasure via account deletion.
 */
export function accountRoutes(env: Env): Router {
  const r = Router();

  r.get('/account/export', async (req, res) => {
    const userId = req.auth!.userId;
    const user = await User.findById(userId).lean();
    const memberships = await Membership.find({ userId }).lean();
    const households = await Household.find({ _id: { $in: memberships.map((m) => m.householdId) } }).select('name status createdAt ownerId').lean();
    const hById = new Map(households.map((h) => [String(h._id), h]));
    const [notifications, prefs, sessions, auditEvents, invitations] = await Promise.all([
      Notification.find({ userId }).sort({ createdAt: -1 }).limit(1000).lean(),
      NotificationPreference.find({ userId }).lean(),
      RefreshToken.find({ userId, revokedAt: null }).select('family createdAt expiresAt userAgent').lean(),
      AuditEvent.find({ actorId: userId }).sort({ at: -1 }).limit(5000).select('-ip').lean(),
      Invitation.find({ createdBy: userId }).select('householdId role email createdAt expiresAt acceptedAt revokedAt').lean(),
    ]);
    await audit(req, { actorType: 'user', actorId: userId, actorLabel: req.auth!.email, action: 'account.export', outcome: 'success' });
    res.setHeader('Content-Disposition', 'attachment; filename="home-link-account-export.json"');
    res.json({
      exportedAt: new Date().toISOString(),
      format: 'arungastudio-home-link-export/v1',
      note: 'Household network data (devices, telemetry) belongs to the household and is not included in a personal export. Household owners can view it in the app.',
      account: user ? { ...userDto(user), lastLoginAt: user.lastLoginAt?.toISOString() ?? null, authProvider: user.authProvider } : null,
      memberships: memberships.map((m) => ({
        householdId: String(m.householdId),
        householdName: hById.get(String(m.householdId))?.name ?? null,
        role: m.role,
        status: m.status,
      })),
      notificationPreferences: prefs.map((p) => ({ householdId: String(p.householdId), minSeverity: p.minSeverity, mutedTypes: p.mutedTypes })),
      notifications: notifications.map((n) => ({ householdId: String(n.householdId), type: n.type, title: n.title, body: n.body, createdAt: n.createdAt, readAt: n.readAt ?? null })),
      activeSessions: sessions.map((s) => ({ createdAt: s.createdAt, expiresAt: s.expiresAt, userAgent: s.userAgent ?? null })),
      invitationsCreated: invitations,
      activity: auditEvents.map((e) => ({ at: e.at, action: e.action, outcome: e.outcome, householdId: e.householdId ? String(e.householdId) : null })),
    });
  });

  r.post('/account/delete', async (req, res) => {
    const input = parse(deleteAccountSchema, req.body);
    const userId = req.auth!.userId;
    const user = await User.findById(userId).select('+passwordHash');
    if (!user) throw new HttpError(404, 'not_found', 'Account not found');
    if (user.authProvider === 'local') {
      if (!input.password || !user.passwordHash || !(await verifyPassword(input.password, user.passwordHash))) {
        await audit(req, { actorType: 'user', actorId: userId, actorLabel: user.email, action: 'account.delete', outcome: 'failure', metadata: { reason: 'wrong_password' } });
        throw new HttpError(400, 'wrong_password', 'Password is incorrect');
      }
    }

    // A shared household cannot be left without an owner.
    const owned = await Membership.find({ userId, role: 'owner', status: 'active' }).lean();
    const blocking: string[] = [];
    for (const m of owned) {
      const others = await Membership.countDocuments({ householdId: m.householdId, status: 'active', userId: { $ne: userId } });
      if (others > 0) blocking.push(String(m.householdId));
    }
    if (blocking.length) {
      throw new HttpError(409, 'transfer_required', 'Transfer ownership of your shared households before deleting your account', { householdIds: blocking });
    }

    const others = await Membership.find({ userId, status: 'active', role: { $ne: 'owner' } }).select('householdId').lean();
    await Membership.updateMany({ userId, status: 'active', role: { $ne: 'owner' } }, { status: 'removed', removedAt: new Date() });
    for (const m of others) await withdrawDelegatedAccess(m.householdId, userId, null);
    // Someone may have transferred a household to this person just now.
    if ((await Membership.countDocuments({ userId, status: 'active' })) > owned.length) {
      throw new HttpError(409, 'transfer_required', 'You became the owner of another household. Transfer it before deleting your account');
    }
    for (const m of owned) await deleteHouseholdData(m.householdId);
    await Promise.all([
      RefreshToken.deleteMany({ userId }),
      AuthToken.deleteMany({ userId }),
      Notification.deleteMany({ userId }),
      NotificationPreference.deleteMany({ userId }),
      // Audit history is kept for security (time-limited) but no longer names the person.
      AuditEvent.updateMany({ actorId: userId }, { actorLabel: 'deleted-user', $unset: { ip: '' } }),
      Invitation.updateMany({ createdBy: userId }, { createdByLabel: 'Deleted account' }),
      GatewayCommand.updateMany({ requestedBy: userId }, { requestedByLabel: 'Deleted account' }),
    ]);
    await User.deleteOne({ _id: userId });
    await audit(req, { actorType: 'user', actorId: userId, actorLabel: 'deleted-user', action: 'account.delete', outcome: 'success', metadata: { householdsDeleted: owned.length } });
    res.clearCookie('hl_refresh', { path: '/api/v1/auth', httpOnly: true, sameSite: env.COOKIE_SAMESITE });
    res.status(204).end();
  });

  return r;
}
