/**
 * Regression tests for defects found in the Phase 2 engineering review.
 * Each block names the behaviour that was wrong. See docs/ENGINEERING_REVIEW.md.
 */
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env';
import { AuditEvent } from '../src/modules/audit/audit';
import { RefreshToken, User } from '../src/modules/auth/auth.models';
import { rotateRefreshToken } from '../src/modules/auth/auth.service';
import { GatewayCommand } from '../src/modules/commands/commands';
import { Gateway } from '../src/modules/gateways/gateway.models';
import { Household, Membership } from '../src/modules/households/household.models';
import { Incident } from '../src/modules/monitoring/incidents';
import { Notification } from '../src/modules/notifications/notifications';
import { DeviceEvent, NetworkDevice, TelemetrySnapshot } from '../src/modules/telemetry/telemetry.models';
import {
  addMember,
  createHousehold,
  login,
  MockGateway,
  registerUser,
  resetDatabase,
  startTestApp,
  stopTestDatabase,
  telemetryPayload,
} from './helpers';

const started = await startTestApp();
const { app, env } = started;
const HL = '/api/v1/home-link';
const H = (id: string) => `${HL}/households/${id}`;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const PASSWORD = 'correct horse battery staple';

beforeAll(async () => void (await resetDatabase()));
beforeEach(async () => void (await resetDatabase()));
afterAll(async () => void (await stopTestDatabase()));

async function invite(token: string, hid: string, role: string) {
  const res = await request(app).post(`${H(hid)}/invitations`).set(auth(token)).send({ role });
  expect(res.status).toBe(201);
  return res.body.invitation.token as string;
}
const accept = (token: string, invitation: string) => request(app).post(`${HL}/invitations/accept`).set(auth(token)).send({ token: invitation });
const preview = (token: string, invitation: string) => request(app).post(`${HL}/invitations/preview`).set(auth(token)).send({ token: invitation });

async function pairingCode(token: string, hid: string, gatewayName = 'Home gateway') {
  const res = await request(app).post(`${H(hid)}/gateways/enrollments`).set(auth(token)).send({ gatewayName });
  expect(res.status).toBe(201);
  return res.body.enrollmentCode as string;
}

async function pairedHousehold() {
  const owner = await registerUser(app, 'owner@example.test', 'Olive Owner');
  const hid = await createHousehold(app, owner.token, 'Kilimani home');
  const gw = new MockGateway();
  expect((await gw.enroll(app, await pairingCode(owner.token, hid), 'development', MockGateway.FULL_CAPABILITIES)).status).toBe(201);
  return { owner, hid, gw };
}
const report = (gw: MockGateway, payload: object = telemetryPayload()) => gw.post(app, '/gateway-api/v1/telemetry', payload);
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

/* ------------------------------------------------------------------ */

