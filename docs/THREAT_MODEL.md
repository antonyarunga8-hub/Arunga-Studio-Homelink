# Threat model (STRIDE, v0.1.0)

Assets: household membership and roles; device inventory (MACs, hostnames — personal data); telemetry; gateway device keys; user credentials and sessions; audit trail.

Trust boundaries: browser ↔ API; gateway ↔ API (internet); agent ↔ router internals; API ↔ MongoDB.

| # | Threat | Boundary | Mitigation in place | Residual risk / next step |
| --- | --- | --- | --- | --- |
| T1 | Another user reads a household by changing an ID | Browser↔API | Membership check per request, 404 for non-members, every query scoped by resolved household; tests | Keep test coverage for every new route |
| T2 | Stolen access token | Browser↔API | 15-min lifetime, memory-only storage, revoke-all bumps tokenVersion | No MFA yet |
| T3 | Stolen refresh token | Browser↔API | httpOnly cookie, rotation, reuse detection revokes family | Device binding not implemented |
| T4 | Credential stuffing / brute force | Browser↔API | Rate limits, scrypt, uniform errors and timing | No per-account lockout or breached-password check |
| T5 | CSRF on refresh/logout | Browser↔API | Custom header + CORS allow-list + SameSite | Cross-site deploy uses SameSite=None; relies on header + CORS |
| T6 | Gateway impersonation | Gateway↔API | Ed25519 per-device keys, signatures, revocation | Key theft from a rooted router → owner must revoke |
| T7 | Replay of gateway requests | Gateway↔API | Timestamp window + unique nonce store | — |
| T8 | Pairing-code guessing | Gateway↔API | ~60-bit codes, 15-min life, single use, 20/15 min/IP | Distributed guessing across IPs: still infeasible at this entropy |
| T9 | Malicious telemetry (injection, oversized, fake simulated data) | Gateway↔API | Strict schemas, size caps, source policy, no HTML rendering of fields without escaping | A compromised real gateway can still lie about its own network |
| T10 | Remote command abuse | Gateway | No command channel exists; ubus allowlist | Design reviewed before command channel ships |
| T11 | Router admin exposure | Router | Agent is outbound-only; never opens ports | — |
| T12 | Insider/platform admin snooping | API↔DB | No admin endpoints exist yet | Support-session design required before admin portal |
| T13 | Database exposure | API↔DB | No secrets/private keys/raw tokens stored; MAC HMAC keys | Atlas encryption at rest and network allow-list to be confirmed at deploy |
| T14 | Denial of service | All | Rate limits, body limits, bounded queries | Render Free capacity is the practical limit |
| T15 | Supply chain | Build | Lockfile, `npm audit` and `govulncheck` in CI, Go agent has zero third-party modules | Signed releases planned |
| T16 | Log leakage | API | pino redaction of secrets | Review logs before enabling external log shipping |
