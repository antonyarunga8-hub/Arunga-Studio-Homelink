# RBAC matrix

Source of truth: `packages/contracts/src/rbac.ts`, shared by the server, the
web app and (mirrored) the mobile apps. **The server enforces every
permission**; clients only hide controls the user cannot use.

## Household roles

| Permission | Owner | Administrator | Network manager | Member | Guest (read-only) |
|---|:-:|:-:|:-:|:-:|:-:|
| household.read | ✓ | ✓ | ✓ | ✓ | ✓ |
| household.update | ✓ | ✓ | | | |
| household.delete | ✓ | | | | |
| household.transfer | ✓ | | | | |
| members.read | ✓ | ✓ | ✓ | ✓ | |
| members.invite | ✓ | ✓ | | | |
| members.manage | ✓ | ✓ | | | |
| network.read | ✓ | ✓ | ✓ | ✓ | ✓ |
| telemetry.read | ✓ | ✓ | ✓ | ✓ | ✓ |
| devices.read | ✓ | ✓ | ✓ | ✓ | ✓ |
| devices.update (rename, group, private, remove) | ✓ | ✓ | ✓ | | |
| devices.read_identifiers (full MAC) | ✓ | ✓ | ✓ | | |
| gateways.read | ✓ | ✓ | ✓ | ✓ | ✓ |
| gateways.enroll (pairing codes) | ✓ | ✓ | ✓ | | |
| gateways.manage (rename) | ✓ | ✓ | ✓ | | |
| gateways.remove | ✓ | ✓ | | | |
| diagnostics.run | ✓ | ✓ | ✓ | ✓ | |
| commands.run (non-disruptive) | ✓ | ✓ | ✓ | | |
| commands.run_disruptive (agent restart) | ✓ | ✓ | | | |
| notifications.read | ✓ | ✓ | ✓ | ✓ | ✓ |
| audit.read | ✓ | ✓ | ✓ | | |

Wire names: `owner`, `admin`, `network_manager`, `member`, `viewer`.

## Granting roles

Ranks: owner 4, admin 3, network manager 2, member 1, guest 0.

* A role can only be granted (by invitation or role change) if it ranks
  **below** the actor's own role. Nobody can grant `owner`; ownership moves
  only through an explicit transfer.
* A member can only be changed or removed by someone with `members.manage`
  who outranks them. So administrators cannot remove other administrators or
  the owner.

Change from v0.1.0 (intentional): network managers can now create pairing
codes (`gateways.enroll`), so the person who looks after the network can add a
router without an administrator. Removing a gateway still needs an administrator.

## Platform roles (operators)

Independent of household roles, stored on the user as `platformRole`:
`none` (default), `support`, `admin`. Granted only from the server command line
(`npm run admin:grant -w server -- <email> <none|support|admin>`), which bumps
the user's token version and writes an audit event. There is no API to grant
platform roles.

| Capability | support | admin |
|---|:-:|:-:|
| Service health, job status, metrics, read-only config | ✓ | ✓ |
| User list (email, name, status, counts) | ✓ | ✓ |
| Household list (name, counts — no network data) | ✓ | ✓ |
| Gateway inventory (versions, status — no telemetry) | ✓ | ✓ |
| Security and audit events | ✓ | ✓ |
| Disable / re-enable a user (reason required, audited) | | ✓ |
| Run a background job now | | ✓ |

Platform roles grant **no** access to household network data, devices,
telemetry or commands. An operator who needs that must be invited to the
household like anyone else.

## Tests

`packages/contracts/src/phase2.test.ts` checks the matrix itself (owner has
everything, each role is a subset of the one above, grant and manage rules).
`server/test/phase2.test.ts` and `server/test/vertical-slice.test.ts` exercise
the roles against real routes, including cross-household ID substitution, rank
escalation and platform-role isolation; `scripts/e2e-journeys.mjs` repeats the
key checks against a running API.
