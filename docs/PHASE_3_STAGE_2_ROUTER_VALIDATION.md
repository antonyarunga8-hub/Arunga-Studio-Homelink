# Phase 3, stage 2: physical OpenWrt router

**Status: BLOCKED.** No router is available to the development environment, and
nothing below has been run on one. The procedure, commands and test server are ready.

## Findings while preparing

| Finding | Impact | Status |
|---|---|---|
| The guide used plain `scp`. OpenWrt has no SFTP server, which current `scp` needs | Installation stops at the first copy | Fixed in the guide: `scp -O` |
| No agent build for big-endian MIPS (`ath79`: many TP-Link Archer and GL.iNet models) | Those routers could not be used | Build added to the guide and CI; not run on hardware |
| No uninstall instructions | Key and service files stay behind | Added to [GATEWAY_INSTALLATION.md](GATEWAY_INSTALLATION.md) |
| The agent refuses plain HTTP except to `localhost`, and nothing is deployed | A router had no server to talk to | Solved with an SSH tunnel (below); the rule is unchanged |
| The presence fix had only been tested with fixtures | Unknown behaviour on a real network stack | Now also tested in CI on a real Linux kernel (`TestKernelPresence`). **Not a router result** |

## What you need

- A router running OpenWrt 23.05 or later, with root SSH access, at least 128 MB
  RAM and about 8 MB free (`df -h /overlay`). With less space, run the agent from
  `/tmp`; it is then gone after a reboot. **Use a spare router, not the one your
  household depends on.**
- A PC on its LAN with this repository, Node 22.12+, Go and `ssh`.
- A phone on Wi-Fi, a wired device, and permission to interrupt that router's internet.
- For test 6: a guest network with its own DHCP range.

Nothing here flashes firmware. Tests 7, 9 and 12 interrupt the network or remove files.

## Setup

On the PC, one terminal each:

```powershell
npm run build
```
```powershell
npm run lab
```
```powershell
npm run dev:web
```

`npm run lab` is a local server that **refuses simulated gateways**, so nothing
simulated can end up in these results.

The tunnel lets the router reach that server as its own `localhost`. Leave it open:

```powershell
ssh -N -R 127.0.0.1:4000:127.0.0.1:4000 root@192.168.1.1
```

On the router, record what it is:

```sh
ubus call system board; uname -m; free; df -h /overlay
```

Build for that router ([choose the target](GATEWAY_INSTALLATION.md)). Example for ARM64, on the PC:

```powershell
cd gateway; $env:GOOS='linux'; $env:GOARCH='arm64'; $env:CGO_ENABLED='0'; go build -trimpath -ldflags='-s -w' -o bin/agent ./cmd/homelink-agent; Remove-Item Env:GOOS,Env:GOARCH,Env:CGO_ENABLED; cd ..
```
```powershell
scp -O gateway/bin/agent root@192.168.1.1:/usr/bin/homelink-agent
```
```powershell
scp -O gateway/packaging/openwrt/homelink-agent.init root@192.168.1.1:/etc/init.d/homelink-agent
```

If the init script was checked out with Windows line endings, OpenWrt will not run
it. On the router: `sed -i 's/\r$//' /etc/init.d/homelink-agent`.

## Tests

Write down the time, the output and a screenshot for each. "Passed" needs all of the expected result.

| # | Do | Expected |
|---|---|---|
| 1 | `chmod +x /usr/bin/homelink-agent /etc/init.d/homelink-agent`, then `homelink-agent version` | Prints 0.3.0 and the architecture |
| 2 | Web app at `http://localhost:5173`: register, create a household, **Gateways → Pair a gateway**. On the router: `homelink-agent enroll --api http://localhost:4000 --code CODE --adapter openwrt`, then `/etc/init.d/homelink-agent enable; /etc/init.d/homelink-agent start`. Try the same code again with `--state /tmp/second` | Gateway appears without a "Simulated" badge; the second use is refused |
| 3 | `logread -e homelink-agent`; `homelink-agent status`; wait 3 minutes | No rejected reports; the overview shows new measurements every minute |
| 4 | Compare the app with `cat /tmp/dhcp.leases`, `ip neigh show dev br-lan` and `for i in $(ubus list 'hostapd.*'); do ubus call $i get_clients; done` | Same devices, names and addresses; Wi-Fi devices show band and signal; nothing from the provider's side |
| 5 | **The open question.** Note the time and turn off the phone's Wi-Fi. Every 30 s: `date; ip neigh show dev br-lan`. Repeat with the wired device unplugged, and with a phone asleep for 30 minutes. Then reconnect | A device that left is offline in the app within about 3 minutes; the sleeping phone stays online; a returning one is online within 2 reports. Record the real times |
| 6 | Join the guest network with the phone; join the main Wi-Fi with a wrong password | The guest device is listed and online; the failed attempt is not |
| 7 | Unplug the **WAN** cable for 10 minutes, then reconnect | An internet outage opens, then closes with about the right duration. The tunnel is on the LAN, so reports keep arriving |
| 8 | Close the **tunnel** for 10 minutes, then reopen it | The gateway becomes stale; `status` shows buffered reports; they arrive afterwards with their original times and do not change the current state |
| 9 | `/etc/init.d/homelink-agent restart`; restart from the app; `kill -9 $(pidof homelink-agent)`; then `reboot` (reopen the tunnel) | It returns by itself each time with the same gateway and key, and no invented outage |
| 10 | `homelink-agent rotate-key` while the service runs; wait 3 minutes; `homelink-agent status` | New key; the running service keeps reporting, at most one report is resent |
| 11 | Remove the gateway in the app; `logread -e homelink-agent` | The agent stops with `gateway_revoked`; the service gives up after its retries; no new data |
| 12 | Follow "Uninstall" in [GATEWAY_INSTALLATION.md](GATEWAY_INSTALLATION.md), then `ls /etc/homelink /usr/bin/homelink-agent /etc/init.d/homelink-agent /etc/rc.d/*homelink*; pidof homelink-agent` | Nothing left |

During tests 3 to 9 also note memory (`grep VmRSS /proc/$(pidof homelink-agent)/status`) and `uptime`.
Leave it running for 24 hours before calling the stage passed.

## Results

| # | Date | Router, OpenWrt version | Tester | Result | Evidence |
|---|---|---|---|---|---|
| 1–12 | | | | NOT STARTED | |

**Passed when** all 12 tests pass on one named router and the results are entered
here and in [OPENWRT_COMPATIBILITY.md](OPENWRT_COMPATIBILITY.md).
