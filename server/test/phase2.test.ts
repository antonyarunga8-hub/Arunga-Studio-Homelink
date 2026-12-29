/**
 * Phase 2 integration tests: account security, households & members, RBAC
 * for every role, commands, notifications/incidents, key rotation, admin,
 * privacy. Real MongoDB (in-memory replica set) + MOCK gateway signer.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Types } from 'mongoose';
import { runJob, jobStatuses } from '../src/infrastructure/jobs';
import { registerBackgroundJobs } from '../src/jobs';
import { AuditEvent } from '../src/modules/audit/audit';
import { User } from '../src/modules/auth/auth.models';
import { GatewayCommand } from '../src/modules/commands/commands';
import { Gateway } from '../src/modules/gateways/gateway.models';
import { Invitation, Membership } from '../src/modules/households/household.models';
import { Incident } from '../src/modules/monitoring/incidents';
import { Notification } from '../src/modules/notifications/notifications';
import { NetworkDevice, TelemetrySnapshot } from '../src/modules/telemetry/telemetry.models';
import { redactForAi } from '../src/modules/ai/provider';
import {
  MockGateway,
  addMember,
  createHousehold,
  login,
  outbox,
  registerUser,
  resetDatabase,
  startTestApp,
  stopTestDatabase,
  telemetryPayload,
} from './helpers';

let app: Awaited<ReturnType<typeof startTestApp>>['app'];

beforeAll(async () => {
  ({ app } = await startTestApp({ LATEST_AGENT_VERSION: '0.3.0' }));
  registerBackgroundJobs();
}, 120_000);
beforeEach(async () => {
  await resetDatabase();
  outbox().length = 0;
});
afterAll(stopTestDatabase);

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const H = (hid: string) => `/api/v1/home-link/households/${hid}`;

async function householdWithGateway(capabilities = MockGateway.FULL_CAPABILITIES) {
  const owner = await registerUser(app, 'owner@example.test', 'Owner');
  const hid = await createHousehold(app, owner.token, 'Kilimani home');
  const enr = await request(app).post(`${H(hid)}/gateways/enrollments`).set(auth(owner.token)).send({ gatewayName: 'Home gateway' });
  const gw = new MockGateway();
  expect((await gw.enroll(app, enr.body.enrollmentCode, 'development', capabilities)).status).toBe(201);
  return { owner, hid, gw };
}

/* ------------------------------------------------------------------ */

describe('account security', () => {
  it('locks sign-in after repeated failures and audits the lockout', async () => {
    await registerUser(app, 'lock@example.test');
    for (let i = 0; i < 10; i++) expect((await login(app, 'lock@example.test', 'wrong password!!')).status).toBe(401);
    const locked = await login(app, 'lock@example.test');
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('too_many_attempts');
    expect(await AuditEvent.countDocuments({ action: 'auth.lockout' })).toBe(1);
    // Unknown accounts never lock (no enumeration via lock state beyond the documented threshold).
    expect((await login(app, 'nobody@example.test', 'whatever')).status).toBe(401);
  });

  it('changes password, keeps this session and signs out the others', async () => {
    const a = await registerUser(app, 'pw@example.test');
    const other = await login(app, 'pw@example.test');
    const res = await request(app)
      .post('/api/v1/auth/password/change')
      .set(auth(a.token))
      .send({ currentPassword: 'correct horse battery staple', newPassword: 'a brand new long password' });
    expect(res.status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set(auth(res.body.accessToken))).status).toBe(200);
    // Old access tokens (both sessions) are invalid; the other session's refresh token is revoked.
    expect((await request(app).get('/api/v1/auth/me').set(auth(a.token))).status).toBe(401);
    const refreshOther = await request(app).post('/api/v1/auth/refresh').set('X-HL-Client', 'native').send({ refreshToken: other.body.refreshToken });
    expect(refreshOther.status).toBe(401);
    const refreshThis = await request(app).post('/api/v1/auth/refresh').set('X-HL-Client', 'native').send({ refreshToken: a.refreshToken });
    expect(refreshThis.status).toBe(200);
    expect((await login(app, 'pw@example.test', 'a brand new long password')).status).toBe(200);
    const wrong = await request(app).post('/api/v1/auth/password/change').set(auth(res.body.accessToken)).send({ currentPassword: 'nope', newPassword: 'another long password' });
    expect(wrong.status).toBe(400);
  });

  it('resets a password with a single-use emailed token (development outbox)', async () => {
    await registerUser(app, 'reset@example.test');
    const unknown = await request(app).post('/api/v1/auth/password/reset/request').send({ email: 'ghost@example.test' });
    expect(unknown.status).toBe(202);
    const before = outbox().length;
    const req1 = await request(app).post('/api/v1/auth/password/reset/request').send({ email: 'reset@example.test' });
    expect(req1.status).toBe(202);
    expect(req1.body.emailDelivery).toBe('sent_if_account_exists');
    expect(outbox().length).toBe(before + 1);
    const token = outbox().at(-1)!.token;
    expect((await request(app).post('/api/v1/auth/password/reset/confirm').send({ token, newPassword: 'reset password value' })).status).toBe(204);
    expect((await request(app).post('/api/v1/auth/password/reset/confirm').send({ token, newPassword: 'reset password again' })).status).toBe(400);
    expect((await login(app, 'reset@example.test', 'reset password value')).status).toBe(200);
  });

  it('verifies email with a single-use token', async () => {
    const u = await registerUser(app, 'verify@example.test');
    const mail = outbox().find((m) => m.to === 'verify@example.test' && m.kind === 'email_verify')!;
    expect(mail).toBeTruthy();
    expect((await request(app).post('/api/v1/auth/email/verify/confirm').send({ token: mail.token })).status).toBe(204);
    const me = await request(app).get('/api/v1/auth/me').set(auth(u.token));
    expect(me.body.user.emailVerified).toBe(true);
    expect((await request(app).post('/api/v1/auth/email/verify/confirm').send({ token: mail.token })).status).toBe(400);
  });

  it('lists sessions and revokes one immediately', async () => {
    const a = await registerUser(app, 'sess@example.test');
    const b = await login(app, 'sess@example.test');
    const list = await request(app).get('/api/v1/auth/sessions').set(auth(a.token));
    expect(list.body.items).toHaveLength(2);
    expect(list.body.items.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    const otherId = list.body.items.find((s: { current: boolean }) => !s.current).id;
    expect((await request(app).delete(`/api/v1/auth/sessions/${otherId}`).set(auth(a.token))).status).toBe(204);
    // The revoked session's access token stops working before it expires.
    expect((await request(app).get('/api/v1/auth/me').set(auth(b.body.accessToken))).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set(auth(a.token))).status).toBe(200);
  });

  it('updates the profile name', async () => {
    const a = await registerUser(app, 'p@example.test');
    const res = await request(app).patch('/api/v1/auth/me').set(auth(a.token)).send({ displayName: 'New Name' });
    expect(res.body.user.displayName).toBe('New Name');
  });
});

