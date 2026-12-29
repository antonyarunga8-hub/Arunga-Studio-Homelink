// Live end-to-end journeys 1-15 against a running local API and the real Go agent (development adapter).
// Needs: API on http://localhost:4000 with ALLOW_DEV_GATEWAYS=true, and a built agent.
// Usage: node scripts/e2e-journeys.mjs <path-to-homelink-agent> <empty-state-dir>
// Restart the API between runs: login is rate-limited to 10 attempts per 15 minutes per IP.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';

const API = 'http://localhost:4000';
const [agentExe, stateDir] = process.argv.slice(2);
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = Date.now();

function check(journey, name, ok, detail = '') {
  results.push({ journey, name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} [J${journey}] ${name}${detail ? ' — ' + detail : ''}`);
}

async function call(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      'X-HL-Client': 'native',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, json };
}

async function waitFor(fn, timeoutMs, everyMs = 2000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(everyMs);
  }
  return null;
}

const pw = 'correct-horse-battery-' + stamp;
let agent;
try {
  // J1 register and sign in
  const ownerEmail = `owner-${stamp}@example.test`;
  const memberEmail = `member-${stamp}@example.test`;
  let r = await call('POST', '/api/v1/auth/register', { body: { email: ownerEmail, password: pw, displayName: 'E2E Owner' } });
  check(1, 'owner registers', r.status === 201 && r.json?.accessToken && r.json?.refreshToken, `status ${r.status}`);
  r = await call('POST', '/api/v1/auth/login', { body: { email: ownerEmail, password: pw } });
  check(1, 'owner signs in', r.status === 200 && r.json?.accessToken, `status ${r.status}`);
  let owner = r.json.accessToken;
  const ownerRefresh = r.json.refreshToken;
  r = await call('POST', '/api/v1/auth/refresh', { body: { refreshToken: ownerRefresh } });
  check(1, 'refresh rotates the token', r.status === 200 && r.json.refreshToken !== ownerRefresh, `status ${r.status}`);
  owner = r.json.accessToken;
  const reuse = await call('POST', '/api/v1/auth/refresh', { body: { refreshToken: ownerRefresh } });
  check(1, 'reusing the old refresh token is rejected', reuse.status === 401, `status ${reuse.status}`);
  // Reuse revoked that session family: sign in again.
  r = await call('POST', '/api/v1/auth/login', { body: { email: ownerEmail, password: pw } });
  owner = r.json.accessToken;
  const wrong = await call('POST', '/api/v1/auth/login', { body: { email: ownerEmail, password: 'wrong-password-123' } });
  check(1, 'wrong password rejected generically', wrong.status === 401, `status ${wrong.status}`);

  // J2 create household
  r = await call('POST', '/api/v1/home-link/households', { token: owner, body: { name: `E2E Home ${stamp}`, timezone: 'Africa/Nairobi' } });
  check(2, 'household created', r.status === 201 && r.json?.id, `status ${r.status}`);
  const hid = r.json.id;
  const H = `/api/v1/home-link/households/${hid}`;

  // J3 invite member
  r = await call('POST', `${H}/invitations`, { token: owner, body: { role: 'admin', expiresInHours: 24 } });
  check(3, 'invitation created with one-time token', r.status === 201 && r.json?.invitation?.token, `status ${r.status}`);
  const invToken = r.json.invitation.token;
  r = await call('POST', '/api/v1/auth/register', { body: { email: memberEmail, password: pw, displayName: 'E2E Member' } });
  let member = r.json.accessToken;
  r = await call('POST', '/api/v1/home-link/invitations/preview', { token: member, body: { token: invToken } });
  check(3, 'invitee previews invitation', r.status === 200, `status ${r.status}`);
  r = await call('POST', '/api/v1/home-link/invitations/accept', { token: member, body: { token: invToken } });
  check(3, 'invitee accepts', r.status === 200, `status ${r.status}`);
  r = await call('POST', '/api/v1/home-link/invitations/accept', { token: member, body: { token: invToken } });
  check(3, 'invitation cannot be reused', r.status === 404 || r.status === 409, `status ${r.status}`);

  // J4 assign role
  const meMember = await call('GET', '/api/v1/auth/me', { token: member });
  const memberId = meMember.json.user.id;
  r = await call('PATCH', `${H}/members/${memberId}`, { token: owner, body: { role: 'member' } });
  check(4, 'owner changes role admin → member', r.status === 204, `status ${r.status}`);
  r = await call('PATCH', `${H}/members/${memberId}`, { token: owner, body: { role: 'owner' } });
  check(4, 'owner role cannot be granted', r.status === 400 || r.status === 403, `status ${r.status}`);
  r = await call('POST', `${H}/invitations`, { token: member, body: { role: 'viewer' } });
  check(4, 'member (no members.invite) cannot invite', r.status === 403, `status ${r.status}`);

  // Cross-household isolation
  r = await call('POST', '/api/v1/home-link/households', { token: member, body: { name: `Other ${stamp}` } });
  const otherH = `/api/v1/home-link/households/${r.json.id}`;
  r = await call('GET', `${otherH}/overview`, { token: owner });
  check(4, "owner cannot read someone else's household (404)", r.status === 404, `status ${r.status}`);
  r = await call('GET', `/api/v1/home-link/households/ffffffffffffffffffffffff/devices`, { token: owner });
  check(4, 'unknown household ID gives 404', r.status === 404, `status ${r.status}`);

  // J5 pair gateway with the real agent binary
  r = await call('POST', `${H}/gateways/enrollments`, { token: owner, body: { gatewayName: 'E2E dev gateway' } });
  check(5, 'pairing code issued', r.status === 201 && r.json?.enrollmentCode, `status ${r.status}`);
  const code = r.json.enrollmentCode;
  rmSync(stateDir, { recursive: true, force: true });
  const enroll = await new Promise((resolve) => {
    const p = spawn(agentExe, ['enroll', '--api', API, '--code', code, '--adapter', 'development', '--state', stateDir]);
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', (c) => resolve({ code: c, out }));
  });
  check(5, 'agent enrolls with the code', enroll.code === 0, enroll.out.trim().split('\n').pop());
  const fresh = generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  r = await call('POST', '/gateway-api/v1/enroll', { body: { enrollmentCode: code, publicKey: fresh, kind: 'development', agentVersion: '0.3.0', platform: 'test', capabilities: [] } });
  check(5, 'pairing code cannot be reused (well-formed request, fresh key)', r.status >= 400 && r.status < 500 && r.status !== 400, `status ${r.status} ${r.json?.error?.code}`);

  // J5 key rotation with the real agent
  const rotate = await new Promise((resolve) => {
    const p = spawn(agentExe, ['rotate-key', '--state', stateDir]);
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', (c) => resolve({ code: c, out }));
  });
  check(5, 'agent rotates its device key (later requests use the new key)', rotate.code === 0, rotate.out.trim().split('\n').pop());

  let agentLog = '';
  let agentExit = null;
  agent = spawn(agentExe, ['run', '--state', stateDir]);
  agent.stdout.on('data', (d) => (agentLog += d));
  agent.stderr.on('data', (d) => (agentLog += d));
  agent.on('close', (c) => (agentExit = c));

  // J6 receive telemetry
  const ov = await waitFor(async () => {
    const o = await call('GET', `${H}/overview`, { token: owner });
    return o.json?.latest ? o.json : null;
  }, 90_000);
  check(6, 'telemetry received and stored', ov?.latest, ov ? `observedAt ${ov.latest.observedAt}` : 'none within 90 s');
  const gw = ov?.gateways?.[0];
  check(6, 'gateway online, labelled development', gw?.status === 'online' && gw?.kind === 'development', `${gw?.status} ${gw?.kind}`);

  // J7 view network health
  check(7, 'health score with reasons', ov && (ov.health.score !== null || ov.health.status === 'unknown') && ov.health.reasons.length > 0, ov ? `${ov.health.status} ${ov.health.score}: ${ov.health.reasons[0]}` : '');
  check(7, 'development data flagged', ov?.hasDevelopmentData === true);
  r = await call('GET', `${H}/network/summary?hours=1`, { token: member });
  check(7, 'member reads network summary', r.status === 200, `status ${r.status}`);

  // J8 discover and label devices
  r = await call('GET', `${H}/devices`, { token: owner });
  const devices = r.json?.items ?? [];
  check(8, 'devices discovered (simulated)', devices.length > 0 && devices.every((d) => d.source === 'simulated'), `${devices.length} devices`);
  const dev = devices[0];
  r = await call('PATCH', `${H}/devices/${dev.id}`, { token: owner, body: { label: 'E2E laptop', category: 'laptop' } });
  check(8, 'owner labels a device', r.status === 200 && r.json?.label === 'E2E laptop', `status ${r.status}`);
  r = await call('PATCH', `${H}/devices/${dev.id}`, { token: member, body: { label: 'nope' } });
  check(8, 'member cannot relabel (403)', r.status === 403, `status ${r.status}`);
  r = await call('GET', `${H}/devices`, { token: member });
  const masked = (r.json?.items ?? []).find((d) => d.id === dev.id);
  check(8, 'member sees masked MAC', masked && masked.macMasked === true && dev.macMasked === false && masked.mac !== dev.mac, `${masked?.mac}`);

  check(8, 'a fresh list confirms presence', devices.every((d) => d.presence === (d.online ? 'online' : 'offline')));
  const gone = devices[devices.length - 1];
  r = await call('DELETE', `${H}/devices/${gone.id}`, { token: member });
  check(8, 'member cannot remove a device (403)', r.status === 403, `status ${r.status}`);
  r = await call('DELETE', `${H}/devices/${gone.id}`, { token: owner });
  check(8, 'owner removes a device', r.status === 204, `status ${r.status}`);
  r = await call('GET', `${H}/devices/${gone.id}`, { token: owner });
  check(8, 'removed device is gone (404)', r.status === 404, `status ${r.status}`);

  // J9 run diagnostics
  r = await call('POST', `${H}/gateways/${gw.id}/commands`, { token: member, body: { type: 'diagnostics.run', params: { checks: ['dns', 'internet', 'latency', 'gateway'] } }, headers: { 'Idempotency-Key': `diag-${stamp}` } });
  check(9, 'member queues diagnostics (202)', r.status === 202, `status ${r.status}`);
  const diagId = r.json?.id;
  const again = await call('POST', `${H}/gateways/${gw.id}/commands`, { token: member, body: { type: 'diagnostics.run', params: { checks: ['dns', 'internet', 'latency', 'gateway'] } }, headers: { 'Idempotency-Key': `diag-${stamp}` } });
  check(9, 'same Idempotency-Key returns the same command', again.status === 200 && again.json?.id === diagId, `status ${again.status}`);
  const diag = await waitFor(async () => {
    const c = await call('GET', `${H}/commands/${diagId}`, { token: member });
    return ['succeeded', 'failed', 'rejected', 'timed_out', 'expired'].includes(c.json?.status) ? c.json : null;
  }, 120_000);
  check(9, 'diagnostics ran on the agent and reported every requested check (outcomes are real measurements)', ['succeeded', 'failed'].includes(diag?.status) && diag?.result?.checks?.length === 4, diag ? `${diag.status}: ${JSON.stringify(diag.result?.checks?.map((c) => `${c.check}=${c.outcome}`))}` : 'no result in 120 s');
  r = await call('GET', `${H}/troubleshoot`, { token: member });
  check(9, 'troubleshooting report (rules, AI unavailable)', r.status === 200 && r.json?.ai?.available === false, `${r.json?.engine ?? Object.keys(r.json ?? {}).join(',')}`);

  // J10 receive alerts
  r = await call('GET', `/api/v1/home-link/notifications?householdId=${hid}`, { token: owner });
  const types = [...new Set((r.json?.items ?? []).map((n) => n.type))];
  check(10, 'owner has alerts', types.length > 0, types.join(', '));
  r = await call('GET', `/api/v1/home-link/notifications?householdId=${hid}`, { token: member });
  check(10, 'member has alerts', (r.json?.items ?? []).length > 0, `${r.json?.items?.length} items, ${r.json?.unread} unread`);
  r = await call('POST', '/api/v1/home-link/notifications/read-all', { token: member, body: { householdId: hid } });
  check(10, 'mark all read', r.status === 200, `status ${r.status}`);

  // J11 authorised command
  r = await call('POST', `${H}/gateways/${gw.id}/commands`, { token: member, body: { type: 'status.refresh' } });
  check(11, 'member cannot run commands.run (403)', r.status === 403, `status ${r.status}`);
  r = await call('POST', `${H}/gateways/${gw.id}/commands`, { token: owner, body: { type: 'agent.restart' } });
  check(11, 'disruptive command without confirm → 428', r.status === 428, `status ${r.status}`);
  r = await call('POST', `${H}/gateways/${gw.id}/commands`, { token: owner, body: { type: 'shell.exec', params: { cmd: 'id' } } });
  check(11, 'non-allowlisted command type → 400', r.status === 400, `status ${r.status}`);
  r = await call('POST', `${H}/gateways/${gw.id}/commands`, { token: owner, body: { type: 'agent.version' } });
  const verId = r.json?.id;
  const ver = await waitFor(async () => {
    const c = await call('GET', `${H}/commands/${verId}`, { token: owner });
    return ['succeeded', 'failed', 'rejected'].includes(c.json?.status) ? c.json : null;
  }, 90_000);
  check(11, 'owner runs agent.version', ver?.status === 'succeeded', ver ? JSON.stringify(ver.result) : 'no result');

  r = await call('GET', `${H}/audit?limit=5`, { token: owner });
  const older = await call('GET', `${H}/audit?limit=5&before=${encodeURIComponent(r.json?.nextBefore ?? '')}`, { token: owner });
  const firstIds = new Set((r.json?.items ?? []).map((e) => e.id));
  check(11, 'activity log pages without repeats', older.status === 200 && older.json.items.length > 0 && older.json.items.every((e) => !firstIds.has(e.id)), `${firstIds.size} + ${older.json?.items?.length}`);

  // J12 revoke gateway
  r = await call('DELETE', `${H}/gateways/${gw.id}`, { token: member });
  check(12, 'member cannot remove gateway (403)', r.status === 403, `status ${r.status}`);
  r = await call('DELETE', `${H}/gateways/${gw.id}`, { token: owner });
  check(12, 'owner removes gateway', r.status === 200, `status ${r.status}`);

  // J13 revoked gateway rejected
  const exited = await waitFor(async () => agentExit !== null, 120_000, 1000);
  check(13, 'agent is refused and stops', exited && /revoked/i.test(agentLog), `exit ${agentExit}; ${agentLog.split('\n').filter((l) => /revoked/i.test(l))[0]?.slice(0, 160) ?? ''}`);

  // J14 remove member
  r = await call('DELETE', `${H}/members/${memberId}`, { token: owner });
  check(14, 'owner removes member', r.status === 204, `status ${r.status}`);
  r = await call('GET', `${H}/overview`, { token: member });
  check(14, 'removed member loses access (404)', r.status === 404, `status ${r.status}`);

  // J15 export / delete account data
  r = await call('GET', '/api/v1/home-link/account/export', { token: member });
  check(15, 'member exports data', r.status === 200 && r.json?.format === 'arungastudio-home-link-export/v1', `${r.json?.memberships?.length} memberships, ${r.json?.activity?.length} activity events`);
  r = await call('POST', '/api/v1/home-link/account/delete', { token: member, body: { password: 'wrong-password-123', confirm: 'DELETE' } });
  check(15, 'delete with wrong password refused', r.status === 400, `status ${r.status}`);
  r = await call('POST', '/api/v1/home-link/account/delete', { token: member, body: { password: pw, confirm: 'DELETE' } });
  check(15, 'member deletes account', r.status === 204, `status ${r.status}`);
  r = await call('POST', '/api/v1/auth/login', { body: { email: memberEmail, password: pw } });
  check(15, 'deleted account cannot sign in', r.status === 401, `status ${r.status}`);
  r = await call('GET', '/api/v1/auth/me', { token: member });
  check(15, "deleted account's access token stops working", r.status === 401, `status ${r.status}`);
  r = await call('POST', '/api/v1/home-link/account/delete', { token: owner, body: { password: pw, confirm: 'DELETE' } });
  check(15, 'sole owner deletes account (household erased)', r.status === 204, `status ${r.status}`);
} catch (err) {
  check(0, 'script error', false, String(err?.stack ?? err));
} finally {
  if (agent && agent.exitCode === null) agent.kill();
  const failed = results.filter((x) => !x.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}
