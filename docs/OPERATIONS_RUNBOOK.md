# Operations runbook

Applies once deployed (nothing is deployed yet).

## Health
- `GET /health` → 200 `{status:"ok",database:"up"}`; 503 when MongoDB is disconnected.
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

## Rotating secrets
- `JWT_ACCESS_SECRET`: rotating signs everyone out of access tokens (refresh still works) — safe.
- `DEVICE_ID_PEPPER`: rotating breaks device de-duplication (devices re-appear as new). Requires a re-keying migration — do not rotate casually.
- Compromised gateway key: owner removes the gateway (immediate revocation), then re-pairs.

## Data retention
Telemetry TTL is set from `TELEMETRY_RETENTION_DAYS` on every start. Audit and device retention jobs are not implemented yet.
