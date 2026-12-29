# Database design

MongoDB (Atlas M0 in production, local `mongod` / `mongodb-memory-server` in
development and tests), accessed through Mongoose 9 with `strictQuery`. All
timestamps are stored as UTC `Date`. Every household-owned document carries
`householdId`, and every household query filters on it (tenant isolation).
Secrets are never stored in plain form: tokens, codes and passwords are hashed;
gateways store only **public** keys.

## Collections

| Collection | Purpose | Key fields | Indexes | Retention / deletion |
|---|---|---|---|---|
| `users` | Accounts | email (unique, lowercase), displayName, passwordHash (scrypt, `select: false`), authProvider, firebaseUid, emailVerifiedAt, platformRole, status, tokenVersion, failedLoginCount, lockedUntil, lastLoginAt | email unique; firebaseUid unique sparse; platformRole | Deleted on account deletion |
| `refreshTokens` | Sessions | userId, tokenHash (SHA-256), family, rotatedAt, revokedAt, expiresAt, userAgent, lastUsedAt | tokenHash unique; family; (userId, revokedAt) | TTL at `expiresAt`; deleted with the user |
| `authTokens` | Email verification / password reset | userId, purpose, tokenHash, expiresAt, usedAt | tokenHash unique; (userId, purpose) | TTL at `expiresAt` |
| `households` | Household | name, timezone, ownerId, status (active, deleted), deletedAt | ownerId; (status, createdAt) | On deletion the record is marked `deleted` and its network data is erased (see below); the record itself, with its name, is kept |
| `householdMembers` | Membership and role | householdId, userId, role, status, joinedAt, removedAt | (householdId, userId) unique; (userId, status) | Marked `removed` on household deletion, member removal or account deletion |
| `householdInvitations` | Invitations | householdId, tokenHash, role, email?, createdBy, expiresAt, acceptedAt, revokedAt | tokenHash unique; (householdId, createdAt) | TTL 30 days after `expiresAt` |
| `gateways` | Gateway identity and status | householdId, name, kind (openwrt, linux, development), publicKey (Ed25519, base64), keyFingerprint, previousKeyFingerprints, keyRotatedAt, agentVersion, platform, capabilities, enrolledBy, lastSeenAt, lastTelemetryAt, bufferedReports, revokedAt, revokedBy | (householdId, revokedAt); publicKey unique; (revokedAt, lastSeenAt) | Revoked, not deleted, on removal or household deletion, so the key can never be reused |
| `gatewayEnrollments` | One-time pairing codes | householdId, codeHash, gatewayName, createdBy, expiresAt, usedAt | codeHash unique | TTL 24 h after `expiresAt` |
| `gatewayNonces` | Replay protection | gatewayId, nonce, expiresAt | (gatewayId, nonce) unique | TTL at `expiresAt` |
| `gatewayCommands` | Command lifecycle | householdId, gatewayId, type, params, status, requestedBy, idempotencyKey, expiresAt, deliveredAt, completedAt, timeoutSec, result, error | (gatewayId, status, createdAt); (householdId, createdAt); (householdId, requestedBy, idempotencyKey) unique partial | TTL 90 days |
| `telemetrySnapshots` | Aggregated health reports (no device identifiers) | householdId, gatewayId, observedAt, receivedAt, internet probes, dns, gateway stats, deviceCounts, sources | (householdId, observedAt); (gatewayId, observedAt) | TTL `TELEMETRY_RETENTION_DAYS` on `receivedAt` |
| `networkDevices` | Device inventory | householdId, gatewayId, macKey (HMAC), mac, ipv4, hostname, connection, band, signalDbm, online, label, category, categorySource, group, ownerLabel, restricted, source, firstSeenAt, lastSeenAt | (gatewayId, macKey) unique; (householdId, online, lastSeenAt); (householdId, group) | TTL `DEVICE_RETENTION_DAYS` on `lastSeenAt`; deleted on household deletion |
| `deviceEvents` | Device presence history | householdId, deviceId, kind, at | (deviceId, at); (householdId, at) | TTL `TELEMETRY_RETENTION_DAYS` |
| `incidents` | Outages and degradations | householdId, gatewayId, kind, open, startedAt, endedAt, peak | one open incident per (gatewayId, kind) — unique partial; (householdId, startedAt) | TTL 180 days on `endedAt`; open incidents never expire. The old index on `startedAt` is dropped at start-up |
| `notifications` | Per-user alerts | userId, householdId, type, severity, title, body, link, dedupeKey, readAt | (userId, dedupeKey) unique; (userId, createdAt); (userId, readAt); householdId | TTL 90 days; deleted with household or account |
| `notificationPreferences` | Per-user, per-household settings | userId, householdId, minSeverity, mutedTypes | (userId, householdId) unique | Deleted with account |
| `auditEvents` | Security and activity log | at, actorType, actorId, actorLabel, householdId, action, targetType, targetId, outcome, ip, requestId, metadata | (householdId, at); (actorId, at) | TTL `AUDIT_RETENTION_DAYS` |

Configurable TTLs (`telemetry_retention_ttl`, `device_event_retention_ttl`,
`device_retention_ttl`, `audit_retention_ttl`) are created or updated with
`collMod` on every server start (`ensureRetentionIndexes`), so changing the
environment variable changes retention.

## Household deletion (`deleteHouseholdData`)

Erases devices, telemetry, device events, incidents, commands, pairing codes,
invitations, notifications and preferences; revokes gateways; marks
memberships removed; marks the household `deleted`. Kept: the household record
(name, time zone), revoked gateway records, removed memberships and audit
events (until audit retention). See [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Relationships

```mermaid
erDiagram
  users ||--o{ householdMembers : has
  households ||--o{ householdMembers : has
  households ||--o{ householdInvitations : issues
  households ||--o{ gateways : owns
  gateways ||--o{ telemetrySnapshots : reports
  gateways ||--o{ networkDevices : sees
  networkDevices ||--o{ deviceEvents : logs
  gateways ||--o{ gatewayCommands : receives
  gateways ||--o{ incidents : raises
  users ||--o{ notifications : receives
  users ||--o{ refreshTokens : holds
```

## Access rules

* Household data is reachable only through `/households/:householdId/…` routes
  guarded by `requireHousehold(permission)`.
* Gateways can write only their own telemetry, heartbeats and command results
  (gateway ID comes from the verified signature, never from the body).
* Platform admin routes read only users, household names/counts, gateway
  metadata and audit events — never telemetry, devices or commands.

## Schema evolution

No migration framework is used yet. Changes so far are additive (new optional
fields, new collections, new indexes), which Mongoose and MongoDB handle without
migration. Before any change that renames or removes fields, add a versioned,
idempotent migration script under `server/src/cli/` and record it in
[DECISION_LOG.md](DECISION_LOG.md).
