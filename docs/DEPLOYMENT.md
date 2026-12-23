# Deployment

**Nothing has been deployed.** This describes the intended path on the existing free-tier ArungaStudio infrastructure. No accounts, plans, DNS or production configuration were created or changed.

## Target (no paid upgrades)

| Piece | Host | Notes |
| --- | --- | --- |
| Web (`web/dist`) | Firebase Hosting (Spark) | SPA rewrite `** → /index.html`; set CSP and security headers in `firebase.json` |
| API (`server/dist`) | Render Free web service | Build `npm ci && npm run build -w server`; start `npm start -w server`; health check `/health` |
| Database | MongoDB Atlas M0 | Replica set (transactions work); restrict network access; dedicated DB user with readWrite on the Home Link database only |
| Identity | Firebase Auth (optional) | `AUTH_PROVIDER=firebase`, service account through Render secret files |

## Steps (when approved)
1. Create the Atlas database user and connection string; store as `MONGODB_URI` in Render.
2. Generate `JWT_ACCESS_SECRET` and `DEVICE_ID_PEPPER` (48 random bytes each) in Render's secret store.
3. Set `NODE_ENV=production`, `CORS_ORIGINS=<firebase hosting origin>`, `COOKIE_SAMESITE=none`, `ALLOW_DEV_GATEWAYS=false`, `TRUST_PROXY=1`.
4. Deploy the API; confirm `GET /health` returns `{"status":"ok","database":"up"}`.
5. Build web with `VITE_API_BASE_URL=<render URL>`; deploy to Firebase Hosting.
6. Smoke test: register → household → pairing code; enroll a Linux or OpenWrt agent against the HTTPS URL.

## Free-tier constraints
- Render Free sleeps after inactivity; the first gateway request after sleep can time out. The agent backs off and retries; gateways may show *stale* briefly. Telemetry every 60 s generally keeps the service awake, which consumes free instance hours — monitor usage.
- No durable background workers or MQTT broker: the command channel will use signed long-polling over HTTPS.
- Render terminates TLS: client-certificate (mTLS) authentication is not possible; HL1 signatures are used instead.
- In-memory rate limiting is per instance; fine for a single free instance.
- Atlas M0 storage (512 MB) bounds telemetry retention; 30-day TTL with 60 s snapshots ≈ 43k documents per gateway.

## Production requirements beyond free tier (need approval)
Always-on API instance, managed MQTT broker or durable queue, shared rate-limit store (Redis), centralised logs/metrics, backups beyond M0 limits, email provider for password recovery, Apple/Google developer accounts.