/* ------------------------------------------------------------------ */

describe('RBAC matrix (every role, server-enforced)', () => {
  it('enforces the documented permissions for owner, admin, network manager, member, guest and outsiders', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload());
    const deviceId = String((await NetworkDevice.findOne({}).lean())!._id);
    const admin = await addMember(app, owner.token, hid, 'admin@example.test', 'admin');
    const nm = await addMember(app, owner.token, hid, 'nm@example.test', 'network_manager');
    const member = await addMember(app, owner.token, hid, 'member@example.test', 'member');
    const viewer = await addMember(app, owner.token, hid, 'viewer@example.test', 'viewer');
    const outsider = await registerUser(app, 'out@example.test');

    const tokens = { owner: owner.token, admin: admin.token, network_manager: nm.token, member: member.token, viewer: viewer.token, outsider: outsider.token };
    type Role = keyof typeof tokens;
    const cases: Array<{ name: string; call: (t: string) => request.Test; expect: Record<Role, number> }> = [
      { name: 'overview', call: (t) => request(app).get(`${H(hid)}/overview`).set(auth(t)), expect: { owner: 200, admin: 200, network_manager: 200, member: 200, viewer: 200, outsider: 404 } },
      { name: 'members list', call: (t) => request(app).get(`${H(hid)}/members`).set(auth(t)), expect: { owner: 200, admin: 200, network_manager: 200, member: 200, viewer: 403, outsider: 404 } },
      { name: 'invite member', call: (t) => request(app).post(`${H(hid)}/invitations`).set(auth(t)).send({ role: 'viewer' }), expect: { owner: 201, admin: 201, network_manager: 403, member: 403, viewer: 403, outsider: 404 } },
      { name: 'pair gateway', call: (t) => request(app).post(`${H(hid)}/gateways/enrollments`).set(auth(t)).send({ gatewayName: 'x' }), expect: { owner: 201, admin: 201, network_manager: 201, member: 403, viewer: 403, outsider: 404 } },
      { name: 'label device', call: (t) => request(app).patch(`${H(hid)}/devices/${deviceId}`).set(auth(t)).send({ label: 'TV' }), expect: { owner: 200, admin: 200, network_manager: 200, member: 403, viewer: 403, outsider: 404 } },
      { name: 'audit log', call: (t) => request(app).get(`${H(hid)}/audit`).set(auth(t)), expect: { owner: 200, admin: 200, network_manager: 200, member: 403, viewer: 403, outsider: 404 } },
      { name: 'rename household', call: (t) => request(app).patch(H(hid)).set(auth(t)).send({ name: 'Kilimani home' }), expect: { owner: 200, admin: 200, network_manager: 403, member: 403, viewer: 403, outsider: 404 } },
      { name: 'rename gateway', call: (t) => request(app).patch(`${H(hid)}/gateways/${gw.gatewayId}`).set(auth(t)).send({ name: 'Home gateway' }), expect: { owner: 200, admin: 200, network_manager: 200, member: 403, viewer: 403, outsider: 404 } },
      { name: 'run diagnostics', call: (t) => request(app).post(`${H(hid)}/gateways/${gw.gatewayId}/commands`).set(auth(t)).send({ type: 'diagnostics.run', params: { checks: ['dns'] } }), expect: { owner: 202, admin: 202, network_manager: 202, member: 202, viewer: 403, outsider: 404 } },
      { name: 'refresh inventory', call: (t) => request(app).post(`${H(hid)}/gateways/${gw.gatewayId}/commands`).set(auth(t)).send({ type: 'inventory.refresh' }), expect: { owner: 202, admin: 202, network_manager: 202, member: 403, viewer: 403, outsider: 404 } },
      { name: 'restart agent (confirmed)', call: (t) => request(app).post(`${H(hid)}/gateways/${gw.gatewayId}/commands`).set(auth(t)).send({ type: 'agent.restart', confirm: true }), expect: { owner: 202, admin: 202, network_manager: 403, member: 403, viewer: 403, outsider: 404 } },
      { name: 'delete household (wrong name)', call: (t) => request(app).delete(H(hid)).set(auth(t)).send({ confirmName: 'nope' }), expect: { owner: 400, admin: 403, network_manager: 403, member: 403, viewer: 403, outsider: 404 } },
    ];
    for (const c of cases) {
      for (const role of Object.keys(tokens) as Role[]) {
        await GatewayCommand.deleteMany({});
        const res = await c.call(tokens[role]);
        expect({ case: c.name, role, status: res.status }).toEqual({ case: c.name, role, status: c.expect[role] });
      }
    }
  }, 240_000);

  it('hides MAC addresses, member emails and restricted devices from lower roles', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload());
    const member = await addMember(app, owner.token, hid, 'm@example.test', 'member');
    const devices = await request(app).get(`${H(hid)}/devices`).set(auth(owner.token));
    const target = devices.body.items[0];
    expect(target.macMasked).toBe(false);
    await request(app).patch(`${H(hid)}/devices/${target.id}`).set(auth(owner.token)).send({ restricted: true });

    const asMember = await request(app).get(`${H(hid)}/devices`).set(auth(member.token));
    expect(asMember.body.items).toHaveLength(1);
    expect(asMember.body.items[0].macMasked).toBe(true);
    expect(asMember.body.items[0].mac).toContain('••');
    expect((await request(app).get(`${H(hid)}/devices/${target.id}`).set(auth(member.token))).status).toBe(404);
    // Members cannot search by MAC.
    const search = await request(app).get(`${H(hid)}/devices`).query({ q: '02:00:00:00:00:02' }).set(auth(member.token));
    expect(search.body.items).toHaveLength(0);
    const members = await request(app).get(`${H(hid)}/members`).set(auth(member.token));
    const ownerRow = members.body.items.find((m: { isYou: boolean; role: string }) => m.role === 'owner');
    expect(ownerRow.email).toBeNull();
  });
});

