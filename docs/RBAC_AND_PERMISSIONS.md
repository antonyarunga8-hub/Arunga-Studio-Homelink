# RBAC and permissions

Source of truth: `packages/contracts/src/rbac.ts`. Enforced server-side by `requireHousehold(permission)`; the web app only uses the list returned in `household.permissions` to hide controls.

| Permission | Owner | Admin | Member | Viewer |
| --- | :-: | :-: | :-: | :-: |
| household.read | ✓ | ✓ | ✓ | ✓ |
| household.update | ✓ | ✓ | | |
| household.delete | ✓ | | | |
| members.read | ✓ | ✓ | ✓ | |
| members.manage | ✓ | ✓ | | |
| network.read | ✓ | ✓ | ✓ | ✓ |
| devices.read | ✓ | ✓ | ✓ | ✓ |
| devices.update (rename/categorise) | ✓ | ✓ | | |
| devices.read_identifiers (full MAC) | ✓ | ✓ | | |
| telemetry.read | ✓ | ✓ | ✓ | ✓ |
| gateways.read | ✓ | ✓ | ✓ | ✓ |
| gateways.enroll | ✓ | | | |
| gateways.remove | ✓ | | | |
| diagnostics.run | ✓ | ✓ | ✓ | |
| audit.read | ✓ | ✓ | | |

Notes:
- `members.*`, `household.update/delete` and `diagnostics.run` are defined but have no endpoints yet.
- The blueprint marks some member rights "configurable" (e.g. renaming devices). v0.1 uses fixed defaults above; per-household overrides are planned.
- Platform roles (platform owner/admin, security admin, support agent) are not implemented. Support access will require an explicit, time-limited, audited support session granted by the household owner; platform administrators do not inherit household data access.
- Gateway agents act only through the gateway API and only for their own gateway ID.
