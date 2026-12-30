# Phase 3, stage 1: protection of `main`

**Status: BLOCKED.** The configuration is ready but **not active**: changing it needs the
owner's GitHub sign-in, which the development environment does not have.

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

## New configuration

[`.github/rulesets/protect-main.json`](../.github/rulesets/protect-main.json):

- Changes only through a pull request; all six checks must pass on its latest commit.
- No force pushes, no deletion, review conversations must be resolved.
- Nobody may bypass it, administrators included.
- **No approvals required.** GitHub does not let people approve their own pull request, so with one
  maintainer this would block every change. Raise it to 1 when a second person joins.
- The branch need not be up to date with `main` first. Requiring it would repeat the scarce iOS job after every merge.

## Activate it

**Merge the pull request that contains `3e83b3f` first, or right after.** Until then, pull requests without mobile changes cannot be merged.

Either sign in once in a terminal, after which the assistant can apply and check it:

```powershell
gh auth login --hostname github.com --git-protocol https --web
```

or in the browser: repository **Settings → Rules → Rulesets → New ruleset → Import a ruleset**, choose the file, and **Create**.

## Verification, to do

- [ ] The public API shows the ruleset as active with all rules
- [ ] A pull request without mobile files gets all six checks
- [ ] A pull request whose checks have not passed cannot be merged
- [ ] A direct push to `main` is refused (tried with an empty commit; if it were accepted, nothing in the files would change)

## Limits

- The owner can still switch the ruleset off. That is the way out of a lock, and GitHub records it.
- When GitHub has no Mac, a mobile change waits until *Re-run failed jobs* gets one. That is intended.
- A pull request can change the workflow that checks it. Look at changes in `.github/` with care.
- Renaming a job means changing the ruleset too.
