# Gateway command security

Home Link can ask a gateway to do a small, fixed set of things. There is **no
shell, script, file transfer or free-form command channel**, and no way for a
user to choose hosts or ports to probe.

## Allowlist (`packages/contracts/src/commands.ts`)

| Type | Permission | Gateway capability | Disruptive | Timeout | Parameters |
|---|---|---|:-:|---|---|
| `diagnostics.run` | diagnostics.run | diagnostics.connectivity | | 60 s | `checks` ⊆ {gateway, dns, internet, latency}; optional `dnsName` (validated DNS name, no IP literals) |
| `inventory.refresh` | commands.run | devices.read | | 60 s | none |
| `status.refresh` | commands.run | network.read | | 30 s | none |
| `agent.version` | commands.run | commands.v1 | | 30 s | none |
| `config.refresh` | commands.run | commands.v1 | | 30 s | none |
| `agent.restart` | commands.run_disruptive | agent.restart | ✓ | 90 s | none; request must include `confirm: true` |

TCP probes go only to the fixed targets `1.1.1.1:443`, `8.8.8.8:443`,
`9.9.9.9:443`. `agent.restart` restarts the Home Link agent process only — not
the router, Wi-Fi or internet connection.

## Lifecycle

1. **Request** `POST /households/:h/gateways/:g/commands` with an
   `Idempotency-Key` header (8–64 URL-safe characters). The server checks the
   session, household membership, the command's permission, that the gateway
   belongs to the household, is not revoked or pending, and advertises the
   capability; validates parameters strictly (unknown fields rejected);
   requires `confirm: true` for disruptive commands (otherwise `428`); and
   records an audit event. Response `202` with the command.
2. **Idempotency**: a key is unique per household and requesting user. Repeating
   a request with the same key returns the original command instead of queuing
   another; reusing a key for a different command or gateway returns `409`.
3. **Delivery**: the agent polls `POST /gateway-api/v1/commands/poll` (signed). Queued
   commands become `delivered`. Commands not picked up within 10 minutes become
   `expired`.
4. **Gateway-side validation** (`gateway/internal/commands/executor.go`): the
   agent re-checks the type against its own allowlist, decodes parameters with
   unknown fields disallowed, re-validates DNS names, refuses expired commands
   and duplicate IDs, caps the timeout at 120 s, recovers from panics, and
   reports `rejected` for anything it does not accept.
5. **Result** `POST /gateway-api/v1/commands/:id/result` with
   `succeeded | failed | rejected`; the result body is validated against a
   per-type schema. Late or unknown results are refused. Commands delivered but
   without a result after their timeout become `timed_out`.
6. **Cancel**: queued commands can be cancelled by their requester; members
   with `commands.run` can cancel any queued command in the household.

Every step is audited (`command.queue`, `command.delivered`, `command.result`,
`command.cancel`; denied requests are audited with outcome `denied`). Command
records are kept 90 days.

## AI and automation

No automated component, including the troubleshooting engine, can queue a
command. Commands are only created by an authenticated user's explicit request.

## Verification

* Server: integration tests for permission denials per role, capability
  checks, revoked gateways, disruptive confirmation (428), idempotency,
  expiry, timeouts, result-schema validation and replayed results.
* Agent: `executor_test.go` (allowlist, strict params, expiry, duplicates,
  panics) and `agent_test.go` (restart path).
* Live run (development adapter on this PC, real API and MongoDB): 19/19 checks
  passed, including a non-allowlisted type (400), restart without confirmation
  (428), confirmed restart and in-process recovery.
* Not verified on a physical router.
