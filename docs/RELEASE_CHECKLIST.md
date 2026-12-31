# Release checklist

A release may not be called ready without evidence for each line.

- [ ] CI green on the release commit (link the run)
- [ ] `npm audit --omit=dev` and `govulncheck` reviewed; no open high/critical
- [ ] Tenant-isolation and authorisation tests pass; new routes have tests
- [ ] Production env validated (`ALLOW_DEV_GATEWAYS=false`, real secrets, `CORS_ORIGINS`, `COOKIE_SAMESITE`)
- [ ] `TRUST_PROXY` measured on the target host ([step 6](PHASE_3_STAGE_5_PRODUCTION_READINESS.md))
- [ ] Sign-in survives a reload in Safari; a password reset email arrives; the uptime alert was tested
- [ ] Phase 3 stages 2, 3 and 4 passed for what is being released ([tracker](PHASE_3_MASTER_TRACKER.md))
- [ ] `/health/ready` OK on the target environment
- [ ] `docs/OPENAPI.yaml` regenerated (`npm run openapi -w server`; the test fails if stale)
- [ ] Backup taken and a restore rehearsed ([BACKUP_AND_RESTORE.md](BACKUP_AND_RESTORE.md))
- [ ] At least one platform admin granted; operator list reviewed
- [ ] `LATEST_AGENT_VERSION` matches the released agent; agent binaries built from the tagged commit
- [ ] CHANGELOG updated
- [ ] Gateway agent verified on at least one physical reference router (record in OPENWRT_COMPATIBILITY)
- [ ] Manual web pass: keyboard-only, screen reader spot check, light and dark themes, phone width
- [ ] Privacy notice and data-subject request process published; ODPC registration position confirmed
- [ ] Payments flags still false
- [ ] KNOWN_LIMITATIONS updated; release notes list verification status per feature
- [ ] Rollback plan: previous Render deploy and Firebase Hosting version identified

For mobile: mobile CI workflow green (Android unit tests, lint, APK; iOS simulator tests), real API URL, version bumped, signed AAB/IPA, store privacy labels, permission justifications, in-app account deletion (implemented), internal/TestFlight testing. See [MOBILE_RELEASE_GUIDE.md](MOBILE_RELEASE_GUIDE.md).
