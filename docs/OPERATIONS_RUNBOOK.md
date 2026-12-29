# Operations runbook

Applies once deployed (nothing is deployed yet).

## Health
- `GET /health/live` → 200 while the process runs. `GET /health/ready` (alias `/health`) → 200 `{status:"ok",database:"up"}`; 503 when MongoDB is disconnected.
- Admin console (`/admin`) shows counters, job status and security events ([ADMIN_GUIDE.md](ADMIN_GUIDE.md)).
- Logs are JSON (pino) with `req.id`; search by the `x-request-id` a user reports.

## Common situations

| Symptom | Check | Action |
| --- | --- | --- |
| Gateway shows *stale*/*offline* | Agent logs (`cloud request failed`), Render sleeping, clock skew errors (`clock_skew`) | Ensure NTP on gateway; wait for Render wake; verify API URL is HTTPS |
| Agent logs `gateway_revoked` and exits | Gateway was removed in the app | Run `homelink-agent decommission`, create a new code, re-enroll |
| `invalid_enrollment_code` | Code expired (15 min) or used | Generate a new code |
| Users signed out repeatedly | Refresh reuse detection firing (two tabs racing is handled; a proxy replaying requests is not) | Check proxies/CDN not caching `/api/v1/auth/*` |
| 429 responses | Rate limiter | Expected under abuse; adjust limits only with review |
| Startup fails with "Invalid environment configuration" | Message lists each variable | Fix the variable; never disable guards |
| User locked out | `auth.lockout` in admin audit | Wait `LOGIN_LOCKOUT_MINUTES` or use password reset (once email exists). Re-enabling a disabled user also clears the lockout. |
| Devices show *not confirmed* | Agent log `device list unavailable` | The agent cannot read the router's device tables; check it runs as root on the router |
| Commands stay *queued* then *expired* | Gateway offline or old agent (< 0.2.0 has no command support) | Check gateway status and version |
| A job shows failures | Admin console → Jobs, last error | Fix cause; *Run now* (admin) to retry |

## Rotating secrets
- `JWT_ACCESS_SECRET`: rotating signs everyone out of access tokens (refresh still works) — safe.
- `DEVICE_ID_PEPPER`: rotating breaks device de-duplication (devices re-appear as new). Requires a re-keying migration — do not rotate casually.
- Compromised gateway key: owner removes the gateway (immediate revocation), then re-pairs.

## Data retention
TTL indexes for telemetry, device events, devices and audit events are set from `TELEMETRY_RETENTION_DAYS`, `DEVICE_RETENTION_DAYS` and `AUDIT_RETENTION_DAYS` on every start; other collections have fixed TTLs ([DATABASE_DESIGN.md](DATABASE_DESIGN.md)).
