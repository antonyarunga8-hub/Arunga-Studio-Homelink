import type { Types } from 'mongoose';
import { GatewayCommand } from '../commands/commands';
import { Gateway, GatewayEnrollment } from '../gateways/gateway.models';
import { Incident } from '../monitoring/incidents';
import { Notification, NotificationPreference } from '../notifications/notifications';
import { DeviceEvent, NetworkDevice, TelemetrySnapshot } from '../telemetry/telemetry.models';
import { Household, Invitation, Membership } from './household.models';

/**
 * Deletes a household's network data and closes it.
 *
 * - Gateways are revoked (not deleted) so their agents receive
 *   `gateway_revoked` and stop, and so the key cannot be re-used.
 * - Devices, telemetry, device events, incidents, commands, invitations,
 *   notifications and preferences are deleted.
 * - Memberships are marked removed.
 * - Audit events are retained for the audit retention period (see
 *   docs/PRIVACY_AND_DATA_RETENTION.md) and then expire.
 */
export async function deleteHouseholdData(householdId: Types.ObjectId) {
  const now = new Date();
  await Household.updateOne({ _id: householdId }, { status: 'deleted', deletedAt: now });
  await Gateway.updateMany({ householdId, revokedAt: null }, { revokedAt: now });
  await Promise.all([
    NetworkDevice.deleteMany({ householdId }),
    TelemetrySnapshot.deleteMany({ householdId }),
    DeviceEvent.deleteMany({ householdId }),
    Incident.deleteMany({ householdId }),
    GatewayCommand.deleteMany({ householdId }),
    GatewayEnrollment.deleteMany({ householdId }),
    Invitation.deleteMany({ householdId }),
    Notification.deleteMany({ householdId }),
    NotificationPreference.deleteMany({ householdId }),
  ]);
  await Membership.updateMany({ householdId, status: 'active' }, { status: 'removed', removedAt: now });
}
