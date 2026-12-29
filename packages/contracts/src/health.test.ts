import { describe, expect, it } from 'vitest';
import { computeHealth } from './health';
import { roleHas } from './rbac';
import { canonicalSigningString, telemetrySchema } from './gateway';

const now = new Date('2026-12-23T08:00:00Z');
const fresh = new Date('2026-12-23T07:59:00Z');

describe('computeHealth', () => {
  it('is unknown without telemetry', () => {
    expect(computeHealth(null).status).toBe('unknown');
  });

  it('is unknown when telemetry is stale', () => {
    const r = computeHealth({
      observedAt: new Date('2026-12-23T07:00:00Z'),
      now,
      internetReachable: true,
      packetLossPct: 0,
      medianLatencyMs: 20,
      dnsOk: true,
    });
    expect(r.status).toBe('unknown');
    expect(r.score).toBeNull();
  });

  it('is down when internet is unreachable', () => {
    const r = computeHealth({ observedAt: fresh, now, internetReachable: false, packetLossPct: 100, medianLatencyMs: null, dnsOk: false });
    expect(r).toMatchObject({ score: 0, status: 'down' });
  });

  it('deducts and explains loss, latency and DNS', () => {
    const r = computeHealth({ observedAt: fresh, now, internetReachable: true, packetLossPct: 20, medianLatencyMs: 250, dnsOk: false });
    expect(r.score).toBe(100 - 30 - 15 - 25);
    expect(r.status).toBe('degraded');
    expect(r.reasons).toHaveLength(3);
  });

  it('is healthy on a clean network', () => {
    const r = computeHealth({ observedAt: fresh, now, internetReachable: true, packetLossPct: 0, medianLatencyMs: 30, dnsOk: true });
    expect(r).toMatchObject({ score: 100, status: 'healthy' });
  });
});

describe('rbac', () => {
  // Phase 2 matrix: owner/admin/network_manager pair gateways; only owner/admin remove them.
  it('restricts gateway pairing and removal to managing roles', () => {
    expect(roleHas('owner', 'gateways.enroll')).toBe(true);
    expect(roleHas('network_manager', 'gateways.enroll')).toBe(true);
    expect(roleHas('member', 'gateways.enroll')).toBe(false);
    expect(roleHas('network_manager', 'gateways.remove')).toBe(false);
    expect(roleHas('member', 'gateways.remove')).toBe(false);
    expect(roleHas('viewer', 'devices.update')).toBe(false);
  });
  it('viewers cannot see full device identifiers', () => {
    expect(roleHas('viewer', 'devices.read_identifiers')).toBe(false);
    expect(roleHas('member', 'devices.read_identifiers')).toBe(false);
  });
});

describe('gateway protocol', () => {
  it('builds the canonical signing string', () => {
    expect(
      canonicalSigningString({ method: 'post', path: '/gateway-api/v1/telemetry', timestamp: '1', nonce: 'n', bodySha256Hex: 'ab' }),
    ).toBe('HL1\nPOST\n/gateway-api/v1/telemetry\n1\nn\nab');
  });

  it('rejects unknown telemetry fields', () => {
    const r = telemetrySchema.safeParse({
      observedAt: '2026-12-23T08:00:00Z',
      gateway: { source: 'measured', shell: 'rm -rf /' },
      internet: { reachable: true, dns: { target: 'x', ok: true }, probes: [{ target: 'x', ok: true }], packetLossPct: 0, source: 'measured' },
      devices: { items: [], source: 'measured' },
    });
    expect(r.success).toBe(false);
  });
});

describe('agreement with alerts', () => {
  it('is not "healthy" while the reading raises a slow-connection alert', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const at = (medianLatencyMs: number) => computeHealth({ observedAt: now, now, internetReachable: true, packetLossPct: 0, medianLatencyMs, dnsOk: true }).status;
    expect(at(250)).toBe('healthy');
    expect(at(251)).toBe('degraded');
  });
});
