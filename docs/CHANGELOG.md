# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/). Dates in UTC.

## Unreleased

### Brand and documentation, 2027-01-01
- **Name**: written "HomeLink" everywhere.
- **Logo**: new logo, app icons, launch screens and browser icons on web, Android and iOS
  ([guidelines](branding/BRAND_GUIDELINES.md)). The iOS app had no icon before.
- **Android**: headings on the dark theme were black and could not be read; fixed, with a test.
  The "Diagnostics" tab label no longer breaks over two lines.
- **iOS**: the role under the household name is readable on the dark theme.
- **Alerts**: "1 device found" instead of "1 devices found".
- **Documentation**: new README, diagrams, and [real screenshots](visual-documentation/SCREENSHOT_CATALOGUE.md)
  taken by a GitHub workflow.

### Phase 3, from 2026-12-30
Status: [PHASE_3_MASTER_TRACKER.md](PHASE_3_MASTER_TRACKER.md).
- **iOS**: deleting and reinstalling the app no longer restores the old session.
- **Android**: debug builds used the placeholder server address since the readiness
  audit and could not sign in; fixed, with a test.
- **CI**: failed iOS tests no longer show as passed; this happened twice
  ([details](TESTING_STRATEGY.md)).
- **CI**: mobile checks report on every pull request; device presence is tested on a
  real Linux network stack; the agent is also built for big-endian MIPS.
- **Testing**: `npm run lab` starts a local server for real hardware; Android debug
  builds can run on a real phone.

### Pull request readiness audit, 2026-12-29
Findings and evidence: [PR1_READINESS_AUDIT.md](PR1_READINESS_AUDIT.md).
- **Android**: no longer crashes when opened with a saved session; the app lock
  locks again after a minute; UI tests run on an emulator in CI.
- **Android and iOS**: an ended session leaves nothing for the next person; a
  failed refresh is shown; "Mark all read" affects one household.
- **Web**: signing in from an invitation returns to it; a failed background
  refresh no longer discards a pairing code or invitation link; people without a
  household can sign out; guests can leave.
- **Agent**: a running agent adopts a key rotated from the command line; devices
  that left are reported offline sooner; heartbeats are sent; stopping no longer
  records an outage.
- **API**: disabling an account ends what that person had delegated; alerts about
  private devices go only to roles that may see them; storage limits; `NODE_ENV`
  is now **required**; long outages no longer expire from history.

### Engineering review, 2026-12-29
Findings and evidence: [ENGINEERING_REVIEW.md](ENGINEERING_REVIEW.md).
- **Access**: removing or demoting a member also withdraws their invitations,
  pairing codes and queued commands; the 50-member limit holds on acceptance;
  ownership transfer cannot leave two owners.
- **Sessions**: no refresh-token grace period; reuse is audited; losing the
  connection no longer signs people out on web, Android or iOS.
- **Data honesty**: devices show "not confirmed" without a recent list; saved
  reports never overwrite newer state; charts leave gaps where no reports came.
- **Agent 0.3.0**: recovers from a lost key-rotation response, keeps reporting
  when the device list cannot be read, uses the server clock for command expiry,
  never follows redirects. Deploy the API first.
- **Web**: device removal, "Load older" lists, device links from notifications,
  hosting security headers.
- **Mobile CI**: iOS runs on `macos-15-intel` because GitHub is short of arm64
  Macs; APKs and iOS results are verified and kept; time limits, Gradle caching.
- **Fixed**: household creation failed on a standalone MongoDB; clearing a
  device name failed on Android.

### Added
- **Accounts**: email verification and password reset token flows (email
  delivery not yet available), password change, session list and revocation,
  sign out everywhere, per-account lockout, profile editing, self-service data
  export and account deletion. Native clients get refresh tokens in the body
  (`X-HL-Client: native`).
- **Households**: five roles (owner, administrator, network manager, member,
  guest), invitations with expiry, revocation and optional email binding, role
  changes and removal with rank rules, leaving, ownership transfer, household
  deletion with name confirmation.
- **Gateways**: allowlisted commands (diagnostics, inventory/status refresh,
  agent version, config refresh, confirmed agent restart) with idempotency,
  expiry, timeouts and audit; key rotation with proof of possession; update
  status; development gateways can be disabled server-wide.
- **Monitoring**: incidents with start, recovery and duration; network
  summary; history downsampled across the whole window; device events.
- **Notifications**: 13 alert types with cooldown, de-duplication, per-user
  preferences; in-app lists on web and mobile; optional Android background check.
- **Troubleshooting**: rule-based engine (`rules-v1`); AI integration marked unavailable.
- **Platform admin console** (support/admin roles granted by CLI): service health,
  jobs, users (disable/enable), households and gateways without private data,
  security events.
- **Gateway agent 0.2.0**: command executor, offline telemetry buffer, key
  rotation with crash recovery, local gateway check, jittered backoff, memory
  limit, procd script.
- **Web**: network history, diagnostics, members and invitations, notifications,
  account and security, admin console, invite / reset / verify pages,
  session-expired and offline states.
- **Android app** (Kotlin, Compose, Hilt, Room, WorkManager, Keystore).
- **iOS app** (SwiftUI, Keychain, LocalAuthentication) with XcodeGen project.
- **CI**: mobile workflow (Android on Ubuntu, iOS on macOS).
- Device retention: devices unseen for `DEVICE_RETENTION_DAYS` (90) are deleted.
- Pairing notice about other people's devices (web, Android, iOS).
- Documentation set expanded to the Phase 2 list.

### Changed
- Network managers may now create pairing codes (`gateways.enroll`).
- Telemetry history returns the whole requested window, downsampled, instead
  of only the newest points.
- Docs renamed: THREAT_MODEL → SECURITY_THREAT_MODEL, RBAC_AND_PERMISSIONS →
  RBAC_MATRIX, ENVIRONMENT_CONFIGURATION → ENVIRONMENT_VARIABLES,
  HARDWARE_COMPATIBILITY → OPENWRT_COMPATIBILITY, PRIVACY_AND_DATA_PROTECTION →
  PRIVACY_AND_DATA_RETENTION, ANDROID_APPLICATION → ANDROID_DEVELOPMENT,
  IOS_APPLICATION → IOS_DEVELOPMENT, INCIDENT_RESPONSE →
  MONITORING_AND_INCIDENT_RESPONSE, GATEWAY_ARCHITECTURE → GATEWAY_PROTOCOL.

### Security
- Dependency upgrades from Phase 1 kept; audit results in TESTING_STRATEGY.md.

## 0.1.0 — 2026-12-23 (`d61d3c7`)

First vertical slice: sign-in, households, gateway pairing, signed telemetry,
device inventory, dashboard, Go agent with OpenWrt/Linux/development adapters.