describe('access ends when a member is removed or demoted', () => {
  it('a removed administrator cannot return with an invitation they created', async () => {
    const owner = await registerUser(app, 'owner@example.test');
    const hid = await createHousehold(app, owner.token);
    const admin = await addMember(app, owner.token, hid, 'admin@example.test', 'admin');
    const backdoor = await invite(admin.token, hid, 'network_manager');
    expect((await request(app).delete(`${H(hid)}/members/${admin.userId}`).set(auth(owner.token))).status).toBe(204);

    expect((await preview(admin.token, backdoor)).status).toBe(404);
    expect((await accept(admin.token, backdoor)).status).toBe(404);
    expect((await request(app).get(`${H(hid)}/overview`).set(auth(admin.token))).status).toBe(404);
  });

  it('a demoted administrator’s invitations stop working, the owner’s keep working', async () => {
    const owner = await registerUser(app, 'owner@example.test');
    const hid = await createHousehold(app, owner.token);
    const admin = await addMember(app, owner.token, hid, 'admin@example.test', 'admin');
    const byAdmin = await invite(admin.token, hid, 'member');
    const byOwner = await invite(owner.token, hid, 'member');
    expect((await request(app).patch(`${H(hid)}/members/${admin.userId}`).set(auth(owner.token)).send({ role: 'viewer' })).status).toBe(204);
    const guest = await registerUser(app, 'guest@example.test');
    expect((await accept(guest.token, byAdmin)).status).toBe(404);
    expect((await accept(guest.token, byOwner)).status).toBe(200);
  });

  it('a former owner’s invitations are re-checked against their new role', async () => {
    const owner = await registerUser(app, 'owner@example.test');
    const hid = await createHousehold(app, owner.token, 'Flat');
    const next = await addMember(app, owner.token, hid, 'next@example.test', 'member');
    const adminInvite = await invite(owner.token, hid, 'admin');
    const memberInvite = await invite(owner.token, hid, 'member');
    expect((await request(app).post(`${H(hid)}/transfer-ownership`).set(auth(owner.token)).send({ newOwnerUserId: next.userId, confirmName: 'Flat' })).status).toBe(204);
    const guest = await registerUser(app, 'guest@example.test');
    // Administrators cannot create administrators, so this one is void…
    expect((await accept(guest.token, adminInvite)).status).toBe(404);
    // …but they may still invite members.
    expect((await accept(guest.token, memberInvite)).status).toBe(200);
  });

  it('pairing codes and waiting commands of a removed member are withdrawn', async () => {
    const { owner, hid, gw } = await pairedHousehold();
    const nm = await addMember(app, owner.token, hid, 'nm@example.test', 'network_manager');
    const code = await pairingCode(nm.token, hid, 'Rogue');
    const cmd = await request(app).post(`${H(hid)}/gateways/${gw.gatewayId}/commands`).set(auth(nm.token)).send({ type: 'status.refresh' });
    expect(cmd.status).toBe(202);
    expect((await request(app).delete(`${H(hid)}/members/${nm.userId}`).set(auth(owner.token))).status).toBe(204);

    expect((await new MockGateway().enroll(app, code)).status).toBe(401);
    expect(await Gateway.countDocuments({})).toBe(1);
    expect((await GatewayCommand.findById(cmd.body.id).lean())!.status).toBe('cancelled');
    expect((await gw.post(app, '/gateway-api/v1/commands/poll', {})).body.items).toHaveLength(0);
  });

  it('enforces the 50-member limit when accepting, not only when inviting', async () => {
    const owner = await registerUser(app, 'owner@example.test');
    const hid = await createHousehold(app, owner.token);
    const token = await invite(owner.token, hid, 'member');
    await Membership.insertMany(Array.from({ length: 49 }, () => ({ householdId: new Types.ObjectId(hid), userId: new Types.ObjectId(), role: 'viewer' })));
    const guest = await registerUser(app, 'guest@example.test');
    expect((await accept(guest.token, token)).status).toBe(409);
  });
});

describe('ownership invariants', () => {
  it('concurrent transfers leave exactly one owner', async () => {
    const owner = await registerUser(app, 'owner@example.test');
    const hid = await createHousehold(app, owner.token, 'Flat');
    const a = await addMember(app, owner.token, hid, 'a@example.test', 'admin');
    const b = await addMember(app, owner.token, hid, 'b@example.test', 'admin');
    const transfer = (to: string) => request(app).post(`${H(hid)}/transfer-ownership`).set(auth(owner.token)).send({ newOwnerUserId: to, confirmName: 'Flat' });
    const results = await Promise.all([transfer(a.userId), transfer(b.userId), transfer(a.userId), transfer(b.userId)]);
    expect(results.filter((r) => r.status === 204)).toHaveLength(1);
    const owners = await Membership.find({ householdId: new Types.ObjectId(hid), role: 'owner', status: 'active' }).lean();
    expect(owners).toHaveLength(1);
    expect(String((await Household.findById(hid).lean())!.ownerId)).toBe(String(owners[0]!.userId));
  });

  it('a transfer racing a removal never leaves the household without an active owner', async () => {
    const owner = await registerUser(app, 'owner@example.test');
    for (let i = 0; i < 5; i++) {
      const hid = await createHousehold(app, owner.token, 'Flat');
      const m = await addMember(app, owner.token, hid, `m${i}@example.test`, 'member');
      await Promise.all([
        request(app).post(`${H(hid)}/transfer-ownership`).set(auth(owner.token)).send({ newOwnerUserId: m.userId, confirmName: 'Flat' }),
        request(app).delete(`${H(hid)}/members/${m.userId}`).set(auth(m.token)),
      ]);
      const owners = await Membership.find({ householdId: new Types.ObjectId(hid), role: 'owner', status: 'active' }).lean();
      expect(owners).toHaveLength(1);
      expect(String((await Household.findById(hid).lean())!.ownerId)).toBe(String(owners[0]!.userId));
    }
  });
});

