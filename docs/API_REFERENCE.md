# API reference (v1)

Machine-readable spec: [OPENAPI.yaml](OPENAPI.yaml). All errors use:

```json
{ "error": { "code": "forbidden", "message": "…", "requestId": "uuid", "details": [] } }
```

Every response carries `x-request-id` (client may supply one matching `^[A-Za-z0-9-]{8,64}$`).

## Authentication — `/api/v1/auth`

All auth endpoints require header `X-HL-Client: web | native`. Web receives the refresh token as an httpOnly cookie (`hl_refresh`, path `/api/v1/auth`); native receives it in the JSON body.

| Method | Path | Auth | Rate limit | Body | Success | Errors | Audit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| POST | `/register` | none | 10/h/IP | `{email, password(12–128), displayName}` | 201 `AuthResponse` | 400, 409 | `auth.register` |
| POST | `/login` | none | 10/15 min/IP | `{email, password}` | 200 `AuthResponse` | 400, 401 | `auth.login` success/failure |
| POST | `/refresh` | refresh token (cookie or body) | 60/15 min/IP | native: `{refreshToken}` | 200 `AuthResponse` (rotated) | 401 | — |
| POST | `/logout` | refresh token | — | native: `{refreshToken}` | 204 | — | `auth.logout` |
| POST | `/sessions/revoke-all` | Bearer | — | — | 204 | 401 | `auth.revoke_all_sessions` |
| GET | `/me` | Bearer | — | — | 200 `{user}` | 401 | — |

`AuthResponse = { user:{id,email,displayName}, accessToken, accessTokenExpiresAt, refreshToken? }`. Access tokens: HS256, 15 min, `iss=arungastudio-home-link`, `aud=home-link-api`.

With `AUTH_PROVIDER=firebase`, `/register` and `/login` return 400; clients send a Firebase ID token as the Bearer token.

## Home Link — `/api/v1/home-link` (Bearer required, 300 req/min/IP)

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/households` | authenticated | Households the caller belongs to, with role and permission list |
| POST | `/households` | authenticated | `{name, timezone?}` → 201; caller becomes owner. Audit `household.create` |
| GET | `/households/:hid` | `household.read` | |
| GET | `/households/:hid/overview` | `network.read` | Gateways, latest telemetry (`isStale`), device counts, explained health score, `hasDevelopmentData` |
| GET | `/households/:hid/gateways` | `gateways.read` | `?includeRevoked=true` |
| GET | `/households/:hid/gateways/:gid` | `gateways.read` | |
| POST | `/households/:hid/gateways/enrollments` | `gateways.enroll` (owner) | `{gatewayName}` → 201 `{enrollmentCode, gatewayName, expiresAt}`; code valid 15 min, single use. Audit |
| DELETE | `/households/:hid/gateways/:gid` | `gateways.remove` (owner) | Revokes the device key immediately; devices marked offline. Audit `gateway.revoke` |
| GET | `/households/:hid/devices` | `devices.read` | MAC masked unless `devices.read_identifiers` |
| PATCH | `/households/:hid/devices/:did` | `devices.update` | `{label?: string\|null, category?}`. Audit `device.update` |
| GET | `/households/:hid/telemetry` | `telemetry.read` | `?hours=1..720&limit=1..500&gatewayId=` ascending by `observedAt` |
| GET | `/households/:hid/audit` | `audit.read` | `?limit=1..100&before=ISO` → `{items, nextBefore}` |

Household access rules: not a member → **404**; member without permission → **403** + audit `permission.denied`; malformed IDs → 404.

## Gateway machine API — `/gateway-api/v1`

No CORS. 120 req/min/IP; enrollment 20 per 15 min/IP.

| Method | Path | Auth | Body |
| --- | --- | --- | --- |
| POST | `/enroll` | one-time code | `EnrollRequest` (strict) → 201 `{gatewayId, householdId, heartbeatIntervalSec, telemetryIntervalSec}` |
| POST | `/heartbeat` | HL1 signature | `{agentVersion, uptimeSec?}` |
| POST | `/telemetry` | HL1 signature | `Telemetry` (strict) → 202 `{accepted, devices, discovered}` |

### HL1 request signing

Headers: `X-HL-Gateway-Id`, `X-HL-Timestamp` (Unix ms, ±5 min), `X-HL-Nonce` (22–64 base64url chars, single use), `X-HL-Signature` (base64 Ed25519). Signed string:

```
HL1\n{METHOD}\n{path incl. query}\n{timestamp}\n{nonce}\n{hex sha256(body)}
```

Gateway error codes: `clock_skew`, `replay`, `gateway_revoked` (agent stops), `dev_gateway_disabled`, `invalid_enrollment_code`, `unauthorized`.

Telemetry policy: unknown fields rejected; `observedAt` must be within the last 24 h and not in the future; development gateways must send `devices.source = "simulated"`; other gateways may never send `simulated`.

## Health

`GET /health` → `{status, database}` (200 or 503). No authentication; reveals no configuration.
