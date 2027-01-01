# Testing strategy

| Layer | Tool | What it proves | Location |
| --- | --- | --- | --- |
| Contracts | Vitest | Health scoring, RBAC matrix invariants and grant rules, signing strings, strict schemas, command definitions, troubleshooting rules | `packages/contracts/src/*.test.ts` |
| API integration | Vitest + Supertest + mongodb-memory-server (single-node replica set, real `mongod`) | Auth (rotation, reuse detection, lockout, reset and verification with the dev outbox), routes against all five roles and outsiders, cross-household ID substitution, invitations (reuse, expiry, revocation, email binding), ownership transfer, deletion, gateway signing (replay, tamper, skew, wrong key, revoked), key rotation, commands (permissions, capability, 428 confirmation, idempotency, expiry, timeouts, result validation), incidents and notifications, admin isolation, export and deletion, production config guards | `server/test/*.test.ts` |
| API contract | Vitest | Every route in the source is in the OpenAPI route table and vice versa; household routes declare permissions; `docs/OPENAPI.yaml` and the API reference table are current | `server/test/openapi.test.ts` |
| Web | Vitest + Testing Library (jsdom) | Health ring text, development banner, chart gaps and accessible table, members page by role, invite page signed out and accept, command history, theme | `web/src/**/*.test.tsx` |
| Gateway agent | `go test` | Adapters against fixtures, ubus allowlist, local gateway check, offline buffer limits and ordering, command allowlist and strict params, expiry and duplicates, signing, revocation, key rotation and crash recovery, backoff, plain-HTTP refusal, probes | `gateway/internal/**/*_test.go` |
| Android | JUnit + MockWebServer; Compose UI tests | Session handling and refresh, offline cache, command idempotency, business rules; three UI components | `android/app/src/test`, `android/app/src/androidTest` |
| iOS | XCTest (URLProtocol stub); XCUITest | Same areas as Android | `ios/HomeLinkTests`, `ios/HomeLinkUITests` |
| Live end-to-end | Node script, real API + MongoDB + compiled Go agent (development adapter) | Journeys 1–15 of the Phase 2 directive, plus key rotation, device removal and log paging | `scripts/e2e-journeys.mjs` |

**Mocks are labelled.** API tests use `MockGateway` (`server/test/helpers.ts`),
a Node implementation of the HL1 signer. Go adapter tests use fixture files.
The live run uses the development adapter, whose devices are simulated; its
internet measurements are real but come from a Windows PC. None of this is
evidence of compatibility with a physical router.

## Running

```powershell
npm test                                    # contracts, API, web
cd gateway; go vet ./...; go test ./...
cd android; ./gradlew testDebugUnitTest assembleDebug
node scripts/e2e-journeys.mjs <agent> <empty-dir>   # API running with ALLOW_DEV_GATEWAYS=true
```

Point `MONGOMS_SYSTEM_BINARY` at an existing `mongod` to skip the MongoDB
download in API tests.

## Results after the brand work, 2027-01-01

GitHub CI on `06aa619`, pull request 4: [web, API and agent](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/runs/53161260288), [mobile](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/runs/53161260279).

| Check | Result |
| --- | --- |
| Contracts | 26 of 26 passed |
| API, temporary MongoDB | 102 of 102 passed |
| Web components; type check; build | 29 of 29 passed; clean; built |
| Gateway agent, and presence on Linux | All packages passed; no known vulnerabilities |
| Android unit tests, lint, debug and release apps | Passed |
| Android UI tests on an emulator | 5 of 5 passed. New: text on the background can be read in both themes |
| iOS on a simulator | 18 unit, 1 UI and 2 reinstall tests passed; the iPhone build compiles |

On the development PC the API tests could not all run that day, because the PC was out of memory. The results above are
from GitHub. Android font colours on the dark theme had passed every earlier check while headings were black: only looking
at real screens showed it.

## Tests as of the readiness audit

**Correction, 2026-12-31: green checks hid failed iOS tests.** Job settings in
`mobile.yml` replaced the workflow's shell settings, so `command | tee log` reported success
even when the command failed. The Android and iOS jobs were affected from the start. The counts
in each run's summary were always right; the green mark was not. Real iOS results:

