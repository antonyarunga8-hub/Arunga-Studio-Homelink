# Phase 3, stage 1: protection of `main`

**Status: PASSED.** Protection is active since 2026-12-31 01:15 UTC and was tested. The owner signed in to GitHub for it.

While testing it, a defect was found that made two required checks unreliable; see "Second finding". The fix is
in [pull request 2](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/pull/2). **Until that is merged, a pull
request made from an older `main` still has the defect.**

## Before (2026-12-30)

Read through GitHub's public API at `a51f4a2`: `main` was not protected
(`"protected": false`), with no rulesets and no required checks. The repository is public and owned by a personal account.

## Exact check names

All come from GitHub Actions (app 15368). Each reported on every pull request commit checked, in runs 4 to 8 of the Mobile workflow
and the matching CI runs:

| Check | Workflow |
|---|---|
| `Contracts, API and web` | CI |
| `Gateway agent (Go)` | CI |
| `Android (unit tests, lint, APKs)` | Mobile |
| `Android (UI tests on an emulator)` | Mobile |
| `iOS (build and test on simulator)` | Mobile |
| `Mobile result` | Mobile |

`Android (unit tests, lint, debug APK)` is an old name and must not be required.

## Finding: the checks did not always report

The Mobile workflow only started when mobile files changed. A pull request with only server or
web changes would have waited for ever for its required checks: `main` would have been locked.

**Fixed in `3e83b3f`.** The workflow now always starts and a small job looks at what changed.
Without mobile changes the Android and iOS jobs are skipped, which GitHub accepts, and
`Mobile result` says plainly that they were **not tested**. Checked locally with six cases:

| Case | `Mobile result` |
|---|---|
| Everything passed | Passes |
| No mobile files changed | Passes, says "NOT tested" |
| No Mac was available | **Fails**, says "Infrastructure, not the app" |
| iOS tests failed | **Fails** |
| Could not tell what changed | **Fails** |
| Skipped without a reason | **Fails** |

## Second finding: failed iOS tests could show as passed

A setting that stops failures from being hidden was lost in the Android and iOS jobs. Two runs were green
although one iOS test had failed. Requiring such a check protects nothing. Fixed and explained in
[TESTING_STRATEGY.md](TESTING_STRATEGY.md); each job now refuses to run without the setting.

## New configuration

[`.github/rulesets/protect-main.json`](../.github/rulesets/protect-main.json):

- Changes only through a pull request; all six checks must pass on its latest commit.
- No force pushes, no deletion, review conversations must be resolved.
- Nobody may bypass it, administrators included.
- **No approvals required.** GitHub does not let people approve their own pull request, so with one
  maintainer this would block every change. Raise it to 1 when a second person joins.
- The branch need not be up to date with `main` first. Requiring it would repeat the scarce iOS job after every merge.

GitHub added one setting by itself: an extra approval for Copilot pull requests without a human
author, which only applies when approvals are required. It has no effect now and is recorded in the file.

## Evidence

Ruleset [30942903](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/rules/30942903), read back through the public API: active, four rules, six checks, nobody may bypass it.

| Test | Result |
|---|---|
| Push an empty commit straight to `main`, as the owner | Refused: `GH013`, "Changes must be made through a pull request", "6 of 6 required status checks are expected". `main` stayed at `a51f4a2` |
| [Pull request 2](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/pull/2) while checks were running | Merge button disabled; all six marked "Required" |
| The same after all six reported | Can be merged: no lock. Not merged |
| Documentation-only [pull request 3](https://github.com/antonyarunga8-hub/Arunga-Studio-Homelink/pull/3) against the Phase 3 branch | All six reported, the three mobile jobs as skipped. Closed without merging; branch deleted |
| Force push and deletion of `main` | Not attempted. The rules are active |

## To change or restore it

**Settings → Rules → Rulesets.** Import the file above to restore it.

## Limits

- The owner can still switch the ruleset off. That is the way out of a lock, and GitHub records it.
- When GitHub has no Mac, a mobile change waits until *Re-run failed jobs* gets one. That is intended.
- A pull request can change the workflow that checks it. Look at changes in `.github/` with care.
- Renaming a job means changing the ruleset too.
