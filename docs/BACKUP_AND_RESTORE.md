# Backup and restore

## What needs backing up

| Item | Where | How |
|---|---|---|
| MongoDB database | Atlas (production) | See below |
| Server secrets (`JWT_ACCESS_SECRET`, `DEVICE_ID_PEPPER`) | Host secret store | Keep a copy in the organisation's password manager. **Losing `DEVICE_ID_PEPPER` breaks device matching** (devices reappear as new); losing the JWT secret only signs everyone out. |
| Gateway keys | Each router (`/etc/homelink`) | Not backed up centrally by design. Add `/etc/homelink` to `/etc/sysupgrade.conf` so firmware upgrades keep it. A lost key means re-pairing. |
| Mobile signing keys | Organisation's secure storage | Android upload key and Apple certificates are never in Git. Losing the Android upload key needs a Play Console key reset. |

## MongoDB Atlas M0 limits

The free M0 tier has **no automated backups or point-in-time restore** (those
are paid features). Until an approved upgrade, use a manual logical backup:

```bash
# Backup (run from a trusted machine with MongoDB Database Tools installed)
mongodump --uri "$MONGODB_URI" --gzip --archive=homelink-$(date -u +%Y%m%dT%H%MZ).gz

# Restore into an EMPTY database (never over production without approval)
mongorestore --uri "$RESTORE_URI" --gzip --archive=homelink-YYYYMMDDTHHMMZ.gz --nsInclude 'homelink.*'
```

* Encrypt backup files at rest (they contain personal data) and keep them no
  longer than the longest retention period they cover; delete old archives.
* After a restore, start the server once: it recreates TTL indexes from
  configuration, so retention continues to apply.
* Restored data may include sessions; to force everyone to sign in again,
  rotate `JWT_ACCESS_SECRET` and run
  `db.refreshTokens.updateMany({revokedAt:null},{$set:{revokedAt:new Date()}})`.

## Verification

Not yet exercised: no backup has been taken from or restored to an Atlas
cluster, because nothing is deployed. Test the procedure against a scratch
database before launch and record the result in the release checklist.
