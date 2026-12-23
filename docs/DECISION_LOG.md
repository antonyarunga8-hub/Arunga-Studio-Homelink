# Decision log

| ID | Date | Decision | Reason |
| --- | --- | --- | --- |
| D-001 | 2026-12-23 | Build Home Link as a standalone monorepo (contracts, server, web, gateway) rather than inside the ArungaStudio platform repo | The target repository was empty; the master prompt forbids migrating the existing platform. Shared auth/brand conventions are documented for later integration. |
| D-002 | 2026-12-23 | Household-scoped REST paths (`/api/v1/home-link/households/:householdId/...`) instead of the blueprint's unscoped paths (`/api/v1/home-link/devices`) | Makes the tenant explicit in every request so authorisation can be checked before any handler runs. |
| D-003 | 2026-12-23 | Non-members receive **404**, members lacking a permission receive **403** + audit | Prevents household ID enumeration while still recording denied attempts by legitimate members. |
| D-004 | 2026-12-23 | Gateway transport is outbound HTTPS with Ed25519 request signing, not MQTT 5 / mTLS, for the first release | Render Free cannot host a durable MQTT broker and terminates TLS before the app, so client certificates cannot be verified. Signatures provide device identity, body integrity and replay protection over plain HTTPS. MQTT/mTLS stays on the roadmap and needs approved infrastructure. |
| D-005 | 2026-12-23 | Development gateways (`kind=development`) must label device data `simulated`; real gateways may never send `simulated`; production config refuses `ALLOW_DEV_GATEWAYS=true` | Guarantees simulated data cannot be shown as a real router's data. |
| D-006 | 2026-12-23 | Internet probes use TCP connect time to 1.1.1.1/8.8.8.8/9.9.9.9:443 rather than ICMP | ICMP needs raw-socket privileges; the agent should run unprivileged. Reported as "median TCP connect" in the UI. |
| D-007 | 2026-12-23 | Pluggable auth provider (`local` / `firebase`) | No Firebase project credentials were available; local auth unblocks the slice. Firebase path implemented but unverified. |
| D-008 | 2026-12-23 | Device categories are only set by users; no vendor/OUI inference | Blueprint rule: never falsely identify a device from a MAC or vendor prefix. |
| D-009 | 2026-12-23 | Refresh token in httpOnly cookie for web, in body for native clients, selected by `X-HL-Client` header | Keeps tokens out of JS on web; the custom header forces a CORS preflight, blocking cross-site form CSRF on the cookie endpoint. |
