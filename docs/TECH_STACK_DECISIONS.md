# Technology decisions

| Area | Choice | Why | Alternatives considered |
| --- | --- | --- | --- |
| Repo shape | npm workspaces monorepo + Go module | One place for contracts shared by API and web; Go agent builds independently | Separate repos (harder to keep protocol in sync) |
| Shared contracts | `@homelink/contracts` (TypeScript + Zod), consumed as source | Same validation on server and client; Go mirrors it in `internal/protocol` | OpenAPI codegen (mobile clients hand-write DTOs against the generated OPENAPI.yaml) |
| API | Node.js, Express 5, TypeScript | Matches ArungaStudio's Express stack; Express 5 forwards async errors natively | Fastify, NestJS (would diverge from ArungaStudio conventions) |
| Database | MongoDB + Mongoose 9 | ArungaStudio baseline (Atlas M0); 9.x required — earlier driver versions carry critical advisories | Postgres (not in the approved infra) |
| Auth | Pluggable: `local` (scrypt + HS256 JWT + rotating refresh tokens) or `firebase` (ID-token verification) | Firebase is the ArungaStudio identity provider but no project credentials were available; `local` makes the slice runnable and testable today. Authorisation always lives in Home Link's own DB. | Firebase-only (blocked), Auth0 (paid, new account) |
| Web | React 18, Vite 6, TS, Tailwind **3**, React Router 7, TanStack Query 5, React Hook Form + Zod 4 | Required ArungaStudio-compatible stack; Tailwind 4 and Next.js explicitly excluded | — |
| Charts | Hand-written SVG | One chart type so far; full control of gaps for unreachable periods and an accessible data table | Recharts/visx (add when more chart types are needed) |
| Gateway agent | Go (stdlib only) | Static binaries for ARM/MIPS OpenWrt targets, no runtime, small attack surface; zero third-party modules today | Rust (stronger guarantees, slower delivery) |
| Gateway transport | Outbound HTTPS + per-request Ed25519 signatures | Works on Render Free (no broker, TLS terminated at the edge); gives device identity, integrity and replay protection without mTLS | MQTT 5 over mTLS (needs a broker that is not available — see DECISION_LOG D-004) |
| Gateway identity | Ed25519 key generated on device; public key registered at pairing | Private key never leaves the device; cheap to verify | X.509 client certs (needs CA + mTLS termination; planned) |
| Device ID lookups | HMAC-SHA256(pepper, MAC) as the upsert key | Allows lookup/dedupe without relying on raw MAC indexes; MACs are masked for lower roles in the API | Hashing only (would lose the identifier the owner needs to see) |
| Tests | Vitest, Supertest, mongodb-memory-server (replica set), Testing Library, `go test` | Real MongoDB semantics (transactions, unique indexes, TTL) in CI without external services | Mocks of Mongoose (would hide index/transaction bugs) |
| Android | Kotlin 2.0, Jetpack Compose (Material 3 with ArungaStudio tokens), Hilt, Room (response cache), WorkManager (opt-in alert polling), Retrofit + OkHttp + kotlinx.serialization, Android Keystore, BiometricPrompt | Directive's preferred stack; all Google/Jetpack-maintained | Flutter / React Native (one codebase, but the directive asks for native) |
| iOS | Swift 5.10, SwiftUI (iOS 17, Observation), URLSession async/await, Keychain, LocalAuthentication, XcodeGen | Native, no third-party dependencies; XcodeGen keeps the project reviewable as text | CocoaPods/SPM libraries (unnecessary) |
| Troubleshooting | Deterministic rules in `@homelink/contracts` | Testable, never invents data, no external dependency | LLM provider (needs approval; see AI_TROUBLESHOOTING.md) |
| API docs | Route table + Zod `toJSONSchema` → OPENAPI.yaml, with a drift test | Docs cannot silently diverge from code | Hand-written YAML (drifted in v0.1) |
