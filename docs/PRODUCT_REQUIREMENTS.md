# Product requirements

Source: *ArungaStudio Home Link — Full-Stack Product & Launch Blueprint* and the master engineering prompt (2026-12-23).

## Vision
A secure companion that lets homeowners and authorised household members understand, monitor and manage their home network remotely, through an authorised gateway — distinguishing clearly between what is observed, what is inferred, what hardware supports, and what is simulated.

## Users
- **Household owner** — pairs gateways, manages members and settings, sees everything in their household.
- **Administrator, network manager, member, guest** — delegated, scoped access ([RBAC_MATRIX.md](RBAC_MATRIX.md)).
- **Platform operators** (support, admin) — run the service; no access to household network data ([ADMIN_GUIDE.md](ADMIN_GUIDE.md)).

## Requirements and status

Labels: **VERIFIED** (implemented and tested), **IMPLEMENTED, NOT VERIFIED**,
**BLOCKED** (external dependency), **NOT STARTED**. "Live E2E" means
`scripts/e2e-journeys.mjs` against a running API with the real agent
(development adapter).

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| R1 | Register, sign in, sign out, sign out everywhere, sessions | VERIFIED | API tests, live E2E, browser run |
| R2 | Refresh rotation and reuse detection; lockout | VERIFIED | API tests, live E2E |
| R3 | Password change; password reset and email verification tokens | VERIFIED (tokens); delivery BLOCKED | API tests with dev outbox; no email provider |
| R4 | Create, rename, switch, transfer, delete household | VERIFIED | API tests, browser run |
| R5 | Invitations, roles, removal, leaving | VERIFIED | API tests, live E2E, browser run |
| R6 | Server-side RBAC (5 roles) and tenant isolation | VERIFIED | API tests, live E2E |
| R7 | Pair, rename, remove gateways; key rotation; revoked gateway rejected | VERIFIED (software) | API + Go tests, live E2E |
| R8 | Gateway status, heartbeat, versions, update status | VERIFIED (software) | API tests, live E2E |
| R9 | Device inventory, labels, categories, privacy controls; no false identification | VERIFIED (simulated data) | API tests, live E2E |
| R10 | Continuous internet, DNS, latency, loss measurements | VERIFIED from a PC; router BLOCKED | Live agent on this PC |
| R11 | Explainable health score | VERIFIED | Contract tests, live E2E |
| R12 | History, incidents, network summary | VERIFIED | API tests, browser run |
| R13 | Activity / audit history | VERIFIED | API tests |
| R14 | On-demand diagnostics | VERIFIED (development adapter) | Live E2E, browser run |
| R15 | Allowlisted gateway commands incl. confirmed restart | VERIFIED (development adapter) | API + Go tests, live E2E, browser run |
| R16 | In-app notifications, preferences, rate control | VERIFIED | API tests, live E2E |
| R17 | Email / push delivery | BLOCKED | Provider credentials |
| R18 | Platform admin console | VERIFIED (API), browser-checked | API tests, browser run |
| R19 | Data export and account deletion | VERIFIED | API tests, live E2E |
| R20 | Retention (TTL on all time-based data) | IMPLEMENTED, NOT VERIFIED | Indexes created; expiry not observed over time |
| R21 | Rule-based troubleshooting; AI unavailable | VERIFIED | Contract tests, live E2E |
| R22 | Web app: all workflows, light/dark/system, reduced motion, keyboard | IMPLEMENTED; partly verified | Component tests, manual browser run; no automated a11y audit |
| R23 | Android app | see [ANDROID_DEVELOPMENT.md](ANDROID_DEVELOPMENT.md) | |
| R24 | iOS app | VERIFIED ON A SIMULATOR | Builds and passes unit and UI tests in CI; never run on an iPhone |
| R25 | OpenWrt hardware support | BLOCKED | Physical router |
| R26 | Deployment | BLOCKED | Approval to deploy |

## Non-goals (v0.x)
Intrusion detection claims, device model identification from MAC/vendor, unrestricted remote shell, exposing router admin interfaces, payments.
