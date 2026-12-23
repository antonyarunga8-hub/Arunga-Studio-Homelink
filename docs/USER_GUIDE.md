# User guide

## Get started
1. **Create an account** — name, email and a password of at least 12 characters (web, Android or iOS).
2. **Name your household** — you become its owner. If someone sent you an invitation link, open it instead and you join their household.
3. **Pair a gateway** — *Gateways → Pair a gateway*, give it a name and create a one-time code (valid 15 minutes). On your router or always-on Linux machine run the command shown, for example
   `homelink-agent enroll --api https://… --code ABCD-EFGH-JKLM --adapter openwrt`, then `homelink-agent run` (or install the service, see [GATEWAY_INSTALLATION.md](GATEWAY_INSTALLATION.md)).
   The gateway creates its own key; Home Link never asks for your router password. Pairing means people in your household can see the devices on your network, including other people's — let them know.

## Overview
- **Network health** — a 0–100 score with the reason for every deduction. *Unknown* means no fresh data (older than 5 minutes).
- **Internet, DNS, latency, probe loss** — measured by the gateway every minute by connecting to well-known public servers. They describe the gateway's internet connection, not every device's.
- **Development gateway** banner — the device list is simulated test data.

## Network history (web)
Availability, latency over time and incidents (outages, slow connection, DNS failures) with how long they lasted.

## Devices
Search by name, IP or MAC; filter online, offline, category or group. People with permission can name a device, set a category, group and owner label, or mark it private. Home Link never guesses what a device is.

## Diagnostics
*Run diagnostics now* asks the gateway to test the local gateway, DNS, internet and latency right now. Results are a one-off test. Above them, *Guided troubleshooting* explains the latest evidence and suggests safe steps.

## Gateways
Status (*online*, *stale*, *offline*), agent version, update availability, key fingerprint. Managers can refresh status or devices, and administrators can restart the Home Link agent (it asks you to confirm). Removing a gateway locks it out immediately.

## Members
Owners and administrators invite people with a link (optionally only for one email address), choose their role, change roles and remove members. Anyone except the owner can leave. Roles: [RBAC_MATRIX.md](RBAC_MATRIX.md).

## Notifications
The bell shows alerts such as gateway offline, internet outage, new device. On the web you can choose the minimum importance and mute types. On Android you can turn on *Background alerts* (checked about every 15 minutes; not instant).

## Your account
Change name or password, see and end sessions, *sign out everywhere*, download your data, or delete your account. Owners of shared households must transfer ownership first. The mobile apps can also lock with Face ID / fingerprint.
