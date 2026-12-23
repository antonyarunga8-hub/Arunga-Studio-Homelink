# Hardware compatibility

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

## Hardware verification checklist (to be run on a reference OpenWrt device)

1. Record model, OpenWrt version, target/arch, hostapd version.
2. Cross-compile the agent, copy, run `enroll`, then `run` for 24 h.
3. Compare reported devices with `cat /tmp/dhcp.leases`, `ip neigh`, `ubus call hostapd.<iface> get_clients`.
4. Join and leave a Wi-Fi client; confirm online/offline within two telemetry intervals.
5. Revoke in the web app; confirm the agent stops with `gateway_revoked`.
6. Record results here with date and tester.
