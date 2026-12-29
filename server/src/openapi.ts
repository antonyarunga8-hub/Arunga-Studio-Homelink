/**
 * OpenAPI 3.1 description of every implemented route, built from the same Zod
 * schemas the handlers validate with. `npm run openapi -w server` writes
 * docs/OPENAPI.yaml; test/openapi.test.ts fails if a route is missing here or
 * the committed file is stale.
 */
import { z } from 'zod';
import {
  adminListQuerySchema,
  adminUserUpdateSchema,
  changePasswordSchema,
  commandListQuerySchema,
  commandResultSchema,
  createCommandSchema,
  createEnrollmentSchema,
  createHouseholdSchema,
  createInvitationSchema,
  deleteAccountSchema,
  deleteHouseholdSchema,
  deviceListQuerySchema,
  enrollRequestSchema,
  gatewayUpdateSchema,
  heartbeatSchema,
  invitationTokenSchema,
  keyRotateSchema,
  loginSchema,
  notificationPreferencesSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  registerSchema,
  telemetryQuerySchema,
  telemetrySchema,
  transferOwnershipSchema,
  updateDeviceSchema,
  updateHouseholdSchema,
  updateMemberSchema,
  updateProfileSchema,
  verifyEmailSchema,
} from '@homelink/contracts';
import { auditQuerySchema, incidentQuerySchema, summaryQuerySchema } from './modules/households/household.routes';
import { notificationListQuery, readAllBody } from './modules/notifications/notifications.routes';

type Auth = 'none' | 'bearer' | 'refresh' | 'gateway' | 'platform:support' | 'platform:admin';

export interface RouteDoc {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  /** Express-style path, e.g. /api/v1/home-link/households/:householdId */
  path: string;
  summary: string;
  auth: Auth;
  permission?: string;
  body?: z.ZodType;
  query?: z.ZodType;
  status?: number;
  rateLimit?: string;
  audit?: string;
  errors?: number[];
  headers?: { name: string; required: boolean; description: string; pattern?: string }[];
}

const AUTH = '/api/v1/auth';
const HL = '/api/v1/home-link';
const H = `${HL}/households/:householdId`;
const ADMIN = '/api/v1/admin';
const GW = '/gateway-api/v1';
const idem = { name: 'Idempotency-Key', required: false, description: 'Repeat-safe key, unique per user and household.', pattern: '^[A-Za-z0-9_-]{8,64}$' };
const nativeRefresh = z.object({ refreshToken: z.string().optional() }).strict();

