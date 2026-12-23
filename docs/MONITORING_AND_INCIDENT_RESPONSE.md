# Monitoring and incident response

## Monitoring (what exists)

| Signal | Where |
|---|---|
| Liveness / readiness | `GET /health/live`, `GET /health/ready` (database ping). Point Render's health check at `/health/ready`. |
| Counters since start | Admin console overview: requests, client and server errors, auth failures, rate-limited requests, rejected gateway signatures |
| Background jobs | Admin console: last run, duration, failures, last error |
| Security events | Admin console audit view: lockouts, permission denials, revoked or replayed gateway requests, admin actions |
| Logs | pino JSON on stdout (Render log stream), each line with a request ID matching `x-request-id` |

Not in place: external uptime monitoring, alerting to operators, log
retention outside Render. Free options (for example an uptime pinger) need an
account and approval.

## Incident response

1. **Detect & record** — open an incident note with time (UTC), reporter, symptoms, affected households/gateways. Preserve logs and relevant `auditEvents`.
2. **Triage severity** — *Critical*: cross-household data exposure, credential/secret leak, gateway key compromise at scale. *High*: single-household exposure, auth bypass. *Medium/Low*: availability or minor issues.
3. **Contain** — revoke affected gateways; bump affected users' `tokenVersion` (sign out everywhere) and revoke refresh families; rotate `JWT_ACCESS_SECRET` if token forgery is suspected; restrict Atlas network access; take the API offline if tenant isolation is broken.
4. **Eradicate & recover** — fix, add a regression test, deploy, verify.
5. **Notify** — under the Kenya Data Protection Act, 2019, notify the Data Commissioner within 72 hours of becoming aware of a personal-data breach with real risk of harm, and affected data subjects without undue delay where required. Coordinate wording with ArungaStudio leadership and counsel.
6. **Review** — blameless post-incident review within 5 working days; update SECURITY_THREAT_MODEL and this runbook.
