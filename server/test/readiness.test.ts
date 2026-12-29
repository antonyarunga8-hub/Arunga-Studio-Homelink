/**
 * Regression tests for defects found in the pull request 1 readiness audit.
 * See docs/PR1_READINESS_AUDIT.md.
 */
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env';
import { ensureRetentionIndexes } from '../src/infrastructure/database';
import { clientKey } from '../src/infrastructure/client-key';
import { AuditEvent } from '../src/modules/audit/audit';
import { RefreshToken, User } from '../src/modules/auth/auth.models';
import { rotateRefreshToken } from '../src/modules/auth/auth.service';
import { GatewayCommand } from '../src/modules/commands/commands';
import { Gateway, GatewayEnrollment } from '../src/modules/gateways/gateway.models';
import { Incident, sweepOfflineGateways } from '../src/modules/monitoring/incidents';
import { Notification } from '../src/modules/notifications/notifications';
import { MAX_DEVICE_EVENTS_PER_DAY, MAX_SNAPSHOTS_PER_WINDOW } from '../src/modules/telemetry/ingest';
import { DeviceEvent, NetworkDevice, TelemetrySnapshot } from '../src/modules/telemetry/telemetry.models';
import { addMember, createHousehold, MockGateway, registerUser, resetDatabase, startTestApp, stopTestDatabase, telemetryPayload } from './helpers';

const { app, env } = await startTestApp();
const HL = '/api/v1/home-link';
const H = (id: string) => `${HL}/households/${id}`;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const ago = (ms: number) => new Date(Date.now() - ms);
const DAY = 86400_000;

beforeEach(async () => void (await resetDatabase()));
afterAll(async () => void (await stopTestDatabase()));

