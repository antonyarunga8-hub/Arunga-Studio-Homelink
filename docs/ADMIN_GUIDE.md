# Admin guide (platform operators)

The admin console is at **`/admin`** in the web app. It is visible only to
accounts with a platform role. Household roles (owner, administrator…) have
nothing to do with platform roles.

## Granting access

There is no API or UI for granting platform roles. On a machine with the
server's environment:

```bash
npm run admin:grant -w server -- person@example.com support   # or admin, or none to remove
```

This signs the person out everywhere (token version bump) so the new role
applies at next sign-in, and writes an `admin.platform_role.set` audit event.
Keep the list of operators short and review it regularly.

## What each role can do

| Console section | support | admin |
|---|:-:|:-:|
| Overview: service health, database state, uptime, memory, request/error/rate-limit/signature-rejection counters, user/household/gateway counts, open incidents, queued and failed commands, security events (24 h), read-only configuration | ✓ | ✓ |
| Users: search by email/name, status, last login, household count | ✓ | ✓ |
| Disable / re-enable a user (reason required; disabling signs them out everywhere) | | ✓ |
| Households: name, member and gateway counts, created date | ✓ | ✓ |
| Gateways: kind, agent version, last seen, status, update availability | ✓ | ✓ |
| Security and audit events across the platform | ✓ | ✓ |
| Background jobs: status, last result and error | ✓ | ✓ |
| Run a job now | | ✓ |

## What operators cannot see

Device inventories, MAC addresses, hostnames, telemetry, incidents and command
results are **not** exposed to platform roles. Searching users is itself
audited (`admin.users.search`, query length only). If a household asks for
support with its network, an owner or administrator can invite the support
person to the household as a **guest** for the duration, then remove them.

## Every admin action is audited

`admin.user.disable`, `admin.user.enable`, `admin.job.run`,
`admin.users.search`, `admin.platform_role.set`. Admin routes are rate-limited
to 120 requests per minute per IP.
