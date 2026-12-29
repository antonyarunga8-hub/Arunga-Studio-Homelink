# Network diagnostics and monitoring

Home Link separates what it **measures continuously**, what it **tests on
demand**, and what it **cannot see**.

## What each signal means

| Signal | How | Proves | Does not prove |
|---|---|---|---|
| Gateway availability | Heartbeats; offline after 5 min without one | The agent host is running and can reach Home Link | That Wi-Fi works |
| Internet reachability | TCP connect to `1.1.1.1:443`, `8.8.8.8:443`, `9.9.9.9:443`, two attempts each, 3 s timeout, every minute | The agent host can open connections to the internet | That every device can |
| Latency | Median TCP-connect time of successful probes | Connection set-up time from the agent host | Throughput or Wi-Fi quality |
| Probe loss | Failed probes ÷ total probes | — | Packet loss in the ICMP sense |
| DNS | Lookup of `example.com` (or a user-chosen name on demand) | The agent host's resolver works | That devices use the same resolver |
| Local gateway (on demand) | linux: default route + complete ARP entry for the gateway IP; openwrt: LAN bridge `operstate` | The LAN path from the agent host | Any individual device |
| Wi-Fi radio / per-device signal | hostapd via ubus (openwrt only) | Station association and signal | — |

On a development machine the measurements describe **that machine's**
connection, and the UI says so.

## Health score

Shown with its explanation in every client. Starts at 100; deductions for
failed probes, DNS failure, median latency above 100 ms and probe loss
(`packages/contracts/src/health.ts`): probe loss −1.5 per percent (max −40),
latency −1 per 10 ms above 100 ms (max −30), DNS failure −25. Status: healthy
≥ 80, otherwise degraded; down (score 0) when no probe succeeded; unknown with
no data or when the latest report is more than 5 minutes old. It describes the
gateway's internet connection only.

## History and incidents

* `GET /households/:h/telemetry?hours=` returns history for the whole window,
  downsampled to the requested number of points (outages are always kept).
* `GET /households/:h/network/summary?hours=` gives availability (share of
  reachable reports), median latency, last check and last successful check.
* Incidents (`gateway_offline`, `internet_outage`, `dns_failure`,
  `latency_degraded` > 250 ms, `packet_loss` > 20 %) open when a condition
  starts and close on recovery, with duration and peak value. Kept 180 days.

## On-demand diagnostics

`diagnostics.run` (see [COMMAND_SECURITY.md](COMMAND_SECURITY.md)) runs a
chosen subset of gateway, DNS, internet and latency checks on the gateway and
returns per-check `pass | fail | unsupported` with details. Results are labelled
as a one-off test, not continuous monitoring. The rule-based troubleshooter
([AI_TROUBLESHOOTING.md](AI_TROUBLESHOOTING.md)) explains the latest evidence.

## Verification

Probe code, incident logic and downsampling: unit and integration tests. Live:
measured against this PC's real connection through the development adapter
(including a real slow-connection incident at ~820 ms). Router-side checks: NOT
VERIFIED on hardware.
