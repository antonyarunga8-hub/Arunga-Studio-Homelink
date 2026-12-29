import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Types } from 'mongoose';
import { Membership } from '../src/modules/households/household.models';
import { AuditEvent } from '../src/modules/audit/audit';
import { loadEnv } from '../src/config/env';
import {
  MockGateway,
  createHousehold,
  registerUser,
  resetDatabase,
  startTestApp,
  stopTestDatabase,
  telemetryPayload,
} from './helpers';

let app: Awaited<ReturnType<typeof startTestApp>>['app'];

beforeAll(async () => {
  ({ app } = await startTestApp());
}, 120_000);
beforeEach(resetDatabase);
afterAll(stopTestDatabase);

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function ownerWithGateway() {
  const owner = await registerUser(app, 'owner@example.test', 'Owner');
  const householdId = await createHousehold(app, owner.token);
  const enr = await request(app)
    .post(`/api/v1/home-link/households/${householdId}/gateways/enrollments`)
    .set(auth(owner.token))
    .send({ gatewayName: 'Dev gateway' });
  expect(enr.status).toBe(201);
  const gw = new MockGateway();
  const res = await gw.enroll(app, enr.body.enrollmentCode);
  expect(res.status).toBe(201);
  return { owner, householdId, gw, code: enr.body.enrollmentCode as string };
}

describe('authentication', () => {
  it('registers, logs in and returns the current user', async () => {
    await registerUser(app, 'a@example.test');
    const bad = await request(app).post('/api/v1/auth/login').set('X-HL-Client', 'native').send({ email: 'a@example.test', password: 'wrong-password!!' });
    expect(bad.status).toBe(401);
    const ok = await request(app).post('/api/v1/auth/login').set('X-HL-Client', 'native').send({ email: 'a@example.test', password: 'correct horse battery staple' });
    expect(ok.status).toBe(200);
    const me = await request(app).get('/api/v1/auth/me').set(auth(ok.body.accessToken));
    expect(me.body.user.email).toBe('a@example.test');
  });

  it('rejects weak passwords and duplicate accounts', async () => {
    const weak = await request(app).post('/api/v1/auth/register').set('X-HL-Client', 'native').send({ email: 'w@example.test', password: 'short', displayName: 'W' });
    expect(weak.status).toBe(400);
    await registerUser(app, 'dup@example.test');
    const dup = await request(app).post('/api/v1/auth/register').set('X-HL-Client', 'native').send({ email: 'dup@example.test', password: 'correct horse battery staple', displayName: 'D' });
    expect(dup.status).toBe(409);
  });

  it('rejects requests without a valid token', async () => {
    expect((await request(app).get('/api/v1/home-link/households')).status).toBe(401);
    expect((await request(app).get('/api/v1/home-link/households').set(auth('not.a.jwt'))).status).toBe(401);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const u = await registerUser(app, 'r@example.test');
    const first = await request(app).post('/api/v1/auth/refresh').set('X-HL-Client', 'native').send({ refreshToken: u.refreshToken });
    expect(first.status).toBe(200);
    expect(first.body.refreshToken).not.toBe(u.refreshToken);
    // Reusing the old token is treated as theft…
    const reuse = await request(app).post('/api/v1/auth/refresh').set('X-HL-Client', 'native').send({ refreshToken: u.refreshToken });
    expect(reuse.status).toBe(401);
    // …and also kills the newer token from the same family.
    const after = await request(app).post('/api/v1/auth/refresh').set('X-HL-Client', 'native').send({ refreshToken: first.body.refreshToken });
    expect(after.status).toBe(401);
  });

  it('sets an httpOnly refresh cookie for web clients', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('X-HL-Client', 'web')
      .send({ email: 'web@example.test', password: 'correct horse battery staple', displayName: 'Web' });
    expect(res.status).toBe(201);
    expect(res.body.refreshToken).toBeUndefined();
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/hl_refresh=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
  });

  it('revoke-all invalidates outstanding access tokens', async () => {
    const u = await registerUser(app, 'rv@example.test');
    expect((await request(app).post('/api/v1/auth/sessions/revoke-all').set(auth(u.token)).set('X-HL-Client', 'native')).status).toBe(204);
    expect((await request(app).get('/api/v1/auth/me').set(auth(u.token))).status).toBe(401);
  });
});

