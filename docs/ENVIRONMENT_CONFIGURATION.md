# Environment configuration

Validated at startup by `server/src/config/env.ts`; the API refuses to start on invalid values.

## API (`server/.env`, see `server/.env.example`)

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | | development | `development` \| `test` \| `production` |
| `PORT` | | 4000 | |
| `MONGODB_URI` | ✓ | | |
| `CORS_ORIGINS` | | `http://localhost:5173` | Comma-separated exact origins |
| `AUTH_PROVIDER` | | local | `local` \| `firebase` |
| `JWT_ACCESS_SECRET` | ✓ | | ≥ 32 chars; placeholder refused in production |
| `ACCESS_TOKEN_TTL_SEC` | | 900 | 60–3600 |
| `REFRESH_TOKEN_TTL_DAYS` | | 30 | 1–90 |
| `COOKIE_SAMESITE` | | lax | `none` for cross-site web/API (forces `Secure`) |
| `FIREBASE_PROJECT_ID` | if firebase | | |
| `GOOGLE_APPLICATION_CREDENTIALS` | if firebase | | Path to a secret file, never committed |
| `DEVICE_ID_PEPPER` | ✓ | | ≥ 16 chars; changing it orphans existing device records |
| `ALLOW_DEV_GATEWAYS` | | false | Must be false in production (enforced) |
| `ENABLE_GENERAL_PAYMENTS` | | false | Must be false (enforced) |
| `TELEMETRY_RETENTION_DAYS` | | 30 | Applied to the TTL index at startup |
| `RATE_LIMIT_DISABLED` | | false | Tests only; refused in production |
| `TRUST_PROXY` | | 1 | Hops of trusted proxies (Render = 1) |
| `LOG_LEVEL` | | info | pino level |

## Web (`web/.env`, see `web/.env.example`)
`VITE_API_BASE_URL` (empty in dev), `VITE_ENABLE_PAYMENTS=false`.

## Gateway agent
Flags only: `--api`, `--code`, `--adapter`, `--state`. State dir holds `device.key` (private, 0600) and `enrollment.json`.
