import { z } from 'zod';
import { HOUSEHOLD_ROLES, type HouseholdRole, type Permission } from './rbac';
import type { CommandStatus, CommandType } from './commands';
import type { DataSource, GatewayCapability, GatewayKind } from './gateway';

/* ---------- Requests ---------- */

export const passwordSchema = z
  .string()
  .min(12, 'Use at least 12 characters')
  .max(128, 'Use at most 128 characters');

export const registerSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    password: passwordSchema,
    displayName: z.string().trim().min(1).max(80),
  })
  .strict();
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(1).max(128),
  })
  .strict();
export type LoginInput = z.infer<typeof loginSchema>;

export const createHouseholdSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    timezone: z.string().trim().min(1).max(64).refine(isValidTimeZone, { message: 'Unknown time zone' }).default('Africa/Nairobi'),
  })
  .strict();
export type CreateHouseholdInput = z.infer<typeof createHouseholdSchema>;

export const createEnrollmentSchema = z
  .object({
    gatewayName: z.string().trim().min(1).max(60),
  })
  .strict();
export type CreateEnrollmentInput = z.infer<typeof createEnrollmentSchema>;

export const DEVICE_CATEGORIES = [
  'unknown',
  'smartphone',
  'tablet',
  'laptop',
  'desktop',
  'smart_tv',
  'streaming',
  'console',
  'printer',
  'speaker',
  'camera',
  'appliance',
  'iot',
  'network',
] as const;
export type DeviceCategory = (typeof DEVICE_CATEGORIES)[number];

export const updateDeviceSchema = z
  .object({
    label: z.string().trim().min(1).max(60).nullable().optional(),
    category: z.enum(DEVICE_CATEGORIES).optional(),
    group: z.string().trim().min(1).max(40).nullable().optional(),
    ownerLabel: z.string().trim().min(1).max(40).nullable().optional(),
    restricted: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Nothing to update',
  });
export type UpdateDeviceInput = z.infer<typeof updateDeviceSchema>;

export const telemetryQuerySchema = z
  .object({
    gatewayId: z.string().regex(/^[a-f0-9]{24}$/).optional(),
    hours: z.coerce.number().int().min(1).max(24 * 30).default(24),
    limit: z.coerce.number().int().min(1).max(500).default(200),
  })
  .strict();

export const paginationQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    before: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

/* ---------- Responses ---------- */

export interface ApiError {
  error: { code: string; message: string; requestId?: string; details?: unknown };
}

export interface UserDto {
  id: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  /** Platform operator role; independent of household roles. */
  platformRole: 'none' | 'support' | 'admin';
  createdAt: string;
}

export interface AuthResponse {
  user: UserDto;
  accessToken: string;
  accessTokenExpiresAt: string;
  /** Only returned to native clients that request it; web uses an httpOnly cookie. */
  refreshToken?: string;
}

export interface HouseholdDto {
  id: string;
  name: string;
  timezone: string;
  role: HouseholdRole;
  permissions: Permission[];
  createdAt: string;
}

export type GatewayStatus = 'pending' | 'online' | 'stale' | 'offline' | 'revoked';

export interface GatewayDto {
  id: string;
  name: string;
  kind: GatewayKind;
  isDevelopment: boolean;
  status: GatewayStatus;
  agentVersion: string | null;
  platform: string | null;
  capabilities: GatewayCapability[];
  keyFingerprint: string | null;
  lastSeenAt: string | null;
  lastTelemetryAt: string | null;
  createdAt: string;
  keyRotatedAt: string | null;
  bufferedReports: number | null;
  /** True when the server knows of a newer agent release than the one reported. */
  updateAvailable: boolean;
  revokedAt: string | null;
}

export interface EnrollmentDto {
  enrollmentCode: string;
  gatewayName: string;
  expiresAt: string;
}

