# Security hardening

What is configured in code, and what an operator must configure at deployment.

## Implemented in code

| Area | Control | Where |
|---|---|---|
| HTTP headers | helmet (HSTS in production, no-sniff, frame denial, referrer policy); `x-powered-by` off | `server/src/app.ts` |
| CORS | Exact-origin allow-list from `CORS_ORIGINS`, credentials allowed only for those | `app.ts` |
| Body limits | JSON bodies capped at 256 KB | `app.ts` |
| Validation | Zod schemas on every body, query and path ID; unknown fields rejected where it matters (commands, telemetry) | `packages/contracts`, `middleware/validate.ts` |
| Injection | Mongoose with `strictQuery`, ObjectId parsing on IDs, no string-built queries, no `$where` | server-wide |
| XSS | React escaping; no `dangerouslySetInnerHTML`; device names and labels rendered as text | web |
| CSRF | Refresh cookie is httpOnly, path-scoped to `/api/v1/auth`, SameSite; state-changing auth routes require the `X-HL-Client` header (not sendable cross-site without CORS approval); API calls use bearer tokens, not cookies | server and web |
| Passwords | scrypt, 12-character minimum, lockout after repeated failures | auth module |
| Tokens | 15-min access JWT pinned to HS256 with issuer/audience checks; rotating refresh tokens with reuse detection; token version for instant revocation | auth module |
| Rate limits | Per-route limits (see [AUTHENTICATION.md](AUTHENTICATION.md) and [GATEWAY_PROTOCOL.md](GATEWAY_PROTOCOL.md)) | `app.ts` |
| Tenant isolation | `requireHousehold` on every household route; every query filters by household ID; non-members get 404 | `middleware/household-access.ts` |
| Gateway auth | Ed25519 signatures, ±5 min, nonce store, revocation, key rotation with proof of possession | gateways module, agent |
| Commands | Server and agent allowlists, strict params, confirmation for disruptive actions, audit | [COMMAND_SECURITY.md](COMMAND_SECURITY.md) |
| Errors | Uniform `{error:{code,message,requestId}}`; stack traces never sent | `middleware/errors.ts` |
| Logging | Redacts auth headers, cookies, passwords, tokens, pairing codes | `infrastructure/logger.ts` |
| Configuration guards | JWT secret must be ≥ 32 characters; in production the server refuses to start with the placeholder secret, `ALLOW_DEV_GATEWAYS=true` or `MAIL_PROVIDER=dev-outbox`; it always refuses `ENABLE_GENERAL_PAYMENTS=true` | `config/env.ts` |
| Mobile storage | Android Keystore (AES-GCM), backup disabled; iOS Keychain this-device-only; cached responses only, cleared at sign-out | mobile apps |
| Mobile transport | Android release requires HTTPS (network security config, cleartext only in debug to the emulator host); iOS default ATS | mobile apps |
| Agent | No listening sockets, HTTPS only (plain HTTP only to localhost), key files 0600, bounded reads, memory limit, only `ubus` executed with allowlisted arguments | `gateway/` |

## Deployment checklist

* Generate `JWT_ACCESS_SECRET` and `DEVICE_ID_PEPPER` with at least 32 random
  bytes each (`openssl rand -base64 48`); store them only in the host's secret
  store.
* `NODE_ENV=production`, `ALLOW_DEV_GATEWAYS=false`,
  `ENABLE_GENERAL_PAYMENTS=false`, `VITE_ENABLE_PAYMENTS=false`.
* `CORS_ORIGINS` = the exact web origin(s). `COOKIE_SAMESITE=none` only if the
  web app and API are on different sites (requires HTTPS).
* MongoDB Atlas: a database user limited to the Home Link database; IP access
  list restricted to the API host's egress where the plan allows.
* Serve the API over HTTPS only (Render provides TLS).
* Run `npm audit --omit=dev` and `govulncheck ./...` before each release.
* Grant platform roles only with the CLI, to named people, and review the list
  regularly (`/api/v1/admin/users?platformRole=…`).

## Not implemented

* Multi-factor authentication.
* Web Application Firewall, bot protection.
* Mutual TLS for gateways (Ed25519 request signing is used instead; see
  [DECISION_LOG.md](DECISION_LOG.md)).
* Signed agent update channel.
* Independent penetration test.
