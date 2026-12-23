# Release checklist

A release may not be called ready without evidence for each line.

- [ ] CI green on the release commit (link the run)
- [ ] `npm audit --omit=dev` and `govulncheck` reviewed; no open high/critical
- [ ] Tenant-isolation and authorisation tests pass; new routes have tests
- [ ] Production env validated (`ALLOW_DEV_GATEWAYS=false`, real secrets, `CORS_ORIGINS`, `COOKIE_SAMESITE`)
- [ ] `/health` OK on the target environment
- [ ] Gateway agent verified on at least one physical reference router (record in HARDWARE_COMPATIBILITY)
- [ ] Manual web pass: keyboard-only, screen reader spot check, light and dark themes, phone width
- [ ] Privacy notice and data-subject request process published; ODPC registration position confirmed
- [ ] Payments flags still false
- [ ] KNOWN_LIMITATIONS updated; release notes list verification status per feature
- [ ] Rollback plan: previous Render deploy and Firebase Hosting version identified

For mobile (when they exist): signed AAB/IPA, store privacy labels, permission justifications, account deletion support, internal/TestFlight testing.
