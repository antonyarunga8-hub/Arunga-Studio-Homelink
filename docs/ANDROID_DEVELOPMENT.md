# Android app

**Status: built, unit-tested and linted; UI tests run on an emulator in CI. Never run on a physical phone.**

Current results: [TESTING_STRATEGY.md](TESTING_STRATEGY.md). The table below is
the first build, kept as history.

| Check (2026-12-23, Windows 11, JDK 17.0.21, Android SDK 35 / build-tools 35.0.0) | Result |
|---|---|
| `compileDebugKotlin` | Passes. The first compile found 22 errors (missing explicit imports of `rememberSaveable` and `PullToRefreshBox`), all fixed. |
| `testDebugUnitTest` | **14/14 passed** (`LogicTest` 7, `SessionAndApiTest` 7) |
| `assembleDebug` | `app-debug.apk`, 19.6 MB, package `com.arungastudio.homelink.debug`, minSdk 26, targetSdk 35, signed with the local debug key |
| `assembleDebugAndroidTest` | `app-debug-androidTest.apk` built; the 3 Compose UI tests compile but were **not run** (no emulator) |
| `lintDebug` | Not completed locally (lint engine download kept failing on this connection); runs in mobile CI |

The APK is a build output, not committed to Git. CI (`.github/workflows/mobile.yml`)
builds it on every Android change and uploads it as the `homelink-debug-apk`
artifact.

## Stack

Kotlin 2.0.21, Jetpack Compose (BOM 2024.12.01, Material 3 with ArungaStudio
tokens), Hilt 2.53.1, Room 2.6.1 (response cache), WorkManager 2.10.0,
Retrofit 2.11 + OkHttp 4.12 + kotlinx.serialization, Android Keystore,
BiometricPrompt, Splash Screen API. AGP 8.7.3, Gradle 8.11.1 (wrapper pinned
by SHA-256).

## Layout

```
android/app/src/main/java/com/arungastudio/homelink/
  data/api/      DTOs, Retrofit interface, interceptors, refresh authenticator, errors
  data/auth/     KeystoreSecretStore (AES-256-GCM key in AndroidKeyStore), SessionManager
  data/db/       Room cache (last good response per endpoint)
  data/repo/     Repository (network first, cache only when offline), Prefs
  di/            Hilt modules
  work/          AlertSyncWorker (opt-in, about every 15 minutes)
  ui/            theme, components, format helpers, view models
  ui/screens/    Auth, Overview, Devices, Diagnostics, Alerts, Gateways, Members, Account
  ui/nav/        AppShell (bottom navigation + More)
  MainActivity   splash, biometric app lock, deep links (homelink://h/…)
```

## Features

Sign in / register; household create and switch; overview with the health
score and its reasons, pull to refresh; devices with search, filters, detail
and renaming (by permission; masked MACs not searchable); diagnostics with run,
results and the troubleshooting report; alerts with mark read and optional
background checks; gateways with pairing (with privacy notice), commands,
status and device refresh, and removal; members with invite, role change and removal;
account with profile, password, sessions, sign out everywhere, data export,
account deletion, theme and a biometric app lock. Offline: the last good
households, overview, devices and alerts are shown with an "Offline — showing
data saved …" banner; other screens need a connection. If a refresh fails while data is on
screen, the app says it may be out of date.

The app lock asks at start and after a minute away, and hides the app in the
recent apps list. It protects against someone holding the unlocked phone; it is
not extra encryption.

## Security

* Refresh token encrypted with an AES-256-GCM key held in the Android Keystore;
  access token in memory only. `X-HL-Client: native`.
* Refreshes are serialised with a mutex, so a refresh token is spent once.
* `allowBackup=false` and data-extraction rules exclude app data from cloud
  backup and device transfer.
* Release builds allow HTTPS only (network security config) and refuse to
  build with a non-HTTPS API URL. Debug builds allow cleartext only to
  `10.0.2.2` and `localhost`.
* Merged permissions: INTERNET, ACCESS_NETWORK_STATE, POST_NOTIFICATIONS,
  USE_BIOMETRIC (declared by the app); WAKE_LOCK, RECEIVE_BOOT_COMPLETED,
  FOREGROUND_SERVICE (added by WorkManager) and USE_FINGERPRINT (added by
  androidx.biometric).

## Build

```powershell
cd android
# JDK 17 and Android SDK 35 required; set sdk.dir in local.properties (git-ignored)
./gradlew testDebugUnitTest assembleDebug
./gradlew assembleDebug -PhomelinkApiBaseUrl=https://your-api.example/   # real server
```

The debug build talks to `http://10.0.2.2:4000/` (the host machine as seen
from the emulator). Release signing: [MOBILE_RELEASE_GUIDE.md](MOBILE_RELEASE_GUIDE.md).

## Tests

* `LogicTest` (11): a debug build uses the local server; invitation expiry; the first alert after an empty start; a
  failed refresh keeps data but says so; masked MACs not searchable; device filter and sort; role
  grants match server rules; invite token extraction; password rules; relative
  time; session descriptions.
* `SessionAndApiTest` (14, MockWebServer): refreshing never uses the caller's
  thread; a Wi-Fi sign-in page is not taken for an answer; signing out during a
  refresh stays signed out; mark all read names the household; login stores the rotating refresh
  token and sends the native header; an expired access token is refreshed once
  and the request retried; a rejected refresh signs out and forgets the token;
  offline at start opens the app with the saved account; signing out forgets
  it; an unanswered refresh does not sign out; clearing a device name sends null; server error messages reach the user;
  overview falls back to the cache only when offline; commands carry an
  idempotency key.
* `ColdStartTest` (1, instrumented): the real app opens with a saved session
  when the server cannot be reached.
* `ComponentsUiTest` (3, instrumented): health ring announced as text;
  development banner says data is simulated; error state offers retry.

If Gradle reports "Unable to delete directory", OneDrive is locking the build
folder: pause syncing, or keep the repository outside OneDrive.

## Not included

Push notifications (needs FCM credentials), network history charts, activity
log, notification preferences, household rename/transfer/deletion, leaving a
household, renaming gateways, admin console (web only). Not tested on a
physical phone or tablet; no accessibility scanner run.