describe('household tenant isolation', () => {
  it('hides other households (404, not 403)', async () => {
    const a = await registerUser(app, 'a@example.test');
    const b = await registerUser(app, 'b@example.test');
    const hid = await createHousehold(app, a.token);
    const res = await request(app).get(`/api/v1/home-link/households/${hid}/overview`).set(auth(b.token));
    expect(res.status).toBe(404);
    const list = await request(app).get('/api/v1/home-link/households').set(auth(b.token));
    expect(list.body.items).toHaveLength(0);
    const malformed = await request(app).get(`/api/v1/home-link/households/not-an-id/overview`).set(auth(a.token));
    expect(malformed.status).toBe(404);
  });

  it('cannot reach another household’s device through its own household id', async () => {
    const { owner: _o, householdId, gw } = await ownerWithGateway();
    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload());
    const attacker = await registerUser(app, 'attacker@example.test');
    const attackerHousehold = await createHousehold(app, attacker.token, 'Attacker');
    const victimDevices = await request(app).get(`/api/v1/home-link/households/${householdId}/devices`).set(auth(_o.token));
    const deviceId = victimDevices.body.items[0].id;
    const res = await request(app)
      .patch(`/api/v1/home-link/households/${attackerHousehold}/devices/${deviceId}`)
      .set(auth(attacker.token))
      .send({ label: 'pwned' });
    expect(res.status).toBe(404);
  });
});

describe('gateway enrollment and signed telemetry (mock gateway)', () => {
  it('runs the full slice: enroll → telemetry → overview', async () => {
    const { owner, householdId, gw } = await ownerWithGateway();
    const ingest = await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload());
    expect(ingest.status).toBe(202);
    expect(ingest.body).toMatchObject({ accepted: true, devices: 2, discovered: 2 });

    const overview = await request(app).get(`/api/v1/home-link/households/${householdId}/overview`).set(auth(owner.token));
    expect(overview.status).toBe(200);
    expect(overview.body.gateways[0]).toMatchObject({ status: 'online', isDevelopment: true, kind: 'development' });
    expect(overview.body.devices).toMatchObject({ total: 2, online: 2, source: 'simulated' });
    expect(overview.body.health).toMatchObject({ status: 'healthy', score: 100 });
    expect(overview.body.hasDevelopmentData).toBe(true);
    expect(overview.body.latest.medianLatencyMs).toBe(22);

    const history = await request(app).get(`/api/v1/home-link/households/${householdId}/telemetry?hours=1`).set(auth(owner.token));
    expect(history.body.items).toHaveLength(1);
  });

  it('marks unreported devices offline on the next report', async () => {
    const { owner, householdId, gw } = await ownerWithGateway();
    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload());
    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload({ macs: ['02:00:00:00:00:01'] }));
    const res = await request(app).get(`/api/v1/home-link/households/${householdId}/devices`).set(auth(owner.token));
    expect(res.body.items.filter((d: { online: boolean }) => d.online)).toHaveLength(1);
    expect(res.body.items).toHaveLength(2);
  });

  it('enrollment codes are single-use', async () => {
    const { code } = await ownerWithGateway();
    const again = await new MockGateway().enroll(app, code);
    expect(again.status).toBe(401);
  });

  // Phase 2 matrix: owner, admin and network_manager may pair gateways; member and viewer may not.
  it('members and guests cannot create enrollment codes', async () => {
    const owner = await registerUser(app, 'o@example.test');
    const hid = await createHousehold(app, owner.token);
    const member = await registerUser(app, 'mem@example.test');
    await Membership.create({ householdId: new Types.ObjectId(hid), userId: new Types.ObjectId(member.userId), role: 'member' });
    const res = await request(app).post(`/api/v1/home-link/households/${hid}/gateways/enrollments`).set(auth(member.token)).send({ gatewayName: 'x' });
    expect(res.status).toBe(403);
    expect(await AuditEvent.countDocuments({ action: 'permission.denied' })).toBe(1);
    const manager = await registerUser(app, 'nm@example.test');
    await Membership.create({ householdId: new Types.ObjectId(hid), userId: new Types.ObjectId(manager.userId), role: 'network_manager' });
    const ok = await request(app).post(`/api/v1/home-link/households/${hid}/gateways/enrollments`).set(auth(manager.token)).send({ gatewayName: 'y' });
    expect(ok.status).toBe(201);
  });

  it('rejects replayed, tampered, skewed and unsigned requests', async () => {
    const { gw } = await ownerWithGateway();
    const path = '/gateway-api/v1/heartbeat';
    const body = JSON.stringify({ agentVersion: '0.1.0-test' });
    const headers = gw.signedHeaders('POST', path, body);

    expect((await request(app).post(path).set(headers).send(body)).status).toBe(200);
    const replay = await request(app).post(path).set(headers).send(body);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('replay');

    const tampered = await request(app).post(path).set(gw.signedHeaders('POST', path, body)).send(JSON.stringify({ agentVersion: '9.9.9' }));
    expect(tampered.status).toBe(401);

    const skewed = await gw.post(app, path, { agentVersion: '0.1.0' }, { timestamp: Date.now() - 10 * 60_000 });
    expect(skewed.body.error.code).toBe('clock_skew');

    const unsigned = await request(app).post(path).send(body);
    expect(unsigned.status).toBe(401);

    const otherKey = new MockGateway();
    otherKey.gatewayId = gw.gatewayId; // impersonation attempt with a different key
    expect((await otherKey.post(app, path, { agentVersion: 'x' })).status).toBe(401);
  });

  it('rejects malformed telemetry and mislabelled data', async () => {
    const { gw } = await ownerWithGateway();
    const extra = { ...telemetryPayload(), command: 'reboot' };
    expect((await gw.post(app, '/gateway-api/v1/telemetry', extra)).status).toBe(400);
    // Development gateways must label device data as simulated.
    expect((await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload({ devicesSource: 'measured' }))).status).toBe(400);
    const old = telemetryPayload({ observedAt: new Date(Date.now() - 48 * 3600_000).toISOString() });
    expect((await gw.post(app, '/gateway-api/v1/telemetry', old)).status).toBe(400);
  });

  it('real gateways cannot submit simulated data', async () => {
    const owner = await registerUser(app, 'o2@example.test');
    const hid = await createHousehold(app, owner.token);
    const enr = await request(app).post(`/api/v1/home-link/households/${hid}/gateways/enrollments`).set(auth(owner.token)).send({ gatewayName: 'Router' });
    const gw = new MockGateway();
    expect((await gw.enroll(app, enr.body.enrollmentCode, 'openwrt')).status).toBe(201);
    expect((await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload({ devicesSource: 'simulated' }))).status).toBe(400);
    expect((await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload({ devicesSource: 'reported_by_router' }))).status).toBe(202);
  });

  it('revoked gateways are locked out', async () => {
    const { owner, householdId, gw } = await ownerWithGateway();
    const del = await request(app).delete(`/api/v1/home-link/households/${householdId}/gateways/${gw.gatewayId}`).set(auth(owner.token));
    expect(del.body.status).toBe('revoked');
    const res = await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload());
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('gateway_revoked');
  });
});

