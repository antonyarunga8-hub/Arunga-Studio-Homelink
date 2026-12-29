# Device discovery

Home Link lists devices **only from information the household's own router or
LAN host already has**. The agent does not scan ports, probe devices, sniff
traffic, intercept packets or look at browsing activity.

## Sources by adapter

| Adapter | Source | What it gives | Label |
|---|---|---|---|
| openwrt | `/tmp/dhcp.leases` | IP, hostname the device announced | reported_by_router |
| openwrt | `/proc/net/arp` on LAN interfaces | presence (complete ARP entry = online; also devices with a lease on another LAN or guest network) | reported_by_router |
| openwrt | `ubus call hostapd.<iface> get_clients` / `get_status` | Wi-Fi association, band, signal | reported_by_router |
| linux | `/proc/net/arp` | presence; connection type `unknown` | measured |
| development | built-in list of six devices (`02:48:4c:…`) | simulated presence changes | simulated |

The only process the agent runs is `ubus`, with argument shapes checked against
an allowlist (`list hostapd.*`, `call hostapd.<name> get_clients|get_status`).

## Identity, not guesses

* Devices are keyed by an HMAC of the MAC address with a server secret
  (`DEVICE_ID_PEPPER`), so the lookup key is not the raw MAC.
* Home Link **never infers what a device is or who owns it** from a MAC
  address or vendor prefix. `identity` is one of `simulated`, `labelled` (a
  household member named it) or `discovered` (only what the router reported).
  Category is `unknown` until a person sets it.
* Locally administered (randomised) MACs — common on phones with private
  Wi-Fi addresses — are flagged `randomizedMac`, and the UI explains that the
  device may reappear as new if its address changes.

## Privacy controls

* Full MAC addresses are shown only to roles with `devices.read_identifiers`
  (owner, administrator, network manager). Others see a masked form, and the
  web and mobile search never matches against masked MACs.
* Members with `devices.update` can name a device, set a category, a group and
  an owner label (free text, max 40 characters), and mark a device **private**
  (`restricted`), which hides its details from members without
  `devices.read_identifiers`.
* Device events (discovered, online, offline) follow telemetry retention
  (`TELEMETRY_RETENTION_DAYS`, default 30 days).

## Notifications

`device.new` when a device is first seen. A gateway's first inventory raises a
single "N devices found" notification instead of one per device. `device.offline`
is raised only for devices a person has labelled.

## Verification

Parsing and labelling: unit tests (`adapters_test.go`) and server integration
tests. Real router data: NOT VERIFIED (no hardware).