describe('sessions and passwords', () => {
  it('audits refresh-token reuse', async () => {
    const u = await registerUser(app, 'r@example.test');
    const refresh = () => request(app).post('/api/v1/auth/refresh').set('X-HL-Client', 'native').send({ refreshToken: u.refreshToken });
    expect((await refresh()).status).toBe(200);
    expect((await refresh()).status).toBe(401);
    expect(await AuditEvent.countDocuments({ action: 'auth.refresh_reuse', outcome: 'denied' })).toBe(1);
  });

  it('a refresh racing "sign out everywhere" cannot leave a live session', async () => {
    const u = await registerUser(app, 'race@example.test');
    // Deterministic interleaving: every session is revoked after the refresh
    // claimed its token but before the replacement token is stored.
    const original = RefreshToken.create.bind(RefreshToken);
    (RefreshToken as { create: unknown }).create = async (...args: unknown[]) => {
      await RefreshToken.updateMany({ userId: new Types.ObjectId(u.userId), revokedAt: null }, { revokedAt: new Date() });
      return (original as (...a: unknown[]) => unknown)(...args);
    };
    try {
      await expect(rotateRefreshToken(env, u.refreshToken)).rejects.toMatchObject({ status: 401 });
    } finally {
      (RefreshToken as { create: unknown }).create = original;
    }
    expect(await RefreshToken.countDocuments({ userId: new Types.ObjectId(u.userId), revokedAt: null })).toBe(0);
  });

  it('parallel wrong passwords all count towards the lockout', async () => {
    await registerUser(app, 'lock@example.test');
    await Promise.all(Array.from({ length: 10 }, () => login(app, 'lock@example.test', 'wrong password!!')));
    expect((await login(app, 'lock@example.test')).status).toBe(429);
    expect(await AuditEvent.countDocuments({ action: 'auth.lockout' })).toBe(1);
  });

  it('upgrades older password hashes at sign-in', async () => {
    await registerUser(app, 'old@example.test');
    const { scryptSync } = await import('node:crypto');
    const salt = Buffer.alloc(16, 7);
    const old = ['scrypt', 32768, 8, 1, salt.toString('base64'), scryptSync(PASSWORD, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('base64')].join('$');
    await User.updateOne({ email: 'old@example.test' }, { passwordHash: old });
    expect((await login(app, 'old@example.test')).status).toBe(200);
    const after = await User.findOne({ email: 'old@example.test' }).select('+passwordHash').lean();
    expect(after!.passwordHash).toMatch(/^scrypt\$32768\$8\$3\$/);
    expect((await login(app, 'old@example.test')).status).toBe(200);
  });

  it('limits and audits password guesses on account deletion', async () => {
    const { app: limited } = await startTestApp({ RATE_LIMIT_DISABLED: 'false' });
    const u = await registerUser(limited, 'del@example.test');
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      statuses.push((await request(limited).post(`${HL}/account/delete`).set(auth(u.token)).send({ password: `guess ${i}`, confirm: 'DELETE' })).status);
    }
    expect(statuses.filter((s) => s === 400)).toHaveLength(10);
    expect(statuses.slice(10)).toEqual([429, 429]);
    expect(await AuditEvent.countDocuments({ action: 'account.delete', outcome: 'failure' })).toBe(10);
  });

  it('removes the person’s name from command history on account deletion', async () => {
    const { owner, hid, gw } = await pairedHousehold();
    const m = await addMember(app, owner.token, hid, 'leaver@example.test', 'member');
    await request(app).post(`${H(hid)}/gateways/${gw.gatewayId}/commands`).set(auth(m.token)).send({ type: 'diagnostics.run', params: { checks: ['dns'] } });
    expect((await request(app).post(`${HL}/account/delete`).set(auth(m.token)).send({ password: PASSWORD, confirm: 'DELETE' })).status).toBe(204);
    const c = (await GatewayCommand.findOne({}).lean())!;
    expect(c.requestedByLabel).toBe('Deleted account');
    expect(c.status).toBe('cancelled');
  });
});

describe('privacy between household roles', () => {
  it('does not reveal groups of private devices to members', async () => {
    const { owner, hid, gw } = await pairedHousehold();
    await report(gw);
    const member = await addMember(app, owner.token, hid, 'm@example.test', 'member');
    const id = (await request(app).get(`${H(hid)}/devices`).set(auth(owner.token))).body.items[0].id;
    await request(app).patch(`${H(hid)}/devices/${id}`).set(auth(owner.token)).send({ restricted: true, group: 'Secret study' });
    expect((await request(app).get(`${H(hid)}/devices`).set(auth(owner.token))).body.groups).toEqual(['Secret study']);
    expect((await request(app).get(`${H(hid)}/devices`).set(auth(member.token))).body.groups).toEqual([]);
  });

  it('shows names, not email addresses, in the activity log to network managers', async () => {
    const { owner, hid } = await pairedHousehold();
    const nm = await addMember(app, owner.token, hid, 'nm@example.test', 'network_manager');
    const asManager = await request(app).get(`${H(hid)}/audit`).set(auth(nm.token));
    expect(asManager.status).toBe(200);
    expect(JSON.stringify(asManager.body)).not.toContain('owner@example.test');
    expect(asManager.body.items.map((e: { actorLabel: string }) => e.actorLabel)).toContain('Olive Owner');
    expect(JSON.stringify((await request(app).get(`${H(hid)}/audit`).set(auth(owner.token))).body)).toContain('owner@example.test');
  });

  it('tells the household when a gateway is paired', async () => {
    const { hid } = await pairedHousehold();
    const n = await Notification.find({ householdId: new Types.ObjectId(hid), type: 'security.gateway' }).lean();
    expect(n).toHaveLength(1);
    expect(n[0]!.title).toBe('Gateway paired');
  });
});