/* ------------------------------------------------------------------ */

describe('household membership lifecycle', () => {
  it('runs invitations end to end: preview, accept once, revoke, expiry and email restriction', async () => {
    const owner = await registerUser(app, 'own@example.test');
    const hid = await createHousehold(app, owner.token, 'Home');
    const guest = await registerUser(app, 'guest@example.test');
    const inv = await request(app).post(`${H(hid)}/invitations`).set(auth(owner.token)).send({ role: 'member' });
    expect(inv.status).toBe(201);
    const token = inv.body.invitation.token as string;
    expect((await Invitation.findOne({}).lean())!.tokenHash).not.toContain(token);

    const preview = await request(app).post('/api/v1/home-link/invitations/preview').set(auth(guest.token)).send({ token });
    expect(preview.body).toMatchObject({ householdName: 'Home', role: 'member' });
    expect((await request(app).post('/api/v1/home-link/invitations/accept').set(auth(guest.token)).send({ token })).status).toBe(200);
    const third = await registerUser(app, 'third@example.test');
    expect((await request(app).post('/api/v1/home-link/invitations/accept').set(auth(third.token)).send({ token })).status).toBe(404);

    const inv2 = await request(app).post(`${H(hid)}/invitations`).set(auth(owner.token)).send({ role: 'viewer' });
    expect((await request(app).delete(`${H(hid)}/invitations/${inv2.body.invitation.id}`).set(auth(owner.token))).status).toBe(204);
    expect((await request(app).post('/api/v1/home-link/invitations/accept').set(auth(third.token)).send({ token: inv2.body.invitation.token })).status).toBe(404);

    const inv3 = await request(app).post(`${H(hid)}/invitations`).set(auth(owner.token)).send({ role: 'viewer' });
    await Invitation.updateOne({ _id: inv3.body.invitation.id }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await request(app).post('/api/v1/home-link/invitations/accept').set(auth(third.token)).send({ token: inv3.body.invitation.token })).status).toBe(404);

    const inv4 = await request(app).post(`${H(hid)}/invitations`).set(auth(owner.token)).send({ role: 'viewer', email: 'someone@example.test' });
    expect((await request(app).post('/api/v1/home-link/invitations/accept').set(auth(third.token)).send({ token: inv4.body.invitation.token })).status).toBe(403);
  });

  it('applies rank rules to invitations and role changes', async () => {
    const owner = await registerUser(app, 'o2@example.test');
    const hid = await createHousehold(app, owner.token);
    const admin = await addMember(app, owner.token, hid, 'a2@example.test', 'admin');
    const admin2 = await addMember(app, owner.token, hid, 'a3@example.test', 'admin');
    const member = await addMember(app, owner.token, hid, 'm2@example.test', 'member');
    // Admins cannot create admins or manage other admins.
    expect((await request(app).post(`${H(hid)}/invitations`).set(auth(admin.token)).send({ role: 'admin' })).status).toBe(403);
    expect((await request(app).patch(`${H(hid)}/members/${admin2.userId}`).set(auth(admin.token)).send({ role: 'member' })).status).toBe(403);
    expect((await request(app).patch(`${H(hid)}/members/${member.userId}`).set(auth(admin.token)).send({ role: 'admin' })).status).toBe(403);
    expect((await request(app).patch(`${H(hid)}/members/${member.userId}`).set(auth(admin.token)).send({ role: 'network_manager' })).status).toBe(204);
    expect((await request(app).patch(`${H(hid)}/members/${member.userId}`).set(auth(owner.token)).send({ role: 'owner' })).status).toBe(400);
    expect(await AuditEvent.countDocuments({ action: 'member.role_change', outcome: 'denied' })).toBe(2);
  });

  it('removes members (who then lose access), lets members leave, and protects the owner', async () => {
    const owner = await registerUser(app, 'o3@example.test');
    const hid = await createHousehold(app, owner.token);
    const m1 = await addMember(app, owner.token, hid, 'r1@example.test', 'member');
    const m2 = await addMember(app, owner.token, hid, 'r2@example.test', 'viewer');
    expect((await request(app).delete(`${H(hid)}/members/${m1.userId}`).set(auth(owner.token))).status).toBe(204);
    expect((await request(app).get(`${H(hid)}/overview`).set(auth(m1.token))).status).toBe(404);
    expect((await request(app).delete(`${H(hid)}/members/${m2.userId}`).set(auth(m2.token))).status).toBe(204);
    expect((await request(app).delete(`${H(hid)}/members/${owner.userId}`).set(auth(owner.token))).status).toBe(409);
    expect((await request(app).delete(`${H(hid)}/members/${owner.userId}`).set(auth(m2.token))).status).toBe(404);
  });

  it('transfers ownership only with explicit confirmation', async () => {
    const owner = await registerUser(app, 'o4@example.test');
    const hid = await createHousehold(app, owner.token, 'Nyali flat');
    const admin = await addMember(app, owner.token, hid, 't@example.test', 'admin');
    const wrong = await request(app).post(`${H(hid)}/transfer-ownership`).set(auth(owner.token)).send({ newOwnerUserId: admin.userId, confirmName: 'nyali' });
    expect(wrong.status).toBe(400);
    const ok = await request(app).post(`${H(hid)}/transfer-ownership`).set(auth(owner.token)).send({ newOwnerUserId: admin.userId, confirmName: 'Nyali flat' });
    expect(ok.status).toBe(204);
    const roles = await Membership.find({ householdId: new Types.ObjectId(hid) }).lean();
    expect(roles.find((m) => String(m.userId) === admin.userId)!.role).toBe('owner');
    expect(roles.find((m) => String(m.userId) === owner.userId)!.role).toBe('admin');
    // The former owner can no longer transfer or delete.
    expect((await request(app).delete(H(hid)).set(auth(owner.token)).send({ confirmName: 'Nyali flat' })).status).toBe(403);
  });

  it('deletes a household after name confirmation, revoking its gateways and deleting network data', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload());
    expect((await request(app).delete(H(hid)).set(auth(owner.token)).send({ confirmName: 'Kilimani home' })).status).toBe(204);
    expect(await NetworkDevice.countDocuments({})).toBe(0);
    expect(await TelemetrySnapshot.countDocuments({})).toBe(0);
    expect((await gw.post(app, '/gateway-api/v1/heartbeat', { agentVersion: '0.2.0' })).body.error.code).toBe('gateway_revoked');
    expect((await request(app).get(`${H(hid)}/overview`).set(auth(owner.token))).status).toBe(404);
  });
});

