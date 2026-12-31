# Phase 3 tracker: release hardening and real-world validation

Baseline: `a51f4a2` on `main` (Phase 2 merged, all checks passed). Branch: `phase-3/release-hardening`.
Updated 2026-12-31. Pull request: [2](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/pull/2), open. Statuses: NOT STARTED, IN PROGRESS, PASSED, BLOCKED, FAILED.

| Stage | Status | Waiting for | Ready |
|---|---|---|---|
| [1. Repository protection](PHASE_3_STAGE_1_REPOSITORY_PROTECTION.md) | PASSED | Nothing; merge pull request 2 so that `main` has the corrected checks | Active and tested |
| [2. Router](PHASE_3_STAGE_2_ROUTER_VALIDATION.md) | BLOCKED | An OpenWrt router and permission to use it | Local server, 12 tests, exact commands |
| [3. Android phone](PHASE_3_STAGE_3_ANDROID_VALIDATION.md) | BLOCKED | A phone; an HTTPS server for one test | Phone build option, 19 tests |
| [4. iPhone](PHASE_3_STAGE_4_IOS_VALIDATION.md) | BLOCKED | A Mac, an iPhone, an HTTPS test server | Keychain fix with tests, 14 tests |
| [5. Production](PHASE_3_STAGE_5_PRODUCTION_READINESS.md) | BLOCKED | Six owner decisions | Assessment, costs, deployment plan |

Stage 1 has passed. Nothing was deployed, merged or bought in Phase 3.

## Changes

| Commit | Change |
|---|---|
| `3e83b3f` | Mobile checks report on every pull request; ruleset file |
| `99e0ef6` | iOS: a deleted and reinstalled app no longer restores the old session |
| `9d0ccb4` | Presence test on a real Linux network stack in CI; `mips` build |
| `9024ea5` and the next | Stage documents; fix for the server address of Android debug builds |
| `36d747c` | `npm run lab` local test server; Android debug builds for real phones |

## Evidence

| What | Result |
|---|---|
| Gate logic of `Mobile result`, six cases, local | As intended |
| `npm run lab`: starts, registers an account, stops cleanly, local | Works |
| Contracts, API, web and Go checks on `36d747c` | [Passed](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/runs/52776205265) |
| Presence on a real Linux network stack, same run | Passed: the device that left was reported offline, the one that stayed was not. Not a router |
| Android unit tests after the server address fix, local | 25 of 25 passed; phone build uses `localhost`, default `10.0.2.2` |
| Protection of `main` | Direct push refused, merge blocked until checks report, no lock |
| iOS reinstall check on a simulator, `da8ff0e` | [Passed](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/runs/52877080998): the problem is real and fixed |
| iOS tests on `da8ff0e` | **18 passed, 1 failed, shown as green**: [defect and correction](TESTING_STRATEGY.md). The result after the fix is on pull request 2 |
| Presence on Linux, [CI run 19](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/actions/runs/52779186524) | Without the fix still online 75 s after leaving; with it reported offline after 90 s |

## What the owner needs to do

1. Review and approve pull request 2 for merging.
2. Get a spare OpenWrt router (stage 2), an Android phone (stage 3), and access to a Mac and iPhone (stage 4).
3. Take decisions A to E of stage 5. A test environment (decision B) also unblocks stages 3 and 4.

## Outstanding risks

- **Debug Android builds from `main` cannot sign in** until this branch is merged (stage 3).
- `main` still has the workflow that can hide failed iOS tests, until pull request 2 is merged.
- Presence of devices is unproven on a router.
- With the documented default, rate limits may treat all visitors as one behind Render (stage 5, gap 3).
- iOS checks depend on GitHub having a free Mac.
