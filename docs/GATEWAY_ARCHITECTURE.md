# Gateway architecture

The gateway agent (`gateway/`, Go, standard library only) is the only component that touches the household network. It runs on an OpenWrt router or a Linux device on the LAN.

## Layout

```
gateway/
  cmd/homelink-agent/     CLI: enroll | run | status | decommission
  internal/protocol/      HL1 wire types + canonical signing string (mirrors packages/contracts)
  internal/identity/      Ed25519 key generation/storage, enrollment record
  internal/transport/     outbound HTTPS client, request signing, error mapping
  internal/diagnostics/   DNS + TCP-connect probes (real measurements)
  internal/adapters/      openwrt | linux | development  (vendor-independent interface)
  internal/agent/         heartbeat/telemetry loop with exponential backoff
```

## Operating rules (implemented)

| Rule | How |
| --- | --- |
| Outbound only | Agent opens no listening sockets. |
| No arbitrary commands | The cloud cannot send commands at all in v0.1. The only process the agent executes is `ubus` with argument shapes matched by `allowedUbusCall` (`list hostapd.*`, `call hostapd.<iface> get_clients|get_status`). No shell. |
| Unique device identity | Ed25519 key generated on first run in the state dir (`/etc/homelink` on Linux), file mode 0600. Only the public key is sent. |
| Pairing | One-time 12-character code from the owner, valid 15 min, single use. |
| Signed requests + replay protection | HL1 signature over method, path, timestamp, nonce, body hash; server enforces ±5 min and nonce uniqueness. |
| Transport security | HTTPS with TLS ≥ 1.2; plain HTTP refused except to `localhost`/`127.0.0.1`/`::1`. |
| Revocation | Server returns `gateway_revoked`; agent stops. `decommission` deletes the local key. |
| Bounded retries | Backoff 5 s → 5 min cap; no unbounded local queue (offline buffering is planned). |
| Honest data labelling | Each report section declares `measured`, `reported_by_router` or `simulated`. |

## Adapters

| Adapter | Data | Source label | Verification |
| --- | --- | --- | --- |
| `openwrt` | `/tmp/dhcp.leases` (IP, hostname), `/proc/net/arp` on `br-lan` (presence), hostapd stations via ubus (Wi-Fi, band from `get_status.freq`, signal), `/proc` uptime/load/memory | `reported_by_router` | Fixture tests only. **Requires physical hardware.** |
| `linux` | `/proc/net/arp` (connection type reported `unknown`), `/proc` stats | `measured` | Parser tests only |
| `development` | Six fixed devices with locally-administered MACs (`02:48:4c:…`), two that go offline periodically; no gateway stats | `simulated` | Unit tested; server forces the label |

Internet diagnostics (all adapters): DNS lookup of `example.com`; TCP connect to `1.1.1.1:443`, `8.8.8.8:443`, `9.9.9.9:443`, two attempts each, 3 s timeout. Loss = failed / total probes; latency = median of successes. This measures from the agent host — on a development machine it measures that machine's connection, which the UI states.

## Building for OpenWrt

```bash
cd gateway
GOOS=linux GOARCH=arm64  CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o bin/homelink-agent-arm64  ./cmd/homelink-agent
GOOS=linux GOARCH=mipsle GOMIPS=softfloat CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o bin/homelink-agent-mipsle ./cmd/homelink-agent
```

A procd init script, opkg package, signed update channel and least-privilege user are **planned** (see ROADMAP).

## Planned: command channel

Commands will be created server-side only after authentication, household membership, permission and gateway capability checks; carry an ID, expiry, idempotency key and audit event; be fetched by the gateway over the same signed channel (long-poll, since Render Free has no broker); and be re-validated locally against an allowlist before execution, returning `accepted | running | succeeded | failed | expired | unsupported`.