describe('configuration and transport', () => {
  const prod = {
    NODE_ENV: 'production',
    MONGODB_URI: 'mongodb://x',
    JWT_ACCESS_SECRET: 'a'.repeat(40),
    DEVICE_ID_PEPPER: 'b'.repeat(20),
    CORS_ORIGINS: 'https://home.example.test',
    APP_BASE_URL: 'https://home.example.test',
  };
  it('requires https web origins in production', () => {
    expect(() => loadEnv(prod)).not.toThrow();
    expect(() => loadEnv({ ...prod, CORS_ORIGINS: 'http://localhost:5173' })).toThrow(/CORS_ORIGINS/);
    expect(() => loadEnv({ ...prod, APP_BASE_URL: 'http://localhost:5173' })).toThrow(/APP_BASE_URL/);
  });

  it('allows PUT cross-origin (notification preferences)', async () => {
    const res = await request(app)
      .options(`${H('0'.repeat(24))}/notification-preferences`)
      .set({ Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'PUT' });
    expect(res.headers['access-control-allow-methods']).toContain('PUT');
  });

  it('answers conflicts and malformed paths with 4xx, not 500', async () => {
    const register = () => request(app).post('/api/v1/auth/register').set('X-HL-Client', 'native').send({ email: 'same@example.test', password: PASSWORD, displayName: 'S' });
    const statuses = (await Promise.all([register(), register(), register()])).map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409]);
    const u = await registerUser(app, 'uri@example.test');
    expect((await request(app).get(`${HL}/households/%E0%A4%A`).set(auth(u.token))).status).toBe(400);
  });

  it('keeps the pairing code usable when the device key is already registered', async () => {
    const { owner, hid, gw } = await pairedHousehold();
    const code = await pairingCode(owner.token, hid, 'Second');
    expect((await gw.enroll(app, code)).status).toBe(409);
    expect((await new MockGateway().enroll(app, code)).status).toBe(201);
  });
});

describe('honest device and network state', () => {
  it('stops calling devices online once their gateway has gone quiet', async () => {
    const { owner, hid, gw } = await pairedHousehold();
    await report(gw);
    const list = () => request(app).get(`${H(hid)}/devices`).set(auth(owner.token));
    expect((await list()).body.items[0]).toMatchObject({ online: true, presence: 'online' });

    const old = new Date(Date.now() - 20 * 60_000);
    await Gateway.updateOne({ _id: gw.gatewayId }, { lastSeenAt: old, lastTelemetryAt: old, lastInventoryAt: old });
    expect((await list()).body.items[0]).toMatchObject({ online: false, presence: 'unknown' });
    expect((await request(app).get(`${H(hid)}/devices?online=true`).set(auth(owner.token))).body.items).toHaveLength(0);
    const o = await request(app).get(`${H(hid)}/overview`).set(auth(owner.token));
    expect(o.body.devices).toMatchObject({ total: 2, online: 0, unknown: 2 });
  });

  it('does not let a removed gateway hide the active gateway’s data', async () => {
    const { owner, hid, gw } = await pairedHousehold();
    const second = new MockGateway();
    await second.enroll(app, await pairingCode(owner.token, hid, 'Second'), 'development', MockGateway.FULL_CAPABILITIES);
    await report(gw, telemetryPayload({ observedAt: minutesAgo(1) }));
    await report(second);
    await request(app).delete(`${H(hid)}/gateways/${second.gatewayId}`).set(auth(owner.token));
    const o = await request(app).get(`${H(hid)}/overview`).set(auth(owner.token));
    expect(o.body.latest?.gatewayId).toBe(gw.gatewayId);
  });

  it('stores a retried report once', async () => {
    const { gw } = await pairedHousehold();
    const p = telemetryPayload();
    expect((await report(gw, p)).status).toBe(202);
    expect((await report(gw, p)).status).toBe(202);
    expect(await TelemetrySnapshot.countDocuments({})).toBe(1);
  });

  it('an older buffered report never replaces newer live state, even if recent', async () => {
    const { gw } = await pairedHousehold();
    await report(gw, telemetryPayload({ macs: ['02:00:00:00:00:01', '02:00:00:00:00:02'] }));
    const late = await report(gw, telemetryPayload({ macs: ['02:00:00:00:00:01'], observedAt: minutesAgo(1) }));
    expect(late.body.applied).toBe(false);
    expect((await NetworkDevice.findOne({ mac: '02:00:00:00:00:02' }).lean())!.online).toBe(true);
  });

  it('keeps the last known inventory when the router could not be read', async () => {
    const { owner, hid, gw } = await pairedHousehold();
    await report(gw);
    const p = telemetryPayload({ macs: [] });
    const res = await report(gw, { ...p, devices: { ...p.devices, available: false } });
    expect(res.status).toBe(202);
    expect(await NetworkDevice.countDocuments({ online: true })).toBe(2);
    expect(await DeviceEvent.countDocuments({ type: 'offline' })).toBe(0);
    const history = await request(app).get(`${H(hid)}/telemetry?hours=1`).set(auth(owner.token));
    expect(history.body.items.at(-1)).toMatchObject({ devicesAvailable: false });
  });

  it('gives the agent the server time with its commands', async () => {
    const { gw } = await pairedHousehold();
    const poll = await gw.post(app, '/gateway-api/v1/commands/poll', {});
    expect(Math.abs(Date.parse(poll.body.serverTime) - Date.now())).toBeLessThan(5_000);
  });
});