export interface DeviceDto {
  id: string;
  gatewayId: string;
  displayName: string;
  label: string | null;
  hostname: string | null;
  /** Full MAC only for roles with devices.read_identifiers; otherwise masked. */
  mac: string;
  macMasked: boolean;
  ipv4: string | null;
  connection: 'wifi' | 'ethernet' | 'unknown';
  band: string | null;
  signalDbm: number | null;
  /** True only while `presence` is 'online'. */
  online: boolean;
  /** `unknown` when the gateway has not sent a device list recently. */
  presence: 'online' | 'offline' | 'unknown';
  category: DeviceCategory;
  categorySource: 'user' | 'unclassified';
  source: DataSource;
  /**
   * How this device's identity is known: `simulated` (development data),
   * `labelled` (a household member named it) or `discovered` (only what the
   * router reported). Home Link never infers who owns a device.
   */
  identity: 'simulated' | 'labelled' | 'discovered';
  group: string | null;
  ownerLabel: string | null;
  restricted: boolean;
  /** Locally administered MAC — usually a phone's private/randomised address. */
  randomizedMac: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface DeviceEventDto {
  type: 'discovered' | 'online' | 'offline';
  at: string;
}

export interface IncidentDto {
  id: string;
  gatewayId: string;
  kind: 'gateway_offline' | 'internet_outage' | 'dns_failure' | 'latency_degraded' | 'packet_loss';
  startedAt: string;
  endedAt: string | null;
  durationSec: number | null;
  peakValue: number | null;
}

export interface NetworkSummaryDto {
  windowHours: number;
  reports: number;
  reachableReports: number;
  /** Share of reports in the window where the internet was reachable; null without reports. */
  availabilityPct: number | null;
  medianLatencyMs: number | null;
  lastCheckAt: string | null;
  lastSuccessfulCheckAt: string | null;
  openIncidents: number;
  incidents: number;
}

export interface TelemetryPointDto {
  observedAt: string;
  receivedAt: string;
  gatewayId: string;
  internetReachable: boolean;
  medianLatencyMs: number | null;
  packetLossPct: number;
  dnsOk: boolean;
  dnsLatencyMs: number | null;
  deviceCount: number;
  onlineDeviceCount: number;
  /** False when the gateway could not read its device list; the counts are then meaningless. */
  devicesAvailable: boolean;
  devicesSource: DataSource;
}

export interface OverviewDto {
  household: HouseholdDto;
  generatedAt: string;
  gateways: GatewayDto[];
  latest: (TelemetryPointDto & { gatewayUptimeSec: number | null; isStale: boolean }) | null;
  /** `unknown`: devices whose gateway has not sent a device list recently. */
  devices: { total: number; online: number; unknown: number; source: DataSource | null };
  health: {
    score: number | null;
    status: 'healthy' | 'degraded' | 'down' | 'unknown';
    reasons: string[];
  };
  hasDevelopmentData: boolean;
}

export interface AuditEventDto {
  id: string;
  at: string;
  actorType: 'user' | 'gateway' | 'system';
  actorLabel: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  outcome: 'success' | 'denied' | 'failure';
  metadata: Record<string, unknown>;
}

/* ---------- Account ---------- */

export const updateProfileSchema = z.object({ displayName: z.string().trim().min(1).max(80) }).strict();

export const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema })
  .strict();

export const passwordResetRequestSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254) }).strict();

export const passwordResetConfirmSchema = z
  .object({ token: z.string().min(32).max(128), newPassword: passwordSchema })
  .strict();

export const verifyEmailSchema = z.object({ token: z.string().min(32).max(128) }).strict();

export const deleteAccountSchema = z
  .object({
    /** Local accounts must re-enter their password. */
    password: z.string().min(1).max(128).optional(),
    confirm: z.literal('DELETE'),
  })
  .strict();

export interface SessionDto {
  id: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  userAgent: string | null;
  current: boolean;
}

/* ---------- Household management ---------- */

/** True for IANA zone names the runtime knows, e.g. "Africa/Nairobi". */
export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$|^UTC$/.test(tz);
  } catch {
    return false;
  }
}

