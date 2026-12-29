# Security threat model (STRIDE)

Assets: household membership and roles; invitations; gateway commands; device inventory (MACs, hostnames — personal data); telemetry; gateway device keys; user credentials and sessions; audit trail.

Trust boundaries: browser ↔ API; gateway ↔ API (internet); agent ↔ router internals; API ↔ MongoDB.

| # | Threat | Boundary | Mitigation in place | Residual risk / next step |
| --- | --- | --- | --- | --- |
| T1 | Another user reads a household by changing an ID | Browser↔API | Membership check per request, 404 for non-members, every query scoped by resolved household; tests | Keep test coverage for every new route |
| T2 | Stolen access token | Browser↔API | 15-min lifetime, memory-only storage, revoke-all bumps tokenVersion | No MFA yet |
| T3 | Stolen refresh token | Browser↔API | httpOnly cookie, strict rotation with no grace period: any reuse revokes the family and is audited (`auth.refresh_reuse`) | A client that loses a refresh response must sign in again. Device binding not implemented |
| T4 | Credential stuffing / brute force | Browser↔API | Rate limits, scrypt, uniform errors, per-account lockout after 10 failures | No breached-password check, no MFA |
| T5 | CSRF on refresh/logout | Browser↔API | Custom header + CORS allow-list + SameSite | Cross-site deploy uses SameSite=None; relies on header + CORS |
| T6 | Gateway impersonation | Gateway↔API | Ed25519 per-device keys, signatures, revocation | Key theft from a rooted router → owner must revoke |
| T7 | Replay of gateway requests | Gateway↔API | Timestamp window + unique nonce store | — |
| T8 | Pairing-code guessing | Gateway↔API | ~60-bit codes, 15-min life, single use, 20/15 min/IP | Distributed guessing across IPs: still infeasible at this entropy |
| T9 | Malicious telemetry (injection, oversized, fake simulated data) | Gateway↔API | Strict schemas, size caps, source policy, no HTML rendering of fields without escaping | A compromised real gateway can still lie about its own network |
| T10 | Remote command abuse | API↔Gateway | Fixed allowlist on server and agent, strict params, per-command permission and capability checks, confirmation for disruptive commands, idempotency, expiry, timeouts, audit; no shell; ubus allowlist ([COMMAND_SECURITY.md](COMMAND_SECURITY.md)) | A household admin can restart their own agent; nothing beyond the allowlist |
| T11 | Router admin exposure | Router | Agent is outbound-only; never opens ports | — |
| T12 | Insider/platform admin snooping | API↔DB | Platform roles granted only by CLI; admin API exposes no telemetry, devices or commands; every admin action and search audited | Anyone with direct database access can read everything: restrict Atlas users |
| T13 | Database exposure | API↔DB | No secrets/private keys/raw tokens stored; MAC HMAC keys | Atlas encryption at rest and network allow-list to be confirmed at deploy |
| T14 | Denial of service | All | Rate limits, body limits, bounded queries | Render Free capacity is the practical limit |
| T15 | Supply chain | Build | Lockfile, `npm audit` and `govulncheck` in CI, Go agent has zero third-party modules | Signed releases planned |
| T16 | Log leakage | API | pino redaction of secrets | Review logs before enabling external log shipping |
| T17 | Invitation token theft or guessing | Browser↔API | 256-bit single-use tokens, stored hashed, in the URL fragment (not sent to servers or logs), expiry, revocation, optional email binding, 30/15 min/IP; void once the inviter is removed or could no longer grant that role | A forwarded link can be used by whoever receives it unless email-bound |
| T18 | Privilege escalation through roles | Browser↔API | Rank rules: only grant/manage roles below your own; owner only via explicit transfer; removal or demotion also withdraws that person's invitations, pairing codes and queued commands; server-side checks with tests | — |
| T19 | Gateway key theft | Gateway | 0600 key files, 30-day rotation with proof of possession, revocation; previous fingerprints recorded; a lost rotation response is settled without a restart | A rooted router can still act as itself until revoked |
| T20 | Mobile device theft | Mobile | Refresh token encrypted with Keystore / Keychain this-device-only, optional biometric app lock, backup excluded, sign-out clears cache | No remote wipe; revoke the session from another device |
| T21 | Abuse of the troubleshooting engine | API | Rule-based, reads only the household's own evidence, cannot queue commands | Applies equally to any future AI provider |
| T22 | Signed device data sent to another host by a redirect or captive portal | Gateway↔API | The agent never follows redirects; HTTPS only | — |
| T23 | Injected script in the web app | Browser | CSP without inline scripts, plus other security headers, in `firebase.json` | `connect-src` allows any `https:` host until the API host is known; Google Fonts is still a third party |
