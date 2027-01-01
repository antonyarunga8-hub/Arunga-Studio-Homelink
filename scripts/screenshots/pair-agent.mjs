// Pairs the real gateway agent on this Linux computer with the test account's household and
// keeps it running. Simulated gateways are refused by the lab server, and nothing is invented.
// Usage: node scripts/screenshots/pair-agent.mjs <homelink-agent> <agent state dir> <email> <password>
import { spawn, spawnSync } from 'node:child_process';

const [agent, state, email, password] = process.argv.slice(2);
const API = 'http://localhost:4000';
async function call(method, path, token, body) {
  const res = await fetch(`${API}/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-HL-Client': 'native', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`);
  return res.json();
}
const { accessToken } = await call('POST', '/auth/login', null, { email, password });
const { items: households } = await call('GET', '/home-link/households', accessToken);
const { enrollmentCode } = await call('POST', `/home-link/households/${households[0].id}/gateways/enrollments`, accessToken, { gatewayName: 'Linux test computer' });
const enrolled = spawnSync(agent, ['enroll', '--api', API, '--code', enrollmentCode, '--adapter', 'linux', '--state', state], { encoding: 'utf8' });
if (enrolled.status !== 0) throw new Error('enrolment failed');
spawn(agent, ['run', '--state', state], { stdio: 'ignore', detached: true }).unref();
console.log('agent paired and running');
