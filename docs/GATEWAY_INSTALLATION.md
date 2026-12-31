# Gateway installation

> No physical router has been tested yet. The steps below follow OpenWrt's
> documented interfaces and the agent's fixture tests; treat the first install
> on a router as a test and report results back (see
> [OPENWRT_COMPATIBILITY.md](OPENWRT_COMPATIBILITY.md)).

## 1. Build the agent

Requires Go 1.23+.

```bash
cd gateway
# Most current OpenWrt routers (ARMv8)
GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o bin/homelink-agent-linux-arm64 ./cmd/homelink-agent
# MediaTek MT7621 and other MIPS little-endian routers
GOOS=linux GOARCH=mipsle GOMIPS=softfloat CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o bin/homelink-agent-linux-mipsle ./cmd/homelink-agent
# Atheros and QCA routers, big-endian MIPS (ath79)
GOOS=linux GOARCH=mips GOMIPS=softfloat CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o bin/homelink-agent-linux-mips ./cmd/homelink-agent
# ARMv7 routers
GOOS=linux GOARCH=arm GOARM=7 CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o bin/homelink-agent-linux-armv7 ./cmd/homelink-agent
# x86-64 Linux box or VM on the LAN
GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o bin/homelink-agent-linux-amd64 ./cmd/homelink-agent
```

Check the router's architecture with `ubus call system board` or `uname -m`.
Binaries are about 6–7 MB; check free flash with `df -h /overlay`.

## 2. Copy and pair (OpenWrt)

```bash
# -O: OpenWrt has no SFTP server, which newer versions of scp expect
scp -O bin/homelink-agent-linux-arm64 root@192.168.1.1:/usr/bin/homelink-agent
ssh root@192.168.1.1 chmod +x /usr/bin/homelink-agent
```

In Home Link: **Gateways → Pair a gateway**, enter a name, copy the code
(valid 15 minutes). On the router:

```bash
homelink-agent enroll --api https://<your-api-host> --code <CODE> --adapter openwrt
```

The API URL must be HTTPS. Plain HTTP is accepted only for `localhost`.

## 3. Run as a service

```bash
scp -O gateway/packaging/openwrt/homelink-agent.init root@192.168.1.1:/etc/init.d/homelink-agent
ssh root@192.168.1.1 'chmod +x /etc/init.d/homelink-agent && /etc/init.d/homelink-agent enable && /etc/init.d/homelink-agent start'
ssh root@192.168.1.1 'logread -e homelink-agent | tail'
```

Keep the key across firmware upgrades: `echo /etc/homelink >> /etc/sysupgrade.conf`.

The key survives, the program does not: copy the agent and the init script again after an upgrade.

## Uninstall (OpenWrt)

```bash
/etc/init.d/homelink-agent stop
/etc/init.d/homelink-agent disable
homelink-agent decommission
rm -rf /etc/homelink /usr/bin/homelink-agent /etc/init.d/homelink-agent
sed -i '\#^/etc/homelink$#d' /etc/sysupgrade.conf
```

Then remove the gateway in the app, which revokes it on the server.

## Generic Linux (adapter `linux`)

Run on an always-on machine on the LAN (Raspberry Pi, NAS, server). It sees
neighbours from the ARP table only and cannot tell Wi-Fi from Ethernet. Use a
systemd unit running `homelink-agent run --state /etc/homelink`.

## Development (adapter `development`)

For trying Home Link without a router: device inventory is **simulated** and
labelled as such everywhere. Internet probes are real measurements from the
machine running it. The server refuses development gateways when
`ALLOW_DEV_GATEWAYS=false` (required in production).

## Other commands

| Command | Use |
|---|---|
| `homelink-agent status` | Show enrollment, public key, last report, last error and buffered reports. Saved at once on a change, otherwise about every 5 minutes |
| `homelink-agent rotate-key` | Rotate the device key now; a running agent switches to it by itself |
| `homelink-agent version` | Print the agent version |
| `homelink-agent decommission` | Delete the local key, enrollment and buffer; a running agent stops within 30 seconds (also remove the gateway in the app) |
