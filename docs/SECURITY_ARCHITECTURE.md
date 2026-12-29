# Security architecture

Controls implemented on the `phase-2/platform` branch, with where they live. Configuration and deployment hardening: [SECURITY_HARDENING.md](SECURITY_HARDENING.md).

## Identity and sessions
- Passwords: scrypt (N=2^15, r=8, p=1), 12–128 chars; login always runs scrypt (dummy hash for unknown emails) to avoid user enumeration by timing. `server/src/lib/crypto.ts`
- Access tokens: HS256 JWT, 15 min, issuer + audience checked, algorithm pinned. User and `tokenVersion` re-loaded on every request, so disabling a user or "sign out everywhere" is immediate. `server/src/middleware/authenticate.ts`
- Refresh tokens: 384-bit random, stored as SHA-256, rotated on every use, atomic claim against races, reuse of a rotated token revokes the family. `server/src/modules/auth/auth.service.ts`
- Web stores the refresh token only in an `httpOnly` cookie scoped to `/api/v1/auth` (`Secure` in production, `SameSite` configurable); the access token lives in memory only.
- CSRF: cookie-bearing endpoints require the `X-HL-Client` custom header, which forces a CORS preflight; CORS allows only configured origins.
- Per-account lockout after `LOGIN_LOCKOUT_THRESHOLD` failures for `LOGIN_LOCKOUT_MINUTES`, audited as `auth.lockout`.
- Password change and reset revoke sessions; reset and verification tokens are single-use and stored hashed.
- Native clients keep refresh tokens in the Android Keystore / iOS Keychain ([AUTHENTICATION.md](AUTHENTICATION.md)).
- Firebase option verifies ID tokens with revocation checks and requires a verified email.

## Authorisation and tenant isolation
- Server-side RBAC table in `packages/contracts/src/rbac.ts`; enforced by `requireHousehold(permission)` on every household route.
- Non-members get 404 (no ID enumeration); members without permission get 403 and an audit event.
- Every query filters by the resolved `householdId`; cross-tenant access is covered by integration tests (`server/test/vertical-slice.test.ts`, `server/test/phase2.test.ts`).
- MACs masked for roles without `devices.read_identifiers`; private devices hidden from lower roles.
- Role changes and removals follow rank rules; ownership moves only by explicit transfer ([RBAC_MATRIX.md](RBAC_MATRIX.md)).
- Platform roles are separate from household roles and expose no household network data.

## Gateway trust
- Device-generated Ed25519 keys; only the public key leaves the device.
- One-time, 15-minute, hashed pairing codes (≈60 bits), single use via atomic update, rate-limited.
- Every request signed over method, path, timestamp, nonce and body hash; ±5 min window; nonces stored with a unique index after signature verification.
- Revocation is immediate (checked per request).
- Development gateways refused when `ALLOW_DEV_GATEWAYS=false`; configuration refuses to start in production with it enabled.
- Data-source policy prevents simulated data from being presented as router data.
- `ubus` execution limited to an argument allowlist; no shell.
- Cloud-originated commands limited to a fixed allowlist checked on both server and agent ([COMMAND_SECURITY.md](COMMAND_SECURITY.md)).
- Key rotation every 30 days with proof of possession of the new key.

## Input handling
- Zod `.strict()` schemas on all bodies and queries; unknown fields rejected; ObjectIds validated; 256 kB body limit; malformed JSON → 400.
- React escapes output by default; no `dangerouslySetInnerHTML`. API sends `helmet` headers and a `default-src 'none'` CSP.

## Abuse controls
Rate limits per IP: login 10/15 min, register 10/h, refresh 60/15 min, user API 300/min, gateway API 120/min, enrollment 20/15 min. Production refuses `RATE_LIMIT_DISABLED=true`. Note: the in-memory limiter is per process; multiple instances need a shared store (planned).

## Secrets
- No secrets in the repository; `.env*` ignored, `.env.example` has placeholders; production refuses placeholder secrets.
- Logs redact authorization headers, cookies, signatures, passwords, refresh tokens and enrollment codes.

## Audit
Append-only `auditEvents` for authentication (register, login success/failure, lockout, logout, session revocation, password change/reset, email verification), account export and deletion, household lifecycle, membership and invitations, pairing and gateway lifecycle (enroll, rename, key rotation, offline detection, revocation), device updates and discovery, every command step, permission denials and all admin actions. Retained `AUDIT_RETENTION_DAYS`. Audit write failures are logged, not surfaced to clients.

## Not yet implemented (tracked)
MFA / step-up authentication, distributed rate limiting, mTLS, signed agent updates, CSP for the web host (set at Firebase Hosting), dependency scanning results review, penetration test. See [SECURITY_THREAT_MODEL.md](SECURITY_THREAT_MODEL.md).
