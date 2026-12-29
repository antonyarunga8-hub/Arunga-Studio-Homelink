/**
 * Integration-test harness.
 *
 * Uses an in-memory MongoDB replica set and a MOCK gateway signer. Results
 * from these tests verify server behaviour only — they are not evidence of
 * compatibility with any physical router.
 */
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { keyRotationProofString } from '@homelink/contracts';
import { mailer, type DevOutboxMailer } from '../src/infrastructure/mailer';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { canonicalSigningString } from '@homelink/contracts';
import { createApp } from '../src/app';
import { loadEnv, type Env } from '../src/config/env';

let replSet: MongoMemoryReplSet | null = null;

export async function startTestApp(overrides: Record<string, string> = {}) {
  replSet ??= await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  const uri = replSet.getUri('homelink_test');
  if (mongoose.connection.readyState === 0) await mongoose.connect(uri);
  const env: Env = loadEnv({
    NODE_ENV: 'test',
    MONGODB_URI: uri,
    JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-0123',
    DEVICE_ID_PEPPER: 'test-pepper-0123456789',
    ALLOW_DEV_GATEWAYS: 'true',
    RATE_LIMIT_DISABLED: 'true',
    CORS_ORIGINS: 'http://localhost:5173',
    MAIL_PROVIDER: 'dev-outbox',
    JOBS_ENABLED: 'false',
    ...overrides,
  });
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  return { app: createApp(env), env };
}

export async function resetDatabase() {
  const db = mongoose.connection.db;
  if (!db) return;
  for (const c of await db.collections()) await c.deleteMany({});
}

export async function stopTestDatabase() {
  await mongoose.disconnect();
  await replSet?.stop();
  replSet = null;
}

type App = ReturnType<typeof createApp>;

export async function registerUser(app: App, email: string, displayName = 'Test User') {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .set('X-HL-Client', 'native')
    .send({ email, password: 'correct horse battery staple', displayName });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.accessToken as string, refreshToken: res.body.refreshToken as string, userId: res.body.user.id as string };
}

/** Emails captured by the development outbox (test-only). */
export function outbox() {
  return (mailer() as DevOutboxMailer).outbox;
}

export async function login(app: App, email: string, password = 'correct horse battery staple') {
  return request(app).post('/api/v1/auth/login').set('X-HL-Client', 'native').send({ email, password });
}

/** Invites `email` into the household with `role` and accepts as that (new) user. */
export async function addMember(app: App, ownerToken: string, householdId: string, email: string, role: string) {
  const user = await registerUser(app, email, email.split('@')[0]);
  const inv = await request(app)
    .post(`/api/v1/home-link/households/${householdId}/invitations`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ role });
  if (inv.status !== 201) throw new Error(`invite failed: ${inv.status} ${JSON.stringify(inv.body)}`);
  const acc = await request(app)
    .post('/api/v1/home-link/invitations/accept')
    .set('Authorization', `Bearer ${user.token}`)
    .send({ token: inv.body.invitation.token });
  if (acc.status !== 200) throw new Error(`accept failed: ${acc.status} ${JSON.stringify(acc.body)}`);
  return user;
}

export async function createHousehold(app: App, token: string, name = 'Test Home') {
  const res = await request(app).post('/api/v1/home-link/households').set('Authorization', `Bearer ${token}`).send({ name });
  if (res.status !== 201) throw new Error(`create household failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}

/** MOCK gateway used for automated tests only. */
export class MockGateway {
  readonly privateKey: KeyObject;
  readonly publicKeyB64: string;
  gatewayId = '';

  constructor() {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    this.privateKey = privateKey;
    const jwk = publicKey.export({ format: 'jwk' }) as { x: string };
    this.publicKeyB64 = Buffer.from(jwk.x, 'base64url').toString('base64');
  }

  static readonly FULL_CAPABILITIES = [
    'network.read',
    'devices.read',
    'diagnostics.connectivity',
    'diagnostics.dns',
    'diagnostics.latency',
    'commands.v1',
    'agent.restart',
    'keys.rotate',
  ];

  async enroll(
    app: App,
    enrollmentCode: string,
    kind: 'development' | 'openwrt' = 'development',
    capabilities: string[] = ['network.read', 'devices.read', 'diagnostics.connectivity'],
  ) {
    const res = await request(app)
      .post('/gateway-api/v1/enroll')
      .send({
        enrollmentCode,
        publicKey: this.publicKeyB64,
        kind,
        agentVersion: '0.1.0-test',
        platform: 'vitest mock',
        capabilities,
      });
    if (res.status === 201) this.gatewayId = res.body.gatewayId;
    return res;
  }

  signedHeaders(method: string, path: string, body: string, opts: { timestamp?: number; nonce?: string } = {}) {
    const timestamp = String(opts.timestamp ?? Date.now());
    const nonce = opts.nonce ?? randomBytes(18).toString('base64url');
    const bodySha256Hex = createHash('sha256').update(body).digest('hex');
    const msg = canonicalSigningString({ method, path, timestamp, nonce, bodySha256Hex });
    const signature = sign(null, Buffer.from(msg), this.privateKey).toString('base64');
    return {
      'Content-Type': 'application/json',
      'X-HL-Gateway-Id': this.gatewayId,
      'X-HL-Timestamp': timestamp,
      'X-HL-Nonce': nonce,
      'X-HL-Signature': signature,
    };
  }

  post(app: App, path: string, payload: unknown, opts: { timestamp?: number; nonce?: string } = {}) {
    const body = JSON.stringify(payload);
    return request(app).post(path).set(this.signedHeaders('POST', path, body, opts)).send(body);
  }

  /** Rotates to a new key pair: proves possession of the new key, signs with the old one. */
  async rotateKey(app: App) {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const jwk = publicKey.export({ format: 'jwk' }) as { x: string };
    const newPublicKey = Buffer.from(jwk.x, 'base64url').toString('base64');
    const timestamp = Date.now();
    const proof = sign(null, Buffer.from(keyRotationProofString(this.gatewayId, newPublicKey, String(timestamp))), privateKey).toString('base64');
    const res = await this.post(app, '/gateway-api/v1/keys/rotate', { newPublicKey, proof }, { timestamp });
    if (res.status === 200) {
      (this as { privateKey: KeyObject }).privateKey = privateKey;
      (this as { publicKeyB64: string }).publicKeyB64 = newPublicKey;
    }
    return res;
  }
}

export function telemetryPayload(overrides: { devicesSource?: string; reachable?: boolean; macs?: string[]; observedAt?: string } = {}) {
  const macs = overrides.macs ?? ['02:00:00:00:00:01', '02:00:00:00:00:02'];
  return {
    observedAt: overrides.observedAt ?? new Date().toISOString(),
    gateway: { uptimeSec: 3600, source: 'measured' },
    internet: {
      reachable: overrides.reachable ?? true,
      dns: { target: 'example.com', ok: true, latencyMs: 12 },
      probes: [
        { target: '1.1.1.1:443', ok: true, latencyMs: 20 },
        { target: '8.8.8.8:443', ok: true, latencyMs: 24 },
      ],
      packetLossPct: 0,
      medianLatencyMs: 22,
      source: 'measured',
    },
    devices: {
      source: overrides.devicesSource ?? 'simulated',
      items: macs.map((mac, i) => ({
        mac,
        ipv4: `192.168.1.${10 + i}`,
        hostname: `device-${i}`,
        connection: 'wifi',
        band: '5GHz',
        signalDbm: -55,
        online: true,
      })),
    },
  };
}