export const ROUTES: RouteDoc[] = [
  // Health
  { method: 'get', path: '/health/live', summary: 'Liveness (process is running)', auth: 'none' },
  { method: 'get', path: '/health/ready', summary: 'Readiness (database answers a ping); 503 when not ready', auth: 'none', errors: [503] },
  { method: 'get', path: '/health', summary: 'Alias of /health/ready', auth: 'none', errors: [503] },

  // Auth
  { method: 'post', path: `${AUTH}/register`, summary: 'Create a local account', auth: 'none', body: registerSchema, status: 201, rateLimit: '10/hour/IP', audit: 'auth.register', errors: [400, 409] },
  { method: 'post', path: `${AUTH}/login`, summary: 'Sign in; locks the account after repeated failures', auth: 'none', body: loginSchema, rateLimit: '10/15 min/IP', audit: 'auth.login, auth.lockout', errors: [400, 401] },
  { method: 'post', path: `${AUTH}/refresh`, summary: 'Rotate the refresh token (cookie for web, body for native); reuse revokes the session', auth: 'refresh', body: nativeRefresh, rateLimit: '60/15 min/IP', errors: [401] },
  { method: 'post', path: `${AUTH}/logout`, summary: 'Revoke the current session', auth: 'refresh', body: nativeRefresh, status: 204, audit: 'auth.logout' },
  { method: 'get', path: `${AUTH}/me`, summary: 'Current user', auth: 'bearer', errors: [401] },
  { method: 'patch', path: `${AUTH}/me`, summary: 'Update display name', auth: 'bearer', body: updateProfileSchema, audit: 'account.profile.update', errors: [400, 401] },
  { method: 'post', path: `${AUTH}/password/change`, summary: 'Change password; revokes other sessions and returns new tokens', auth: 'bearer', body: changePasswordSchema, rateLimit: '10/15 min/IP', audit: 'auth.password_change', errors: [400, 401] },
  { method: 'post', path: `${AUTH}/password/reset/request`, summary: 'Request a reset token; always 202 whether or not the account exists', auth: 'none', body: passwordResetRequestSchema, status: 202, rateLimit: '5/15 min/IP', audit: 'auth.password_reset.request' },
  { method: 'post', path: `${AUTH}/password/reset/confirm`, summary: 'Set a new password with a reset token; revokes all sessions', auth: 'none', body: passwordResetConfirmSchema, status: 204, rateLimit: '5/15 min/IP', audit: 'auth.password_reset.complete', errors: [400] },
  { method: 'post', path: `${AUTH}/email/verify/request`, summary: 'Send a verification token (200 if already verified); reports whether email delivery is available', auth: 'bearer', status: 202, rateLimit: '10/15 min/IP', errors: [401] },
  { method: 'post', path: `${AUTH}/email/verify/confirm`, summary: 'Confirm email with a token', auth: 'none', body: verifyEmailSchema, status: 204, rateLimit: '10/15 min/IP', audit: 'auth.email_verified', errors: [400] },
  { method: 'get', path: `${AUTH}/sessions`, summary: 'List active sessions', auth: 'bearer', errors: [401] },
  { method: 'delete', path: `${AUTH}/sessions/:sessionId`, summary: 'Revoke one session', auth: 'bearer', status: 204, audit: 'auth.session.revoke', errors: [401, 404] },
  { method: 'post', path: `${AUTH}/sessions/revoke-all`, summary: 'Sign out everywhere', auth: 'bearer', status: 204, audit: 'auth.revoke_all_sessions', errors: [401] },

  // Account
  { method: 'get', path: `${HL}/account/export`, summary: 'Download personal data as JSON', auth: 'bearer', rateLimit: '10/15 min/IP', audit: 'account.export' },
  { method: 'post', path: `${HL}/account/delete`, summary: 'Delete the account (password + "DELETE"); 409 if owning a shared household', auth: 'bearer', body: deleteAccountSchema, status: 204, rateLimit: '10/15 min/IP', audit: 'account.delete', errors: [400, 409] },

  // Households
  { method: 'get', path: `${HL}/households`, summary: "Households the caller belongs to, with the caller's role", auth: 'bearer' },
  { method: 'post', path: `${HL}/households`, summary: 'Create a household (caller becomes owner)', auth: 'bearer', body: createHouseholdSchema, status: 201, audit: 'household.create', errors: [400] },
  { method: 'get', path: H, summary: 'Household details', auth: 'bearer', permission: 'household.read', errors: [404] },
  { method: 'patch', path: H, summary: 'Rename or change time zone', auth: 'bearer', permission: 'household.update', body: updateHouseholdSchema, audit: 'household.update', errors: [400, 403, 404] },
  { method: 'delete', path: H, summary: 'Delete the household and its data (type the name to confirm)', auth: 'bearer', permission: 'household.delete', body: deleteHouseholdSchema, status: 204, audit: 'household.delete', errors: [400, 403, 404] },
  { method: 'post', path: `${H}/transfer-ownership`, summary: 'Transfer ownership to an active member', auth: 'bearer', permission: 'household.transfer', body: transferOwnershipSchema, status: 204, audit: 'household.transfer_ownership', errors: [400, 403, 404] },
  { method: 'get', path: `${H}/overview`, summary: 'Health, latest telemetry, gateways and counts', auth: 'bearer', permission: 'network.read', errors: [404] },
  { method: 'get', path: `${H}/network/summary`, summary: 'Availability, latency and last checks over a window', auth: 'bearer', permission: 'network.read', query: summaryQuerySchema, errors: [404] },
  { method: 'get', path: `${H}/incidents`, summary: 'Outage and degradation incidents', auth: 'bearer', permission: 'network.read', query: incidentQuerySchema, errors: [404] },
  { method: 'get', path: `${H}/telemetry`, summary: 'Telemetry history, downsampled over the whole window', auth: 'bearer', permission: 'telemetry.read', query: telemetryQuerySchema, errors: [404] },
  { method: 'get', path: `${H}/troubleshoot`, summary: 'Rule-based troubleshooting report (no AI)', auth: 'bearer', permission: 'network.read', errors: [404] },
  { method: 'get', path: `${H}/audit`, summary: 'Household activity log', auth: 'bearer', permission: 'audit.read', query: auditQuerySchema, errors: [403, 404] },

  // Members and invitations
  { method: 'get', path: `${H}/members`, summary: 'Members (emails only for members.manage)', auth: 'bearer', permission: 'members.read', errors: [403, 404] },
  { method: 'patch', path: `${H}/members/:userId`, summary: 'Change a lower-ranked member’s role', auth: 'bearer', permission: 'members.manage', body: updateMemberSchema, status: 204, audit: 'member.role_change', errors: [400, 403, 404] },
  { method: 'delete', path: `${H}/members/:userId`, summary: 'Remove a lower-ranked member, or leave (own user ID); owner gets 409', auth: 'bearer', permission: 'household.read', status: 204, audit: 'member.remove or member.leave', errors: [403, 404, 409] },
  { method: 'get', path: `${H}/invitations`, summary: 'Pending invitations', auth: 'bearer', permission: 'members.invite', errors: [403, 404] },
  { method: 'post', path: `${H}/invitations`, summary: 'Create an invitation; the token is returned once', auth: 'bearer', permission: 'members.invite', body: createInvitationSchema, status: 201, rateLimit: '300/min/IP', audit: 'invitation.create', errors: [400, 403, 404, 409] },
  { method: 'delete', path: `${H}/invitations/:invitationId`, summary: 'Revoke an invitation', auth: 'bearer', permission: 'members.invite', status: 204, audit: 'invitation.revoke', errors: [403, 404] },
  { method: 'post', path: `${HL}/invitations/preview`, summary: 'Show household, role and expiry for a token', auth: 'bearer', body: invitationTokenSchema, rateLimit: '30/15 min/IP', errors: [400, 404] },
  { method: 'post', path: `${HL}/invitations/accept`, summary: 'Join a household', auth: 'bearer', body: invitationTokenSchema, rateLimit: '30/15 min/IP', audit: 'invitation.accept', errors: [400, 403, 404, 409] },

  // Gateways
  { method: 'get', path: `${H}/gateways`, summary: 'Gateways with status, versions and capabilities', auth: 'bearer', permission: 'gateways.read', errors: [404] },
  { method: 'get', path: `${H}/gateways/:gatewayId`, summary: 'One gateway', auth: 'bearer', permission: 'gateways.read', errors: [404] },
  { method: 'patch', path: `${H}/gateways/:gatewayId`, summary: 'Rename a gateway', auth: 'bearer', permission: 'gateways.manage', body: gatewayUpdateSchema, audit: 'gateway.rename', errors: [400, 403, 404] },
  { method: 'delete', path: `${H}/gateways/:gatewayId`, summary: 'Remove a gateway and revoke its key', auth: 'bearer', permission: 'gateways.remove', audit: 'gateway.revoke', errors: [403, 404] },
  { method: 'post', path: `${H}/gateways/enrollments`, summary: 'Create a one-time pairing code (15 min)', auth: 'bearer', permission: 'gateways.enroll', body: createEnrollmentSchema, status: 201, audit: 'gateway.enrollment.create', errors: [400, 403, 404] },

  // Devices
  { method: 'get', path: `${H}/devices`, summary: 'Device inventory with filters', auth: 'bearer', permission: 'devices.read', query: deviceListQuerySchema, errors: [404] },
  { method: 'get', path: `${H}/devices/:deviceId`, summary: 'Device detail with recent events', auth: 'bearer', permission: 'devices.read', errors: [404] },
  { method: 'patch', path: `${H}/devices/:deviceId`, summary: 'Name, category, group, owner label, private flag', auth: 'bearer', permission: 'devices.update', body: updateDeviceSchema, audit: 'device.update', errors: [400, 403, 404] },

  { method: 'delete', path: `${H}/devices/:deviceId`, summary: 'Forget a device and its history (it reappears if still connected)', auth: 'bearer', permission: 'devices.update', status: 204, audit: 'device.remove', errors: [403, 404] },

  // Commands
  { method: 'post', path: `${H}/gateways/:gatewayId/commands`, summary: 'Queue an allowlisted command; per-type permission checked; disruptive commands need confirm (428); 200 when an Idempotency-Key replays an existing command', auth: 'bearer', permission: 'gateways.read + per-command permission', body: createCommandSchema, status: 202, audit: 'command.queue', headers: [idem], errors: [400, 403, 404, 409, 428] },
  { method: 'get', path: `${H}/commands`, summary: 'Command history', auth: 'bearer', permission: 'gateways.read', query: commandListQuerySchema, errors: [404] },
  { method: 'get', path: `${H}/commands/:commandId`, summary: 'One command with result', auth: 'bearer', permission: 'gateways.read', errors: [404] },
  { method: 'post', path: `${H}/commands/:commandId/cancel`, summary: 'Cancel a queued command (own, or any with commands.run)', auth: 'bearer', permission: 'gateways.read', audit: 'command.cancel', errors: [404] },

  // Notifications
  { method: 'get', path: `${HL}/notifications`, summary: "Caller's notifications across their households", auth: 'bearer', query: notificationListQuery },
  { method: 'post', path: `${HL}/notifications/:notificationId/read`, summary: 'Mark one read', auth: 'bearer', status: 204, errors: [404] },
  { method: 'post', path: `${HL}/notifications/read-all`, summary: 'Mark all read (optionally one household)', auth: 'bearer', body: readAllBody },
  { method: 'get', path: `${H}/notification-preferences`, summary: "Caller's preferences for this household", auth: 'bearer', permission: 'notifications.read', errors: [404] },
  { method: 'put', path: `${H}/notification-preferences`, summary: 'Set minimum severity and muted types', auth: 'bearer', permission: 'notifications.read', body: notificationPreferencesSchema, errors: [400, 404] },

  // Platform admin
  { method: 'get', path: `${ADMIN}/overview`, summary: 'Service health, counts, metrics, read-only config', auth: 'platform:support', rateLimit: '120/min/IP', errors: [401, 403] },
  { method: 'get', path: `${ADMIN}/users`, summary: 'Users (no household data)', auth: 'platform:support', query: adminListQuerySchema, errors: [401, 403] },
  { method: 'patch', path: `${ADMIN}/users/:userId`, summary: 'Disable or re-enable a user (reason required)', auth: 'platform:admin', body: adminUserUpdateSchema, audit: 'admin.user.disable or admin.user.enable', errors: [400, 403, 404] },
  { method: 'get', path: `${ADMIN}/households`, summary: 'Households (names and counts only)', auth: 'platform:support', query: adminListQuerySchema, errors: [401, 403] },
  { method: 'get', path: `${ADMIN}/gateways`, summary: 'Gateway inventory (no telemetry)', auth: 'platform:support', query: adminListQuerySchema, errors: [401, 403] },
  { method: 'get', path: `${ADMIN}/audit`, summary: 'Security and platform audit events', auth: 'platform:support', query: adminListQuerySchema, errors: [401, 403] },
  { method: 'get', path: `${ADMIN}/jobs`, summary: 'Background job status', auth: 'platform:support', errors: [401, 403] },
  { method: 'post', path: `${ADMIN}/jobs/:name/run`, summary: 'Run a background job now', auth: 'platform:admin', errors: [403, 404] },

  // Gateway machine API
  { method: 'post', path: `${GW}/enroll`, summary: 'Pair with a one-time code and register the public key', auth: 'none', body: enrollRequestSchema, status: 201, rateLimit: '20/15 min/IP', audit: 'gateway.enroll', errors: [400, 403, 409] },
  { method: 'post', path: `${GW}/heartbeat`, summary: 'Liveness, version, capabilities', auth: 'gateway', body: heartbeatSchema, rateLimit: '120/min/gateway', errors: [400, 401, 403] },
  { method: 'post', path: `${GW}/telemetry`, summary: 'Probe results, gateway stats, device inventory', auth: 'gateway', body: telemetrySchema, status: 202, rateLimit: '120/min/gateway', errors: [400, 401, 403] },
  { method: 'post', path: `${GW}/commands/poll`, summary: 'Fetch queued commands (marks them delivered)', auth: 'gateway', rateLimit: '120/min/gateway', audit: 'command.delivered', errors: [401, 403] },
  { method: 'post', path: `${GW}/commands/:commandId/result`, summary: 'Report a command result', auth: 'gateway', body: commandResultSchema, rateLimit: '120/min/gateway', audit: 'command.result', errors: [400, 401, 403, 404, 409] },
  { method: 'post', path: `${GW}/keys/rotate`, summary: 'Replace the device key (signed with old key, proof from new key)', auth: 'gateway', body: keyRotateSchema, rateLimit: '120/min/gateway', audit: 'gateway.key_rotated', errors: [400, 401, 403, 409] },
];

