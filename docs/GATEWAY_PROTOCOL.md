# Gateway protocol (HL1) and agent architecture

The gateway agent (`gateway/`, Go, standard library only, v0.3.0) is the only
component that touches the household network. It runs on an OpenWrt router or
a Linux machine on the LAN and only ever makes **outbound** HTTPS requests. No
router administration interface is exposed to the internet, and the agent opens
no listening sockets.

## Layout

```
gateway/
  cmd/homelink-agent/     CLI: enroll | run | rotate-key | status | decommission | version
  internal/protocol/      wire types + canonical signing strings (mirror packages/contracts)
  internal/identity/      Ed25519 keys, enrollment record, atomic writes, key rotation state
  internal/transport/     HTTPS client, request signing, bounded reads, error classes
  internal/diagnostics/   DNS and TCP-connect probes (real measurements)
  internal/adapters/      openwrt | linux | development, plus local-gateway check
  internal/commands/      allowlisted command executor
  internal/buffer/        bounded on-disk telemetry buffer
  internal/agent/         main loop: heartbeat, telemetry, command polling, rotation
  packaging/openwrt/      procd init script (untested on hardware)
```

## Identity and pairing

1. On first use the agent generates an Ed25519 key pair in the state directory
   (`/etc/homelink` on Linux; files written atomically, mode 0600). Only the
   public key leaves the device.
2. A household member with `gateways.enroll` creates a one-time pairing code
   (12 characters, 15 minutes, single use, stored hashed).
3. `homelink-agent enroll --api <url> --code <code> --adapter openwrt|linux|development`
   sends the code, public key, agent version, platform and capabilities to
   `POST /gateway-api/v1/enroll`. The server binds the key to the household and
   returns the gateway ID. Reusing a code or a key is refused.

## Signed requests

Every request after enrollment carries:

```
X-HL-Gateway-Id: <gatewayId>
X-HL-Timestamp: <13-digit Unix ms>
X-HL-Nonce:     <random>
X-HL-Signature: base64(Ed25519(sign, "HL1\n" + METHOD + "\n" + path + "\n" + timestamp + "\n" + nonce + "\n" + hex(sha256(body))))
```

The server verifies the signature with the stored public key, rejects
timestamps more than 5 minutes off (`401 clock_skew`), rejects repeated nonces
(`401 replay`; nonces are stored until they could no longer pass the time
check), and rejects revoked gateways (`401 gateway_revoked`) and development
gateways when `ALLOW_DEV_GATEWAYS=false` (`403 dev_gateway_disabled`).

## Endpoints (`/gateway-api/v1`)

| Endpoint | Purpose |
|---|---|
| `POST /enroll` | Pairing (unsigned; code-authenticated). 20 requests / 15 min / IP. |
| `POST /heartbeat` | Liveness, agent version, capabilities, buffered-report count. Response carries server time, pending command count and the latest agent version. |
| `POST /telemetry` | Internet probes, DNS, gateway stats, device inventory, with a data-source label per section. `devices.available: false` means the list could not be read: the server keeps the last list and shows devices as "not confirmed". Repeating a report is harmless. Strictly validated; a non-development gateway may never send `simulated` data, and a development gateway must. |
| `POST /commands/poll` | Fetch queued commands (marks them delivered). The response includes `serverTime`; the agent judges command expiry by it, not by the router clock. |
| `POST /commands/:id/result` | Report `succeeded`, `failed` or `rejected` with a per-type validated result. |
| `POST /keys/rotate` | Key rotation (below). |

Limits: 600 requests / minute / IP for all gateway routes, and 120 / minute per
gateway once its signature is verified.

**Upgrade order:** deploy the API before agent 0.3.0. Older servers reject the
`devices.available` field, which the agent sends only when it cannot read the list.

## Agent loop

* Heartbeat and telemetry every 60 s each (intervals set by the server at
  enrollment, minimum 15 s); command poll every 30 s (checked before
  heartbeats in the loop so commands are never starved).
* **Offline buffering**: telemetry that fails with a retryable error (network,
  5xx, 429, clock skew) is written to `buffer/` — at most 240 reports, 4 MiB,
  23 h old; oldest dropped first. After the next successful send the buffer
  drains oldest-first; reports the server rejects as invalid are discarded.
* **Backoff**: jittered exponential, 50–100 % of a base growing from 5 s to 5 min.
* **Revocation**: on `gateway_revoked` the agent stops and exits non-zero.
* **Memory**: soft limit 48 MiB by default.

## Key rotation

`run` rotates the device key every 30 days (`--rotate-key-days`, 0 disables);
`rotate-key` does it on demand.

1. Generate a new key and store it as pending (`device.key.next`).
2. Send `POST /keys/rotate`, **signed with the old key**, containing the new
   public key and a proof: the new key's signature over
   `HL1-ROTATE\n<gatewayId>\n<newPublicKey>\n<timestamp>`.
3. The server checks both signatures, refuses keys already in use, swaps the
   key, records `keyRotatedAt` and audits `gateway.key_rotated`.
4. The agent promotes the pending key. If it crashed between steps 2 and 4,
   or the response was lost, `RecoverRotation` (on start-up, or as soon as a
   signature is refused) tests which key the server accepts and keeps
   that one.
5. `rotate-key` and `decommission` are separate processes. A running agent
   picks up the new key from disk when its next signature is refused (the report
   is saved and resent), and stops when it finds the enrollment gone.

## Commands

See [COMMAND_SECURITY.md](COMMAND_SECURITY.md).

## Data labelling

Every telemetry section declares its source: `measured` (the agent measured it),
`reported_by_router` (read from router state) or `simulated` (development
adapter). The UI shows simulated data with a visible label and never presents
it as a real router.

## Verification

| Area | Status |
|---|---|
| Signing, replay and skew rejection, revocation, enrollment, telemetry validation | VERIFIED — server integration tests and Go unit tests |
| Key rotation incl. crash recovery | VERIFIED — Go unit tests; live rotation against the real API on this PC |
| Offline buffer | VERIFIED — unit tests, and a live API outage on this PC (2 saved reports replayed) |
| Commands end to end | VERIFIED — live run with the development adapter (see [TESTING_STRATEGY.md](TESTING_STRATEGY.md)) |
| OpenWrt adapter, procd script | NOT VERIFIED on hardware — fixture tests only |
