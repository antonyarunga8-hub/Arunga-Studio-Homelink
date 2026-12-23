import { z } from 'zod';
import type { HouseholdRole, Permission } from './rbac';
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
    timezone: z.string().trim().min(1).max(64).default('Africa/Nairobi'),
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
  })
  .strict()
  .refine((v) => v.label !== undefined || v.category !== undefined, {
    message: 'Provide label or category',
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
  online: boolean;
  category: DeviceCategory;
  categorySource: 'user' | 'unclassified';
  source: DataSource;
  firstSeenAt: string;
  lastSeenAt: string;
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
  devicesSource: DataSource;
}

export interface OverviewDto {
  household: HouseholdDto;
  generatedAt: string;
  gateways: GatewayDto[];
  latest: (TelemetryPointDto & { gatewayUptimeSec: number | null; isStale: boolean }) | null;
  devices: { total: number; online: number; source: DataSource | null };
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