describe('outages recorded while the gateway could not reach Home Link', () => {
  const down = (m: number) => {
    const p = telemetryPayload({ reachable: false, observedAt: minutesAgo(m) });
    return { ...p, internet: { ...p.internet, packetLossPct: 100, medianLatencyMs: undefined } };
  };
  const up = (m: number) => telemetryPayload({ observedAt: minutesAgo(m) });

  it.each([
    ['oldest first', (a: object[]) => a],
    ['newest first', (a: object[]) => [...a].reverse()],
  ])('rebuilds the outage from replayed reports (%s)', async (_name, order) => {
    const { hid, gw } = await pairedHousehold();
    await report(gw, up(60));
    await report(gw, up(0)); // the live report arrives before the buffer is replayed
    const replay = [down(50), down(45), down(40), up(35), up(30), down(20), up(15)];
    for (const p of order(replay)) expect((await report(gw, p)).body.applied).toBe(false);

    const incidents = await Incident.find({ householdId: new Types.ObjectId(hid), kind: 'internet_outage' }).sort({ startedAt: 1 }).lean();
    expect(incidents.map((i) => [i.open ?? false, Math.round((Date.now() - +i.startedAt) / 60_000), Math.round((Date.now() - +i.endedAt!) / 60_000)])).toEqual([
      [false, 50, 35],
      [false, 20, 15],
    ]);
    // One honest, past-tense notice inside the cooldown; never a "down now" alert.
    expect(await Notification.countDocuments({ type: 'internet.outage' })).toBe(0);
    expect(await Notification.countDocuments({ type: 'internet.recovered' })).toBe(1);
  });
});

describe('device removal', () => {
  it('lets managers remove a device with its history, and nobody else', async () => {
    const { owner, hid, gw } = await pairedHousehold();
    await report(gw);
    const member = await addMember(app, owner.token, hid, 'm@example.test', 'member');
    const outsider = await registerUser(app, 'x@example.test');
    const theirs = await createHousehold(app, outsider.token);
    const id = (await request(app).get(`${H(hid)}/devices`).set(auth(owner.token))).body.items[0].id;
    const del = (h: string, token: string) => request(app).delete(`${H(h)}/devices/${id}`).set(auth(token));
    expect((await del(hid, member.token)).status).toBe(403);
    expect((await del(hid, outsider.token)).status).toBe(404);
    expect((await del(theirs, outsider.token)).status).toBe(404);
    expect((await del(hid, owner.token)).status).toBe(204);
    expect((await del(hid, owner.token)).status).toBe(404);
    expect(await NetworkDevice.countDocuments({})).toBe(1);
    expect(await DeviceEvent.countDocuments({ deviceId: new Types.ObjectId(id) })).toBe(0);
    expect(await AuditEvent.countDocuments({ action: 'device.remove', targetId: id })).toBe(1);
  });
});
