# Incident response

1. **Detect & record** — open an incident note with time (UTC), reporter, symptoms, affected households/gateways. Preserve logs and relevant `auditEvents`.
2. **Triage severity** — *Critical*: cross-household data exposure, credential/secret leak, gateway key compromise at scale. *High*: single-household exposure, auth bypass. *Medium/Low*: availability or minor issues.
3. **Contain** — revoke affected gateways; bump affected users' `tokenVersion` (sign out everywhere) and revoke refresh families; rotate `JWT_ACCESS_SECRET` if token forgery is suspected; restrict Atlas network access; take the API offline if tenant isolation is broken.
4. **Eradicate & recover** — fix, add a regression test, deploy, verify.
5. **Notify** — under the Kenya Data Protection Act, 2019, notify the Data Commissioner within 72 hours of becoming aware of a personal-data breach with real risk of harm, and affected data subjects without undue delay where required. Coordinate wording with ArungaStudio leadership and counsel.
6. **Review** — blameless post-incident review within 5 working days; update THREAT_MODEL and this runbook.
