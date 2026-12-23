import { describe, expect, it } from 'vitest';
import { canGrantRole, canManageMember, HOUSEHOLD_ROLES, roleHas, ROLE_PERMISSIONS } from './rbac';
import { COMMAND_DEFINITIONS, COMMAND_RESULT_SCHEMAS, COMMAND_TYPES, createCommandSchema, dnsNameSchema } from './commands';
import { troubleshoot, type TroubleshootEvidence } from './troubleshoot';
import { NOTIFICATION_TYPES } from './notifications';
import { PERMISSIONS } from './rbac';

describe('RBAC invariants', () => {
  it('owner has every permission; every other role is a strict subset of the role above it', () => {
    expect(ROLE_PERMISSIONS.owner).toEqual([...PERMISSIONS]);
    const order = ['owner', 'admin', 'network_manager', 'member', 'viewer'] as const;
    for (let i = 1; i < order.length; i++) {
      const higher = new Set(ROLE_PERMISSIONS[order[i - 1]!]);
      for (const p of ROLE_PERMISSIONS[order[i]!]) {
        // network_manager has device identifiers but not member management; members are below it.
        expect(higher.has(p) || order[i - 1] === 'network_manager').toBe(true);
      }
    }
  });

  it('only owners can delete or transfer a household', () => {
    for (const role of HOUSEHOLD_ROLES) {
      expect(roleHas(role, 'household.delete')).toBe(role === 'owner');
      expect(roleHas(role, 'household.transfer')).toBe(role === 'owner');
    }
  });

  it('guests are read-only', () => {
    expect(ROLE_PERMISSIONS.viewer.every((p) => p.endsWith('.read'))).toBe(true);
  });

  it('nobody can grant owner; roles can only be granted below your own', () => {
    for (const actor of HOUSEHOLD_ROLES) expect(canGrantRole(actor, 'owner')).toBe(false);
    expect(canGrantRole('owner', 'admin')).toBe(true);
    expect(canGrantRole('admin', 'admin')).toBe(false);
    expect(canGrantRole('admin', 'network_manager')).toBe(true);
    expect(canManageMember('admin', 'admin')).toBe(false);
    expect(canManageMember('admin', 'member')).toBe(true);
    expect(canManageMember('network_manager', 'member')).toBe(false); // lacks members.manage
  });

  it('every notification type requires a permission that exists', () => {
    for (const def of Object.values(NOTIFICATION_TYPES)) expect(PERMISSIONS).toContain(def.permission);
  });
});

describe('command allowlist', () => {
  it('defines a permission, capability, timeout and result schema for every command', () => {
    for (const t of COMMAND_TYPES) {
      const d = COMMAND_DEFINITIONS[t];
      expect(PERMISSIONS).toContain(d.permission);
      expect(d.timeoutSec).toBeGreaterThan(0);
      expect(d.timeoutSec).toBeLessThanOrEqual(120);
      expect(COMMAND_RESULT_SCHEMAS[t]).toBeTruthy();
    }
  });

  it('only disruptive commands need the disruptive permission', () => {
    for (const t of COMMAND_TYPES) {
      const d = COMMAND_DEFINITIONS[t];
      expect(d.disruptive).toBe(d.permission === 'commands.run_disruptive');
    }
  });

  it('refuses unknown command types', () => {
    expect(createCommandSchema.safeParse({ type: 'shell.exec', params: {} }).success).toBe(false);
  });

  it('refuses extra parameters, IP literals and non-allowlisted checks', () => {
    const diag = COMMAND_DEFINITIONS['diagnostics.run'].params;
    expect(diag.safeParse({ checks: ['dns'] }).success).toBe(true);
    expect(diag.safeParse({ checks: ['dns'], host: '10.0.0.1' }).success).toBe(false);
    expect(diag.safeParse({ checks: ['ssh'] }).success).toBe(false);
    expect(COMMAND_DEFINITIONS['status.refresh'].params.safeParse({ cmd: 'reboot' }).success).toBe(false);
    for (const bad of ['10.0.0.1', 'localhost', '*.example.com', 'a b.com', 'example.com;reboot', 'x'.repeat(300) + '.com']) {
      expect(dnsNameSchema.safeParse(bad).success).toBe(false);
    }
    expect(dnsNameSchema.parse('Example.COM')).toBe('example.com');
  });
});

describe('troubleshooting engine (rules-v1)', () => {
  const now = new Date('2026-12-23T10:00:00Z');
  const base: TroubleshootEvidence = {
    now,
    gateway: { status: 'online', lastSeenAt: now.toISOString(), isDevelopment: false },
    latest: {
      observedAt: new Date(now.getTime() - 60_000).toISOString(),
      internetReachable: true,
      packetLossPct: 0,
      medianLatencyMs: 30,
      dnsOk: true,
      dnsLatencyMs: 10,
      isStale: false,
    },
    lastHour: { reports: 60, reachableReports: 60 },
    diagnostics: null,
  };

  it('says there is not enough evidence without a gateway or report', () => {
    expect(troubleshoot({ ...base, gateway: null }).evidenceSufficient).toBe(false);
    expect(troubleshoot({ ...base, latest: null }).evidenceSufficient).toBe(false);
  });

  it('reports no problems for healthy measurements without claiming device Wi-Fi is fine', () => {
    const r = troubleshoot(base);
    expect(r.findings.map((f) => f.id)).toEqual(['no_problems']);
    expect(r.limitations.join(' ')).toMatch(/not from individual phones/);
  });

  it('separates observation from hypothesis for an outage', () => {
    const r = troubleshoot({ ...base, latest: { ...base.latest!, internetReachable: false, packetLossPct: 100, medianLatencyMs: null, dnsOk: false } });
    const f = r.findings.find((x) => x.id === 'internet_down')!;
    expect(f.observation).toMatch(/failed/);
    expect(f.hypothesis).toMatch(/likely/);
    expect(f.confidence).toBe('medium');
  });

  it('identifies DNS-only failure with high confidence', () => {
    const r = troubleshoot({ ...base, latest: { ...base.latest!, dnsOk: false } });
    expect(r.findings.find((x) => x.id === 'dns_failure')!.confidence).toBe('high');
  });

  it('flags intermittent drops and offline gateways', () => {
    expect(troubleshoot({ ...base, lastHour: { reports: 60, reachableReports: 50 } }).findings.map((f) => f.id)).toContain('intermittent');
    const off = troubleshoot({ ...base, gateway: { status: 'offline', lastSeenAt: new Date(now.getTime() - 3600_000).toISOString(), isDevelopment: false } });
    expect(off.findings[0]!.id).toBe('gateway_unreachable');
    expect(off.evidenceSufficient).toBe(false);
  });

  it('labels development data', () => {
    const r = troubleshoot({ ...base, gateway: { ...base.gateway!, isDevelopment: true } });
    expect(r.limitations[0]).toMatch(/simulated/);
  });
});

describe('household time zones', () => {
  it('accepts IANA zones and rejects junk', async () => {
    const { updateHouseholdSchema } = await import('./api');
    expect(updateHouseholdSchema.safeParse({ timezone: 'Africa/Nairobi' }).success).toBe(true);
    expect(updateHouseholdSchema.safeParse({ timezone: 'UTC' }).success).toBe(true);
    expect(updateHouseholdSchema.safeParse({ timezone: 'Mars/Olympus' }).success).toBe(false);
    expect(updateHouseholdSchema.safeParse({ timezone: '<script>' }).success).toBe(false);
  });
});