function jsonSchema(schema: z.ZodType, io: 'input' | 'output' = 'input') {
  const { $schema: _drop, ...rest } = z.toJSONSchema(schema, { io, unrepresentable: 'any' }) as Record<string, unknown>;
  return rest;
}

const errorRef = { $ref: '#/components/responses/Error' };

export function buildOpenApi(version: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of ROUTES) {
    const oaPath = r.path.replace(/:([A-Za-z]+)/g, '{$1}');
    const pathParams = [...r.path.matchAll(/:([A-Za-z]+)/g)].map((m) => ({
      name: m[1],
      in: 'path',
      required: true,
      schema: m[1] === 'name' ? { type: 'string' } : { type: 'string', pattern: '^[a-f0-9]{24}$' },
    }));
    const queryParams = r.query
      ? Object.entries((jsonSchema(r.query).properties ?? {}) as Record<string, unknown>).map(([name, schema]) => ({ name, in: 'query', required: false, schema }))
      : [];
    const headerParams = [
      ...(r.path.startsWith(AUTH) ? [{ $ref: '#/components/parameters/Client' }] : []),
      ...(r.headers ?? []).map((h) => ({ name: h.name, in: 'header', required: h.required, description: h.description, schema: { type: 'string', ...(h.pattern ? { pattern: h.pattern } : {}) } })),
    ];
    const security =
      r.auth === 'none' ? [] : r.auth === 'gateway' ? [{ gatewaySignature: [] }] : r.auth === 'refresh' ? [{ refreshCookie: [] }, {}] : [{ bearer: [] }];
    const status = String(r.status ?? 200);
    const responses: Record<string, unknown> = {
      [status]: { description: status === '204' ? 'No content' : status === '202' ? 'Accepted' : status === '201' ? 'Created' : 'OK' },
    };
    for (const code of r.errors ?? []) responses[String(code)] = errorRef;
    if (r.rateLimit) responses['429'] = errorRef;
    const notes = [
      r.permission ? `Permission: \`${r.permission}\`.` : '',
      r.auth.startsWith('platform:') ? `Platform role: \`${r.auth.slice(9)}\` or higher.` : '',
      r.rateLimit ? `Rate limit: ${r.rateLimit}.` : '',
      r.audit ? `Audit: \`${r.audit}\`.` : '',
    ].filter(Boolean);
    paths[oaPath] ??= {};
    paths[oaPath][r.method] = {
      summary: r.summary,
      ...(notes.length ? { description: notes.join(' ') } : {}),
      ...(r.permission ? { 'x-permission': r.permission } : {}),
      security,
      ...(pathParams.length || queryParams.length || headerParams.length ? { parameters: [...pathParams, ...headerParams, ...queryParams] } : {}),
      ...(r.body ? { requestBody: { required: true, content: { 'application/json': { schema: jsonSchema(r.body) } } } } : {}),
      responses,
    };
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'ArungaStudio Home Link API',
      version,
      description:
        'Generated from server/src/openapi.ts and the Zod schemas in packages/contracts (the source of truth). ' +
        'Do not edit by hand: run `npm run openapi -w server`. Errors use {"error":{"code","message","requestId","details?"}}. ' +
        'Household routes return 404 to non-members.',
    },
    servers: [{ url: 'http://localhost:4000', description: 'Local development' }],
    components: {
      securitySchemes: {
        bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: '15-minute access token.' },
        refreshCookie: { type: 'apiKey', in: 'cookie', name: 'hl_refresh', description: 'Web clients. Native clients send refreshToken in the body instead.' },
        gatewaySignature: {
          type: 'apiKey',
          in: 'header',
          name: 'X-HL-Signature',
          description: 'HL1 Ed25519 request signature; also requires X-HL-Gateway-Id, X-HL-Timestamp and X-HL-Nonce. See docs/GATEWAY_PROTOCOL.md.',
        },
      },
      parameters: {
        Client: { name: 'X-HL-Client', in: 'header', required: true, schema: { type: 'string', enum: ['web', 'native'] } },
      },
      responses: {
        Error: {
          description: 'Error',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['error'],
                properties: {
                  error: {
                    type: 'object',
                    required: ['code', 'message', 'requestId'],
                    properties: { code: { type: 'string' }, message: { type: 'string' }, requestId: { type: 'string' }, details: {} },
                  },
                },
              },
            },
          },
        },
      },
    },
    paths,
  };
}