/* ------------------------------------------------------------------ */

describe('gateway commands (allowlisted)', () => {
  it('queues, delivers once, records a validated result and notifies the requester', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    const q = await request(app)
      .post(`${H(hid)}/gateways/${gw.gatewayId}/commands`)
      .set(auth(owner.token))
      .send({ type: 'diagnostics.run', params: { checks: ['dns', 'internet'], dnsName: 'example.com' } });
    expect(q.status).toBe(202);
    expect(q.body.status).toBe('queued');

    const hb = await gw.post(app, '/gateway-api/v1/heartbeat', { agentVersion: '0.2.0' });
    expect(hb.body.pendingCommands).toBe(1);
    const poll = await gw.post(app, '/gateway-api/v1/commands/poll', {});
    expect(poll.body.items).toHaveLength(1);
    expect(poll.body.items[0]).toMatchObject({ type: 'diagnostics.run', params: { checks: ['dns', 'internet'], dnsName: 'example.com' } });
    expect((await gw.post(app, '/gateway-api/v1/commands/poll', {})).body.items).toHaveLength(0);

    const id = poll.body.items[0].id;
    const bad = await gw.post(app, `/gateway-api/v1/commands/${id}/result`, { status: 'succeeded', result: { checks: [{ check: 'dns', outcome: 'maybe' }] } });
    expect(bad.status).toBe(400);
    const measuredAt = new Date().toISOString();
    const good = await gw.post(app, `/gateway-api/v1/commands/${id}/result`, {
      status: 'succeeded',
      result: {
        checks: [
          { check: 'dns', outcome: 'pass', target: 'example.com', latencyMs: 14, detail: 'Resolved 2 addresses', measuredAt },
          { check: 'internet', outcome: 'pass', target: '1.1.1.1:443', latencyMs: 21, detail: '3 of 3 connections succeeded', measuredAt },
        ],
      },
    });
    expect(good.status).toBe(200);
    // A replayed/duplicate result is refused.
    expect((await gw.post(app, `/gateway-api/v1/commands/${id}/result`, { status: 'failed', error: 'x' })).status).toBe(409);

    const detail = await request(app).get(`${H(hid)}/commands/${id}`).set(auth(owner.token));
    expect(detail.body.status).toBe('succeeded');
    expect(detail.body.result.checks).toHaveLength(2);
    expect(await Notification.countDocuments({ type: 'command.completed' })).toBe(1);
    expect(await AuditEvent.countDocuments({ action: { $in: ['command.queue', 'command.delivered', 'command.result'] } })).toBe(3);
  });

  it('rejects unknown types, bad parameters, unsupported capabilities and unconfirmed disruptive commands', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    const post = (body: object) => request(app).post(`${H(hid)}/gateways/${gw.gatewayId}/commands`).set(auth(owner.token)).send(body);
    expect((await post({ type: 'shell.exec', params: { cmd: 'reboot' } })).status).toBe(400);
    expect((await post({ type: 'diagnostics.run', params: { checks: ['dns'], dnsName: '10.0.0.1' } })).status).toBe(400);
    expect((await post({ type: 'diagnostics.run', params: { checks: ['dns'], target: '10.0.0.1:22' } })).status).toBe(400);
    expect((await post({ type: 'diagnostics.run', params: { checks: ['portscan'] } })).status).toBe(400);
    expect((await post({ type: 'agent.restart' })).status).toBe(428);

    // A gateway whose agent does not declare commands.v1 cannot receive commands.
    const old = new MockGateway();
    const enr = await request(app).post(`${H(hid)}/gateways/enrollments`).set(auth(owner.token)).send({ gatewayName: 'Old agent' });
    await old.enroll(app, enr.body.enrollmentCode);
    const r = await request(app).post(`${H(hid)}/gateways/${old.gatewayId}/commands`).set(auth(owner.token)).send({ type: 'status.refresh' });
    expect(r.status).toBe(409);
  });

  it('is idempotent with Idempotency-Key and bounds the queue', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    const send = (key: string) =>
      request(app).post(`${H(hid)}/gateways/${gw.gatewayId}/commands`).set(auth(owner.token)).set('Idempotency-Key', key).send({ type: 'status.refresh' });
    const a = await send('key-aaaaaaaa');
    const b = await send('key-aaaaaaaa');
    expect(a.status).toBe(202);
    expect(b.status).toBe(200);
    expect(b.body.id).toBe(a.body.id);
    for (let i = 0; i < 4; i++) expect((await send(`key-${i}-bbbbbbbb`)).status).toBe(202);
    expect((await send('key-overflow')).status).toBe(429);
  });

  it('expires undelivered commands, times out unanswered ones and lets users cancel', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    const post = () => request(app).post(`${H(hid)}/gateways/${gw.gatewayId}/commands`).set(auth(owner.token)).send({ type: 'status.refresh' });
    const c1 = await post();
    await GatewayCommand.updateOne({ _id: c1.body.id }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await gw.post(app, '/gateway-api/v1/commands/poll', {})).body.items).toHaveLength(0);
    expect((await request(app).get(`${H(hid)}/commands/${c1.body.id}`).set(auth(owner.token))).body.status).toBe('expired');

    const c2 = await post();
    const polled = await gw.post(app, '/gateway-api/v1/commands/poll', {});
    expect(polled.body.items[0].id).toBe(c2.body.id);
    await GatewayCommand.updateOne({ _id: c2.body.id }, { deadlineAt: new Date(Date.now() - 1000) });
    expect((await gw.post(app, `/gateway-api/v1/commands/${c2.body.id}/result`, { status: 'succeeded', result: { message: 'ok' } })).status).toBe(409);
    expect((await GatewayCommand.findById(c2.body.id).lean())!.status).toBe('timed_out');

    const c3 = await post();
    expect((await request(app).post(`${H(hid)}/commands/${c3.body.id}/cancel`).set(auth(owner.token))).body.status).toBe('cancelled');
    expect((await gw.post(app, '/gateway-api/v1/commands/poll', {})).body.items).toHaveLength(0);
  });

  it('never lets one gateway read or answer another household’s commands', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    const other = await registerUser(app, 'other@example.test');
    const hid2 = await createHousehold(app, other.token);
    const enr = await request(app).post(`${H(hid2)}/gateways/enrollments`).set(auth(other.token)).send({ gatewayName: 'Other' });
    const gw2 = new MockGateway();
    await gw2.enroll(app, enr.body.enrollmentCode, 'development', MockGateway.FULL_CAPABILITIES);
    const c = await request(app).post(`${H(hid)}/gateways/${gw.gatewayId}/commands`).set(auth(owner.token)).send({ type: 'status.refresh' });
    expect((await gw2.post(app, '/gateway-api/v1/commands/poll', {})).body.items).toHaveLength(0);
    await gw.post(app, '/gateway-api/v1/commands/poll', {});
    expect((await gw2.post(app, `/gateway-api/v1/commands/${c.body.id}/result`, { status: 'succeeded', result: { message: 'x' } })).status).toBe(404);
    // A user of household 2 cannot queue commands for household 1's gateway through their own household id.
    expect((await request(app).post(`${H(hid2)}/gateways/${gw.gatewayId}/commands`).set(auth(other.token)).send({ type: 'status.refresh' })).status).toBe(404);
  });

  it('cancels open commands when a gateway is removed', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    const c = await request(app).post(`${H(hid)}/gateways/${gw.gatewayId}/commands`).set(auth(owner.token)).send({ type: 'status.refresh' });
    await request(app).delete(`${H(hid)}/gateways/${gw.gatewayId}`).set(auth(owner.token));
    expect((await GatewayCommand.findById(c.body.id).lean())!.status).toBe('cancelled');
  });
});

