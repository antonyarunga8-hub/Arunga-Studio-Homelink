# CI/CD

Two GitHub Actions workflows. The repository is public, so standard GitHub-hosted
runners (including macOS) are free.

## `.github/workflows/ci.yml` — every push to `main` or `phase-2/**`, and every pull request

| Job | Steps |
| --- | --- |
| Contracts, API and web | `npm ci` → `npm run typecheck` (contracts, server, web) → `npm test` (contract unit tests; API integration tests against an in-memory MongoDB replica set, including the OpenAPI drift test; web component tests) → `npm run build` → `npm audit --audit-level=high --omit=dev` |
| Gateway agent (Go) | `gofmt` check → `go vet` → `go test -race` → cross-compile linux/arm64, linux/mipsle (softfloat), linux/amd64, linux/arm (v7) → `govulncheck` |

The run for `d61d3c7` (first slice) passed on GitHub. The `phase-2/platform`
branch is on GitHub, but CI has not run for it: until 2026-12-29 pushes only
triggered CI on `main`.

## `.github/workflows/mobile.yml` — changes under `android/` or `ios/`, or manual

| Job | Runner | Steps |
| --- | --- | --- |
| Android | ubuntu-latest | JDK 17 → Gradle wrapper validation → `testDebugUnitTest` → `lintDebug` → `assembleDebug assembleDebugAndroidTest` → upload the debug APK as an artifact |
| iOS | macos-15 | Install XcodeGen → `xcodegen generate` → choose an available iPhone simulator → `xcodebuild test` with code signing disabled (unit + UI tests) |

Instrumented Android UI tests (`connectedDebugAndroidTest`) need an emulator and
are not run in CI yet; their APK is built so they compile.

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
and agent), emulator/device UI tests, and any deployment. There is **no CD**:
deployments are manual and need approval.
