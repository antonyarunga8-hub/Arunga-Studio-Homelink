# OpenWrt and hardware compatibility

**No physical router or gateway hardware has been tested.** Every entry below reflects that.

Status key: **Tested** = verified on physical hardware · **Documented** = supported by vendor/project documentation, not tested · **Hardware-dependent** · **Unsupported** · **Planned**.

| Platform | Device discovery | Wi-Fi stations / signal | Gateway stats | Internet probes | Status |
| --- | --- | --- | --- | --- | --- |
| OpenWrt 23.05+ with dnsmasq and hostapd (ubus) | Leases + ARP | hostapd `get_clients` | `/proc` | Yes | **Documented** — parsers fixture-tested; needs physical verification |
| OpenWrt without hostapd (wired-only) | Leases + ARP | No | `/proc` | Yes | Documented |
| OpenWrt with iwinfo only (no hostapd ubus object) | Leases + ARP | Not implemented | `/proc` | Yes | Planned |
| Generic Linux host on the LAN (Debian/Raspberry Pi OS) | ARP neighbours only | No | `/proc` | Yes | Documented |
| TR-369 USP gateways | — | — | — | — | Planned (adapter interface ready) |
| MikroTik RouterOS | — | — | — | — | Planned (evaluate RouterOS API) |
| Ubiquiti | — | — | — | — | Planned |
| TP-Link / Huawei / ZTE / ISP-provided routers | — | — | — | — | Unsupported until a vendor interface is verified |
| Development agent (any OS) | Simulated | Simulated | None | Yes (real, from the host) | Tested (software only; not hardware) |

Commands on every adapter: `diagnostics.run`, `inventory.refresh`, `status.refresh`, `agent.version`, `config.refresh`, `agent.restart` (agent process only). Local gateway check: Linux adapter reads `/proc/net/route` and ARP; OpenWrt adapter reads the LAN bridge `operstate`. Agent binaries: linux arm64, arm (v7), mipsle and mips (softfloat), amd64 — cross-compiled in CI, never run on a router.

## Presence

Linux keeps a device in the neighbour table after it leaves, until something
tries to reach it. With each report the agent therefore sends one empty UDP
packet to the private addresses already in that table (it never scans for
others), so a device that left is reported offline about one report later. This
is tested with fixtures, and in CI against a real Linux neighbour table; step 4
below must confirm it on a router. Detailed procedure:
[PHASE_3_STAGE_2_ROUTER_VALIDATION.md](PHASE_3_STAGE_2_ROUTER_VALIDATION.md).

## Hardware verification checklist (to be run on a reference OpenWrt device)

1. Record model, OpenWrt version, target/arch, hostapd version.
2. Cross-compile the agent, copy, run `enroll`, then `run` for 24 h.
3. Compare reported devices with `cat /tmp/dhcp.leases`, `ip neigh`, `ubus call hostapd.<iface> get_clients`.
4. Join and leave a Wi-Fi client; confirm online/offline within two telemetry intervals.
5. Run each command from the Gateways page; check results and `logread`.
6. Unplug the WAN for 10 minutes; confirm buffered reports arrive after reconnecting and an internet-outage incident opens and closes.
7. `homelink-agent rotate-key`; confirm the app shows a new fingerprint.
8. Reboot the router; confirm the procd service restarts the agent.
9. Revoke in the web app; confirm the agent stops with `gateway_revoked`.
10. Record results here with date and tester.