/* ------------------------------------------------------------------ */

describe('monitoring, incidents and notifications', () => {
  it('opens an outage incident once, notifies members, deduplicates and announces recovery', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    const viewer = await addMember(app, owner.token, hid, 'v@example.test', 'viewer');
    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload());
    const down = telemetryPayload({ reachable: false });
    down.internet.probes = down.internet.probes.map((p) => ({ ...p, ok: false, latencyMs: undefined as unknown as number }));
    down.internet.packetLossPct = 100;
    await gw.post(app, '/gateway-api/v1/telemetry', down);
    await gw.post(app, '/gateway-api/v1/telemetry', { ...down, observedAt: new Date().toISOString() });
    expect(await Incident.countDocuments({ kind: 'internet_outage', open: true })).toBe(1);
    expect(await Notification.countDocuments({ type: 'internet.outage' })).toBe(2); // owner + viewer, once each

    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload());
    expect(await Incident.countDocuments({ kind: 'internet_outage', open: true })).toBe(0);
    expect(await Notification.countDocuments({ type: 'internet.recovered' })).toBe(2);

    const list = await request(app).get('/api/v1/home-link/notifications').set(auth(viewer.token));
    expect(list.body.unread).toBeGreaterThanOrEqual(2);
    const first = list.body.items[0];
    expect((await request(app).post(`/api/v1/home-link/notifications/${first.id}/read`).set(auth(viewer.token))).body.readAt).not.toBeNull();
    // Other people's notifications cannot be marked read.
    expect((await request(app).post(`/api/v1/home-link/notifications/${first.id}/read`).set(auth(owner.token))).status).toBe(404);
    const incidents = await request(app).get(`${H(hid)}/incidents`).set(auth(viewer.token));
    expect(incidents.body.items[0]).toMatchObject({ kind: 'internet_outage' });
    expect(incidents.body.items[0].endedAt).not.toBeNull();
  });

  it('respects notification preferences', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    await request(app).put(`${H(hid)}/notification-preferences`).set(auth(owner.token)).send({ minSeverity: 'critical', mutedTypes: [] });
    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload());
    const slow = telemetryPayload();
    slow.internet.medianLatencyMs = 900;
    await gw.post(app, '/gateway-api/v1/telemetry', slow);
    expect(await Incident.countDocuments({ kind: 'latency_degraded' })).toBe(1);
    expect(await Notification.countDocuments({ type: 'latency.degraded' })).toBe(0);
  });

  it('detects offline gateways with the background sweep and announces recovery on contact', async () => {
    const { hid, gw, owner } = await householdWithGateway();
    await Gateway.updateOne({ _id: gw.gatewayId }, { lastSeenAt: new Date(Date.now() - 10 * 60_000) });
    await runJob('gateways.offline_sweep');
    expect(jobStatuses().find((j) => j.name === 'gateways.offline_sweep')!.lastResult).toBe(1);
    expect(await Notification.countDocuments({ type: 'gateway.offline' })).toBe(1);
    await runJob('gateways.offline_sweep');
    expect(await Notification.countDocuments({ type: 'gateway.offline' })).toBe(1);
    await gw.post(app, '/gateway-api/v1/heartbeat', { agentVersion: '0.2.0' });
    expect(await Notification.countDocuments({ type: 'gateway.recovered' })).toBe(1);
    const summary = await request(app).get(`${H(hid)}/network/summary`).set(auth(owner.token));
    expect(summary.status).toBe(200);
    expect(summary.body.openIncidents).toBe(0);
  });

  it('flags outdated agents and notifies only roles allowed to manage gateways', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    await addMember(app, owner.token, hid, 'mv@example.test', 'member');
    await gw.post(app, '/gateway-api/v1/heartbeat', { agentVersion: '0.2.0' });
    const g = await request(app).get(`${H(hid)}/gateways/${gw.gatewayId}`).set(auth(owner.token));
    expect(g.body.updateAvailable).toBe(true);
    expect(await Notification.countDocuments({ type: 'gateway.update_available' })).toBe(1); // owner only
  });

  it('records device history, notifies about new devices and keeps buffered reports from rewriting live state', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload({ macs: ['02:00:00:00:00:01'] }));
    expect(await Notification.countDocuments({ type: 'device.new' })).toBe(1); // first report summary
    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload({ macs: ['02:00:00:00:00:01', '02:00:00:00:00:09'] }));
    expect(await Notification.countDocuments({ type: 'device.new' })).toBe(2);

    // An older buffered report arrives late: stored for history, does not mark device 09 offline.
    const old = telemetryPayload({ macs: ['02:00:00:00:00:01'], observedAt: new Date(Date.now() - 30 * 60_000).toISOString() });
    const res = await gw.post(app, '/gateway-api/v1/telemetry', old);
    expect(res.body.applied).toBe(false);
    expect((await NetworkDevice.findOne({ mac: '02:00:00:00:00:09' }).lean())!.online).toBe(true);

    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload({ macs: ['02:00:00:00:00:01'] }));
    const d = await NetworkDevice.findOne({ mac: '02:00:00:00:00:09' }).lean();
    const detail = await request(app).get(`${H(hid)}/devices/${d!._id}`).set(auth(owner.token));
    expect(detail.body.events.map((e: { type: string }) => e.type)).toEqual(['offline', 'discovered']);
    expect(detail.body.device.identity).toBe('simulated');
    expect(detail.body.device.randomizedMac).toBe(true);
  });

  it('produces a rule-based troubleshooting report and labels AI as unavailable', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    const dnsDown = telemetryPayload();
    dnsDown.internet.dns = { target: 'example.com', ok: false, latencyMs: undefined as unknown as number };
    await gw.post(app, '/gateway-api/v1/telemetry', dnsDown);
    const res = await request(app).get(`${H(hid)}/troubleshoot`).set(auth(owner.token));
    expect(res.body.report.engine).toBe('rules-v1');
    expect(res.body.report.findings.map((f: { id: string }) => f.id)).toContain('dns_failure');
    expect(res.body.ai.available).toBe(false);
    const redacted = redactForAi({ ...res.body.report, summary: 'device 02:00:00:00:00:01 at 192.168.1.10 (a@b.co)' });
    expect(redacted.summary).toBe('device [mac] at [ip] ([email])');
  });
});

