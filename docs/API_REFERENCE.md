# API reference (v1)

* Machine-readable: [OPENAPI.yaml](OPENAPI.yaml), with request schemas generated from the Zod contracts.
* The table below is generated from `server/src/openapi.ts`; `server/test/openapi.test.ts`
  fails if a route exists in code but not here (or the reverse), or if either file is stale.
  Regenerate with `npm run openapi -w server`.

## Conventions

| Topic | Rule |
|---|---|
| Base paths | `/api/v1/auth`, `/api/v1/home-link`, `/api/v1/admin`, `/gateway-api/v1` |
| Auth | `Authorization: Bearer <access token>` (15 min). Refresh with the `hl_refresh` cookie (web) or `refreshToken` body field (native). See [AUTHENTICATION.md](AUTHENTICATION.md). |
| Errors | `{ "error": { "code": "forbidden", "message": "…", "requestId": "…", "details": … } }` |
| Correlation | Every response has `x-request-id`; clients may send one (`^[A-Za-z0-9-]{8,64}$`). |
| Tenant isolation | Household routes answer **404** to non-members, **403** to members lacking the permission. |
| Validation | Unknown body fields are rejected (400 `validation_failed`). IDs must be 24-hex ObjectIds. |
| Pagination | Cursor style: `limit` plus `before=<ISO time>` of the last item. |
| Idempotency | `Idempotency-Key` on command creation. |
| Rate limits | 300/min/IP for `/api/v1/home-link`, 120/min/IP for admin and gateway APIs, plus the per-route limits shown. 429 `rate_limited`. |
| Time | All timestamps are UTC ISO-8601. |

## Endpoints

<!-- generated:routes:start -->
### Health

| Method | Path | Purpose | Auth | Permission | Success | Errors | Audit |
|---|---|---|---|---|---|---|---|
| GET | `/health/live` | Liveness (process is running) | none | — | 200 | — | — |
| GET | `/health/ready` | Readiness (database answers a ping); 503 when not ready | none | — | 200 | 503 | — |
| GET | `/health` | Alias of /health/ready | none | — | 200 | 503 | — |

### Authentication — `/api/v1/auth` (header `X-HL-Client: web | native` required)

| Method | Path | Purpose | Auth | Permission | Success | Errors | Audit |
|---|---|---|---|---|---|---|---|
| POST | `/api/v1/auth/register` | Create a local account | none | — | 201 | 400, 409, 429 | `auth.register` |
| POST | `/api/v1/auth/login` | Sign in; locks the account after repeated failures | none | — | 200 | 400, 401, 429 | `auth.login, auth.lockout` |
| POST | `/api/v1/auth/refresh` | Rotate the refresh token (cookie for web, body for native); reuse revokes the session | refresh token | — | 200 | 401, 429 | — |
| POST | `/api/v1/auth/logout` | Revoke the current session | refresh token | — | 204 | — | `auth.logout` |
| GET | `/api/v1/auth/me` | Current user | bearer | — | 200 | 401 | — |
| PATCH | `/api/v1/auth/me` | Update display name | bearer | — | 200 | 400, 401 | `account.profile.update` |
| POST | `/api/v1/auth/password/change` | Change password; revokes other sessions and returns new tokens | bearer | — | 200 | 400, 401, 429 | `auth.password_change` |
| POST | `/api/v1/auth/password/reset/request` | Request a reset token; always 202 whether or not the account exists | none | — | 202 | 429 | `auth.password_reset.request` |
| POST | `/api/v1/auth/password/reset/confirm` | Set a new password with a reset token; revokes all sessions | none | — | 204 | 400, 429 | `auth.password_reset.complete` |
| POST | `/api/v1/auth/email/verify/request` | Send a verification token (200 if already verified); reports whether email delivery is available | bearer | — | 202 | 401, 429 | — |
| POST | `/api/v1/auth/email/verify/confirm` | Confirm email with a token | none | — | 204 | 400, 429 | `auth.email_verified` |
| GET | `/api/v1/auth/sessions` | List active sessions | bearer | — | 200 | 401 | — |
| DELETE | `/api/v1/auth/sessions/:sessionId` | Revoke one session | bearer | — | 204 | 401, 404 | `auth.session.revoke` |
| POST | `/api/v1/auth/sessions/revoke-all` | Sign out everywhere | bearer | — | 204 | 401 | `auth.revoke_all_sessions` |

### Account

