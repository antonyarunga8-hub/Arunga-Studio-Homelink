# CI/CD

Two GitHub Actions workflows check every change; a third takes screenshots when asked. The repository is public, so standard GitHub-hosted
runners (including macOS) are free.

## `.github/workflows/ci.yml` — every push to `main` or `phase-2/**`, and every pull request

| Job | Steps |
| --- | --- |
| Contracts, API and web | `npm ci` → `npm run typecheck` (contracts, server, web) → `npm test` (contract unit tests; API integration tests against an in-memory MongoDB replica set, including the OpenAPI drift test; web component tests) → `npm run build` → `npm audit --audit-level=high --omit=dev` |
| Gateway agent (Go) | `gofmt` check → `go vet` → `go test -race` → cross-compile linux/arm64, linux/mipsle (softfloat), linux/amd64, linux/arm (v7) → `govulncheck` |

The run for `d61d3c7` (first slice) passed on GitHub. The `phase-2/platform`
branch has run CI since 2026-12-29; results are in
[TESTING_STRATEGY.md](TESTING_STRATEGY.md).

## `.github/workflows/screenshots.yml` — started by hand

Runs the web, Android and iOS apps against `npm run lab` and keeps pictures of their real screens as artifacts for
14 days. Web and Android are paired with the real agent on the runner. It checks nothing and is not required
for `main`. Rules for the pictures: [ASSET_POLICY.md](visual-documentation/ASSET_POLICY.md).

## `.github/workflows/mobile.yml` — every pull request, and `main` when mobile files change

On a pull request without mobile changes, the Android and iOS jobs are skipped and
"Mobile result" says that they were not tested. The workflow must always start, because
`main` is meant to require its checks ([stage 1](PHASE_3_STAGE_1_REPOSITORY_PROTECTION.md)).

Branches are tested through their pull request, not on push as well, so each
update asks for one macOS runner. A newer commit cancels the older run.

| Job | Runner | Steps |
| --- | --- | --- |
| Android | ubuntu-24.04 | JDK 17, SDK platform 35, build tools 35.0.0 → Gradle wrapper validation → `testDebugUnitTest` → `lintDebug` → `assembleDebug assembleDebugAndroidTest` → `assembleRelease` (minified, unsigned) → `scripts/ci/verify-apks.sh` (alignment, signature, code, package, test target) |
| Android UI | ubuntu-24.04 | Android 14 emulator → `connectedDebugAndroidTest` → `scripts/ci/count-junit.py` (fails if no test ran) |
| iOS | macos-15-intel | Xcode 16.4, XcodeGen 2.49.1 (checksum pinned) → generate the project → start an iPhone simulator that Xcode's SDK supports → `build-for-testing` → `test-without-building` (unit + UI tests) → check the result bundle → compile the unsigned Release app for arm64 iPhones |
| Mobile result | ubuntu-24.04 | Fails unless all three passed; names a missing macOS runner as an infrastructure problem |

Artifacts, kept 14 days: `homelink-debug-apk` (app and test APKs),
`android-reports` (unit tests and lint), `android-ui-results`, `ios-results` (logs,
`HomeLink.xcresult`, simulator app). The project has no Swift package
dependencies, so there is nothing to resolve or cache on iOS.

A job's `defaults` replace the workflow's instead of adding to them. Every job that sets
`working-directory` must therefore repeat `shell: bash`; without it a failure before `| tee` is hidden.

The iOS UI tests run separately. If the simulator cannot start Apple's test runner, so that no
test ran, it is restarted once and the summary says so. A failed test is never repeated.

### Why an Intel Mac

GitHub has been short of arm64 Macs since November 2026. A job that gets none is
cancelled after 15 minutes with no steps, which a workflow cannot change. That
happened to 3 of our first 5 iOS attempts. GitHub's image maintainers report the
shortage on `macos-15` and `macos-26`, and occasionally on
`macos-15-intel` ([runner-images issue 15291](https://github.com/actions/runner-images/issues/15291#issuecomment-7035028373)).

`macos-15-intel` is a standard label, free for public repositories, with the same
macOS, Xcode build (16F6) and simulators. The difference: simulator tests run as
x86_64. The arm64 compile step covers the iPhone processor, but does not run on it.

This improves the odds; it does not remove the problem. Of our first two Intel
attempts, one got a Mac in 4 seconds and one never got a Mac.

**If "Mobile result" says "Infrastructure, not the app":** iOS was not tested. Use
*Re-run failed jobs*. Once the workflow is on `main`, *Run workflow* can also pick
the arm64 `macos-15` runner.

## Running the same checks locally

```bash
npm ci && npm run typecheck && npm test && npm run build
npm run openapi -w server            # regenerate docs/OPENAPI.yaml and the API table
cd gateway && gofmt -l . && go vet ./... && go test ./...
cd android && ./gradlew testDebugUnitTest lintDebug assembleDebug   # JDK 17 + Android SDK 35
node scripts/e2e-journeys.mjs <agent-binary> <empty-dir>            # needs a running API
```

## Not in CI

ESLint/Prettier (no configuration yet), browser E2E (Playwright) and automated
accessibility audits, the live end-to-end journey script (it needs a running API
and agent), tests on physical devices, and any deployment. There is **no CD**:
deployments are manual and need approval.