/* ------------------------------------------------------------------ */

describe('gateway key rotation', () => {
  it('rotates to a proven new key; the old key stops working', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    const oldKey = gw.privateKey;
    const before = (await Gateway.findById(gw.gatewayId).lean())!.keyFingerprint;
    const res = await gw.rotateKey(app);
    expect(res.status).toBe(200);
    expect(res.body.keyFingerprint).not.toBe(before);
    expect((await gw.post(app, '/gateway-api/v1/heartbeat', { agentVersion: '0.2.0' })).status).toBe(200);
    (gw as { privateKey: typeof oldKey }).privateKey = oldKey;
    expect((await gw.post(app, '/gateway-api/v1/heartbeat', { agentVersion: '0.2.0' })).status).toBe(401);
    const g = await request(app).get(`${H(hid)}/gateways/${gw.gatewayId}`).set(auth(owner.token));
    expect(g.body.keyRotatedAt).not.toBeNull();
    expect(await Notification.countDocuments({ type: 'security.gateway', title: 'Gateway key rotated' })).toBe(1);
  });

  it('refuses rotation without proof of the new key', async () => {
    const { gw } = await householdWithGateway();
    const other = new MockGateway();
    const res = await gw.post(app, '/gateway-api/v1/keys/rotate', { newPublicKey: other.publicKeyB64, proof: 'A'.repeat(88) });
    expect(res.status).toBe(400);
  });
});

