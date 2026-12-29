# Data protection — Kenya

> **Not legal advice, and not a compliance claim.** This maps the Kenya Data
> Protection Act, 2019 (DPA) and the Data Protection (General) Regulations, 2021
> to what Home Link's code does, and lists what ArungaStudio still has to do
> as an organisation. A qualified Kenyan data-protection advisor must review it
> before launch.

## Roles

* **ArungaStudio** operates the service: data **controller** for account data,
  and **processor** (or joint controller, to be confirmed by counsel) for
  household network data that the household owner chooses to collect.
* **Household owner** decides to monitor their own network and who can see it.

## Principles (DPA s.25) → implementation

| Principle | How the product supports it | Status |
|---|---|---|
| Lawful, fair, transparent | Pairing notice about other people's devices; privacy docs; data labels (measured / reported / simulated) | IMPLEMENTED; user-facing privacy notice text still to be written and reviewed |
| Purpose limitation | Data used only for monitoring, alerts and diagnostics; no advertising, no sale, no profiling | IMPLEMENTED (no such features exist) |
| Data minimisation | No traffic contents, no vendor fingerprinting, aggregated telemetry without device identifiers, keyed MAC hashes for lookups | IMPLEMENTED |
| Accuracy | Users rename and categorise devices; stale data marked as stale | IMPLEMENTED |
| Storage limitation | TTL on every collection ([PRIVACY_AND_DATA_RETENTION.md](PRIVACY_AND_DATA_RETENTION.md)) | IMPLEMENTED |
| Integrity and confidentiality | TLS, scrypt, token rotation, RBAC, tenant isolation, signed gateway requests, audit log | IMPLEMENTED; no independent penetration test yet |
| Accountability | Audit events, decision log, this document | PARTIAL — DPIA and records of processing still to be produced |

## Data subject rights (DPA s.26, s.31–40)

| Right | Product support |
|---|---|
| Be informed | Pairing notice; privacy notice — **to do** |
| Access | Self-service export |
| Rectification | Profile and device editing |
| Erasure | Self-service account deletion |
| Data portability (s.38) | JSON export |
| Object / restrict | Private devices; leave household; owner can remove gateway |

## Organisational actions outstanding (not code)

1. **Register with the ODPC** as controller/processor if the thresholds in the
   Registration Regulations apply, and renew as required.
2. **Data Protection Impact Assessment** (s.31): monitoring devices used by
   other people in a home is likely to warrant one.
3. **Privacy notice** and terms in plain language (English and Kiswahili
   recommended), shown at sign-up.
4. **Cross-border transfer** (s.48–50): record the regions of MongoDB Atlas and
   Render once chosen; both default outside Kenya. Document safeguards or
   consent.
5. **Breach notification** (s.43): notify the Data Commissioner within 72
   hours of becoming aware of a breach with real risk of harm, and affected
   people where required. Process in
   [MONITORING_AND_INCIDENT_RESPONSE.md](MONITORING_AND_INCIDENT_RESPONSE.md).
6. **Children**: households include children. Home Link does not target
   children, and account holders must be adults; age confirmation at sign-up is
   not implemented.
7. **Processor contracts** with hosting providers (Render, MongoDB Atlas,
   Firebase if used).
8. Appoint or designate a **data protection officer** if required.
