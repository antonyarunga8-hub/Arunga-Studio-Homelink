# Engineering review, 2026-12-29

Scope: the whole repository on `phase-2/platform` from `ba4b2fe`: API, contracts,
gateway agent, web, Android, iOS and CI. This is a review by the development
assistant, not an independent penetration test.

**Verdict:** the architecture is sound and was kept. Tenant isolation, role checks
and gateway signatures held up. The defects were in what happens around them:
access that outlived a removal, races, and screens that treated "no data" as
"offline" or "signed out".

## Findings

Severity: H = could give or keep access wrongly, lock someone out, or show false
data; M = wrong behaviour in a realistic case; L = hardening.
"Test" names where the regression test is.

| Area | Sev. | Finding | Status | Test |
|---|---|---|---|---|
| API | H | A removed or demoted administrator could return with an invitation, pairing code or queued command they had created | Fixed | server/test/hardening.test.ts |
| API | H | Two ownership changes at once could break the one-owner rule | Fixed | hardening |
| API | H | Refresh-token races; reuse was not audited; failed-login counting was not atomic | Fixed | hardening |
| API | H | Late or repeated reports could overwrite newer device state or count twice | Fixed | hardening |
| API | H | Devices were shown as offline when their state was unknown | Fixed | hardening |
| API | M | Member limit not enforced on acceptance; email addresses visible to roles that should not see them; unsafe production settings accepted; some errors returned 500 | Fixed | hardening |
| API | M | Creating a household failed on a standalone MongoDB (Atlas not affected) | Fixed | standalone.test.ts |
| API | M | Firebase "sign out everywhere" did not revoke Firebase sessions | Written, **not verified** (no Firebase project) | none |
| Agent | H | A lost key-rotation response locked the gateway out, and the next rotation could discard the only valid key | Fixed | agent_test.go |
| Agent | H | An unreadable device table stopped all reporting, or marked everyone offline | Fixed | agent_test.go, adapters_test.go |
| Agent | M | Command expiry used the router clock; a command without a valid expiry was run | Fixed | agent_test.go, executor_test.go |
| Agent | M | Redirects were followed | Fixed | client_test.go |
| Web | H | Losing the connection signed people out; two open tabs could end the session | Fixed | session.test.tsx |
| Web | M | An offline sign-out was undone on the next visit | Fixed | session.test.tsx |
| Web | M | Device links in notifications led nowhere; long lists stopped at the first page; devices could not be removed | Fixed | session.test.tsx |
| Web | L | No security headers for hosting | Added, not deployed | browser check |
| Android | M | Starting offline showed the sign-in screen; clearing a device name failed | Fixed | SessionAndApiTest.kt |
| iOS | M | Losing the connection signed people out | Fixed | APIClientTests.swift (passed in CI on a simulator) |
| CI | L | Phase 2 branches did not trigger CI; Go version was outdated | Fixed; first run in TESTING_STRATEGY.md | none |
| CI | M | `gradlew` was not executable, so the Android job could not start on Linux | Fixed, not yet re-run | none |

## Before release

1. Get the Android CI job passing.
2. Test on a physical OpenWrt router, an Android phone and an iPhone.
3. Put the web app and API under one domain, or sessions will fail in browsers
   that block third-party cookies ([KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)).
4. Choose an email provider: password reset cannot reach users without one.
5. Deploy the API before agent 0.3.0.

Test results: [TESTING_STRATEGY.md](TESTING_STRATEGY.md).
