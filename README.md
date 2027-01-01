<div align="center">

<img src="assets/branding/homelink-logo-master.jpg" alt="HomeLink by ArungaStudio" width="520">

**Secure home network monitoring and gateway management, for web, Android and iOS.**

[![CI](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/workflows/ci.yml)
[![Mobile](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/workflows/mobile.yml/badge.svg?branch=main)](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/workflows/mobile.yml)

[User guide](docs/USER_GUIDE.md) ·
[Architecture](docs/SYSTEM_ARCHITECTURE.md) ·
[API](docs/API_REFERENCE.md) ·
[Security](docs/SECURITY_ARCHITECTURE.md) ·
[Gateway installation](docs/GATEWAY_INSTALLATION.md) ·
[Limitations](docs/KNOWN_LIMITATIONS.md) ·
[Brand](docs/branding/BRAND_GUIDELINES.md)

</div>

> **Status: in development, not deployed.** Web, API, gateway agent and both mobile apps are built and tested
> automatically. HomeLink has **not** yet run on a physical router, Android phone or iPhone.

## Overview

HomeLink shows a household what its network is doing: whether the internet works, how well, which devices are
connected, and what changed. A small agent runs on an OpenWrt router or an always-on Linux computer. It measures the
connection and reports to the HomeLink API over an outgoing, signed connection. Nothing on the home network is
opened to the internet.

Each household decides who can see and do what, through five roles.

<img src="assets/screenshots/web/web-household-dashboard.jpg" alt="Web dashboard: network health, latency, DNS, devices and gateways of a test household">

*A real measurement from the Linux computer that runs our tests. More in [Screenshots](#screenshots).*

## What it does

| Area | Available now | Web | Android | iOS |
|---|---|:-:|:-:|:-:|
| Accounts | Sign-up, sign-in, sessions, password change, data export, account deletion | ✓ | ✓ | ✓ |
| Households | Invitations by link, five roles, member management | ✓ | ✓ | ✓ |
| Household administration | Rename, transfer of ownership, deletion, activity log | ✓ | – | – |
| Gateways | Pairing with a one-time code, status, allowlisted actions, removal | ✓ | ✓ | ✓ |
| Monitoring | Health score, latency, failed probes, DNS, uptime | ✓ | ✓ | ✓ |
| History | Latency chart, availability, incidents | ✓ | – | – |
| Devices | Inventory, names and types, online state | ✓ | ✓ | ✓ |
| Diagnostics | Checks on demand, explanations from built-in rules | ✓ | ✓ | ✓ |
| Alerts | In the app | ✓ | ✓ | ✓ |
| Alert preferences | Which alerts, and how severe | ✓ | – | – |
| App lock | Fingerprint, face or screen lock | – | ✓ | ✓ |
| Platform administration | Operator console, without access to household network data | ✓ | – | – |

**Not available yet:** email delivery (password reset and address confirmation need it), push notifications,
AI explanations, multi-factor sign-in, payments (the API refuses to start with them enabled).

Evidence per feature is in [Product requirements](docs/PRODUCT_REQUIREMENTS.md); every known gap is in
[Known limitations](docs/KNOWN_LIMITATIONS.md).

## Architecture

<img src="assets/architecture/platform-architecture.jpg" alt="Diagram: web, Android and iOS apps and the gateway agent connect over HTTPS to the HomeLink API, which stores data in MongoDB">

| Part | Technology | Folder |
|---|---|---|
| API | Node.js, Express 5, TypeScript, Zod | [`server`](server) |
| Database | MongoDB with Mongoose | `server` |
| Web app | React 18, Vite, TypeScript, Tailwind CSS | [`web`](web) |
| Shared contracts | TypeScript types, roles, health score, gateway protocol | [`packages/contracts`](packages/contracts) |
| Gateway agent | Go, for OpenWrt and Linux | [`gateway`](gateway) |
| Android app | Kotlin, Jetpack Compose (Android 8 and later) | [`android`](android) |
| iOS app | Swift, SwiftUI (iOS 17 and later) | [`ios`](ios) |
| API description | [OpenAPI](docs/OPENAPI.yaml), compared with the code in CI | [`docs`](docs) |

More diagrams: [how a gateway communicates](assets/architecture/gateway-communication.jpg) and
[how household access is decided](assets/architecture/household-access-control.jpg).

## Screenshots

These are the real apps, signed in to a test account on a temporary server. The gateway is the real agent on the Linux
computer that took the pictures, not a router. No numbers were made up. All pictures:
[screenshot catalogue](docs/visual-documentation/SCREENSHOT_CATALOGUE.md).

### Web

| | |
|---|---|
| <img src="assets/screenshots/web/web-authentication.jpg" alt="Web sign-in page"><br>Sign in | <img src="assets/screenshots/web/web-gateway-management.jpg" alt="Web gateway page with status, key fingerprint and actions"><br>Gateways |
| <img src="assets/screenshots/web/web-diagnostics.jpg" alt="Web diagnostics page with troubleshooting result and checks"><br>Diagnostics | <img src="assets/screenshots/web/web-household-members.jpg" alt="Web members page with roles and invitations"><br>Members and roles |

### Android and iOS

| Android | Android | iOS | iOS |
|---|---|---|---|
| <img src="assets/screenshots/android/android-authentication.jpg" alt="Android sign-in screen" width="200"> | <img src="assets/screenshots/android/android-home.jpg" alt="Android overview screen" width="200"> | <img src="assets/screenshots/ios/ios-authentication.jpg" alt="iOS sign-in screen" width="200"> | <img src="assets/screenshots/ios/ios-home.jpg" alt="iOS overview screen without a gateway" width="200"> |

Captured on an Android emulator and an iPhone simulator, not on phones.

## Security

- **Gateways**: each agent has its own Ed25519 key. Every request is signed, and replayed or expired ones are refused.
  Keys can be replaced and gateways revoked.
- **Commands**: only actions on a fixed list can be sent. The agent has no way to run free text.
- **Access**: the server decides from the signed-in account and its membership. It never trusts a household, role or
  owner sent by an app.
- **Sessions**: short access tokens and single-use refresh tokens. Using an old one ends the session. Repeated failed
  sign-ins lock the account for a while.
- **Secrets**: hashed passwords, pairing codes and refresh tokens; the mobile apps use Android Keystore and iOS Keychain.
- **Privacy**: device addresses are limited by role, data expires, and people can export or delete their account.

Details: [Security architecture](docs/SECURITY_ARCHITECTURE.md), [Threat model](docs/SECURITY_THREAT_MODEL.md),
[Privacy](docs/PRIVACY_AND_DATA_RETENTION.md). No outside security audit has been done.

## Repository structure

```text
android/              Android app
assets/               Logo, diagrams and screenshots (see assets/README.md)
docs/                 Guides, architecture, decisions, test evidence
gateway/              Gateway agent, and the OpenWrt service files
ios/                  iOS app (XcodeGen project)
packages/contracts/   Types and rules shared by the web app and the API
scripts/              Local test server, end-to-end journeys, CI and screenshot tools
server/               API
web/                  Web app
.github/workflows/    Automatic checks
```

## Getting started

You need Node.js 22.12 or later and a MongoDB database. The agent needs Go 1.22 or later.

```powershell
npm install
Copy-Item server/.env.example server/.env   # then set MONGODB_URI and the two secrets
npm run dev:server                          # API on http://localhost:4000
npm run dev:web                             # web on http://localhost:5173, in a second terminal
```

To try it without setting up a database, `npm run lab` starts the API with its own local one.

**Connect a gateway.** In the web app choose **Gateways → Pair a gateway** for a code. On a development computer, this
adapter reports *simulated devices, labelled as such*, with real internet measurements. It needs
`ALLOW_DEV_GATEWAYS=true`, which production refuses.

```powershell
cd gateway
go run ./cmd/homelink-agent enroll --api http://localhost:4000 --code XXXX-XXXX-XXXX --adapter development --state ./state
go run ./cmd/homelink-agent run --state ./state
```

For Linux and OpenWrt see [Gateway installation](docs/GATEWAY_INSTALLATION.md).

**Mobile apps**

| App | You need | Build |
|---|---|---|
| Android | JDK 17, Android SDK 35 | `cd android; ./gradlew assembleDebug` |
| iOS | macOS, Xcode 16, XcodeGen | `cd ios && xcodegen generate`, then open `HomeLink.xcodeproj` |

See [Android development](docs/ANDROID_DEVELOPMENT.md), [iOS development](docs/IOS_DEVELOPMENT.md) and
[all settings](docs/ENVIRONMENT_VARIABLES.md).

## Testing

```powershell
npm run typecheck
npm test                                    # contracts, API (temporary MongoDB) and web
npm run build
npm run openapi -w server                   # update the API description
cd gateway; go vet ./...; go test ./...
cd android; ./gradlew testDebugUnitTest lintDebug
```

Complete journeys from registration to account deletion, with the API running and `ALLOW_DEV_GATEWAYS=true`:

```powershell
cd gateway; go build -o ../homelink-agent.exe ./cmd/homelink-agent; cd ..
node scripts/e2e-journeys.mjs ./homelink-agent.exe ./e2e-state
```

| Level | Covers | State |
|---|---|---|
| Cloud CI | Contracts, API, web, agent, Android unit tests and lint, app builds | Runs on every pull request; required for `main` |
| Emulator and simulator | Android UI tests, iOS unit and UI tests | Run on pull requests that change the apps |
| Physical devices | Router, Android phone, iPhone | **Not done** |

Results with dates are in the [Testing strategy](docs/TESTING_STRATEGY.md).

## Deployment

Not deployed: there is no public address, and the apps are not in any store. The plan is Firebase Hosting for the web
app, Render for the API and MongoDB Atlas for data. See [Deployment](docs/DEPLOYMENT.md) and the
[production readiness assessment](docs/PHASE_3_STAGE_5_PRODUCTION_READINESS.md).

## Roadmap

| Phase 3 | State |
|---|---|
| 1. [Repository protection](docs/PHASE_3_STAGE_1_REPOSITORY_PROTECTION.md) | Done |
| 2. [Physical router](docs/PHASE_3_STAGE_2_ROUTER_VALIDATION.md) | Waiting for an OpenWrt router |
| 3. [Android phone](docs/PHASE_3_STAGE_3_ANDROID_VALIDATION.md) | Waiting for a phone |
| 4. [iPhone](docs/PHASE_3_STAGE_4_IOS_VALIDATION.md) | Waiting for a Mac and an iPhone |
| 5. [Production preparation](docs/PHASE_3_STAGE_5_PRODUCTION_READINESS.md) | Assessed; waiting for decisions |

Progress: [Phase 3 tracker](docs/PHASE_3_MASTER_TRACKER.md). Later work: [Roadmap](docs/ROADMAP.md).

## Contributing and licence

`main` is protected: changes go through a pull request and must pass six checks. There is no contribution guide yet,
so open an issue before larger work. Do not put passwords, keys or details of a real network in issues or pull requests.

**No licence has been chosen.** The code is public to read, but without a licence nobody has permission to copy, change
or distribute it. All rights remain with ArungaStudio. The letters in the logo come from the Outfit typeface
(SIL Open Font License 1.1).