| Method | Path | Purpose | Auth | Permission | Success | Errors | Audit |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/home-link/account/export` | Download personal data as JSON | bearer | — | 200 | 429 | `account.export` |
| POST | `/api/v1/home-link/account/delete` | Delete the account (password + "DELETE"); 409 if owning a shared household | bearer | — | 204 | 400, 409, 429 | `account.delete` |

### Households, monitoring and activity

| Method | Path | Purpose | Auth | Permission | Success | Errors | Audit |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/home-link/households` | Households the caller belongs to, with the caller's role | bearer | — | 200 | — | — |
| POST | `/api/v1/home-link/households` | Create a household (caller becomes owner) | bearer | — | 201 | 400 | `household.create` |
| GET | `/api/v1/home-link/households/:householdId` | Household details | bearer | `household.read` | 200 | 404 | — |
| PATCH | `/api/v1/home-link/households/:householdId` | Rename or change time zone | bearer | `household.update` | 200 | 400, 403, 404 | `household.update` |
| DELETE | `/api/v1/home-link/households/:householdId` | Delete the household and its data (type the name to confirm) | bearer | `household.delete` | 204 | 400, 403, 404 | `household.delete` |
| POST | `/api/v1/home-link/households/:householdId/transfer-ownership` | Transfer ownership to an active member | bearer | `household.transfer` | 204 | 400, 403, 404 | `household.transfer_ownership` |
| GET | `/api/v1/home-link/households/:householdId/overview` | Health, latest telemetry, gateways and counts | bearer | `network.read` | 200 | 404 | — |
| GET | `/api/v1/home-link/households/:householdId/network/summary` | Availability, latency and last checks over a window | bearer | `network.read` | 200 | 404 | — |
| GET | `/api/v1/home-link/households/:householdId/incidents` | Outage and degradation incidents | bearer | `network.read` | 200 | 404 | — |
| GET | `/api/v1/home-link/households/:householdId/telemetry` | Telemetry history, downsampled over the whole window | bearer | `telemetry.read` | 200 | 404 | — |
| GET | `/api/v1/home-link/households/:householdId/troubleshoot` | Rule-based troubleshooting report (no AI) | bearer | `network.read` | 200 | 404 | — |
| GET | `/api/v1/home-link/households/:householdId/audit` | Household activity log | bearer | `audit.read` | 200 | 403, 404 | — |

### Members and invitations

| Method | Path | Purpose | Auth | Permission | Success | Errors | Audit |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/home-link/households/:householdId/members` | Members (emails only for members.manage) | bearer | `members.read` | 200 | 403, 404 | — |
| PATCH | `/api/v1/home-link/households/:householdId/members/:userId` | Change a lower-ranked member’s role | bearer | `members.manage` | 204 | 400, 403, 404 | `member.role_change` |
| DELETE | `/api/v1/home-link/households/:householdId/members/:userId` | Remove a lower-ranked member, or leave (own user ID); owner gets 409 | bearer | `household.read` | 204 | 403, 404, 409 | `member.remove or member.leave` |
| GET | `/api/v1/home-link/households/:householdId/invitations` | Pending invitations | bearer | `members.invite` | 200 | 403, 404 | — |
| POST | `/api/v1/home-link/households/:householdId/invitations` | Create an invitation; the token is returned once | bearer | `members.invite` | 201 | 400, 403, 404, 409, 429 | `invitation.create` |
| DELETE | `/api/v1/home-link/households/:householdId/invitations/:invitationId` | Revoke an invitation | bearer | `members.invite` | 204 | 403, 404 | `invitation.revoke` |
| POST | `/api/v1/home-link/invitations/preview` | Show household, role and expiry for a token | bearer | — | 200 | 400, 404, 429 | — |
| POST | `/api/v1/home-link/invitations/accept` | Join a household | bearer | — | 200 | 400, 403, 404, 409, 429 | `invitation.accept` |

### Gateways and commands

| Method | Path | Purpose | Auth | Permission | Success | Errors | Audit |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/home-link/households/:householdId/gateways` | Gateways with status, versions and capabilities | bearer | `gateways.read` | 200 | 404 | — |
| GET | `/api/v1/home-link/households/:householdId/gateways/:gatewayId` | One gateway | bearer | `gateways.read` | 200 | 404 | — |
| PATCH | `/api/v1/home-link/households/:householdId/gateways/:gatewayId` | Rename a gateway | bearer | `gateways.manage` | 200 | 400, 403, 404 | `gateway.rename` |
| DELETE | `/api/v1/home-link/households/:householdId/gateways/:gatewayId` | Remove a gateway and revoke its key | bearer | `gateways.remove` | 200 | 403, 404 | `gateway.revoke` |
| POST | `/api/v1/home-link/households/:householdId/gateways/enrollments` | Create a one-time pairing code (15 min) | bearer | `gateways.enroll` | 201 | 400, 403, 404 | `gateway.enrollment.create` |
| POST | `/api/v1/home-link/households/:householdId/gateways/:gatewayId/commands` | Queue an allowlisted command; per-type permission checked; disruptive commands need confirm (428); 200 when an Idempotency-Key replays an existing command | bearer | `gateways.read + per-command permission` | 202 | 400, 403, 404, 409, 428 | `command.queue` |
| GET | `/api/v1/home-link/households/:householdId/commands` | Command history | bearer | `gateways.read` | 200 | 404 | — |
| GET | `/api/v1/home-link/households/:householdId/commands/:commandId` | One command with result | bearer | `gateways.read` | 200 | 404 | — |
| POST | `/api/v1/home-link/households/:householdId/commands/:commandId/cancel` | Cancel a queued command (own, or any with commands.run) | bearer | `gateways.read` | 200 | 404 | `command.cancel` |

