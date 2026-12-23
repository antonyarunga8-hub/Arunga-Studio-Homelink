# Privacy and data protection

Applies the Kenya Data Protection Act, 2019 (DPA) and ODPC guidance as the baseline. This is an engineering summary, **not legal advice**; ArungaStudio must confirm controller registration with the ODPC, lawful bases and any DPIA requirement with qualified counsel before launch.

## Data inventory (as implemented)

| Data | Why | Where | Retention | Who can access |
| --- | --- | --- | --- | --- |
| Email, display name, password hash | Account and sign-in | `users` | Life of account | The user |
| Refresh-token hashes, user agent | Session security | `refreshTokens` | Until expiry (≤ 30 days) | System |
| Household name, timezone, memberships | Service delivery | `households`, `householdMembers` | Life of household | Members |
| Device MAC, IPv4, hostname, connection, signal, presence times | Show what is on the home network (core purpose) | `networkDevices` | While gateway exists (purge of stale devices planned) | Members; full MAC only owner/admin |
| Aggregated telemetry (latency, loss, DNS, counts) — no device identifiers | Health and history | `telemetrySnapshots` | 30 days (TTL, configurable) | Members |
| Gateway public key, platform, versions | Device identity | `gateways` | Life of gateway record | Members |
| Audit events incl. IP address and actor email | Security and accountability | `auditEvents` | 1 year (policy; TTL not yet applied) | Owner/admin of the household |

MACs and hostnames can identify the people in a household and are treated as personal data: minimised (no OUI lookups or fingerprinting), masked for lower roles, never put in telemetry snapshots or logs.

## Data subject rights
Access, correction, deletion and portability must be honoured. **Self-service export and deletion are not implemented yet**; until they are, requests go to ArungaStudio support and are fulfilled manually. Tracked in ROADMAP.

## Cross-border transfer
MongoDB Atlas and Render regions must be recorded at deployment; transfers outside Kenya need DPA section 48–50 safeguards (adequacy or appropriate safeguards/consent).

## Breach handling
See [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md). The DPA requires notifying the Data Commissioner within 72 hours of becoming aware of a breach that poses a real risk, and affected data subjects where required.

## Household members' devices
Owners can see devices used by other people in their home. The product should show a notice to owners at pairing (planned copy) that other household members' devices will be visible and that they are responsible for using this lawfully.
