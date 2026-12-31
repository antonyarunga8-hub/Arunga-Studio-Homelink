# Deployment

**Nothing has been deployed.** This describes the intended path on the existing free-tier ArungaStudio infrastructure. No accounts, plans, DNS or production configuration were created or changed.

## Target (no paid upgrades)

| Piece | Host | Notes |
| --- | --- | --- |
| Web (`web/dist`) | Firebase Hosting (Spark) | SPA rewrite, CSP and security headers are in [`firebase.json`](../firebase.json) (not deployed). `connect-src` allows any `https:` origin because the API host is not chosen yet; narrow it to that host before release |
| API (`server/dist`) | Render Free web service | Build `npm ci --include=dev && npm run build -w server` (with `NODE_ENV=production`, plain `npm ci` leaves out the build tools); start `npm start -w server`; health check `/health/ready` |
| Database | MongoDB Atlas M0 | Replica set (transactions work); restrict network access; dedicated DB user with readWrite on the Home Link database only |
| Identity | Firebase Auth (optional) | `AUTH_PROVIDER=firebase`, service account through Render secret files |

## Steps (when approved)
1. Create the Atlas database user and connection string; store as `MONGODB_URI` in Render.
2. Generate `JWT_ACCESS_SECRET` and `DEVICE_ID_PEPPER` (48 random bytes each) in Render's secret store.
3. Set `NODE_ENV=production`, `CORS_ORIGINS=<firebase hosting origin>`, `COOKIE_SAMESITE=none`, `ALLOW_DEV_GATEWAYS=false`, `TRUST_PROXY` (**measure it**, see [step 6 of the plan](PHASE_3_STAGE_5_PRODUCTION_READINESS.md); users report about 3 on Render), `APP_BASE_URL=<web origin>`, `LATEST_AGENT_VERSION=0.3.0`. Full list: [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md).
4. Deploy the API; confirm `GET /health/ready` returns `{"status":"ok","database":"up"}`.
5. Build web with `VITE_API_BASE_URL=<render URL>`; deploy to Firebase Hosting.
6. Smoke test: register → household → pairing code; enroll a Linux or OpenWrt agent against the HTTPS URL; run diagnostics from the app.
7. Grant the first platform admin with `npm run admin:grant -w server` from a machine that has the repository and the production `MONGODB_URI` (Render Free has no shell).
8. Rebuild the mobile apps with the real API URL ([MOBILE_RELEASE_GUIDE.md](MOBILE_RELEASE_GUIDE.md)).

## Free-tier constraints
- Render Free sleeps after inactivity; the first gateway request after sleep can time out. The agent backs off and retries; gateways may show *stale* briefly. Telemetry every 60 s generally keeps the service awake, which consumes free instance hours — monitor usage.
- No durable background workers or MQTT broker: commands are delivered by signed polling every 30 s; jobs run in-process and pause while the service sleeps.
- Render terminates TLS: client-certificate (mTLS) authentication is not possible; HL1 signatures are used instead.
- In-memory rate limiting is per instance; fine for a single free instance.
- Atlas M0 storage (512 MB) bounds telemetry retention; 30-day TTL with 60 s snapshots ≈ 43k documents per gateway.

## Production requirements beyond free tier (need approval)
Always-on API instance, managed MQTT broker or durable queue, shared rate-limit store (Redis), centralised logs/metrics and alerting, backups beyond M0 limits, email provider (verification, reset), push providers (FCM/APNs), Apple/Google developer accounts.
