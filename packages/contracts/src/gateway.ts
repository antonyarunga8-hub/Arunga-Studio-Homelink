import { z } from 'zod';

/**
 * Gateway ↔ cloud protocol (version HL1).
 *
 * Transport: HTTPS, always initiated outbound by the gateway. Every request
 * after enrollment is signed with the gateway's Ed25519 private key, which is
 * generated on the gateway and never leaves it.
 */
export const GATEWAY_PROTOCOL_VERSION = 'HL1';

export const GATEWAY_HEADERS = {
  gatewayId: 'x-hl-gateway-id',
  timestamp: 'x-hl-timestamp',
  nonce: 'x-hl-nonce',
  signature: 'x-hl-signature',
} as const;

/** Maximum allowed clock skew between gateway and server. */
export const SIGNATURE_MAX_SKEW_MS = 5 * 60 * 1000;

/**
 * Canonical string the gateway signs. `bodySha256Hex` is the lowercase hex
 * SHA-256 of the exact request body bytes (empty string body for GET).
 */
export function canonicalSigningString(input: {
  method: string;
  path: string;
  timestamp: string;
  nonce: string;
  bodySha256Hex: string;
}): string {
  return [
    GATEWAY_PROTOCOL_VERSION,
    input.method.toUpperCase(),
    input.path,
    input.timestamp,
    input.nonce,
    input.bodySha256Hex,
  ].join('\n');
}

/**
 * Where a gateway's data comes from.
 * - `openwrt`: an OpenWrt router read through ubus / system files.
 * - `linux`: a generic Linux host reading kernel network tables.
 * - `development`: a development agent that produces SIMULATED household
 *   devices. Never presented as a real router.
 */
export const GATEWAY_KINDS = ['openwrt', 'linux', 'development'] as const;
export type GatewayKind = (typeof GATEWAY_KINDS)[number];

export const GATEWAY_CAPABILITIES = [
  'network.read',
  'devices.read',
  'wifi.stations.read',
  'diagnostics.connectivity',
  'diagnostics.dns',
  'diagnostics.latency',
  'diagnostics.gateway',
  /** Agent polls for and executes allowlisted commands (see commands.ts). */
  'commands.v1',
  'agent.restart',
  'keys.rotate',
  /** Agent buffers reports on disk while offline and replays them later. */
  'telemetry.buffer',
] as const;
export type GatewayCapability = (typeof GATEWAY_CAPABILITIES)[number];

const base64Key = z
  .string()
  .regex(/^[A-Za-z0-9+/]{43}=$/, 'Ed25519 public key must be 32 bytes, base64 encoded');

export const enrollRequestSchema = z
  .object({
    enrollmentCode: z.string().regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/),
    publicKey: base64Key,
    kind: z.enum(GATEWAY_KINDS),
    agentVersion: z.string().min(1).max(32),
    platform: z.string().min(1).max(120),
    capabilities: z.array(z.enum(GATEWAY_CAPABILITIES)).max(GATEWAY_CAPABILITIES.length),
  })
  .strict();
export type EnrollRequest = z.infer<typeof enrollRequestSchema>;

export const enrollResponseSchema = z.object({
  gatewayId: z.string(),
  householdId: z.string(),
  heartbeatIntervalSec: z.number().int(),
  telemetryIntervalSec: z.number().int(),
});
export type EnrollResponse = z.infer<typeof enrollResponseSchema>;

const macAddress = z
  .string()
  .regex(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/, 'MAC address must be lowercase colon-separated');
const ipv4 = z.ipv4();
const isoDate = z.string().datetime({ offset: true });

export const DATA_SOURCES = ['measured', 'reported_by_router', 'simulated'] as const;
export type DataSource = (typeof DATA_SOURCES)[number];

export const observedDeviceSchema = z
  .object({
    mac: macAddress,
    ipv4: ipv4.optional(),
    hostname: z.string().max(253).optional(),
    connection: z.enum(['wifi', 'ethernet', 'unknown']),
    band: z.enum(['2.4GHz', '5GHz', '6GHz']).optional(),
    signalDbm: z.number().int().min(-120).max(0).optional(),
    online: z.boolean(),
  })
  .strict();
export type ObservedDevice = z.infer<typeof observedDeviceSchema>;

export const probeResultSchema = z
  .object({
    target: z.string().max(253),
    ok: z.boolean(),
    latencyMs: z.number().min(0).max(60_000).optional(),
    error: z.string().max(200).optional(),
  })
  .strict();

export const telemetrySchema = z
  .object({
    observedAt: isoDate,
    gateway: z
      .object({
        uptimeSec: z.number().int().min(0).optional(),
        load1: z.number().min(0).optional(),
        memoryUsedPct: z.number().min(0).max(100).optional(),
        source: z.enum(DATA_SOURCES),
      })
      .strict(),
    internet: z
      .object({
        reachable: z.boolean(),
        dns: probeResultSchema,
        probes: z.array(probeResultSchema).min(1).max(10),
        packetLossPct: z.number().min(0).max(100),
        medianLatencyMs: z.number().min(0).max(60_000).optional(),
        source: z.literal('measured'),
      })
      .strict(),
    devices: z
      .object({
        items: z.array(observedDeviceSchema).max(512),
        source: z.enum(DATA_SOURCES),
        /** False when the router's device list could not be read; `items` is then ignored. */
        available: z.boolean().optional(),
      })
      .strict(),
  })
  .strict();
export type Telemetry = z.infer<typeof telemetrySchema>;

export const heartbeatSchema = z
  .object({
    agentVersion: z.string().min(1).max(32),
    uptimeSec: z.number().int().min(0).optional(),
    /** Reports currently waiting in the agent's offline buffer. */
    bufferedReports: z.number().int().min(0).max(100_000).optional(),
    capabilities: z.array(z.enum(GATEWAY_CAPABILITIES)).max(GATEWAY_CAPABILITIES.length).optional(),
  })
  .strict();
export type Heartbeat = z.infer<typeof heartbeatSchema>;


export const heartbeatResponseSchema = z.object({
  ok: z.literal(true),
  serverTime: z.string(),
  /** Number of commands waiting for this gateway; the agent polls when > 0. */
  pendingCommands: z.number().int().min(0),
  latestAgentVersion: z.string().nullable(),
});
export type HeartbeatResponse = z.infer<typeof heartbeatResponseSchema>;

/**
 * Key rotation. Signed (as usual) with the CURRENT key; the body also carries
 * a proof signature made with the NEW key over
 * `HL1-ROTATE\n<gatewayId>\n<newPublicKey>\n<timestamp header>` so the server
 * knows the gateway holds the new private key.
 */
export const keyRotateSchema = z
  .object({
    newPublicKey: base64Key,
    proof: z.string().min(80).max(100),
  })
  .strict();
export type KeyRotateRequest = z.infer<typeof keyRotateSchema>;

export function keyRotationProofString(gatewayId: string, newPublicKey: string, timestamp: string): string {
  return ['HL1-ROTATE', gatewayId, newPublicKey, timestamp].join('\n');
}
