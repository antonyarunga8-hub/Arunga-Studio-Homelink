# Known limitations

Status as of the `phase-2/platform` branch. Labels follow the directive:
VERIFIED, IMPLEMENTED NOT VERIFIED, BLOCKED, NOT STARTED.

## Needs hardware, credentials or infrastructure (BLOCKED)

| Limitation | Blocked on | Effect |
|---|---|---|
| No physical router tested | An OpenWrt router (or Linux LAN host) to install on | OpenWrt adapter, procd script, Wi-Fi station data and router-side gateway checks are verified against fixture files only. |
| No email delivery | Approved email provider account | Verification and reset tokens work (tested with an in-memory outbox) but nobody receives the emails. Invitations work by sharing the link. |
| No push notifications | Firebase Cloud Messaging / Apple Push credentials | Alerts are in-app; Android has an optional ~15-minute background check; iOS has no background alerts. |
| Firebase sign-in unverified | Firebase project credentials | `AUTH_PROVIDER=firebase` path exists but has never run. |
| Not deployed | Approval to deploy to Render / Atlas | No production URL; mobile release builds use `.invalid` placeholder URLs. |
| iOS app not run on an iPhone | An iPhone and an Apple developer account | Builds and passes tests in CI only, on an Intel simulator; the arm64 iPhone build is compiled but never run. |
| Android app not run on a phone | An Android phone | Unit tests, lint and four UI tests on an emulator only. |
| No store submission | Developer accounts, signing keys, approved app IDs | `com.arungastudio.homelink` is a placeholder. |
| AI troubleshooting | Approved provider and budget | Rule-based engine only; AI marked unavailable. |

## Hosting limits (Render Free, Atlas M0)

* **Web sessions need one site.** With the web app on a Firebase address and the
  API on a Render address, the session cookie is third-party. Safari and other
  browsers that block such cookies will sign people out on every reload. Before
  release, put both under one domain (for example `app.` and `api.` of the same
  domain). That needs a DNS change and approval.

* The API sleeps when idle on Render Free: the first request after a pause is
  slow; background jobs (offline sweep, command expiry) pause while asleep.
  Gateway status is also computed from last-seen time on read, so it stays
  correct, but "gateway offline" **notifications** can be late until the
  service wakes (agents' heartbeats wake it every minute while any gateway is
  online).
* Rate limits are in memory, per instance.
* Atlas M0 has no automated backups ([BACKUP_AND_RESTORE.md](BACKUP_AND_RESTORE.md)).
* No MQTT broker: commands are delivered by polling every 30 s, so a command
  takes up to ~30 s to start.

## Product limits

* **Latency** is TCP-connect time from the agent host, not ICMP round-trip;
  no throughput or speed tests.
* **Probe loss** is failed connection attempts, not packet loss.
* **Connection type** is `unknown` on the Linux adapter (ARP cannot tell Wi-Fi
  from Ethernet).
* **Mobile apps** cover everyday use; network history charts, activity log,
  notification preferences, device removal, household rename/transfer/deletion, leaving a
  household, renaming gateways and the admin console are web-only.
* **Deleted households** keep a shell record (name, revoked gateway metadata,
  removed memberships) after their data is erased.
* **No multi-factor authentication.**
* **No age check** at sign-up.
* **No ESLint/Prettier** configuration; type checking, `gofmt` and `go vet` are
  enforced in CI instead.
* **Web** has component tests and manual browser checks; no automated browser
  E2E suite or automated accessibility audit.
* **Outages while a gateway is cut off** are added to the history from its saved
  reports, but only internet outages, not DNS, latency or probe-loss incidents.
* **Paging** uses timestamps: entries created in the same millisecond at a page
  boundary could be skipped.
* **Presence** depends on the router noticing that a device left. The agent asks it
  to re-check with every report, but this is untested on real hardware, and
  devices that sleep deeply can look offline.
* **Household deletion, accepting an invitation and pairing** are several database
  writes each, not one transaction. A crash in between leaves something to repeat,
  not access for the wrong person.
* **Invitation emails**: a restriction to an address is only as strong as that
  account's claim to it. Addresses cannot be verified without an email provider.
* **Time zone** of a household is saved but not used: times are shown in the
  viewer's own time zone.
* **Limits**: 10 gateways per household, 2,000 devices per gateway, 5,000 device
  history entries per household per day.
* **Agent updates** are manual; the app only shows "update available".
* **Schema migrations**: none needed so far; no framework in place.
