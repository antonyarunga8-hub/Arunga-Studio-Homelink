# ArungaStudio Home Link

Secure home network monitoring, diagnostics and authorised gateway management — an ArungaStudio product.

> **Status: first vertical slice (v0.1.0).** Authentication → household access → gateway pairing → signed telemetry → MongoDB → API → branded web dashboard works end to end and is covered by automated tests. Native Android and iOS apps, the remote command channel, invitations, notifications and the admin portal are **not built yet**. See [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) and the feature status table below. Nothing here has been deployed.

## Repository layout

| Path | What it is |
| --- | --- |
| `packages/contracts` | Shared TypeScript contracts: Zod schemas, RBAC table, gateway protocol (HL1), health scoring |
| `server` | Node.js + Express 5 + MongoDB (Mongoose) API |
| `web` | React 18 + Vite + TypeScript + Tailwind CSS 3 web application |
| `gateway` | Go gateway agent (OpenWrt, generic Linux, and clearly-labelled development adapters) |
| `docs` | Engineering handbook |
| `.github/workflows/ci.yml` | CI: type check, tests, builds, audits, Go vet/test/cross-compile |

Android (`apps/android`) and iOS (`apps/ios`) are planned; see [docs/ROADMAP.md](docs/ROADMAP.md).

## Quick start (local development)

Requirements: Node.js 20.11+ (tested on 26.x), a MongoDB instance (Atlas M0 or local), Go 1.22+ for the agent.

```powershell
npm install
Copy-Item server/.env.example server/.env   # then set MONGODB_URI and the two secrets
npm run dev:server                          # API on http://localhost:4000
npm run dev:web                             # web on http://localhost:5173
```

Pair a development gateway (simulated devices, real internet measurements):

```powershell
cd gateway
go run ./cmd/homelink-agent enroll --api http://localhost:4000 --code XXXX-XXXX-XXXX --adapter development --state ./state
go run ./cmd/homelink-agent run --state ./state
```

Get the code from **Gateways → Pair a gateway** in the web app.

## Checks

```powershell
npm run typecheck
npm test          # contracts unit tests, API integration tests (in-memory MongoDB), web component tests
npm run build
cd gateway; go vet ./...; go test ./...
```

Actual results of the last local run are recorded in [docs/TESTING_STRATEGY.md](docs/TESTING_STRATEGY.md#latest-recorded-results).

## Feature status

| Feature | Status |
| --- | --- |
| Email/password auth, rotating refresh tokens, revoke-all-sessions | Implemented and tested |
| Firebase Authentication identity provider | Implemented but not fully verified (no Firebase project credentials used) |
| Households, owner membership, server-side RBAC, tenant isolation | Implemented and tested |
| Gateway pairing (one-time code, Ed25519 device key) | Implemented and tested (mock gateway) |
| Signed gateway requests, replay protection, revocation | Implemented and tested (mock gateway) |
| Telemetry ingestion, device inventory, health score | Implemented and tested (mock gateway) |
| Web dashboard: overview, devices, gateways, activity, settings | Implemented but not fully verified (component tests only; no browser E2E yet) |
| OpenWrt adapter (DHCP leases, ARP, hostapd via ubus) | Requires physical hardware (fixture-tested only) |
| Linux adapter | Implemented but not fully verified on a dedicated gateway |
| Development adapter | Implemented and tested — simulated devices, always labelled |
| Household invitations, member management | Not implemented |
| Remote commands (allowlisted) | Not implemented |
| On-demand diagnostics | Not implemented (continuous probes only) |
| Notifications | Not implemented |
| Admin portal | Not implemented |
| Data export / account deletion | Not implemented |
| Android app (Kotlin/Compose) | Not implemented — no JDK/Android SDK in the build environment |
| iOS app (Swift/SwiftUI) | Not implemented — requires macOS and Xcode |
| Deployment (Firebase Hosting, Render, Atlas) | Not deployed |

Payments remain disabled (`ENABLE_GENERAL_PAYMENTS=false`, `VITE_ENABLE_PAYMENTS=false`); the API refuses to start if enabled.
