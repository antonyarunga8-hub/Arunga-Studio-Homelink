# CI/CD

Workflow: `.github/workflows/ci.yml` (runs on pushes to `main` and on pull requests). **It has not run on GitHub yet** — nothing has been pushed.

| Job | Steps |
| --- | --- |
| `node` | `npm ci` → `npm run typecheck` (contracts, server, web) → `npm test` (contracts unit, API integration with in-memory MongoDB replica set, web component tests) → `npm run build` → `npm audit --audit-level=high --omit=dev` |
| `gateway` | `gofmt` check → `go vet` → `go test -race` → cross-compile linux/arm64, linux/mipsle (softfloat), linux/amd64 → `govulncheck` |

Not yet in CI: ESLint/Prettier (no lint config yet), Playwright E2E, axe accessibility, Android and iOS builds, deployment. No CD: deployments are manual and require approval.