/* ------------------------------------------------------------------ */

describe('platform administration', () => {
  it('is closed to ordinary users and household owners', async () => {
    const { owner } = await householdWithGateway();
    expect((await request(app).get('/api/v1/admin/overview').set(auth(owner.token))).status).toBe(403);
  });

  it('lets support read and admins act, logs admin actions and exposes no household network data', async () => {
    const { owner, gw } = await householdWithGateway();
    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload());
    const support = await registerUser(app, 'support@example.test');
    const admin = await registerUser(app, 'ops@example.test');
    await User.updateOne({ _id: support.userId }, { platformRole: 'support' });
    await User.updateOne({ _id: admin.userId }, { platformRole: 'admin' });

    const overview = await request(app).get('/api/v1/admin/overview').set(auth(support.token));
    expect(overview.status).toBe(200);
    expect(overview.body.counts.gateways).toBe(1);
    expect(overview.body.config.paymentsEnabled).toBe(false);
    const fleet = await request(app).get('/api/v1/admin/gateways').set(auth(support.token));
    expect(JSON.stringify(fleet.body)).not.toMatch(/02:00:00/);
    expect((await request(app).patch(`/api/v1/admin/users/${owner.userId}`).set(auth(support.token)).send({ status: 'disabled', reason: 'test' })).status).toBe(403);

    const dis = await request(app).patch(`/api/v1/admin/users/${owner.userId}`).set(auth(admin.token)).send({ status: 'disabled', reason: 'abuse report #1' });
    expect(dis.status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set(auth(owner.token))).status).toBe(401);
    expect((await login(app, 'owner@example.test')).status).toBe(401);
    expect(await AuditEvent.countDocuments({ action: 'admin.user.disable' })).toBe(1);
    const sec = await request(app).get('/api/v1/admin/audit').query({ category: 'admin' }).set(auth(admin.token));
    expect(sec.body.items[0].action).toBe('admin.user.disable');
  });
});

