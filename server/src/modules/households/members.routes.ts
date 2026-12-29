import { Router } from 'express';
import {
  canGrantRole,
  canManageMember,
  createInvitationSchema,
  invitationTokenSchema,
  roleHas,
  ROLE_LABELS,
  updateMemberSchema,
  type HouseholdRole,
  type InvitationDto,
  type InvitationPreviewDto,
  type MemberDto,
} from '@homelink/contracts';
import { mailer } from '../../infrastructure/mailer';
import { randomToken, sha256Hex } from '../../lib/crypto';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../../lib/errors';
import { requireHousehold } from '../../middleware/household-access';
import { objectId, parse } from '../../middleware/validate';
import { audit } from '../audit/audit';
import { User } from '../auth/auth.models';
import { notify } from '../notifications/notifications';
import { Household, Invitation, Membership, type InvitationDoc } from './household.models';
import { activeRole, MAX_MEMBERS, mayInviteAs, withdrawDelegatedAccess } from './member-access';

function invitationStatus(i: Pick<InvitationDoc, 'acceptedAt' | 'revokedAt' | 'expiresAt'>, now = new Date()): InvitationDto['status'] {
  if (i.acceptedAt) return 'accepted';
  if (i.revokedAt) return 'revoked';
  if (i.expiresAt <= now) return 'expired';
  return 'pending';
}

function invitationDto(i: InvitationDoc, token?: string): InvitationDto {
  return {
    id: String(i._id),
    role: i.role as HouseholdRole,
    email: i.email ?? null,
    createdAt: i.createdAt.toISOString(),
    expiresAt: i.expiresAt.toISOString(),
    status: invitationStatus(i),
    createdBy: i.createdByLabel,
    ...(token ? { token } : {}),
  };
}

