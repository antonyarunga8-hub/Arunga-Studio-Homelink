# Product requirements

Source: *ArungaStudio Home Link — Full-Stack Product & Launch Blueprint* and the master engineering prompt (2026-12-23).

## Vision
A secure companion that lets homeowners and authorised household members understand, monitor and manage their home network remotely, through an authorised gateway — distinguishing clearly between what is observed, what is inferred, what hardware supports, and what is simulated.

## Users
- **Household owner** — pairs gateways, manages members and settings, sees everything in their household.
- **Household admin / member / viewer** — delegated, scoped access (see RBAC_AND_PERMISSIONS).
- **Platform operators** — run the service; no default access to household data (planned).

## Requirements and status

| ID | Requirement | Status |
| --- | --- | --- |
| R1 | Register, sign in, sign out, sign out everywhere | Implemented and tested |
| R2 | Password recovery | Not implemented (needs an email provider — external account, requires approval) |
| R3 | Create household; owner role | Implemented and tested |
| R4 | Invite members, change roles, remove members, transfer ownership | Not implemented |
| R5 | Server-side RBAC and tenant isolation | Implemented and tested |
| R6 | Pair a gateway securely; list; remove (revoke) | Implemented and tested (mock gateway) |
| R7 | Gateway status and last-seen; stale detection | Implemented and tested |
| R8 | Device inventory with user labels/categories; no false identification | Implemented and tested |
| R9 | Privacy-aware MAC display | Implemented and tested |
| R10 | Internet reachability, latency, loss, DNS — continuous measurements | Implemented; real measurements from the agent host |
| R11 | Explainable network health score | Implemented and tested |
| R12 | Historical telemetry chart | Implemented but not fully verified (component tests) |
| R13 | Activity / audit history | Implemented and tested |
| R14 | On-demand diagnostics (explicit test runs) | Not implemented |
| R15 | Allowlisted remote management (pause device, restart gateway) | Not implemented |
| R16 | Notifications and preferences | Not implemented |
| R17 | Admin portal | Not implemented |
| R18 | Data export and account deletion | Not implemented |
| R19 | Android app | Not implemented (toolchain unavailable) |
| R20 | iOS app | Not implemented (requires macOS) |
| R21 | Optional AI troubleshooting | Not implemented; requires approval before any external AI dependency |
| R22 | Light/dark/system theme, reduced motion, keyboard and screen-reader support | Implemented but not fully verified (no automated a11y audit yet) |

## Non-goals (v0.x)
Intrusion detection claims, device model identification from MAC/vendor, unrestricted remote shell, exposing router admin interfaces, payments.
