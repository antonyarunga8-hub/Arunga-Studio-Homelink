/**
 * Household role-based access control.
 *
 * This table is the single source of truth for household permissions. The
 * server enforces it on every request; clients only use it to hide controls
 * a user cannot use. Hiding a control is never treated as a security boundary.
 */
export const HOUSEHOLD_ROLES = ['owner', 'admin', 'member', 'viewer'] as const;
export type HouseholdRole = (typeof HOUSEHOLD_ROLES)[number];

export const PERMISSIONS = [
  'household.read',
  'household.update',
  'household.delete',
  'members.read',
  'members.manage',
  'network.read',
  'devices.read',
  'devices.update',
  'devices.read_identifiers',
  'telemetry.read',
  'gateways.read',
  'gateways.enroll',
  'gateways.remove',
  'diagnostics.run',
  'audit.read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL = [...PERMISSIONS];

export const ROLE_PERMISSIONS: Record<HouseholdRole, readonly Permission[]> = {
  owner: ALL,
  admin: [
    'household.read',
    'household.update',
    'members.read',
    'members.manage',
    'network.read',
    'devices.read',
    'devices.update',
    'devices.read_identifiers',
    'telemetry.read',
    'gateways.read',
    'diagnostics.run',
    'audit.read',
  ],
  member: [
    'household.read',
    'members.read',
    'network.read',
    'devices.read',
    'telemetry.read',
    'gateways.read',
    'diagnostics.run',
  ],
  viewer: ['household.read', 'network.read', 'devices.read', 'telemetry.read', 'gateways.read'],
};

export function roleHas(role: HouseholdRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