| Mobile run | Commit | iOS tests |
|---|---|---|
| [4](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/runs/52535679401) | `a69516f` | 13 of 13 passed |
| [6](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/runs/52546859858) | `ce364ef` | 13 of 13 passed |
| [8](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/runs/52577584576) | `f5930f1` | **17 passed, 1 failed**: the UI test did not see an error message within 2 seconds |
| [9](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/runs/52584505567) | `a51f4a2` (`main`) | 18 of 18 passed |
| [10](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/runs/52877080998) | `da8ff0e` | **18 passed, 1 failed**: the simulator could not start the UI test runner |

In the emulator runs 8, 9 and 10, all 4 Android UI tests passed. The Android unit tests, lint and builds do not
use a pipe, so their results were right. Fixed in Phase 3; each job now also checks that the setting is on.

The results that count are the checks on the latest commit of
[pull request 1](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/pull/1/checks),
because they run on clean machines.

| Suite | Tests |
|---|---|
| Contracts / API / web | 26 / 102 / 29 |
| Gateway agent (Go, with the race detector) | 52 |
| Android unit tests | 24 (25 from Phase 3) |
| Android UI tests on an emulator (Android 14) | 4 |
| iOS unit and UI tests on a simulator | 18 (19 from Phase 3) |

First run after the audit's changes, commit `cb8c0d0`
([Mobile run 7](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/runs/52572428369)):
Node, Go, Android and the Android emulator jobs passed. The iOS job never got a
Mac, so iOS was not tested on that commit.

Local run on 2026-12-29 (Windows 11): contracts, web, Go and Android unit tests
passed; Android lint 0 errors, 59 warnings. The API suite was not clean in one go
on this PC, which was short of memory: the database did not start for three
files, which passed when run again, and two tests in `phase2.test.ts` hit the
30-second limit. The live journeys were not repeated after the audit's changes.

## Results after the engineering review

Run on 2026-12-29, same PC and tool versions as below, branch `phase-2/platform`.

| Check | Result |
|---|---|
| Type check (contracts, server, web) | Pass |
| Contracts / API / web tests | 25/25, 90/90, 22/22 |
| Production builds | Pass |
| Go format, vet, tests; cross-compile for arm, arm64, mipsle, amd64 | Pass; 45 tests |
| `go test -race` | Pass, in CI |
| Android unit tests, instrumented-test APK build, lint | 17/17; built; 0 errors, 59 warnings |
| Android on a device or emulator | Not run |
| iOS build and simulator tests | Pass, in CI (first build ever) |
| Live journeys | 55/55 |
| Live API outage | Web showed the retry screen and recovered; the agent replayed 2 saved reports |
| Browser check of the production build with its CSP | All household pages open at 375 px without sideways scrolling; no CSP errors |
| `npm audit`, `govulncheck` | 0 vulnerabilities, none found |
| GitHub Actions for this branch | First run, `d78108c`: Node, Go and iOS jobs passed. The Android job stopped before any test because `gradlew` was not executable on Linux; fixed. Second run, `ca60eee`: Node, Go and Android jobs passed; the iOS job never started because GitHub had no macOS runner free (iOS code unchanged since it passed) |

The first live run failed at household creation (HTTP 500). The unit tests had
missed it because they always use a replica set, and the live run used a
standalone MongoDB. Fixed, with a standalone test added.

## Mobile CI results

Pull request 1, commit `a69516f`, 2026-12-29:
[Mobile run 4](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/runs/52535679401).

| Check | Runner and tools | Result |
|---|---|---|
| Android unit tests, lint | ubuntu-24.04, JDK 17, SDK 35 | Pass |
| Android debug APK and instrumented-test APK | build tools 35.0.0 | Built and verified |
| iOS app and tests, simulator build | macos-15-intel, Xcode 16.4 | Pass |
| iOS unit and UI tests | iPhone simulator, iOS 18.5 or older (x86_64) | Pass, none failed or skipped |
| iOS Release compile for arm64 iPhones | unsigned | Pass |
| Artifacts | `homelink-debug-apk`, `android-reports`, `ios-results` | Uploaded, kept 14 days |