### Devices

| Method | Path | Purpose | Auth | Permission | Success | Errors | Audit |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/home-link/households/:householdId/devices` | Device inventory with filters | bearer | `devices.read` | 200 | 404 | — |
| GET | `/api/v1/home-link/households/:householdId/devices/:deviceId` | Device detail with recent events | bearer | `devices.read` | 200 | 404 | — |
| PATCH | `/api/v1/home-link/households/:householdId/devices/:deviceId` | Name, category, group, owner label, private flag | bearer | `devices.update` | 200 | 400, 403, 404 | `device.update` |
| DELETE | `/api/v1/home-link/households/:householdId/devices/:deviceId` | Forget a device and its history (it reappears if still connected) | bearer | `devices.update` | 204 | 403, 404 | `device.remove` |

### Notifications

| Method | Path | Purpose | Auth | Permission | Success | Errors | Audit |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/home-link/notifications` | Caller's notifications across their households | bearer | — | 200 | — | — |
| POST | `/api/v1/home-link/notifications/:notificationId/read` | Mark one read | bearer | — | 204 | 404 | — |
| POST | `/api/v1/home-link/notifications/read-all` | Mark all read (optionally one household) | bearer | — | 200 | — | — |
| GET | `/api/v1/home-link/households/:householdId/notification-preferences` | Caller's preferences for this household | bearer | `notifications.read` | 200 | 404 | — |
| PUT | `/api/v1/home-link/households/:householdId/notification-preferences` | Set minimum severity and muted types | bearer | `notifications.read` | 200 | 400, 404 | — |

### Platform admin — `/api/v1/admin`

| Method | Path | Purpose | Auth | Permission | Success | Errors | Audit |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/admin/overview` | Service health, counts, metrics, read-only config | platform support | — | 200 | 401, 403, 429 | — |
| GET | `/api/v1/admin/users` | Users (no household data) | platform support | — | 200 | 401, 403 | — |
| PATCH | `/api/v1/admin/users/:userId` | Disable or re-enable a user (reason required) | platform admin | — | 200 | 400, 403, 404 | `admin.user.disable or admin.user.enable` |
| GET | `/api/v1/admin/households` | Households (names and counts only) | platform support | — | 200 | 401, 403 | — |
| GET | `/api/v1/admin/gateways` | Gateway inventory (no telemetry) | platform support | — | 200 | 401, 403 | — |
| GET | `/api/v1/admin/audit` | Security and platform audit events | platform support | — | 200 | 401, 403 | — |
| GET | `/api/v1/admin/jobs` | Background job status | platform support | — | 200 | 401, 403 | — |
| POST | `/api/v1/admin/jobs/:name/run` | Run a background job now | platform admin | — | 200 | 403, 404 | — |

### Gateway machine API — `/gateway-api/v1` (HL1 signatures)

| Method | Path | Purpose | Auth | Permission | Success | Errors | Audit |
|---|---|---|---|---|---|---|---|
| POST | `/gateway-api/v1/enroll` | Pair with a one-time code and register the public key | none | — | 201 | 400, 403, 409, 429 | `gateway.enroll` |
| POST | `/gateway-api/v1/heartbeat` | Liveness, version, capabilities | gateway signature | — | 200 | 400, 401, 403, 429 | — |
| POST | `/gateway-api/v1/telemetry` | Probe results, gateway stats, device inventory | gateway signature | — | 202 | 400, 401, 403, 429 | — |
| POST | `/gateway-api/v1/commands/poll` | Fetch queued commands (marks them delivered) | gateway signature | — | 200 | 401, 403, 429 | `command.delivered` |
| POST | `/gateway-api/v1/commands/:commandId/result` | Report a command result | gateway signature | — | 200 | 400, 401, 403, 404, 409, 429 | `command.result` |
| POST | `/gateway-api/v1/keys/rotate` | Replace the device key (signed with old key, proof from new key) | gateway signature | — | 200 | 400, 401, 403, 409, 429 | `gateway.key_rotated` |

<!-- generated:routes:end -->
