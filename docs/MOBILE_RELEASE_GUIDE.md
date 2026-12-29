# Mobile release guide

> Nothing here has been submitted to Google Play or the App Store. Store
> requirements change; check the current Play Console and App Store Connect
> rules before each submission. No signing credentials exist in the repository.

## Identifiers (placeholders until approved)

| | Android | iOS |
|---|---|---|
| App ID | `com.arungastudio.homelink` (`.debug` suffix for debug) | `com.arungastudio.homelink` |
| Version | `versionName` / `versionCode` in `android/app/build.gradle.kts` | `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` in `ios/project.yml` |
| API URL | `-PhomelinkApiBaseUrl=https://…` (release build fails on non-HTTPS) | `HL_API_BASE_URL` in `project.yml` Release settings |
| Web URL (invitation links) | `-PhomelinkWebBaseUrl=https://…` (defaults to the API URL) | `HL_WEB_BASE_URL` in `project.yml` Release settings |

Replace the `.invalid` placeholder URLs before any release build.

## Android

1. Create an upload key (once, kept out of Git, backed up securely):
   `keytool -genkeypair -v -keystore homelink-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000`
2. Supply signing through `~/.gradle/gradle.properties` or CI secrets and add
   a `signingConfigs` block reading them. None is committed.
3. Build: `./gradlew bundleRelease -PhomelinkApiBaseUrl=https://api.example -PhomelinkWebBaseUrl=https://app.example`
   (R8 minification is on; check `proguard-rules.pro` if serialization fails).
4. Play Console: enrol in Play App Signing, complete the Data safety form using
   [PRIVACY_AND_DATA_RETENTION.md](PRIVACY_AND_DATA_RETENTION.md), declare
   notification permission use, provide a privacy policy URL, and run a closed
   test track. New personal developer accounts must run a closed test with
   testers for a period before production access — check current rules.
5. Target SDK: currently 35; Google raises the minimum target each year.

## iOS

Requires macOS with Xcode 16+.

1. `brew install xcodegen && cd ios && xcodegen generate`
2. Open `HomeLink.xcodeproj`, set your Team locally (do not commit
   `DEVELOPMENT_TEAM`), and register the bundle ID.
3. Product → Archive → Distribute (TestFlight first).
4. App Store Connect: privacy nutrition labels (account data, device
   identifiers belonging to the household network), privacy policy URL, Face ID
   usage text is already in `Info.plist`, export compliance (standard HTTPS
   only).
5. An app icon image must be added to `AppIcon` before submission (the asset
   catalog currently has no image).

## Before every release

See [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md): tests green in CI, API URL set,
version bumped, store forms reviewed, changelog updated.
