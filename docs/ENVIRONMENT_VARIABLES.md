# Environment variables

Validated at start-up by `server/src/config/env.ts`; the server exits with a
message naming the variable if anything is invalid. Templates:
[`server/.env.example`](../server/.env.example), [`web/.env.example`](../web/.env.example).
Real `.env` files are git-ignored and must never be committed.

## Server

| Variable | Default | Allowed | Notes |
|---|---|---|---|
| `NODE_ENV` | — (required) | development, test, production | Production enables the guards below. No default, so a forgotten setting cannot quietly switch them off. |
| `LOG_LEVEL` | info | pino levels | Read by the logger; tests are silent. |
| `PORT` | 4000 | 1–65535 | Render sets this. |
| `MONGODB_URI` | — (required) | URI | Secret. Atlas SRV string in production. |
| `CORS_ORIGINS` | http://localhost:5173 | comma list | Exact web origins. |
| `AUTH_PROVIDER` | local | local, firebase | firebase needs `FIREBASE_PROJECT_ID` and Google credentials (not verified). |
| `FIREBASE_PROJECT_ID` | — | | Required with `AUTH_PROVIDER=firebase`. |
| `GOOGLE_APPLICATION_CREDENTIALS` | — | path | Read by the Firebase Admin SDK only. Secret file, never committed. |
| `JWT_ACCESS_SECRET` | — (required) | ≥ 32 chars | Secret. Placeholder refused in production. |
| `ACCESS_TOKEN_TTL_SEC` | 900 | 60–3600 | |
| `REFRESH_TOKEN_TTL_DAYS` | 30 | 1–90 | |
| `COOKIE_SAMESITE` | lax | lax, strict, none | `none` forces `Secure`; needed when web and API are on different sites. |
| `DEVICE_ID_PEPPER` | — (required) | ≥ 16 chars (use 32+) | Secret. Keys device identities; **changing it makes every device look new**. Placeholder refused in production. |
| `ALLOW_DEV_GATEWAYS` | false | true/false | Must be false in production. |
| `ENABLE_GENERAL_PAYMENTS` | false | false | `true` is always refused (payments not approved). |
| `TELEMETRY_RETENTION_DAYS` | 30 | 1–365 | Telemetry and device events. |
| `DEVICE_RETENTION_DAYS` | 90 | 7–730 | Devices not seen for this long are deleted. |
| `AUDIT_RETENTION_DAYS` | 365 | 30–3650 | |
| `RATE_LIMIT_DISABLED` | false | true/false | Tests only; refused in production. |
| `TRUST_PROXY` | 1 | 0–5 | Number of proxies in front. Measure it on the host: too low makes all visitors share one rate limit, too high lets them evade it. Users report about 3 on Render. |
| `APP_BASE_URL` | http://localhost:5173 | URL | Used in invitation, verification and reset links. |
| `MAIL_PROVIDER` | none | none, dev-outbox | No real provider exists yet. `dev-outbox` (in-memory, for tests) is refused in production. |
| `LATEST_AGENT_VERSION` | — | x.y.z | Gateways reporting older versions show "update available". |
| `AI_PROVIDER` | none | none | Only `none` exists. |
| `JOBS_ENABLED` | true | true/false | In-process jobs (offline sweep, command expiry). |
| `LOGIN_LOCKOUT_THRESHOLD` | 10 | 3–50 | Consecutive failures before lockout. |
| `LOGIN_LOCKOUT_MINUTES` | 15 | 1–1440 | |

## Web (Vite, build time)

| Variable | Default | Notes |
|---|---|---|
| `VITE_API_BASE_URL` | empty | Empty in development (Vite proxies `/api`). In production, the API origin. Public — no secrets in `VITE_*`. |
| `VITE_ENABLE_PAYMENTS` | false | Must stay `false`. |

## Mobile (build time)

| Setting | Where | Notes |
|---|---|---|
| Android API URL | `-PhomelinkApiBaseUrl=…` or `~/.gradle/gradle.properties` | Must be HTTPS. Without it, debug uses `http://10.0.2.2:4000/`. |
| Android debug host | `-PhomelinkDebugHost=localhost` | Debug builds only, for a real phone with `adb reverse`. Default `10.0.2.2` (emulator). |
| Android web URL | `-PhomelinkWebBaseUrl=…` | Where invitation links point. Defaults to the API URL; set it when the web app has its own address. |
| iOS API and web URL | `HL_API_BASE_URL`, `HL_WEB_BASE_URL` in `ios/project.yml` (Debug / Release) | Release value is an `.invalid` placeholder until a deployment exists. |

## Gateway agent

Command-line flags, not environment variables: `--api`, `--code`,
`--adapter openwrt|linux|development`, `--state` (default `/etc/homelink` on
Linux), `--rotate-key-days` (default 30). `HOMELINK_LOG_FORMAT=json` switches
log output to JSON; `GOMEMLIMIT` overrides the 48 MiB heap target.