/** Minimal YAML emitter for JSON-compatible values (block style, JSON-quoted strings). */
export function toYaml(value: unknown, indent = 0): string {
  const pad = ' '.repeat(indent);
  const key = (k: string) => (/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(k) ? k : JSON.stringify(k));
  const scalar = (v: unknown) => (typeof v === 'string' ? JSON.stringify(v) : v === undefined ? 'null' : String(v));
  const isEmpty = (v: unknown) => (Array.isArray(v) ? v.length === 0 : typeof v === 'object' && v !== null && Object.keys(v).length === 0);
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (item !== null && typeof item === 'object' && !isEmpty(item)) {
          const inner = toYaml(item, indent + 2);
          return `${pad}- ${inner.slice(indent + 2)}`;
        }
        return `${pad}- ${isEmpty(item) ? (Array.isArray(item) ? '[]' : '{}') : scalar(item)}`;
      })
      .join('\n');
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => {
        if (v !== null && typeof v === 'object' && !isEmpty(v)) return `${pad}${key(k)}:\n${toYaml(v, indent + 2)}`;
        return `${pad}${key(k)}: ${isEmpty(v) ? (Array.isArray(v) ? '[]' : '{}') : scalar(v)}`;
      })
      .join('\n');
  }
  return pad + scalar(value);
}