async function pairingCode(token: string, hid: string) {
  const res = await request(app).post(`${H(hid)}/gateways/enrollments`).set(auth(token)).send({ gatewayName: 'Home gateway' });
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
const report = async (gw: MockGateway, payload: object) => expect((await gw.post(app, '/gateway-api/v1/telemetry', payload)).status).toBe(202);

describe('private devices', () => {
  it('tells only roles that may see a private device that it went offline', async () => {
    const { owner, hid, gw } = await pairedHousehold();
    const member = await addMember(app, owner.token, hid, 'member@example.test', 'member');
    await report(gw, telemetryPayload({ macs: ['aa:bb:cc:00:00:01', 'aa:bb:cc:00:00:02'], observedAt: ago(60_000).toISOString() }));
    const [hidden, shared] = await NetworkDevice.find().sort({ mac: 1 });
    const label = (id: unknown, body: object) => request(app).patch(`${H(hid)}/devices/${id}`).set(auth(owner.token)).send(body);
    expect((await label(hidden!._id, { label: 'Night monitor', restricted: true })).status).toBe(200);
    expect((await label(shared!._id, { label: 'Family TV' })).status).toBe(200);
    await report(gw, telemetryPayload({ macs: [] }));

    const titles = async (userId: string) => (await Notification.find({ userId, type: 'device.offline' }).lean()).map((n) => n.title).sort();
    expect(await titles(owner.userId)).toEqual(['Family TV went offline', 'Night monitor went offline']);
    expect(await titles(member.userId)).toEqual(['Family TV went offline']);
  });
});

describe('long outages', () => {
  it('never expires an incident that is still open', async () => {
    await Incident.init();
    await ensureRetentionIndexes(30);
    const ttl = (await Incident.collection.indexes()).filter((i) => i.expireAfterSeconds !== undefined);
    expect(ttl.map((i) => i.key)).toEqual([{ endedAt: 1 }]);
  });

  it('finds newly offline gateways behind a crowd of long-offline ones', async () => {
    const householdId = new Types.ObjectId();
    const base = { householdId, kind: 'linux' as const, platform: 'linux/amd64', agentVersion: '0.3.0', keyFingerprint: 'x', enrolledBy: new Types.ObjectId() };
    const old = Array.from({ length: 1000 }, (_, i) => ({ ...base, _id: new Types.ObjectId(), name: `old ${i}`, publicKey: `old-${i}`, lastSeenAt: ago(10 * DAY) }));
    await Gateway.insertMany(old);
    await Incident.insertMany(old.map((g) => ({ householdId, gatewayId: g._id, kind: 'gateway_offline', startedAt: g.lastSeenAt, open: true })));
    const fresh = await Gateway.create({ ...base, name: 'fresh', publicKey: 'fresh', lastSeenAt: ago(10 * 60_000) });
    expect(await sweepOfflineGateways()).toBe(1);
    expect(await Incident.exists({ gatewayId: fresh._id, open: true })).toBeTruthy();
  });
});

describe('disabling an account', () => {
  it('ends the invitations, pairing codes and commands that person created', async () => {
    const { owner, hid, gw } = await pairedHousehold();
    const operator = await registerUser(app, 'operator@example.test');
    await User.updateOne({ _id: operator.userId }, { platformRole: 'admin' });
    const accomplice = await registerUser(app, 'second@example.test');
    const inv = await request(app).post(`${H(hid)}/invitations`).set(auth(owner.token)).send({ role: 'admin' });
    const code = await pairingCode(owner.token, hid);
    const gateway = await Gateway.findOne({ householdId: hid });
    expect((await request(app).post(`${H(hid)}/gateways/${gateway!._id}/commands`).set(auth(owner.token)).send({ type: 'inventory.refresh', params: {} })).status).toBe(202);

    const res = await request(app).patch(`/api/v1/admin/users/${owner.userId}`).set(auth(operator.token)).send({ status: 'disabled', reason: 'account taken over' });
    expect(res.status).toBe(200);

    expect((await request(app).post(`${HL}/invitations/accept`).set(auth(accomplice.token)).send({ token: inv.body.invitation.token })).status).toBe(404);
    expect((await new MockGateway().enroll(app, code, 'development', [])).status).toBe(401);
    expect(await GatewayEnrollment.countDocuments({ usedAt: null, expiresAt: { $gt: new Date() } })).toBe(0);
    expect((await GatewayCommand.findOne({ householdId: hid }))!.status).toBe('cancelled');
    expect(gw).toBeDefined();
  });

  it('does not honour a disabled person’s invitation even if withdrawing it failed', async () => {
    const { owner, hid } = await pairedHousehold();
    const guest = await registerUser(app, 'guest@example.test');
    const inv = await request(app).post(`${H(hid)}/invitations`).set(auth(owner.token)).send({ role: 'member' });
    await User.updateOne({ _id: owner.userId }, { status: 'disabled' });
    expect((await request(app).post(`${HL}/invitations/accept`).set(auth(guest.token)).send({ token: inv.body.invitation.token })).status).toBe(404);
  });
});

describe('storage limits', () => {
  it('stops storing a flood of reports, but still applies them', async () => {
    const { gw } = await pairedHousehold();
    const t0 = Date.now() - 60_000;
    const at = (s: number, macs: string[]) => telemetryPayload({ macs, observedAt: new Date(t0 + s * 1000).toISOString() });
    for (let s = 0; s < MAX_SNAPSHOTS_PER_WINDOW + 2; s++) await report(gw, at(s, ['aa:bb:cc:00:00:01']));
    await report(gw, at(20, ['aa:bb:cc:00:00:01', 'aa:bb:cc:00:00:02']));
    expect(await TelemetrySnapshot.countDocuments()).toBe(MAX_SNAPSHOTS_PER_WINDOW);
    expect(await NetworkDevice.countDocuments()).toBe(2);
  });

  it('stops recording device history past the daily limit, keeping live state right', async () => {
    const { hid, gw } = await pairedHousehold();
    const gateway = (await Gateway.findOne({ householdId: hid }))!;
    await DeviceEvent.collection.insertMany(
      Array.from({ length: MAX_DEVICE_EVENTS_PER_DAY }, () => ({ householdId: gateway.householdId, gatewayId: gateway._id, deviceId: new Types.ObjectId(), type: 'online', at: new Date() })),
    );
    await report(gw, telemetryPayload({ macs: ['aa:bb:cc:00:00:01'] }));
    expect(await DeviceEvent.countDocuments()).toBe(MAX_DEVICE_EVENTS_PER_DAY);
    expect(await NetworkDevice.countDocuments({ online: true })).toBe(1);
  });

  it('limits gateways per household without spending the pairing code', async () => {
    const { owner, hid } = await pairedHousehold();
    const code = await pairingCode(owner.token, hid);
    await Gateway.insertMany(
      Array.from({ length: 9 }, (_, i) => ({ householdId: hid, name: `g${i}`, kind: 'linux' as const, platform: 'x', agentVersion: '0.3.0', keyFingerprint: 'x', publicKey: `k${i}`, enrolledBy: owner.userId })),
    );
    const res = await new MockGateway().enroll(app, code, 'development', []);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('limit_reached');
    expect(await GatewayEnrollment.countDocuments({ usedAt: null })).toBe(1);
    const more = await request(app).post(`${H(hid)}/gateways/enrollments`).set(auth(owner.token)).send({ gatewayName: 'Eleventh' });
    expect(more.status).toBe(409);
  });
});

describe('sessions and configuration', () => {
  it('two simultaneous uses of one refresh token end the session and are audited', async () => {
    const reg = await request(app).post('/api/v1/auth/register').set('X-HL-Client', 'native').send({ email: 'race@example.test', password: 'correct horse battery staple', displayName: 'Race' });
    const results = await Promise.allSettled([1, 2].map(() => rotateRefreshToken(env, reg.body.refreshToken)));
    expect(results.some((r) => r.status === 'rejected')).toBe(true);
    expect(await RefreshToken.countDocuments({ userId: reg.body.user.id, revokedAt: null })).toBe(0);
    expect(await AuditEvent.countDocuments({ action: 'auth.refresh_reuse' })).toBeGreaterThan(0);
  });

  it('does not start without an explicit environment', () => {
    const base = { MONGODB_URI: 'mongodb://x', JWT_ACCESS_SECRET: 'x'.repeat(40), DEVICE_ID_PEPPER: 'y'.repeat(40) };
    expect(() => loadEnv(base)).toThrow(/NODE_ENV/);
    expect(() => loadEnv({ ...base, NODE_ENV: 'development' })).not.toThrow();
  });

  it('counts an IPv6 network as one client', () => {
    expect(clientKey('2001:db8:1:2:aaaa::1')).toBe(clientKey('2001:db8:1:2:bbbb:cccc:0:9'));
    expect(clientKey('2001:db8:1:2::1')).not.toBe(clientKey('2001:db8:1:3::1'));
    expect(clientKey('2001:db8::1')).toBe(clientKey('2001:db8:0:0:5::'));
    expect(clientKey('::ffff:192.0.2.7')).toBe('192.0.2.7');
    expect(clientKey('192.0.2.7')).toBe('192.0.2.7');
  });
});

describe('diagnostics in the troubleshooting report', () => {
  it('ignores a run from days ago', async () => {
    const { owner, hid, gw } = await pairedHousehold();
    await report(gw, telemetryPayload());
    const gateway = (await Gateway.findOne({ householdId: hid }))!;
    const run = (completedAt: Date) =>
      GatewayCommand.create({
        householdId: hid, gatewayId: gateway._id, type: 'diagnostics.run', status: 'succeeded', disruptive: false, requestedBy: owner.userId, requestedByLabel: 'O',
        expiresAt: completedAt, timeoutSec: 60, completedAt, result: { checks: [{ check: 'gateway', outcome: 'fail', detail: 'no route' }] },
      });
    const ids = async () => (await request(app).get(`${H(hid)}/troubleshoot`).set(auth(owner.token))).body.report.findings.map((f: { id: string }) => f.id);
    await run(ago(3 * DAY));
    expect(await ids()).not.toContain('local_gateway');
    await run(ago(60_000));
    expect(await ids()).toContain('local_gateway');
  });
});
