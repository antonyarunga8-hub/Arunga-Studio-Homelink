# Phase 3, stage 5: production readiness

**Status: BLOCKED on owner decisions. Verdict: not ready for production.**
Nothing was deployed, bought, registered or changed. This is an assessment and a plan.

## Blocking gaps

| # | Gap | Why it blocks | Needs |
|---|---|---|---|
| 1 | No domain chosen for web and API | On two unrelated addresses, Safari and other browsers drop the session cookie: people are signed out on every reload | A domain and DNS change |
| 2 | No email provider, and no code for one (`MAIL_PROVIDER` is only `none` or `dev-outbox`) | A forgotten password cannot be reset; addresses cannot be verified | A provider account, then a small code change with tests |
| 3 | `TRUST_PROXY` value for the host is unknown | Too low: all visitors share one limit, so ten sign-in attempts by anyone lock everybody out for 15 minutes. Too high: limits can be evaded with a forged header | Measuring on the host, step 6 below |
| 4 | No backup has ever been taken or restored | A mistake or outage loses all households | A database plan and a rehearsal |
| 5 | Nobody is told when it fails | Outages are found by users | An uptime monitor account |
| 6 | No physical router, Android phone or iPhone tested | Core promise unproven | Stages 2 to 4 |
| 7 | Privacy notice and Kenyan data protection position are open | Personal data of real households, probably hosted abroad | Owner and legal advice ([DATA_PROTECTION_KENYA.md](DATA_PROTECTION_KENYA.md)) |

## Assessment

"Ready" means the code and tests exist. Nothing has been checked on a real host.

| Area | State | Remaining |
|---|---|---|
| Web hosting | Ready: static build, security headers in `firebase.json` | Narrow `connect-src` from any `https:` to the API address |
| API hosting | Ready: refuses to start with unsafe settings, waits for indexes, stops cleanly | An always-on instance. A sleeping free one delays offline alerts and commands |
| Web and API on one site | Designed: `app.` and `api.` of one domain, with `COOKIE_SAMESITE=lax` | Gap 1 |
| TLS and routing | Provided by the hosts; agents and release apps refuse plain HTTP | Check certificates after DNS |
| Health checks | Ready: `/health/live`, `/health/ready` | Point the host and the monitor at them |
| Database | Works on Atlas-type replica sets and standalone; indexes built at start | Own user limited to one database; restrict network access. Render's shared outgoing addresses limit this |
| Data integrity | Good, except that deleting a household, accepting an invitation and pairing are not single transactions | Low risk, recorded in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) |
| Retention and deletion | Ready and configurable | Expiry not observed over real time; delete old backups too |
| Secrets | Placeholders refused; `NODE_ENV` required | Generate in the host's store, never in chat or Git; keep a copy of `DEVICE_ID_PEPPER` |
| CORS | Ready: exact origins, HTTPS required in production | Set the real origin |
| Rate limits | Work per instance | Gap 3; a shared store if there is ever more than one instance |
| Sessions | Ready: rotation, reuse detection, sign out everywhere | No multi-factor sign-in, platform administrators included |
| Gateway keys | Ready: rotation, recovery, revocation | Stage 2; agent updates are manual and unsigned |
| Audit log | Ready: 365 days, no secrets | Sign-in addresses are only right once gap 3 is settled |
| Password reset and verification | Token part ready and tested | Gap 2 |
| Firebase sign-in | Written, never run | Not needed at launch; keep `AUTH_PROVIDER=local` |
| Push notifications | Not built | Google and Apple credentials, and development |
| AI troubleshooting | Not built; built-in rules work | Not needed at launch. A provider, budget and privacy review |
| Logging | Ready: structured, secrets removed | Logs last only as long as the host keeps them |
| Error reporting | Counters in the admin console, lost at restart | A provider, or a decision to read logs |
| Incident response | [Written](MONITORING_AND_INCIDENT_RESPONSE.md) | Names and phone numbers; one rehearsal |

## Cost estimate

US dollars per month, before tax. Looked up on 2026-12-30, partly from third
parties: **check each provider's page before deciding.**

| Item | Free trial | Suggested first launch | Later |
|---|---|---|---|
| Web hosting (Firebase Hosting, free plan) | 0 | 0 | 0 and up |
| API (Render) | 0, sleeps when idle | about 7 (Starter) | more or larger instances |
| Database (Atlas) | 0 (M0, 512 MB) | 8 to 30 (Flex) | about 57 and up (M10), plus backups |
| Email | 0 within daily limits | 0 within daily limits | about 15 to 20 |
| Uptime monitor | 0 | 0 | |
| **Total** | **0** | **about 15 to 37** | **about 80 and up** |

Also: a domain (yearly, price varies), Google Play (25 once) and Apple Developer
(99 a year), the last two only for the stores.

Whether Flex includes backups could not be confirmed. Ask before choosing it; otherwise plan the
[manual backup](BACKUP_AND_RESTORE.md) daily.

Sources: [Render](https://render.com/pricing.md),
[Atlas](https://www.mongodb.com/pricing.md),
[Atlas Flex](https://www.mongodb.com/docs/atlas/billing/atlas-flex-costs/),
[M10 price, third party](https://www.usagepricing.com/blueprint/mongodb-atlas),
[email providers, third party](https://mailtrap.io/blog/transactional-email-services/),
[Render proxies, user report](https://community.render.com/t/what-number-of-proxies-sit-in-front-of-an-express-app-deployed-on-render/35981).

## Decisions needed from the owner

| # | Decision | Suggestion |
|---|---|---|
| A | Domain | One you own, with `app.` and `api.` |
| B | Hosting budget | The middle column above; first as a test environment, which also unblocks the iPhone tests |
| C | Email provider | Any with a free tier and a verified domain; then the code is written for it |
| D | Who receives alerts, and who may be platform administrator | Two named people |
| E | Database region, privacy notice, data protection registration | Take advice before the first real household |
| F | Final app identifiers and store accounts | Later; not needed for a web launch |

## Deployment plan (NOT executed)

Each step needs approval. Do it on a **test environment** first, then repeat for production with separate secrets and database.

1. Main is protected; the commit to deploy has passed all checks; tag it.
2. Database: cluster, a user limited to one database, restricted network access.
3. **Rehearse a restore** into an empty database, start the API on it, sign in. Record it in [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md).
4. API: build and settings from [DEPLOYMENT.md](DEPLOYMENT.md), with `COOKIE_SAMESITE=lax`. Health check `/health/ready`.
5. DNS for `api.` and `app.`; wait for certificates.
6. **Measure `TRUST_PROXY`.** From two different networks, sign in wrongly once each. The audit
   log must show each network's own public address. The same address for both, or a private or
   provider address, means too low: raise it by one and repeat. Then send a request with a forged
   `X-Forwarded-For`: the forged address must **not** appear. If it does, the value is too high.
7. Web: build with the API address, narrow `connect-src`, deploy, and test sign-in and reload in **Safari**.
8. Email: send a real reset to two mail providers.
9. Grant administrators; uptime monitor on; cause one failure to see that the alert arrives.
10. Pair the tested router; watch for 48 hours before inviting anyone.

**Rollback:** redeploy the previous API version, then the previous web version. There are no
destructive migrations. The incident index changed in Phase 2 would be recreated by an older
version, which would again expire long-open incidents. Restoring a backup is only for damaged data. Older agents keep working with a newer
API; not the other way round, so roll back agents first.

**Do not launch if** any of gaps 1 to 5 is open, step 6 was skipped, or stage 2 has not passed.
