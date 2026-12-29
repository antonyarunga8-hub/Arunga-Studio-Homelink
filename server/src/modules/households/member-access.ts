import type { Types } from 'mongoose';
import { canGrantRole, COMMAND_DEFINITIONS, HOUSEHOLD_ROLES, roleHas, type CommandType, type HouseholdRole } from '@homelink/contracts';
import { User } from '../auth/auth.models';
import { GatewayCommand } from '../commands/commands';
import { GatewayEnrollment } from '../gateways/gateway.models';
import { Household, Invitation, Membership } from './household.models';

export const MAX_MEMBERS = 50;

/** The user's current role in an active household, or null. A disabled account has none. */
export async function activeRole(householdId: Types.ObjectId, userId: Types.ObjectId): Promise<HouseholdRole | null> {
  const m = await Membership.findOne({ householdId, userId, status: 'active' }).select('role').lean();
  if (!m || !(await Household.exists({ _id: householdId, status: 'active' }))) return null;
  if (!(await User.exists({ _id: userId, status: 'active' }))) return null;
  return m.role as HouseholdRole;
}

/** Whether someone holding `inviter` may still admit people as `role`. */
export const mayInviteAs = (inviter: HouseholdRole | null, role: HouseholdRole) =>
  !!inviter && roleHas(inviter, 'members.invite') && canGrantRole(inviter, role);

/**
 * Invitations, pairing codes and waiting commands carry their creator's
 * authority. When that person is removed or their role changes, everything the
 * new role could not create is withdrawn. Accepting an invitation and pairing a
 * gateway re-check the creator as well, so nothing depends on this alone.
 *
 * @param role the person's new role, or null when they are no longer a member.
 */
export async function withdrawDelegatedAccess(householdId: Types.ObjectId, userId: Types.ObjectId, role: HouseholdRole | null) {
  const now = new Date();
  const lostRoles = HOUSEHOLD_ROLES.filter((r) => !mayInviteAs(role, r));
  const lostCommands = (Object.keys(COMMAND_DEFINITIONS) as CommandType[]).filter((t) => !role || !roleHas(role, COMMAND_DEFINITIONS[t].permission));
  const [invitations] = await Promise.all([
    Invitation.updateMany({ householdId, createdBy: userId, acceptedAt: null, revokedAt: null, role: { $in: lostRoles } }, { revokedAt: now }),
    role && roleHas(role, 'gateways.enroll')
      ? null
      : GatewayEnrollment.updateMany({ householdId, createdBy: userId, usedAt: null, expiresAt: { $gt: now } }, { expiresAt: now }),
    GatewayCommand.updateMany(
      { householdId, requestedBy: userId, status: 'queued', type: { $in: lostCommands } },
      { status: 'cancelled', completedAt: now, error: 'The person who requested this no longer has access' },
    ),
  ]);
  return { invitationsRevoked: invitations.modifiedCount };
}
