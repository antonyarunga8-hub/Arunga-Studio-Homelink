# Notifications

## Delivery channels

| Channel | Status |
|---|---|
| In-app (web, Android, iOS) | IMPLEMENTED — notification list, unread badge, mark read / all read |
| Android background check | IMPLEMENTED, NOT VERIFIED on a device — optional WorkManager job about every 15 minutes (OS may defer it), posts system notifications for new alerts; asks for notification permission on Android 13+ |
| Email | NOT STARTED — no email provider is integrated (`MAIL_PROVIDER=none`) |
| Push (FCM / APNs) | BLOCKED — needs Firebase Cloud Messaging and Apple Push credentials |

Nothing on this page claims email or push delivery works.

## Types

| Type | Default severity | Who receives it (permission) |
|---|---|---|
| gateway.offline / gateway.recovered | critical / info | gateways.read |
| internet.outage / internet.recovered | critical / info | network.read |
| dns.failure | warning | network.read |
| latency.degraded (median > 250 ms) | warning | network.read |
| packet_loss.high (> 20 %) | warning | network.read |
| device.new | info | devices.read |
| device.offline (labelled devices only) | info | devices.read |
| security.gateway (gateway paired, key rotated, gateway removed) | warning | gateways.read |
| command.completed | info | gateways.read |
| gateway.update_available | info | gateways.manage |
| member.changed | info | members.read |

Source: `NOTIFICATION_TYPES` in `packages/contracts/src/notifications.ts`.

## Rate control and de-duplication

* Condition alerts (outage, degradation) are raised once when the condition
  starts and once when it clears, not on every report.
* The same condition on the same gateway notifies at most once per 30 minutes
  (`ALERT_THRESHOLDS.cooldownSec`).
* Each notification has a per-user `dedupeKey` with a unique index, so retries
  and concurrent workers cannot deliver duplicates.
* When a gateway reconnects and sends saved reports, an internet outage it saw
  while cut off is added to the history and announced once, in the past tense.
  Other conditions (DNS, latency, probe loss) are not rebuilt.
* A gateway is treated as offline after 5 minutes without a heartbeat.

## Preferences

Per user, per household (`GET/PUT /households/:h/notification-preferences`):
minimum severity (`info`, `warning`, `critical`) and muted types. Edited in the
web app. A member only ever receives types their role permits.

## Retention

Notifications are deleted 90 days after creation, when the household is
deleted, and when the user deletes their account. After a user leaves a
household, its notifications are no longer returned to them (they expire with
the 90-day rule).

## Verification

Generation, de-duplication, recovery notices, permission filtering, offline sweep and preferences:
server integration tests. The 30-minute cooldown itself has no time-based test yet. Real alerts were produced during the manual
browser run (slow connection, new devices, member joined, diagnostics finished).