describe('role-based device access', () => {
  it('masks MAC addresses and blocks edits for viewers', async () => {
    const { owner, householdId, gw } = await ownerWithGateway();
    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload());
    const viewer = await registerUser(app, 'viewer@example.test');
    await Membership.create({ householdId: new Types.ObjectId(householdId), userId: new Types.ObjectId(viewer.userId), role: 'viewer' });

    const asViewer = await request(app).get(`/api/v1/home-link/households/${householdId}/devices`).set(auth(viewer.token));
    expect(asViewer.body.items[0].macMasked).toBe(true);
    expect(asViewer.body.items[0].mac).toContain('••');

    const asOwner = await request(app).get(`/api/v1/home-link/households/${householdId}/devices`).set(auth(owner.token));
    expect(asOwner.body.items[0].macMasked).toBe(false);

    const id = asOwner.body.items[0].id;
    expect((await request(app).patch(`/api/v1/home-link/households/${householdId}/devices/${id}`).set(auth(viewer.token)).send({ label: 'x' })).status).toBe(403);
    expect((await request(app).get(`/api/v1/home-link/households/${householdId}/audit`).set(auth(viewer.token))).status).toBe(403);

    const renamed = await request(app)
      .patch(`/api/v1/home-link/households/${householdId}/devices/${id}`)
      .set(auth(owner.token))
      .send({ label: 'Living room TV', category: 'smart_tv' });
    expect(renamed.body).toMatchObject({ displayName: 'Living room TV', category: 'smart_tv', categorySource: 'user' });

    const auditLog = await request(app).get(`/api/v1/home-link/households/${householdId}/audit`).set(auth(owner.token));
    const actions = auditLog.body.items.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['household.create', 'gateway.enrollment.create', 'gateway.enroll', 'device.discovered', 'device.update']));
  });
});

describe('configuration guards', () => {
  const base = { NODE_ENV: 'test', MONGODB_URI: 'mongodb://x', JWT_ACCESS_SECRET: 'a'.repeat(40), DEVICE_ID_PEPPER: 'b'.repeat(20) };
  it('refuses development gateways in production', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', ALLOW_DEV_GATEWAYS: 'true' })).toThrow(/ALLOW_DEV_GATEWAYS/);
  });
  it('refuses to enable payments', () => {
    expect(() => loadEnv({ ...base, ENABLE_GENERAL_PAYMENTS: 'true' })).toThrow(/ENABLE_GENERAL_PAYMENTS/);
  });
  it('rejects development gateway enrollment when disabled', async () => {
    const { app: prodLike } = await startTestApp({ ALLOW_DEV_GATEWAYS: 'false' });
    const owner = await registerUser(prodLike, 'p@example.test');
    const hid = await createHousehold(prodLike, owner.token);
    const enr = await request(prodLike).post(`/api/v1/home-link/households/${hid}/gateways/enrollments`).set(auth(owner.token)).send({ gatewayName: 'x' });
    const res = await new MockGateway().enroll(prodLike, enr.body.enrollmentCode, 'development');
    expect(res.status).toBe(403);
  });
});
