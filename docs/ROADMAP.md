# Roadmap

| Phase | Scope | Status / blockers |
| --- | --- | --- |
| 1. Vertical slice | Auth, households, RBAC, pairing, signed telemetry, devices, health, web dashboard, Go agent, docs, CI | Done (`d61d3c7`) |
| 2. Platform | Invitations and five roles, account security, commands and diagnostics, incidents, notifications, admin console, privacy (export, deletion, retention), agent 0.2.0, Android and iOS apps, mobile CI | Implemented on `phase-2/platform`; see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) for what is not verified |
| 3. Hardware verification | Run the checklist in [OPENWRT_COMPATIBILITY.md](OPENWRT_COMPATIBILITY.md) on a reference router; opkg package; least-privilege user | Needs a physical OpenWrt router |
| 4. Delivery channels | Email (verification, reset, invitations), FCM/APNs push, iOS background alerts | Provider accounts and credentials (approval) |
| 5. Deployment | Render + Atlas + Firebase Hosting per [DEPLOYMENT.md](DEPLOYMENT.md); uptime monitoring; backups | Approval to deploy |
| 6. Hardening | MFA, Playwright + axe browser tests, ESLint/Prettier, external penetration test, signed agent updates | — |
| 7. Mobile release | Signing, store listings, closed testing | Developer accounts, approved app IDs |
| Later | MQTT 5 / mTLS transport, TR-369 USP adapter, iwinfo adapter, anomaly detection, optional AI explanations | Paid infrastructure / AI provider need approval |