The next commit, `0776594` (docs only), passed on Android, but its iOS job never
got a Mac and was not tested ([run 5](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/runs/52539951928)).

Not covered in that run: instrumented Android tests on an emulator or phone, iOS on a real
iPhone or an arm64 simulator, signing and store builds.

## Results before the review

Run on 2026-12-23, Windows 11, Node 26.15.0, Go 1.27.5, JDK 17.0.21, on branch
`phase-2/platform` (working tree before the Phase 2 mobile/docs commits).

| Check | Command | Result |
|---|---|---|
| Type check (contracts, server, web) | `npm run typecheck` | Pass |
| Contracts tests | `npm test` | 25/25 passed (2 files) |
| API integration + contract tests | `npm test` | 59/59 passed (3 files: 20 + 33 + 6) |
| Web component tests | `npm test` | 11/11 passed (2 files) |
| Production builds (server, web) | `npm run build` | Pass; web bundle 488.7 kB JS (149.4 kB gzip) |
| Go format / vet / tests | `gofmt -l .`, `go vet ./...`, `go test ./...` | Clean / clean / 36 tests passed, 0 failed |
| Go cross-compile | linux arm64, mipsle, amd64, arm (v7) | Pass (binaries 6–7.4 MB) |
| Android Kotlin compile | `gradle compileDebugKotlin` | Pass after fixing 22 compile errors from the first build (missing imports) |
| Android unit tests | `gradle testDebugUnitTest` | 14/14 passed |
| Android debug APK | `gradle assembleDebug assembleDebugAndroidTest` | Built: `app-debug.apk` 19.6 MB, debug-key signed, verified with `apksigner`; instrumented test APK built |
| Android lint | `gradle lintDebug` | Not completed locally: Gradle could not download the lint engine (`lint` and `intellij-core` 31.7.3 jars) over this connection after 6 attempts. Runs in mobile CI. |
| Android instrumented UI tests | — | Not run (no emulator or device) |
| iOS build and tests | — | Not run (needs macOS; runs in mobile CI after push) |
| Live journeys 1–15 | `node scripts/e2e-journeys.mjs` | 49/49 checks passed |
| npm audit (all, incl. dev) | `npm audit` | 0 vulnerabilities, after upgrading vitest 3 → 5.1.2, jsdom 25 → 31.3.0, mongodb-memory-server 10 → 12.1.0 (before: 9 vulnerable dev packages, 4 critical) |
| npm audit (production) | `npm audit --omit=dev` | 0 vulnerabilities |
| Go vulnerabilities | `govulncheck ./...` (v1.11.0) | No vulnerabilities found |

### Live journey runs

All runs of the script are recorded:

1. 48/49 — the script sent an invalid device category (`computer`); the API
   correctly returned 400. Script fixed to use `laptop`.
2. 48/49 — on-demand diagnostics returned `failed` because the latency check
   measured a median above 250 ms while the connection was saturated by
   downloads. That is a correct result; the check now requires that
   diagnostics run and report every requested check, whatever the outcomes.
3. 47/49 — two sign-ins were refused with 429: the script had used the
   10-per-15-minutes login allowance. Correct behaviour; the API was restarted
   (clearing in-memory limits) before the next run.
4. **49/49** — final run. Diagnostics: DNS pass, internet pass, latency pass,
   local gateway "unsupported" (the development adapter has no router).

### Manual browser run

Web app against the real local API and agent: sign-in, overview with live
data, diagnostics run, members and invitations, gateway restart with
confirmation, notifications, account page, phone-width overview and devices.
Two layout bugs were found and fixed (gateway card header, hidden account links
on phones).

### Phase 1 baseline (`d61d3c7`)

Contracts 9/9, web 5/5, API 20/20, Go tests passing; GitHub Actions CI passed
on `main`.

## Not yet covered

Browser E2E (Playwright) and automated accessibility audits; TTL expiry over
real time; the 30-minute notification cooldown over real time; load testing;
the Firebase provider; any physical router.
