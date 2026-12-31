// Local Home Link server for testing with real hardware. Nothing is deployed or published.
// Usage: npm run build, then: npm run lab    (web app: npm run dev:web)
// Data and generated secrets stay in .lab/ (git-ignored). Delete that folder to start again.
// Development gateways are refused, so simulated devices cannot appear in the results.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';

const root = fileURLToPath(new URL('../', import.meta.url));
const lab = root + '.lab/';
const entry = root + 'server/dist/index.js';
if (!existsSync(entry)) {
  console.error('Build first: npm run build');
  process.exit(1);
}
mkdirSync(lab + 'db', { recursive: true });
if (!existsSync(lab + 'secrets.json')) {
  const secret = () => randomBytes(48).toString('base64');
  writeFileSync(lab + 'secrets.json', JSON.stringify({ JWT_ACCESS_SECRET: secret(), DEVICE_ID_PEPPER: secret() }), { mode: 0o600 });
}

const mongo = await MongoMemoryServer.create({
  instance: { dbPath: lab + 'db', port: 27118, dbName: 'homelink_lab', storageEngine: 'wiredTiger', launchTimeout: 60_000 },
});
const api = spawn(process.execPath, [entry], {
  cwd: lab, // no .env file is read
  stdio: 'inherit',
  env: {
    ...process.env,
    ...JSON.parse(readFileSync(lab + 'secrets.json', 'utf8')),
    NODE_ENV: 'development',
    PORT: '4000',
    MONGODB_URI: 'mongodb://127.0.0.1:27118/homelink_lab',
    CORS_ORIGINS: 'http://localhost:5173',
    APP_BASE_URL: 'http://localhost:5173',
    AUTH_PROVIDER: 'local',
    ALLOW_DEV_GATEWAYS: 'false',
    TRUST_PROXY: '0',
  },
});
api.on('exit', async (code) => {
  await mongo.stop({ doCleanup: false }); // keep the data for the next run
  process.exit(code ?? 0);
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => api.kill());
