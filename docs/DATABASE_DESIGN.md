# Database design (MongoDB)

All timestamps are UTC `Date`. Every tenant-scoped document carries `householdId`; every query on a household route filters by the `householdId` that `requireHousehold` resolved from the caller's membership — never by a client-supplied household on its own.

Mongoose `autoIndex` creates the indexes below at startup. Schema evolution: additive fields only for v0.x; any breaking change needs a migration script under `server/migrations/` (none exist yet) and an entry in DECISION_LOG.

## Implemented collections

### `users`
| Field | Notes |
| --- | --- |
| `email` | unique, lowercase |
| `displayName` | ≤ 80 chars |
| `authProvider` | `local` \| `firebase` |
| `passwordHash` | scrypt (N=2^15, r=8, p=1, 16-byte salt, 64-byte key). `select: false` — never returned |
| `firebaseUid` | unique, sparse |
| `status` | `active` \| `disabled` |
| `tokenVersion` | incremented by "sign out everywhere" to invalidate all access tokens |
| `lastLoginAt`, `createdAt`, `updatedAt` | |

Indexes: `{email:1}` unique, `{firebaseUid:1}` unique sparse. Access: self only (`/auth/me`). Retention: life of account. Deletion: **not implemented yet**.

### `refreshTokens`
`userId`, `tokenHash` (SHA-256 of the token; the token itself is never stored), `family`, `expiresAt`, `rotatedAt`, `revokedAt`, `userAgent`.
Indexes: `{tokenHash:1}` unique, `{family:1}`, TTL on `expiresAt` (deleted at expiry). Reuse of a rotated token revokes the whole family.

### `households`
`name`, `timezone`, `ownerId`, `status` (`active`/`deleted`). Index `{ownerId:1}`.

### `householdMembers`
`householdId`, `userId`, `role` (`owner|admin|member|viewer`), `status`. Indexes: `{householdId:1,userId:1}` unique, `{userId:1,status:1}`. Household + owner membership are created in one transaction (Atlas is a replica set; standalone dev servers fall back to two writes).

### `gateways`
`householdId`, `name`, `kind` (`openwrt|linux|development`), `publicKey` (raw Ed25519, base64 — **public** key only), `keyFingerprint`, `agentVersion`, `platform`, `capabilities[]`, `enrolledBy`, `lastSeenAt`, `lastTelemetryAt`, `lastUptimeSec`, `revokedAt`, `revokedBy`.
Indexes: `{householdId:1,revokedAt:1}`, `{publicKey:1}` unique. Revocation is a soft flag so history and audit stay consistent.

### `gatewayEnrollments`
`householdId`, `codeHash` (SHA-256 of the one-time code), `gatewayName`, `createdBy`, `expiresAt` (15 min), `usedAt`, `gatewayId`.
Indexes: `{codeHash:1}` unique; TTL `expiresAt` + 24 h.

### `gatewayNonces`
`gatewayId`, `nonce`, `expiresAt`. Unique `{gatewayId:1,nonce:1}` gives replay protection; TTL removes nonces after the signature window (10 min).

### `telemetrySnapshots`
`householdId`, `gatewayId`, `observedAt`, `receivedAt`, `gateway{uptimeSec,load1,memoryUsedPct,source}`, `internet{reachable,dns,probes[],packetLossPct,medianLatencyMs}`, `deviceCount`, `onlineDeviceCount`, `devicesSource`.
**No device identifiers are stored in snapshots.** Indexes: `{householdId:1,observedAt:-1}`, `{gatewayId:1,observedAt:-1}`, TTL `telemetry_retention_ttl` on `receivedAt` = `TELEMETRY_RETENTION_DAYS` (default 30), created/updated at startup.

### `networkDevices`
`householdId`, `gatewayId`, `macKey` (HMAC-SHA256 with `DEVICE_ID_PEPPER`), `mac`, `ipv4`, `hostname`, `connection`, `band`, `signalDbm`, `online`, `label`, `category`, `categorySource` (`user`/`unclassified`), `source` (`measured`/`reported_by_router`/`simulated`), `firstSeenAt`, `lastSeenAt`.
Indexes: `{gatewayId:1,macKey:1}` unique, `{householdId:1,online:-1,lastSeenAt:-1}`.
Access: MAC shown in full only to roles with `devices.read_identifiers` (owner, admin); masked otherwise. Retention: kept while the gateway exists; **no automatic purge of long-absent devices yet** (tracked in KNOWN_LIMITATIONS).

### `auditEvents`
`at`, `householdId?`, `actorType` (`user|gateway|system`), `actorId`, `actorLabel`, `action`, `targetType`, `targetId`, `outcome` (`success|denied|failure`), `requestId`, `ip`, `metadata`.
Indexes: `{householdId:1,at:-1}`, `{actorId:1,at:-1}`. The application only inserts. Retention policy: 1 year (operational; TTL not yet applied — see KNOWN_LIMITATIONS).

## Planned collections
`invitations`, `diagnosticJobs`, `diagnosticResults`, `gatewayCommands`, `commandResults`, `notifications`, `userPreferences`, `supportSessions`, `featureFlags`, `routers` (compatibility registry), `deviceObservations` (presence history). None exist in code yet.

## Never stored
Router admin passwords, Wi-Fi passwords, gateway private keys, raw refresh tokens, raw enrollment codes, Firebase service-account credentials.
