# ArungaStudio Home Link

Secure home network monitoring, diagnostics and authorised gateway management — an ArungaStudio product.

> **Status: Phase 2 platform on branch `phase-2/platform` (not yet merged or deployed).**
> Web, API and gateway agent cover accounts, five-role households with invitations,
> gateway pairing and allowlisted commands, monitoring with incidents and alerts,
> diagnostics, an admin console and privacy controls, all checked by automated
> tests and a live end-to-end run. Native Android and iOS apps are written; see the
> status table for what has actually been built. No physical router has been tested,
> and email or push delivery is not available. Details: [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).

## Repository layout

| Path | What it is |
| --- | --- |
| `packages/contracts` | Shared TypeScript contracts: Zod schemas, RBAC table, gateway protocol (HL1), health scoring |
| `server` | Node.js + Express 5 + MongoDB (Mongoose) API |
| `web` | React 18 + Vite + TypeScript + Tailwind CSS 3 web application |
| `gateway` | Go gateway agent (OpenWrt, generic Linux, and clearly-labelled development adapters) |
| `docs` | Engineering handbook |
| `android` | Native Android app (Kotlin, Jetpack Compose) |
| `ios` | Native iOS app (Swift, SwiftUI; XcodeGen project) |
| `scripts/e2e-journeys.mjs` | Live end-to-end journeys against a running API and the real agent |
| `.github/workflows/ci.yml` | CI: type check, tests, builds, audits, Go vet/test/cross-compile, govulncheck |
| `.github/workflows/mobile.yml` | CI: Android unit tests, lint, debug APK; iOS simulator build and tests |

## Quick start (local development)

Requirements: Node.js 22.12+ (tested on 26.x), a MongoDB instance (Atlas M0 or local), Go 1.22+ for the agent. Android: JDK 17 and Android SDK 35. iOS: macOS with Xcode 16 and XcodeGen.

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
npm run openapi -w server   # regenerate docs/OPENAPI.yaml and the API reference table
cd gateway; go vet ./...; go test ./...
```

Live journeys (register → household → invite → role → pair → telemetry → health → devices → diagnostics → alerts → command → revoke → removal → export/delete), with the API running and `ALLOW_DEV_GATEWAYS=true`:

```powershell
cd gateway; go build -o ../homelink-agent.exe ./cmd/homelink-agent; cd ..
node scripts/e2e-journeys.mjs ./homelink-agent.exe ./e2e-state
```

Actual results of the last local run are recorded in [docs/TESTING_STRATEGY.md](docs/TESTING_STRATEGY.md#latest-recorded-results).

## Feature status

VERIFIED = implemented and tested · IMPLEMENTED, NOT VERIFIED · BLOCKED (external dependency) · NOT STARTED.
Full table with evidence: [docs/PRODUCT_REQUIREMENTS.md](docs/PRODUCT_REQUIREMENTS.md).

| Feature | Status |
| --- | --- |
| Accounts: sign-up/in, rotating refresh tokens with reuse detection, lockout, sessions, password change | VERIFIED |
| Password reset and email verification | Token flows VERIFIED; email delivery BLOCKED (no provider) |
| Firebase Authentication provider | IMPLEMENTED, NOT VERIFIED (no credentials) |
| Households, five roles, invitations, ownership transfer, deletion, tenant isolation | VERIFIED |
| Gateway pairing, signed requests, key rotation, revocation | VERIFIED (development adapter and test signer) |
| Telemetry, health score, history, incidents | VERIFIED (measurements from a PC, not a router) |
| Device inventory, labels, privacy controls | VERIFIED (simulated devices) |
| Allowlisted commands and on-demand diagnostics | VERIFIED (development adapter) |
| In-app notifications and preferences | VERIFIED |
| Email and push notifications | BLOCKED (provider credentials) |
| Platform admin console | VERIFIED (API tests, browser check) |
| Data export, account deletion, retention TTLs | Export/deletion VERIFIED; TTL expiry IMPLEMENTED, NOT VERIFIED |
| Rule-based troubleshooting (AI unavailable) | VERIFIED |
| Web application (all workflows, themes, accessibility basics) | IMPLEMENTED; component tests and manual browser checks, no automated E2E/a11y |
| OpenWrt adapter and procd service | BLOCKED (needs a physical router; fixture-tested only) |
| Android app | Built: 17/17 unit tests pass, lint has no errors, debug APK produced; IMPLEMENTED, NOT VERIFIED on a device or emulator |
| iOS app | Builds and passes its simulator tests in CI; NOT VERIFIED on an iPhone |
| Deployment | NOT STARTED (needs approval) |

Payments remain disabled (`ENABLE_GENERAL_PAYMENTS=false`, `VITE_ENABLE_PAYMENTS=false`); the API refuses to start if enabled.
