# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/). Dates in UTC.

## Unreleased — branch `phase-2/platform`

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
