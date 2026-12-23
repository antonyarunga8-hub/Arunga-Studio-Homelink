# Roadmap

| Phase | Scope | Blockers |
| --- | --- | --- |
| **1. Vertical slice** (done) | Auth, households, RBAC, gateway pairing, signed telemetry, device inventory, health, web dashboard, Go agent, docs, CI | — |
| 2. Household management | Invitations (expiring, single-use), roles, removal, ownership transfer, per-household permission overrides | — |
| 3. Commands & diagnostics | Allowlisted command model (expiry, idempotency, ack states), signed long-poll delivery, on-demand diagnostics, audit | — |
| 4. Hardware verification | Reference OpenWrt device, procd service, opkg package, least-privilege user, offline buffer, signed updates | Physical router |
| 5. Notifications | Gateway offline/restored, new device, degradation; preferences, quiet hours, rate limits; FCM/APNs | Push credentials (approval) |
| 6. Android | Kotlin/Compose app to parity with web | JDK + Android SDK |
| 7. iOS | Swift/SwiftUI app | macOS + Xcode, Apple developer account |
| 8. Privacy & admin | Export, deletion, retention jobs, admin portal with support sessions | — |
| 9. Hardening & deploy | Playwright + axe, ESLint, pen-test, Render/Firebase/Atlas deployment | Approval for deployment |
| Later | MQTT 5 / mTLS transport, TR-369 USP adapter, statistical anomaly detection, optional AI assistant | Paid infrastructure / external AI need approval |
