# System architecture

Describes what is implemented.

Diagrams: [platform](../assets/architecture/platform-architecture.jpg), [gateway communication](../assets/architecture/gateway-communication.jpg), [household access](../assets/architecture/household-access-control.jpg).

## Components

```mermaid
flowchart TB
  subgraph Clients
    WEB[Web app<br/>React · Vite · TS]
    AND[Android app<br/>Kotlin · Compose]
    IOS[iOS app<br/>Swift · SwiftUI]
  end
  subgraph Cloud["HomeLink API (Node.js · Express 5)"]
    AUTH[auth]
    HH[households + RBAC]
    GWU[gateways (user API)]
    GWA[gateway-api (machine API)]
    TEL[telemetry ingest + incidents]
    CMD[commands]
    NOT[notifications]
    TRB[troubleshooting rules]
    ADM[admin]
    JOB[jobs: offline sweep · command expiry]
    AUD[audit]
  end
  DB[(MongoDB Atlas)]
  FB[[Firebase Auth<br/>(optional provider)]]
  subgraph Home["Household network"]
    AG[HomeLink gateway agent (Go)]
    RT[Router: OpenWrt ubus · dnsmasq · /proc]
    DEV[Phones · TVs · laptops · IoT]
  end

  WEB -- HTTPS + Bearer JWT --> AUTH & HH & GWU
  AND -- HTTPS + Bearer JWT --> AUTH & HH
  IOS -- HTTPS + Bearer JWT --> AUTH & HH
  WEB --> CMD & NOT & ADM
  AUTH -. ID token verify .-> FB
  AG -- outbound HTTPS, Ed25519-signed --> GWA
  GWA --> TEL & CMD
  TEL --> NOT
  AUTH & HH & GWU & TEL & CMD & NOT & ADM & AUD --> DB
  AG -- read-only allowlisted --> RT
  RT --- DEV
```

The gateway **never listens on a port** and the router's admin interface is never exposed. All gateway traffic is outbound HTTPS initiated by the agent.

## Core flow: pairing and telemetry

```mermaid
sequenceDiagram
  actor U as Owner (web)
  participant API
  participant DB as MongoDB
  participant G as Gateway agent

  U->>API: POST /api/v1/auth/register (X-HL-Client: web)
  API-->>U: access JWT (15 min) + httpOnly refresh cookie
  U->>API: POST /api/v1/home-link/households
  API->>DB: households + householdMembers(role=owner) [transaction]
  U->>API: POST /households/:id/gateways/enrollments
  API->>DB: store SHA-256(code), expires in 15 min
  API-->>U: one-time code XXXX-XXXX-XXXX
  Note over G: Owner runs `homelink-agent enroll --code …`
  G->>G: generate Ed25519 key (stays on device)
  G->>API: POST /gateway-api/v1/enroll {code, publicKey, kind, capabilities}
  API->>DB: consume code atomically, create gateway, audit
  API-->>G: gatewayId, intervals
  loop every 60 s
    G->>G: read adapter + run DNS/TCP probes
    G->>API: POST /gateway-api/v1/telemetry (signed: method, path, ts, nonce, sha256(body))
    API->>API: verify ts ±5 min, signature, nonce unused, gateway not revoked
    API->>DB: telemetrySnapshots, networkDevices upsert, gateway lastSeen
  end
  U->>API: GET /households/:id/overview (every 30 s)
  API-->>U: gateways, latest telemetry, devices, explained health score
```

## Command flow

```mermaid
sequenceDiagram
  actor U as Manager (web/mobile)
  participant API
  participant DB as MongoDB
  participant G as Gateway agent
  U->>API: POST /households/:h/gateways/:g/commands {type, params, confirm?} + Idempotency-Key
  API->>API: membership, per-command permission, capability, params, confirm (428)
  API->>DB: gatewayCommands(status=queued, expiresAt=+10 min), audit
  API-->>U: 202 command
  loop every 30 s
    G->>API: POST /gateway-api/v1/commands/poll (signed)
    API->>DB: queued → delivered
    API-->>G: commands
  end
  G->>G: re-check allowlist, params, expiry; execute with timeout
  G->>API: POST /commands/:id/result (signed)
  API->>DB: succeeded / failed / rejected, audit, notification
  U->>API: GET /households/:h/commands/:id (polling)
```

## Request pipeline (user API)

`pino-http` (request id) → `helmet` → CORS (allow-list) → JSON body (256 kB) → cookie parser → rate limiter → `authenticate` (JWT or Firebase ID token; user re-loaded each request) → `requireHousehold(permission)` (membership → role → permission; 404 for non-members) → handler (every query scoped by `householdId`) → error handler (uniform `{error:{code,message,requestId}}`).

## Gateway API pipeline

Rate limiter → JSON body (raw bytes retained) → `gatewayAuth` (headers → gateway lookup → revoked? → dev-gateway policy → clock skew → Ed25519 verify → nonce insert) → schema validation (`.strict()`) → data-source policy → ingest.

## Deployment shape (not yet deployed)

```mermaid
flowchart LR
  B[Browser] -->|static| FH[Firebase Hosting (Spark)]
  B -->|HTTPS /api| R[Render Free web service]
  G[Gateway agent] -->|HTTPS /gateway-api| R
  R --> A[(MongoDB Atlas M0)]
```

Constraints from that environment are in [DEPLOYMENT.md](DEPLOYMENT.md) and [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md): Render Free sleeps when idle (gateways see failed requests and back off), there is no persistent MQTT broker, and Render terminates TLS so mutual TLS cannot be enforced at the application.
