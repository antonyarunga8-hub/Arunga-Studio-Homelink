# Known limitations (v0.1.0)

## Not built
- Android and iOS apps (no Android toolchain; iOS needs macOS).
- Household invitations, member and role management, ownership transfer.
- Remote command channel and on-demand diagnostics.
- Notifications, preferences, quiet hours.
- Administrative portal and platform roles.
- Password recovery (needs an approved email provider).
- Data export, account deletion, household deletion.
- AI-assisted troubleshooting.

## Built but limited
- **No physical gateway hardware tested.** OpenWrt and Linux adapters are verified only against fixture data.
- **Firebase auth path unverified** — no project credentials were used.
- **mTLS not used** — Render terminates TLS; HL1 signatures provide device authentication instead.
- **Offline buffering** — the agent does not queue telemetry while the cloud is unreachable; gaps appear in history.
- **Rate limiting** is in-memory per instance.
- **Device retention** — devices not seen for a long time are never purged; audit TTL not applied.
- **Latency** is TCP connect time, not ICMP RTT; throughput/speed tests not implemented.
- **Connection type** is `unknown` for non-Wi-Fi devices (wired cannot be confirmed from ARP alone).
- **Web** has component tests only — no browser E2E or automated accessibility audit yet.
- **No lint configuration** (ESLint/Prettier) yet; type checking and `gofmt` are enforced.
- **Not deployed**; CI has not run on GitHub yet.
