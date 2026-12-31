# Readiness audit of pull request 1, 2026-12-29

Scope: everything in [pull request 1](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/pull/1)
(`phase-2/platform` into `main`), read at `ce364ef`: API, contracts, gateway agent,
web, Android, iOS, CI and documentation. It follows the
[engineering review](ENGINEERING_REVIEW.md) of the same day. This is a review by
the development assistant, not an independent penetration test.

The checks that count are the ones on the pull request's latest commit. This file
cannot name that commit, because it is part of it.

**Correction, 2026-12-31:** this audit relied on green checks for `f5930f1`. One iOS UI test
had failed there and a workflow defect hid it. The same code passed 18 of 18 on `main` afterwards.
Details: [TESTING_STRATEGY.md](TESTING_STRATEGY.md).

## Security result

No way was found for one household to read or change another's data, and no
secrets were found in any commit of the pull request. The security defects below
were about access that outlived a decision, and about saved data.

## Findings

Severity: **C** the app cannot be used; **H** could keep access wrongly, lose
someone's work or show false data; **M** wrong in a realistic case; **L** minor.
Every "Fixed" row is in this pull request.

### API and contracts

| Sev. | Where | Finding and impact | Status |
|---|---|---|---|
| M | `modules/telemetry/ingest.ts` | The alert "device went offline" named private devices to roles that may not see them | Fixed, tested |
| M | `modules/monitoring/incidents.ts` | Incidents expired 180 days after they **started**, even while still open; many long-offline gateways hid newly offline ones from the sweep | Fixed, tested |
| M | `modules/admin/admin.routes.ts`, `households/member-access.ts` | Disabling an account left that person's invitations, pairing codes and queued commands usable | Fixed, tested |
| M | `modules/gateways/gateway.models.ts`, `telemetry/ingest.ts` | A household could add unlimited gateways, reports and history, enough to fill a 512 MB database | Fixed, tested |
| L | `modules/households/household.routes.ts` | Troubleshooting could rely on an old diagnostic result; charts mixed in removed gateways | Fixed, first part tested |
| L | `modules/auth/auth.service.ts` | Losing a refresh race was not treated as token reuse | Fixed, tested |
| L | `infrastructure/client-key.ts` | One IPv6 user could avoid rate limits by changing address within their own network | Fixed, tested |
| L | `config/env.ts` | A missing `NODE_ENV` meant "development", which switches the production guards off | Fixed, tested |
| L | `contracts/src/health.ts` | "Healthy" was shown while the same reading raised a slow-connection alert | Fixed, tested |
| L | `modules/households/*.ts` | Household deletion, accepting an invitation and pairing are not single transactions | Open, see [limitations](KNOWN_LIMITATIONS.md) |
| L | `modules/telemetry/telemetry.models.ts` | `(gatewayId, observedAt)` is not unique, so two identical reports at the same instant could both be stored | Open |

### Gateway agent

| Sev. | Where | Finding and impact | Status |
|---|---|---|---|
| H | `internal/agent/agent.go` | After `rotate-key` on the command line, the running agent kept the old key and could never report again | Fixed, tested |
| H | `internal/adapters/linux.go`, `openwrt.go` | Devices that had left stayed "online" for as long as the router remembered them | Fixed in code, tested with fixtures; **needs a real router** |
| M | `internal/agent/agent.go` | Heartbeats were never sent, so agent version and capabilities went stale | Fixed, tested |
| M | `internal/adapters/openwrt.go` | Devices on guest or extra LAN networks were shown offline | Fixed, tested with fixtures |
| M | `internal/agent/agent.go` | Stopping the agent recorded an outage that never happened | Fixed, tested |
| L | `internal/identity`, `internal/agent` | Duplicate devices after an address change; `status` hid rejected reports; about 3 flash writes a minute; leftover key files after `decommission`; a new key could be lost in a power cut | Fixed, mostly tested |

### Web