export function memberRoutes(): Router {
  const r = Router();

  /* ---------- Members ---------- */

  r.get('/households/:householdId/members', requireHousehold('members.read'), async (req, res) => {
    const memberships = await Membership.find({ householdId: req.household!.id, status: 'active' }).sort({ createdAt: 1 }).lean();
    const users = await User.find({ _id: { $in: memberships.map((m) => m.userId) } }).select('displayName email').lean();
    const byId = new Map(users.map((u) => [String(u._id), u]));
    const showEmail = roleHas(req.household!.role, 'members.manage');
    const items: MemberDto[] = memberships.map((m) => {
      const u = byId.get(String(m.userId));
      return {
        userId: String(m.userId),
        displayName: u?.displayName ?? 'Deleted account',
        email: showEmail || String(m.userId) === String(req.auth!.userId) ? (u?.email ?? null) : null,
        role: m.role as HouseholdRole,
        joinedAt: (m as unknown as { createdAt: Date }).createdAt.toISOString(),
        isYou: String(m.userId) === String(req.auth!.userId),
      };
    });
    res.json({ items });
  });

  r.patch('/households/:householdId/members/:userId', requireHousehold('members.manage'), async (req, res) => {
    const input = parse(updateMemberSchema, req.body);
    const userId = objectId(req.params.userId);
    if (String(userId) === String(req.auth!.userId)) throw badRequest('You cannot change your own role');
    const target = await Membership.findOne({ householdId: req.household!.id, userId, status: 'active' });
    if (!target) throw notFound('Member not found');
    const actorRole = req.household!.role;
    if (!canManageMember(actorRole, target.role as HouseholdRole) || !canGrantRole(actorRole, input.role)) {
      await audit(req, {
        householdId: req.household!.id,
        actorType: 'user',
        actorId: req.auth!.userId,
        actorLabel: req.auth!.email,
        action: 'member.role_change',
        targetType: 'user',
        targetId: String(userId),
        outcome: 'denied',
        metadata: { from: target.role, to: input.role, actorRole },
      });
      throw forbidden('You can only manage members with a lower role than yours');
    }
    const from = target.role;
    // Conditional on the role that was checked, so a concurrent transfer or removal wins.
    const changed = await Membership.updateOne({ _id: target._id, status: 'active', role: from }, { role: input.role });
    if (changed.matchedCount === 0) throw conflict('This member changed at the same time. Reload and try again');
    await withdrawDelegatedAccess(req.household!.id, userId, input.role);
    await audit(req, {
      householdId: req.household!.id,
      actorType: 'user',
      actorId: req.auth!.userId,
      actorLabel: req.auth!.email,
      action: 'member.role_change',
      targetType: 'user',
      targetId: String(userId),
      outcome: 'success',
      metadata: { from, to: input.role },
    });
    await notify({
      householdId: req.household!.id,
      type: 'member.changed',
      title: 'Your household role changed',
      body: `${req.auth!.displayName} changed your role in ${req.household!.name} to ${ROLE_LABELS[input.role]}.`,
      dedupeKey: `role:${target._id}:${Date.now()}`,
      recipients: [userId],
    });
    res.status(204).end();
  });

  /** Remove a member, or leave the household when removing yourself. */
  r.delete('/households/:householdId/members/:userId', requireHousehold('household.read'), async (req, res) => {
    const userId = objectId(req.params.userId);
    const self = String(userId) === String(req.auth!.userId);
    const target = await Membership.findOne({ householdId: req.household!.id, userId, status: 'active' });
    if (!target) throw notFound('Member not found');
    if (target.role === 'owner') {
      throw new HttpError(409, 'owner_cannot_leave', 'The owner must transfer ownership or delete the household first');
    }
    if (!self && !canManageMember(req.household!.role, target.role as HouseholdRole)) {
      throw forbidden('You can only remove members with a lower role than yours');
    }
    const removed = await Membership.updateOne(
      { _id: target._id, status: 'active', role: target.role },
      { status: 'removed', removedAt: new Date() },
    );
    if (removed.matchedCount === 0) throw conflict('This member changed at the same time. Reload and try again');
    await withdrawDelegatedAccess(req.household!.id, userId, null);
    await audit(req, {
      householdId: req.household!.id,
      actorType: 'user',
      actorId: req.auth!.userId,
      actorLabel: req.auth!.email,
      action: self ? 'member.leave' : 'member.remove',
      targetType: 'user',
      targetId: String(userId),
      outcome: 'success',
      metadata: { role: target.role },
    });
    await notify({
      householdId: req.household!.id,
      type: 'member.changed',
      title: self ? 'A member left the household' : 'A member was removed',
      body: self ? `${req.auth!.displayName} left ${req.household!.name}.` : `${req.auth!.displayName} removed a member from ${req.household!.name}.`,
      dedupeKey: `remove:${target._id}:${Date.now()}`,
    });
    res.status(204).end();
  });

  /* ---------- Invitations ---------- */

  r.get('/households/:householdId/invitations', requireHousehold('members.invite'), async (req, res) => {
    const items = await Invitation.find({ householdId: req.household!.id }).sort({ createdAt: -1 }).limit(50).lean();
    res.json({ items: items.map((i) => invitationDto(i as InvitationDoc)) });
  });

  r.post('/households/:householdId/invitations', requireHousehold('members.invite'), async (req, res) => {
    const input = parse(createInvitationSchema, req.body);
    if (!canGrantRole(req.household!.role, input.role)) throw forbidden('You can only invite people to roles below your own');
    const pending = await Invitation.countDocuments({ householdId: req.household!.id, acceptedAt: null, revokedAt: null, expiresAt: { $gt: new Date() } });
    if (pending >= 20) throw new HttpError(429, 'too_many_invitations', 'Revoke unused invitations before creating more');
    const members = await Membership.countDocuments({ householdId: req.household!.id, status: 'active' });
    if (members >= MAX_MEMBERS) throw new HttpError(409, 'limit_reached', `A household can have up to ${MAX_MEMBERS} members`);

    const token = randomToken(32);
    const inv = await Invitation.create({
      householdId: req.household!.id,
      tokenHash: sha256Hex(token),
      role: input.role,
      email: input.email,
      createdBy: req.auth!.userId,
      createdByLabel: req.auth!.displayName,
      expiresAt: new Date(Date.now() + input.expiresInHours * 3600_000),
    });
    await audit(req, {
      householdId: req.household!.id,
      actorType: 'user',
      actorId: req.auth!.userId,
      actorLabel: req.auth!.email,
      action: 'invitation.create',
      targetType: 'invitation',
      targetId: String(inv._id),
      outcome: 'success',
      metadata: { role: input.role, emailRestricted: !!input.email, expiresAt: inv.expiresAt.toISOString() },
    });
    res.status(201).json({
      invitation: invitationDto(inv.toObject() as InvitationDoc, token),
      // No email provider is configured, so the inviter shares the link themselves.
      emailDelivery: mailer().deliveryAvailable && input.email ? 'not_sent_share_link' : 'unavailable',
    });
  });

  r.delete('/households/:householdId/invitations/:invitationId', requireHousehold('members.invite'), async (req, res) => {
    const inv = await Invitation.findOneAndUpdate(
      { _id: objectId(req.params.invitationId), householdId: req.household!.id, acceptedAt: null, revokedAt: null },
      { revokedAt: new Date() },
      { returnDocument: 'after' },
    ).lean();
    if (!inv) throw notFound('Invitation not found or already used');
    await audit(req, {
      householdId: req.household!.id,
      actorType: 'user',
      actorId: req.auth!.userId,
      actorLabel: req.auth!.email,
      action: 'invitation.revoke',
      targetType: 'invitation',
      targetId: String(inv._id),
      outcome: 'success',
    });
    res.status(204).end();
  });

  /** Invitee side (any signed-in user holding the token). */
  r.post('/invitations/preview', async (req, res) => {
    const { token } = parse(invitationTokenSchema, req.body);
    const inv = await Invitation.findOne({ tokenHash: sha256Hex(token) }).lean();
    if (!inv || invitationStatus(inv as InvitationDoc) !== 'pending') throw notFound('This invitation is invalid, used or expired');
    const household = await Household.findOne({ _id: inv.householdId, status: 'active' }).lean();
    if (!household || !mayInviteAs(await activeRole(inv.householdId, inv.createdBy), inv.role as HouseholdRole)) {
      throw notFound('This invitation is invalid, used or expired');
    }
    const body: InvitationPreviewDto = {
      householdName: household.name,
      role: inv.role as HouseholdRole,
      invitedBy: inv.createdByLabel,
      expiresAt: inv.expiresAt.toISOString(),
      emailRestricted: !!inv.email,
    };
    res.json(body);
  });

  r.post('/invitations/accept', async (req, res) => {
    const { token } = parse(invitationTokenSchema, req.body);
    const now = new Date();
    const inv = await Invitation.findOne({ tokenHash: sha256Hex(token) }).lean();
    if (!inv || invitationStatus(inv as InvitationDoc, now) !== 'pending') throw notFound('This invitation is invalid, used or expired');
    if (inv.email) {
      const user = await User.findById(req.auth!.userId).select('email emailVerifiedAt').lean();
      if (user?.email !== inv.email) throw forbidden('This invitation was sent to a different email address');
      if (mailer().deliveryAvailable && !user.emailVerifiedAt) throw forbidden('Verify your email address before accepting this invitation');
    }
    const household = await Household.findOne({ _id: inv.householdId, status: 'active' }).lean();
    // An invitation is only as good as its creator's current authority.
    if (!household || !mayInviteAs(await activeRole(inv.householdId, inv.createdBy), inv.role as HouseholdRole)) {
      throw notFound('This invitation is invalid, used or expired');
    }
    const existing = await Membership.findOne({ householdId: inv.householdId, userId: req.auth!.userId });
    if (existing?.status === 'active') throw conflict('You are already a member of this household');
    if ((await Membership.countDocuments({ householdId: inv.householdId, status: 'active' })) >= MAX_MEMBERS) {
      throw new HttpError(409, 'limit_reached', `This household already has ${MAX_MEMBERS} members`);
    }

    // Claim atomically so one invitation admits exactly one person.
    const claimed = await Invitation.findOneAndUpdate(
      { _id: inv._id, acceptedAt: null, revokedAt: null, expiresAt: { $gt: now } },
      { acceptedAt: now, acceptedBy: req.auth!.userId },
    );
    if (!claimed) throw notFound('This invitation is invalid, used or expired');

    if (existing) {
      existing.status = 'active';
      existing.role = inv.role;
      existing.removedAt = undefined;
      await existing.save();
    } else {
      await Membership.create({ householdId: inv.householdId, userId: req.auth!.userId, role: inv.role });
    }
    await audit(req, {
      householdId: inv.householdId,
      actorType: 'user',
      actorId: req.auth!.userId,
      actorLabel: req.auth!.email,
      action: 'invitation.accept',
      targetType: 'invitation',
      targetId: String(inv._id),
      outcome: 'success',
      metadata: { role: inv.role },
    });
    await notify({
      householdId: inv.householdId,
      type: 'member.changed',
      title: 'New household member',
      body: `${req.auth!.displayName} joined ${household.name} as ${ROLE_LABELS[inv.role as HouseholdRole]}.`,
      dedupeKey: `join:${inv._id}`,
    });
    res.json({ householdId: String(inv.householdId), role: inv.role });
  });

  return r;
}
