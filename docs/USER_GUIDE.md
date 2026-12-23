# User guide

## Get started
1. **Create an account** — name, email and a password of at least 12 characters.
2. **Name your household** — you become its owner.
3. **Pair a gateway** — choose *Pair a gateway*, give it a name and generate a one-time code (valid 15 minutes). On your OpenWrt router or Linux gateway run the command shown, e.g.
   `homelink-agent enroll --api https://… --code ABCD-EFGH-JKLM --adapter openwrt`, then `homelink-agent run`.
   The gateway creates its own key; Home Link never asks for your router password.

## Overview
- **Network health** — a 0–100 score with the reasons for every deduction. *Unknown* means there is no fresh data (older than 5 minutes).
- **Latency / probe loss / DNS** — measured by the gateway every minute by connecting to well-known public servers.
- **Devices** — how many devices are online now.
- A yellow **Development gateway** banner means the device list is simulated test data.

## Devices
Search by name, IP or MAC; filter online/offline/unnamed. Owners and admins can name and categorise a device. Home Link never guesses what a device is.

## Gateways
See status (*online*, *stale*, *offline*), agent version and key fingerprint. Owners can remove a gateway — it is locked out immediately.

## Security
*Settings → Sign out everywhere* ends every session on every device.
