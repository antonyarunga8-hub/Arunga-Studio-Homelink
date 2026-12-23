# Testing strategy

| Layer | Tool | What it proves | Location |
| --- | --- | --- | --- |
| Contracts | Vitest | Health scoring rules, RBAC table invariants, canonical signing string, strict telemetry schema | `packages/contracts/src/*.test.ts` |
| API integration | Vitest + Supertest + mongodb-memory-server (single-node **replica set**, real MongoDB 7.0) | Auth flows, refresh rotation and reuse detection, cookie flags, revoke-all, tenant isolation (404 for other households, cross-household device edit), RBAC denials + audit, enrollment single-use, signed requests (replay, tamper, skew, unsigned, wrong key), data-source policy, revocation lockout, MAC masking, audit trail, production config guards | `server/test/vertical-slice.test.ts` |
| Web components | Vitest + Testing Library (jsdom) | Health ring announces text status, dev-data banner, chart gaps and accessible table, empty chart state | `web/src/components/*.test.tsx` |
| Gateway agent | `go test` | OpenWrt/Linux parsers against fixtures, ubus allowlist, `/proc` stats, development data labelling, signing verifiable by a test server, revocation mapping, plain-HTTP refusal, DNS/TCP probe maths, key persistence and decommission, agent loop stop on revoke, bounded backoff | `gateway/internal/**/*_test.go` |

**Mocks are labelled.** API tests use `MockGateway` (`server/test/helpers.ts`), a Node implementation of the HL1 signer. Go adapter tests use hand-written fixtures. None of these is evidence of compatibility with a physical router.

## Running

```powershell
npm test                                    # all JS workspaces
cd gateway; go vet ./...; go test ./...
```

On a slow connection the first API test run downloads a MongoDB binary (~630 MB on Windows, ~70 MB on Linux). Point `MONGOMS_SYSTEM_BINARY` at an existing `mongod` to skip it.

## Not yet covered
Browser E2E (Playwright) across the real slice, axe accessibility scans, load tests (p95 targets), Firebase provider against a real project, hardware-in-the-loop gateway tests, Android/iOS tests (apps not built).

## Latest recorded results

Environment: Windows 11, Node 26.15.0, npm 11.21.3, Go 1.27.5, 2026-12-23.

| Check | Result |
| --- | --- |
| `tsc` contracts / server / web | Pass (0 errors) |
| Contracts unit tests | 9 / 9 pass |
| Web component tests | 5 / 5 pass |
| API integration tests (real `mongod` 7.0.24 replica set) | 20 / 20 pass |
| `gofmt -l`, `go vet` | Clean |
| Go tests (adapters, agent, diagnostics, identity, transport) | All packages pass |
| Go cross-compile linux/arm64, linux/mipsle, linux/amd64, windows/amd64 | Pass (6.5–7.8 MB static binaries) |
| `npm run build` server (tsup) and web (Vite) | Pass (web JS 405 kB / 121 kB gzip) |
| `npm audit --omit=dev` | Initially 13 (2 critical: mongodb driver/mongoose; 2 high: zod, react-router). Fixed by upgrading to mongoose 9.13, zod 4.6, react-router 7.18, firebase-admin 14.7 → **0 vulnerabilities** |
| Production config guard | Verified: built server refuses to start with `ALLOW_DEV_GATEWAYS=true` and placeholder secrets under `NODE_ENV=production` |
| Live local end-to-end (manual, browser + real processes) | Pass — see below |

## Live local end-to-end run (2026-12-23)

Real processes, not mocks: `mongod` 7.0.24 (single-node replica set), the API dev server, the Vite web app, and the compiled Go agent (`windows/amd64`) using the **development adapter**.

1. Registered an account in the web app → created household → generated a pairing code.
2. `homelink-agent enroll` with that code → gateway created; reusing the same code was rejected (`401 invalid_enrollment_code`).
3. `homelink-agent run` → signed telemetry accepted every 60 s. The dashboard showed the development banner, a health score from **real** DNS/TCP probes made by this PC, six devices labelled *Simulated*, and the gateway online. Both dark and light themes were checked.
4. Removed the gateway in the UI → on its next cycle the agent received `gateway_revoked` and stopped.

What this does **not** prove: anything about a physical router. Device data came from the development adapter. No OpenWrt/Linux router was available, so the OpenWrt adapter has only been tested against fixture files (see `HARDWARE_COMPATIBILITY.md`).