export const updateHouseholdSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine(isValidTimeZone, { message: 'Unknown time zone' })
      .optional(),
  })
  .strict()
  .refine((v) => v.name !== undefined || v.timezone !== undefined, { message: 'Nothing to update' });

/** Destructive household actions require typing the household name. */
export const deleteHouseholdSchema = z.object({ confirmName: z.string().min(1).max(80) }).strict();

export const transferOwnershipSchema = z
  .object({
    newOwnerUserId: z.string().regex(/^[a-f0-9]{24}$/),
    confirmName: z.string().min(1).max(80),
  })
  .strict();

const assignableRoles = HOUSEHOLD_ROLES.filter((r) => r !== 'owner') as [
  Exclude<HouseholdRole, 'owner'>,
  ...Exclude<HouseholdRole, 'owner'>[],
];

export const updateMemberSchema = z.object({ role: z.enum(assignableRoles) }).strict();

export const createInvitationSchema = z
  .object({
    role: z.enum(assignableRoles),
    /** Optional: when set, only an account with this verified email can accept. */
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    expiresInHours: z.number().int().min(1).max(7 * 24).default(72),
  })
  .strict();

export const invitationTokenSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{32,64}$/) }).strict();

export interface MemberDto {
  userId: string;
  displayName: string;
  /** Email is shown only to members who can manage the household. */
  email: string | null;
  role: HouseholdRole;
  joinedAt: string;
  isYou: boolean;
}

export interface InvitationDto {
  id: string;
  role: HouseholdRole;
  email: string | null;
  createdAt: string;
  expiresAt: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  createdBy: string;
  /** Only present in the create response; never retrievable again. */
  token?: string;
}

export interface InvitationPreviewDto {
  householdName: string;
  role: HouseholdRole;
  invitedBy: string;
  expiresAt: string;
  emailRestricted: boolean;
}

export const gatewayUpdateSchema = z.object({ name: z.string().trim().min(1).max(60) }).strict();

/* ---------- Commands ---------- */

export interface CommandDto {
  id: string;
  gatewayId: string;
  type: CommandType;
  label: string;
  params: Record<string, unknown>;
  status: CommandStatus;
  disruptive: boolean;
  requestedBy: string;
  createdAt: string;
  expiresAt: string;
  deliveredAt: string | null;
  completedAt: string | null;
  result: Record<string, unknown> | null;
  error: string | null;
}

export const commandListQuerySchema = z
  .object({
    gatewayId: z.string().regex(/^[a-f0-9]{24}$/).optional(),
    type: z.string().max(40).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    before: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

/* ---------- Devices ---------- */

export const deviceListQuerySchema = z
  .object({
    q: z.string().trim().max(80).optional(),
    online: z.enum(['true', 'false']).optional(),
    gatewayId: z.string().regex(/^[a-f0-9]{24}$/).optional(),
    category: z.enum(DEVICE_CATEGORIES).optional(),
    group: z.string().trim().max(40).optional(),
  })
  .strict();

/* ---------- Admin ---------- */

export const adminListQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    before: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const adminUserUpdateSchema = z
  .object({ status: z.enum(['active', 'disabled']), reason: z.string().trim().min(3).max(200) })
  .strict();

export interface AdminUserDto {
  id: string;
  email: string;
  displayName: string;
  status: 'active' | 'disabled';
  platformRole: 'none' | 'support' | 'admin';
  emailVerified: boolean;
  householdCount: number;
  createdAt: string;
  lastLoginAt: string | null;
  lockedUntil: string | null;
}

export interface AdminHouseholdDto {
  id: string;
  /** Household names are shown; household contents (devices, telemetry) are not. */
  name: string;
  status: 'active' | 'deleted';
  memberCount: number;
  gatewayCount: number;
  createdAt: string;
}

export interface AdminGatewayDto {
  id: string;
  householdId: string;
  kind: string;
  status: GatewayStatus;
  agentVersion: string | null;
  platform: string | null;
  lastSeenAt: string | null;
  bufferedReports: number | null;
  updateAvailable: boolean;
  createdAt: string;
}