| Sev. | Where | Finding and impact | Status |
|---|---|---|---|
| H | `App.tsx`, `pages/AuthPage.tsx` | Signing in or registering from an invitation lost the invitation | Fixed, tested |
| M | `pages/*.tsx` | One failed background refresh replaced the page and destroyed a one-time pairing code or invitation link | Fixed, tested |
| M | `lib/api.ts` | An expired token was not renewed for account pages | Fixed, tested |
| M | `pages/OnboardingPage.tsx` | People without a household could not sign out or reach their account | Fixed, tested |
| M | `components/AppShell.tsx`, `NotificationsPage.tsx` | "Loading…" forever for a household one cannot open | Fixed, tested |
| M | `components/LeaveHousehold.tsx` | Guests could not leave; leaving could bounce back to the old household | Fixed, first part tested |
| M | `pages/MembersPage.tsx`, `InvitePage.tsx` | Claimed that an invitation's email address is verified, which is impossible without an email provider | Fixed |
| M | `pages/GatewaysPage.tsx`, `styles.css` | Pairing command and invitation link were unreadable in the light theme | Fixed |
| L | several pages | Pre-filled confirmations, swallowed errors, role change without confirmation, saving a device overwrote other people's edits, "within 30 seconds" for an offline gateway | Fixed, device part tested |
| L | `pages/*.tsx` | Some "3 minutes ago" texts only update with the next refresh; *Cancel* is offered on other people's diagnostics and then refused | Open |

### Android and iOS

| Sev. | Where | Finding and impact | Status |
|---|---|---|---|
| **C** | Android `data/auth/SessionManager.kt` | The session was renewed on the main thread, which Android forbids: the app crashed whenever it was opened while signed in. Unit tests could not see this | Fixed; unit test and a new emulator test |
| H | Android `data/repo/Repository.kt` | The data export wrote to the file on the main thread | Fixed |
| H | Android `build.gradle.kts` | Release builds sent invitation links to the API address even if the web app is elsewhere | Fixed (`homelinkWebBaseUrl`) |
| M | Android `ui/AppViewModel.kt`, iOS `App/AppModel.swift` | When the server ended a session, the previous person's saved data stayed on the phone | Fixed; tested on iOS |
| M | all screens, both apps | A failed refresh kept old data on screen as if it were current | Fixed, tested |
| M | both apps | "Mark all read" marked alerts in every household | Fixed, tested |
| M | Android `MainActivity.kt` | The app lock never locked again; without a screen lock it could not be opened at all | Fixed; **needs a phone** |
| M | Android `ui/nav/AppShell.kt` | Switching household could show the previous one's screens | Fixed |
| M | Android `work/AlertSyncWorker.kt` | The first background alert was swallowed | Fixed, tested |
| M | Android `ui/components` | Checkboxes and switches had no name for screen readers | Fixed; **not checked with TalkBack** |
| L | both apps | Signing out during a refresh could bring the session back; links opened at start were ignored or repeated; wrong invitation expiry text; no way out of "New household"; an exported file stayed behind on iOS | Fixed, partly tested |
| L | iOS `Data/Keychain.swift` | iOS keeps Keychain items when an app is deleted, so reinstalling can restore the session | Open in this pull request; [changed in Phase 3](PHASE_3_STAGE_4_IOS_VALIDATION.md) |

### CI and documentation

| Sev. | Where | Finding and impact | Status |
|---|---|---|---|
| M | `DEPLOYMENT.md` | The documented build command fails with `NODE_ENV=production` | Fixed |
| M | `.github/workflows/mobile.yml` | Android UI tests were compiled but never run; the minified release app was never built | Fixed |
| L | several guides | Claims that did not match the code (iOS "not built", "confirmed restart" on mobile, status codes, setting names) | Fixed |
| L | repository settings | `main` has no protection: nothing stops a merge with failing checks | Open, owner's decision |

## Not verified

Nothing here has run on a physical router, Android phone or iPhone. Email, push,
Firebase sign-in and AI need providers that do not exist yet, and nothing is
deployed. Details: [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). Test results:
[TESTING_STRATEGY.md](TESTING_STRATEGY.md).