/* ------------------------------------------------------------------ */

describe('privacy: export and account deletion', () => {
  it('exports personal data', async () => {
    const { owner } = await householdWithGateway();
    const res = await request(app).get('/api/v1/home-link/account/export').set(auth(owner.token));
    expect(res.status).toBe(200);
    expect(res.body.account.email).toBe('owner@example.test');
    expect(res.body.memberships).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|tokenHash/);
  });

  it('blocks deletion while owning a shared household, then deletes everything once resolved', async () => {
    const { owner, hid, gw } = await householdWithGateway();
    await gw.post(app, '/gateway-api/v1/telemetry', telemetryPayload());
    const m = await addMember(app, owner.token, hid, 'stay@example.test', 'member');
    const blocked = await request(app).post('/api/v1/home-link/account/delete').set(auth(owner.token)).send({ password: 'correct horse battery staple', confirm: 'DELETE' });
    expect(blocked.status).toBe(409);
    await request(app).delete(`${H(hid)}/members/${m.userId}`).set(auth(owner.token));
    const wrongPw = await request(app).post('/api/v1/home-link/account/delete').set(auth(owner.token)).send({ password: 'nope', confirm: 'DELETE' });
    expect(wrongPw.status).toBe(400);
    const ok = await request(app).post('/api/v1/home-link/account/delete').set(auth(owner.token)).send({ password: 'correct horse battery staple', confirm: 'DELETE' });
    expect(ok.status).toBe(204);
    expect(await User.exists({ email: 'owner@example.test' })).toBeNull();
    // Earlier audit events no longer name the person.
    expect(await AuditEvent.countDocuments({ actorLabel: 'owner@example.test' })).toBe(0);
    expect(await NetworkDevice.countDocuments({})).toBe(0);
    expect((await Gateway.findById(gw.gatewayId).lean())!.revokedAt).toBeTruthy();
    expect((await login(app, 'owner@example.test')).status).toBe(401);
  });
});

describe('operations', () => {
  it('serves liveness and readiness', async () => {
    expect((await request(app).get('/health/live')).body.status).toBe('ok');
    const ready = await request(app).get('/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.database).toBe('up');
  });
});

describe('telemetry history downsampling', () => {
  it('covers the whole window and never hides an outage', async () => {
    const { downsample } = await import('../src/modules/households/household.routes');
    const start = Date.UTC(2026, 0, 1);
    const pts = Array.from({ length: 1440 }, (_, i) => ({
      observedAt: new Date(start + i * 60_000),
      internet: { reachable: i !== 700, medianLatencyMs: 20 + (i % 7) },
    }));
    const out = downsample(pts, 200);
    expect(out.length).toBeLessThanOrEqual(200);
    expect(out[0]!.observedAt.getTime()).toBeLessThan(start + 10 * 60_000);
    expect(out[out.length - 1]!.observedAt.getTime()).toBeGreaterThan(start + 1430 * 60_000);
    expect(out.some((p) => p.internet.reachable === false)).toBe(true);
    expect(downsample(pts.slice(0, 50), 200)).toHaveLength(50);
  });
});