/** Markdown endpoint table for docs/API_REFERENCE.md (between the generated markers). */
export function routesMarkdown(): string {
  const groups: [string, (r: RouteDoc) => boolean][] = [
    ['Health', (r) => r.path.startsWith('/health')],
    ['Authentication — `/api/v1/auth` (header `X-HL-Client: web | native` required)', (r) => r.path.startsWith(AUTH)],
    ['Account', (r) => r.path.startsWith(`${HL}/account`)],
    ['Households, monitoring and activity', (r) => r.path.startsWith(`${HL}/households`) && !/(members|invitations|gateways|devices|commands|notification)/.test(r.path)],
    ['Members and invitations', (r) => /\/(members|invitations)/.test(r.path) && r.path.startsWith(HL)],
    ['Gateways and commands', (r) => r.path.startsWith(H) && /\/(gateways|commands)/.test(r.path)],
    ['Devices', (r) => r.path.startsWith(`${H}/devices`)],
    ['Notifications', (r) => r.path.startsWith(HL) && /notification/.test(r.path)],
    ['Platform admin — `/api/v1/admin`', (r) => r.path.startsWith(ADMIN)],
    ['Gateway machine API — `/gateway-api/v1` (HL1 signatures)', (r) => r.path.startsWith(GW)],
  ];
  const authLabel = (r: RouteDoc) =>
    r.auth === 'none' ? 'none' : r.auth === 'refresh' ? 'refresh token' : r.auth === 'gateway' ? 'gateway signature' : r.auth === 'bearer' ? 'bearer' : `platform ${r.auth.slice(9)}`;
  const seen = new Set<RouteDoc>();
  const out: string[] = [];
  for (const [title, match] of groups) {
    const rows = ROUTES.filter((r) => !seen.has(r) && match(r));
    if (!rows.length) continue;
    out.push(`### ${title}`, '', '| Method | Path | Purpose | Auth | Permission | Success | Errors | Audit |', '|---|---|---|---|---|---|---|---|');
    for (const r of rows) {
      seen.add(r);
      out.push(
        `| ${r.method.toUpperCase()} | \`${r.path}\` | ${r.summary.replaceAll('|', '\\|')} | ${authLabel(r)} | ${r.permission ? `\`${r.permission}\`` : '—'} | ${r.status ?? 200} | ${[...(r.errors ?? []), ...(r.rateLimit ? [429] : [])].join(', ') || '—'} | ${r.audit ? `\`${r.audit}\`` : '—'} |`,
      );
    }
    out.push('');
  }
  if (seen.size !== ROUTES.length) throw new Error('routesMarkdown: some routes match no group');
  return out.join('\n');
}

export const API_TABLE_START = '<!-- generated:routes:start -->';
export const API_TABLE_END = '<!-- generated:routes:end -->';
export function withRoutesTable(doc: string): string {
  const a = doc.indexOf(API_TABLE_START);
  const b = doc.indexOf(API_TABLE_END);
  if (a < 0 || b < a) throw new Error('API_REFERENCE.md is missing the generated-table markers');
  return `${doc.slice(0, a + API_TABLE_START.length)}\n${routesMarkdown()}\n${doc.slice(b)}`;
}
