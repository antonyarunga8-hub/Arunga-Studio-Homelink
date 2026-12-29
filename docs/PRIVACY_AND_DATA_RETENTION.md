# Privacy and data retention

This describes what the code does. It is an engineering record, **not legal
advice**. Kenya-specific obligations are in
[DATA_PROTECTION_KENYA.md](DATA_PROTECTION_KENYA.md).

## Principles applied

* **Collect only what the feature needs.** No traffic contents, no browsing
  history, no port scans, no device fingerprinting, no vendor lookups from MAC
  addresses.
* **Household data belongs to the household.** Platform operators cannot read
  devices, telemetry or commands (see [RBAC_MATRIX.md](RBAC_MATRIX.md)).
* **Everything has an expiry.** Each collection below has a TTL index or is
  deleted with its owner.

## Data inventory

| Data | Purpose | Collection | Retention | Access |
|---|---|---|---|---|
| Email, display name, password hash (scrypt), email-verified flag, last login, failed-login counter | Account, sign-in, lockout | `users` | Until account deletion | The user; operators see email, name, status |
| Refresh-token hashes, user agent, last use | Sessions | `refreshTokens` | TTL at expiry (≤ 30 days) | The user (session list) |
| Verification and reset token hashes | Email verification, password reset | `authTokens` | TTL at expiry (48 h / 30 min) | System |
| Household name, time zone | Service | `households` | The record (name) is kept, marked deleted, after household deletion | Members |
| Memberships (role, status) | Access control | `householdMembers` | Until household deletion | Members (emails only to `members.manage`) |
| Invitations (token hash, role, optional email) | Joining | `householdInvitations` | TTL 30 days after expiry | Inviting roles |
| Device MAC (raw, plus keyed hash), IP, hostname, connection type, signal, first/last seen, user labels | Show what is on the network (core purpose) | `networkDevices` | TTL **90 days after last seen** (`DEVICE_RETENTION_DAYS`); deleted with the household | Members; full MAC only to `devices.read_identifiers`; private devices hidden from lower roles |
| Device online/offline events | Device history | `deviceEvents` | `TELEMETRY_RETENTION_DAYS` (30) | Members |
| Aggregated telemetry (probe results, latency, loss, DNS, gateway load/memory, device counts) — no device identifiers | Health and history | `telemetrySnapshots` | `TELEMETRY_RETENTION_DAYS` (30) | Members |
| Incidents | Outage history | `incidents` | 180 days after they end | Members |
| Gateway public key, fingerprint, platform, versions, capabilities | Gateway identity | `gateways` | Until removed; key revoked on removal | Members |
| Pairing codes (hash) | Pairing | `gatewayEnrollments` | TTL 24 h after expiry | System |
| Request nonces | Replay protection | `gatewayNonces` | TTL at expiry (minutes) | System |
| Commands and results | Gateway actions | `gatewayCommands` | 90 days | Members with `gateways.read` |
| Notifications, preferences | Alerts | `notifications`, `notificationPreferences` | 90 days; deleted with the household or account | The recipient |
| Audit events (actor, action, outcome, IP address) | Security and accountability | `auditEvents` | `AUDIT_RETENTION_DAYS` (365) | Household roles with `audit.read` for that household; operators for security events |

Logs (pino) record request IDs, routes, status codes and timings. Passwords,
tokens, keys, `Authorization` and `Cookie` headers and request bodies are not
logged (redaction list in `server/src/infrastructure/logger.ts`).

## User rights, self-service

| Right | How |
|---|---|
| Access / portability | **Download my data** (web Account page; Android and iOS Account screens) → `GET /api/v1/account/export`, a JSON file with profile, memberships, notification preferences, notifications, active sessions, invitations created and up to 5,000 activity events. Household network data is not included because it belongs to the household; members can see it in the app. |
| Correction | Edit display name; devices can be renamed by permitted roles. |
| Deletion | **Delete account** → `POST /api/v1/account/delete` with password and `DELETE`. Blocked (409) if the user owns a household that has other members: transfer ownership first. Households the user owns alone are deleted with everything in them. Sessions, tokens, notifications and preferences are deleted; notifications already sent to other members can still show the name until their 90 days end; audit entries remain until their retention ends but are relabelled `deleted-user` with IP removed. |
| Leave a household | Members page → Leave. |
| Remove a device | A permitted member can remove it in the web app; its name, settings and history are deleted. If it is still connected it is found again as a new device. |
| Object to monitoring of a device | A permitted member can mark a device private; owners can remove the gateway. |

## Transparency to other people at home

Pairing screens on web, Android and iOS tell the person pairing that household
members will see devices used by other people at home, and to use Home Link
only on networks they are responsible for.

## Verification

Export and deletion: server integration tests (including owner-transfer
blocking and audit relabelling). TTL indexes are created at start-up; actual
expiry by MongoDB has not been observed over real time periods and there is no
automated test of the configured TTL values yet.
