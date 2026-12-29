/**
 * Household role-based access control.
 *
 * This table is the single source of truth for household permissions. The
 * server enforces it on every request; clients only use it to hide controls
 * a user cannot use. Hiding a control is never treated as a security boundary.
 *
 * Role ids are stable API values. `viewer` is shown to people as
 * "Guest (read-only)".
 */
export const HOUSEHOLD_ROLES = ['owner', 'admin', 'network_manager', 'member', 'viewer'] as const;
export type HouseholdRole = (typeof HOUSEHOLD_ROLES)[number];

export const ROLE_LABELS: Record<HouseholdRole, string> = {
  owner: 'Owner',
  admin: 'Administrator',
  network_manager: 'Network manager',
  member: 'Member',
  viewer: 'Guest (read-only)',
};

/** Higher rank can manage lower ranks. Only the owner outranks administrators. */
export const ROLE_RANK: Record<HouseholdRole, number> = {
  owner: 4,
  admin: 3,
  network_manager: 2,
  member: 1,
  viewer: 0,
};

export const PERMISSIONS = [
  'household.read',
  'household.update',
  'household.delete',
  'household.transfer',
  'members.read',
  'members.invite',
  'members.manage',
  'network.read',
  'telemetry.read',
  'devices.read',
  'devices.update',
  'devices.read_identifiers',
  'gateways.read',
  'gateways.enroll',
  'gateways.manage',
  'gateways.remove',
  'diagnostics.run',
  'commands.run',
  'commands.run_disruptive',
  'notifications.read',
  'audit.read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL = [...PERMISSIONS];

export const ROLE_PERMISSIONS: Record<HouseholdRole, readonly Permission[]> = {
  owner: ALL,
  admin: ALL.filter((p) => p !== 'household.delete' && p !== 'household.transfer'),
  network_manager: [
    'household.read',
    'members.read',
    'network.read',
    'telemetry.read',
    'devices.read',
    'devices.update',
    'devices.read_identifiers',
    'gateways.read',
    'gateways.enroll',
    'gateways.manage',
    'diagnostics.run',
    'commands.run',
    'notifications.read',
    'audit.read',
  ],
  member: [
    'household.read',
    'members.read',
    'network.read',
    'telemetry.read',
    'devices.read',
    'gateways.read',
    'diagnostics.run',
    'notifications.read',
  ],
  viewer: ['household.read', 'network.read', 'telemetry.read', 'devices.read', 'gateways.read', 'notifications.read'],
};

export function roleHas(role: HouseholdRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/**
 * Whether `actor` may give someone the role `next` (by invitation or role
 * change). Nobody can grant `owner` this way (ownership uses an explicit
 * transfer), and an actor can only grant roles ranked below their own.
 */
export function canGrantRole(actor: HouseholdRole, next: HouseholdRole): boolean {
  if (next === 'owner') return false;
  return ROLE_RANK[next] < ROLE_RANK[actor];
}

/** Whether `actor` may change or remove a member who currently holds `target`. */
export function canManageMember(actor: HouseholdRole, target: HouseholdRole): boolean {
  if (!roleHas(actor, 'members.manage')) return false;
  return ROLE_RANK[target] < ROLE_RANK[actor];
}
