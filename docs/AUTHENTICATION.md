# Authentication

One authentication model serves the web app, the Android app and the iOS app.
Gateways authenticate separately with signed requests (see
[GATEWAY_PROTOCOL.md](GATEWAY_PROTOCOL.md)).

## Accounts

| Item | Implementation |
|---|---|
| Provider | `AUTH_PROVIDER=local` (default): email + password. `firebase` verifies Firebase ID tokens with the Admin SDK — code exists, **not verified** (no Firebase project credentials). |
| Password storage | scrypt with a per-user random salt (`server/src/modules/auth/auth.service.ts`). Passwords are never logged or returned. |
| Password rules | 12–128 characters (`passwordSchema` in `packages/contracts`). Same rule in web, Android (`passwordProblem`) and iOS (`Format.passwordProblem`). |
| Email verification | `POST /api/v1/auth/email/verify/request` (signed in) issues a single-use token (hashed at rest, valid 48 h). `POST /email/verify/confirm` consumes it. |
| Password reset | `POST /password/reset/request` always answers 202 (no account enumeration), reporting only whether email delivery is available; the single-use token is valid 30 minutes. `POST /password/reset/confirm` sets the password, revokes every session and bumps the token version. |
| Email delivery | **Not available.** `MAIL_PROVIDER=none` sends nothing; `dev-outbox` keeps messages in memory for tests and is refused in production. Verification and reset links therefore reach users only once a provider is integrated (BLOCKED: needs provider account and approval). |

## Tokens and sessions

* **Access token**: HS256 JWT, 15 minutes (`ACCESS_TOKEN_TTL_SEC`), carrying the
  user ID, a token version (`tv`) and the session ID (`sid`). Every request
  checks the signature, expiry, that the user is active, that `tv` matches the
  user's current token version, and that the session is still active.
* **Refresh token**: 256-bit random value, stored only as a SHA-256 hash, 30 days
  (`REFRESH_TOKEN_TTL_DAYS`). It **rotates on every use**. Each login starts a
  token *family*; presenting an already-used token revokes the whole family
  (reuse detection), signing that session out everywhere it was used.
* **Where tokens live**

| Client | Access token | Refresh token |
|---|---|---|
| Web | Memory only | `hl_refresh` cookie: httpOnly, Secure in production, SameSite from `COOKIE_SAMESITE`, path-scoped to `/api/v1/auth` |
| Android | Memory only | AES-256-GCM ciphertext in private preferences; the key lives in the Android Keystore. Excluded from backup and device transfer. |
| iOS | Memory only | Keychain, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` |

* Clients identify themselves with `X-HL-Client: web | native`. Only `native`
  clients receive the refresh token in the response body; web clients get the
  cookie. The header is required on auth routes.
* All three clients serialise refreshes (web: a shared promise, and a browser lock so tabs take turns; Android: a
  `Mutex` in `SessionManager`; iOS: the `TokenRefresher` actor) so concurrent
  401s spend the refresh token once and do not trip reuse detection.
* **No answer is not a rejection.** Only a 401 or 403 from the refresh route ends
  a session. If the server cannot be reached, the web app offers a retry and the
  mobile apps open with their saved data (the profile is stored beside the
  refresh token). A web sign-out that could not reach the server is completed
  the next time the app opens.

## Session management

* `GET /api/v1/auth/sessions` lists active sessions (device description from
  the user agent, last use). `DELETE /sessions/:id` revokes one;
  `POST /sessions/revoke-all` signs out everywhere (also bumps the token version
  so outstanding access tokens die immediately).
* Changing the password revokes all other sessions and returns a fresh pair to
  the current client.
* Disabling a user (platform admin) bumps the token version and revokes sessions.

## Brute-force protection

| Control | Setting |
|---|---|
| Per-IP rate limits | login 10/15 min, register 10/h, refresh 60/15 min, password reset 5/15 min, password change 10/15 min, email verification 10/15 min |
| Per-account lockout | `LOGIN_LOCKOUT_THRESHOLD` (10) consecutive failures lock the account for `LOGIN_LOCKOUT_MINUTES` (15). While locked, even the correct password gets "Email or password is incorrect", so lockout does not reveal account existence. |
| Error messages | Generic for credentials; validation errors never echo secrets. |

## Account deletion and export

See [PRIVACY_AND_DATA_RETENTION.md](PRIVACY_AND_DATA_RETENTION.md). Deletion
requires the password and the literal confirmation `DELETE`; owners must
transfer or delete their households first.

## Verification status

| Capability | Status |
|---|---|
| Register, login, logout, refresh rotation, reuse detection, session list/revoke, password change, lockout | VERIFIED — server integration tests (`server/test/*.test.ts`) and manual browser run |
| Password reset and email verification token flows | VERIFIED with the in-memory dev outbox in tests; real delivery BLOCKED (no email provider) |
| Android session handling | Unit-tested against MockWebServer (`SessionAndApiTest`); see [ANDROID_DEVELOPMENT.md](ANDROID_DEVELOPMENT.md) for build status |
| iOS session handling | Tests written (`APIClientTests`); run only in macOS CI — NOT VERIFIED locally |
| Firebase provider | IMPLEMENTED, NOT VERIFIED (needs project credentials) |
