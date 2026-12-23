# Admin guide (platform operators)

**Status: the administrative portal is not implemented.** There are no platform-admin roles or endpoints in v0.1.0, and therefore no operator access to household data through the application.

Until it exists, operational tasks are performed directly by authorised engineers following [OPERATIONS_RUNBOOK.md](OPERATIONS_RUNBOOK.md), with every database intervention recorded in the incident or change log.

## Design constraints for the portal (agreed)
- Platform roles: platform owner, platform administrator, security administrator, support agent.
- No default access to household network data; support access requires a household-owner-granted, time-limited, audited support session.
- Modules (from the blueprint): overview, customers, households, gateway inventory and connection status, device inventory (aggregate), router compatibility registry, agent versions, roles, security events, command history, failed operations, support cases, notifications, system health, feature flags, rate-limit monitoring, audit logs, retention management, configuration.
