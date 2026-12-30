# Phase 3, stage 3: physical Android phone

**Status: BLOCKED.** No phone is connected. The emulator results in CI are not
evidence for this stage.

## Findings while preparing

| Finding | Impact | Status |
|---|---|---|
| A debug build always called `10.0.2.2`, which only exists on the emulator, and the documented `adb reverse` could not work | The app could not be tested on a phone without a deployed server | Fixed: `-PhomelinkDebugHost=localhost`. Only `localhost` and `10.0.2.2` are accepted; release builds are unchanged and HTTPS only |
| Since the Phase 2 audit, every debug build used the placeholder `api.homelink.invalid`, because `android/gradle.properties` set `homelinkApiBaseUrl` for all builds. The UI tests need no server and did not notice | No debug build from `a51f4a2` can sign in, not even on an emulator | Fixed here, with a unit test. **Still on `main`** until this branch is merged |
| The debug APK from CI is built for the emulator | It installs on a phone but cannot sign in | Documented; build locally as below |
| A release build needs an HTTPS server | Release tests 18 and 19 are limited until stage 5 | Open |

## What you need

- An Android phone, version 8 or later, with USB debugging on. Ideally also one
  from a maker with strict battery rules (Samsung, Xiaomi, Tecno, Infinix).
- A PC with JDK 17, Android SDK 35 and a USB cable. `adb` is in the SDK's `platform-tools`;
  if that folder is missing, install "Android SDK Platform-Tools" with Android Studio.
- The local server: `npm run lab` ([stage 2 setup](PHASE_3_STAGE_2_ROUTER_VALIDATION.md)).

## Setup

```powershell
adb devices
```
```powershell
adb reverse tcp:4000 tcp:4000
```
```powershell
adb reverse tcp:5173 tcp:5173
```
```powershell
cd android; ./gradlew installDebug "-PhomelinkDebugHost=localhost"; cd ..
```

`adb reverse` is lost when the cable is unplugged: run it again. Keep a log with
`adb logcat --pid=$(adb shell pidof com.arungastudio.homelink.debug)`.

## Tests

| # | Do | Expected |
|---|---|---|
| 1 | Install and open | Sign-in screen, no permission requests |
| 2 | Register, sign in, wrong password, sign out | Clear messages; back at sign-in |
| 3 | **Sign in, force stop the app, open it again.** This is the crash fixed in Phase 2 | Opens signed in |
| 4 | As owner, administrator, member and guest (four accounts) | Only the actions of that role are offered |
| 5 | Create a pairing code, pair the stage 2 router, run diagnostics, rename a device, remove the gateway | Same state as the web app |
| 6 | Compare overview and devices with the web app | Same values and times; no "Simulated" badge with a real router |
| 7 | Turn on the app lock; reopen after 30 s and after 2 minutes; fail the fingerprint; use the PIN; look at recent apps | Locks after a minute; PIN works; content hidden in recents |
| 8 | Remove the phone's screen lock while the app lock is on | The app can still be opened |
| 9 | Leave the app open for 20 minutes, then refresh | Works without signing in again |
| 10 | On the web: account, sign out everywhere. Then use the phone | Asked to sign in again; nothing of the household visible |
| 11 | Flight mode: open the app, change screen, turn it off | Saved data with a date and an offline message; then fresh data |
| 12 | Rotate, switch to dark theme, largest font, background and return while loading | No crash, lost input or cut-off text |
| 13 | Sign out, flight mode, open again. Then `adb shell run-as com.arungastudio.homelink.debug ls -R databases files` | No earlier data; no exported file |
| 14 | TalkBack through sign-in, overview, devices, pairing, alerts | Everything has a name and a sensible order |
| 15 | Turn on background alerts; deny, then allow notifications; lock the phone and cause an alert | Denial is explained; an alert arrives. The system decides when, usually 15 minutes or later. Record the delay |
| 16 | Test 15 with battery saver, and overnight | Record whether alerts arrive. Below about 15% battery the check waits on purpose |
| 17 | Open an invitation link and an alert | The right household and screen |
| 18 | Release build signed with a test key, not a store key | Installs beside the debug app, opens, checks the form |
| 19 | Release build against an HTTPS test server | Tests 2, 3, 5 and 10 again; finds problems caused by minifying |

## Results

| # | Date | Phone, Android version | Build commit | Result | Evidence |
|---|---|---|---|---|---|
| 1–19 | | | | NOT STARTED | |

**Passed when** tests 1 to 19 pass on a named phone. Test 5 needs the router; test 19 needs an HTTPS server.
