import {
  ROLE_PERMISSIONS,
  TELEMETRY_STALE_AFTER_MS,
  type DeviceDto,
  type GatewayCapability,
  type GatewayDto,
  type GatewayKind,
  type GatewayStatus,
  type HouseholdDto,
  type HouseholdRole,
  type TelemetryPointDto,
} from '@homelink/contracts';
import type { GatewayDoc } from './gateways/gateway.models';
import { isOlderVersion } from './gateways/versions';
import type { HouseholdDoc } from './households/household.models';
import type { NetworkDeviceDoc, TelemetrySnapshotDoc } from './telemetry/telemetry.models';

export const HEARTBEAT_INTERVAL_SEC = 60;
export const TELEMETRY_INTERVAL_SEC = 60;

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function householdDto(h: HouseholdDoc, role: HouseholdRole): HouseholdDto {
  return {
    id: String(h._id),
    name: h.name,
    timezone: h.timezone,
    role,
    permissions: [...ROLE_PERMISSIONS[role]],
    createdAt: h.createdAt.toISOString(),
  };
}

export function gatewayStatus(g: Pick<GatewayDoc, 'revokedAt' | 'lastSeenAt'>, now = new Date()): GatewayStatus {
  if (g.revokedAt) return 'revoked';
  if (!g.lastSeenAt) return 'pending';
  const age = (now.getTime() - g.lastSeenAt.getTime()) / 1000;
  if (age <= HEARTBEAT_INTERVAL_SEC * 3) return 'online';
  if (age <= HEARTBEAT_INTERVAL_SEC * 15) return 'stale';
  return 'offline';
}

export function gatewayDto(g: GatewayDoc, now = new Date()): GatewayDto {
  return {
    id: String(g._id),
    name: g.name,
    kind: g.kind as GatewayKind,
    isDevelopment: g.kind === 'development',
    status: gatewayStatus(g, now),
    agentVersion: g.agentVersion ?? null,
    platform: g.platform ?? null,
    capabilities: (g.capabilities ?? []) as GatewayCapability[],
    keyFingerprint: g.keyFingerprint ?? null,
    lastSeenAt: iso(g.lastSeenAt),
    lastTelemetryAt: iso(g.lastTelemetryAt),
    createdAt: g.createdAt.toISOString(),
    keyRotatedAt: iso(g.keyRotatedAt),
    bufferedReports: g.bufferedReports ?? null,
    updateAvailable: !!latestAgentVersion && !!g.agentVersion && isOlderVersion(g.agentVersion, latestAgentVersion),
    revokedAt: iso(g.revokedAt),
  };
}

let latestAgentVersion: string | undefined;
export function configureLatestAgentVersion(v: string | undefined) {
  latestAgentVersion = v;
}

/** Second-lowest bit of the first octet set = locally administered (often randomised). */
export function isLocallyAdministered(mac: string): boolean {
  const first = Number.parseInt(mac.slice(0, 2), 16);
  return Number.isFinite(first) && (first & 0x02) === 0x02;
}

export function maskMac(mac: string): string {
  const parts = mac.split(':');
  return `${parts.slice(0, 3).join(':')}:••:••:${parts[5] ?? '••'}`;
}

/** Whether this gateway's device list is recent enough to say who is online now. */
export function hasFreshInventory(g: Pick<GatewayDoc, 'revokedAt' | 'lastInventoryAt' | 'lastTelemetryAt'>, now = new Date()): boolean {
  const at = g.lastInventoryAt ?? g.lastTelemetryAt;
  return !g.revokedAt && !!at && now.getTime() - at.getTime() <= TELEMETRY_STALE_AFTER_MS;
}

/** @param fresh result of `hasFreshInventory` for the device's gateway. */
export function deviceDto(d: NetworkDeviceDoc, canSeeIdentifiers: boolean, fresh: boolean): DeviceDto {
  const mac = canSeeIdentifiers ? d.mac : maskMac(d.mac);
  return {
    id: String(d._id),
    gatewayId: String(d.gatewayId),
    displayName: d.label || d.hostname || `Unnamed device (${maskMac(d.mac)})`,
    label: d.label ?? null,
    hostname: d.hostname ?? null,
    mac,
    macMasked: !canSeeIdentifiers,
    ipv4: d.ipv4 ?? null,
    connection: d.connection as DeviceDto['connection'],
    band: d.band ?? null,
    signalDbm: d.signalDbm ?? null,
    online: fresh && !!d.online,
    presence: !fresh ? 'unknown' : d.online ? 'online' : 'offline',
    category: d.category as DeviceDto['category'],
    categorySource: d.categorySource as DeviceDto['categorySource'],
    source: d.source as DeviceDto['source'],
    identity: d.source === 'simulated' ? 'simulated' : d.label ? 'labelled' : 'discovered',
    group: d.group ?? null,
    ownerLabel: d.ownerLabel ?? null,
    restricted: !!d.restricted,
    randomizedMac: isLocallyAdministered(d.mac),
    firstSeenAt: d.firstSeenAt.toISOString(),
    lastSeenAt: d.lastSeenAt.toISOString(),
  };
}

export function telemetryPointDto(t: TelemetrySnapshotDoc): TelemetryPointDto {
  return {
    observedAt: t.observedAt.toISOString(),
    receivedAt: t.receivedAt.toISOString(),
    gatewayId: String(t.gatewayId),
    internetReachable: !!t.internet?.reachable,
    medianLatencyMs: t.internet?.medianLatencyMs ?? null,
    packetLossPct: t.internet?.packetLossPct ?? 0,
    dnsOk: !!t.internet?.dns?.ok,
    dnsLatencyMs: t.internet?.dns?.latencyMs ?? null,
    deviceCount: t.deviceCount ?? 0,
    onlineDeviceCount: t.onlineDeviceCount ?? 0,
    devicesAvailable: t.devicesAvailable !== false,
    devicesSource: (t.devicesSource ?? 'measured') as TelemetryPointDto['devicesSource'],
  };
}
