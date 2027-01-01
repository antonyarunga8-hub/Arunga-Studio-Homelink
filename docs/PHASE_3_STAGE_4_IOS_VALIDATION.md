# Phase 3, stage 4: physical iPhone

**Status: BLOCKED.** No Mac or iPhone is available. Simulator results are not evidence for this stage.

## The Keychain issue

**Question:** can deleting and reinstalling the app bring back the old session?

**Yes, by design of iOS:** Keychain items stay when an app is deleted, while its
settings and files go. The app read its token from the Keychain at start and
checked nothing else. Someone who deletes the app before passing on a phone, and
does not sign out or erase it, would leave the session usable for up to 30 days.

**Fix** (`AppModel.endSessionFromEarlierInstall`): the app keeps a marker in its
settings. A token without that marker comes from an earlier installation: the app
forgets it and, if it can reach the server, ends the session there. It runs when
the app is on screen, not in the background, where unreadable settings could look like a new installation.

**Tests:** a unit test of the rule, and a CI step on a simulator that signs
nothing in but stores a token in the real Keychain, deletes the app, installs it
again and starts it. That step first checks that iOS really kept the item, so it
also shows that the problem is real. Result: **passed** on
`da8ff0e` in [Mobile run 10](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/runs/52877080998). iOS had kept the item, so the problem is real, and the app dropped the session.
This step checked its results directly and was not affected by the [defect in the workflow](TESTING_STRATEGY.md). A real iPhone still has to confirm it (test 4).

**Side effect:** copies installed before this change are signed out once. None have been released.

## Other findings

| Finding | Impact | Status |
|---|---|---|
| Debug builds use `localhost`, which on an iPhone is the phone itself, and iOS refuses plain HTTP elsewhere | An iPhone cannot use the local test server | Needs an HTTPS test server, see stage 5. App Transport Security was not weakened |
| No push notifications and no background refresh | Alerts are only seen when the app is open | Known limitation |

## What you need

- An iPhone with iOS 17 or later, and a Mac with Xcode 16 and XcodeGen.
- An Apple ID. A free one can install the app on your own iPhone for 7 days at a
  time. A paid developer account is only needed for TestFlight and the store.
- An HTTPS test server (needs your approval).

## Setup, on the Mac

```bash
cd ios && xcodegen generate && open HomeLink.xcodeproj
```

In Xcode, target HomeLink: choose your team, change the bundle identifier if Apple
says it is taken, and set `HL_API_BASE_URL` and `HL_WEB_BASE_URL` to the test
server. **Do not commit these changes.** Choose the iPhone and press Run.

## Tests

| # | Do | Expected |
|---|---|---|
| 1 | Install and open | Sign-in screen |
| 2 | Register, sign in, wrong password, sign out | Clear messages; back at sign-in |
| 3 | Sign in, swipe the app away, open it. Restart the iPhone, unlock, open it | Still signed in |
| 4 | **Sign in, delete the app, install and open it again** | Sign-in screen; on the web, under Account, the old session is gone |
| 5 | Same as 4, with flight mode on when it is first opened | Sign-in screen. The old session stays listed on the web until it expires or is ended there |
| 6 | As owner, administrator, member and guest | Only the actions of that role are offered |
| 7 | Pair the stage 2 router, run diagnostics, rename a device, remove the gateway | Same state as the web app |
| 8 | Flight mode: open the app, change screen, turn it off | Saved data with an offline message, then fresh data |
| 9 | Leave it 20 minutes in the background; return | Works without signing in |
| 10 | Turn on the app lock; leave and return; fail Face ID; use the passcode; look at the app switcher | Locks at once; passcode works. **Record whether the switcher shows household data** |
| 11 | On the web: sign out everywhere. Then use the iPhone | Asked to sign in; nothing of the household visible |
| 12 | Alerts list, mark all read | Only this household changes. No push notifications: not implemented |
| 13 | VoiceOver through sign-in, overview, devices, pairing, alerts; largest text size | Everything has a name; nothing cut off |
| 14 | Export account data, share it, then delete the account | File opens; account is gone |
| 15 | Open every tab, then Gateways and Members & access, for the first time after starting the app | Each appears within a second. On the CI simulator, which has no graphics chip, the first drawing took up to 20 seconds; **a real iPhone must show whether the app is slow or only the simulator** |

## Results

| # | Date | iPhone, iOS version | Build commit | Result | Evidence |
|---|---|---|---|---|---|
| 1–15 | | | | NOT STARTED | |

**Passed when** tests 1 to 14 pass on a named iPhone. Signing for distribution and the App Store are separate.
