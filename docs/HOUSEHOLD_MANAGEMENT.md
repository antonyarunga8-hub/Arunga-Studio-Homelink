# Household management

A **household** owns gateways, devices, telemetry, incidents, commands and
notifications. Every household-scoped route is mounted under
`/api/v1/home-link/households/:householdId` and passes through
`requireHousehold(permission)`, which loads the caller's **active** membership
for that household and checks the permission. A user who is not a member gets
`404 Not found` (not 403), so household IDs cannot be probed.

## Lifecycle

| Action | Endpoint | Who | Notes |
|---|---|---|---|
| Create | `POST /households` | any signed-in user | Creator becomes owner. Time zone must be a valid IANA name. |
| Rename / time zone | `PATCH /households/:id` | `household.update` (owner, admin) | Audited. |
| Switch | client side | — | Web keeps it in the URL (`/h/:id`); mobile apps remember the last one. |
| Transfer ownership | `POST /households/:id/transfer-ownership` | owner | Target must be an active member. Requires typing the household name to confirm. The previous owner becomes admin. Audited. |
| Delete | `DELETE /households/:id` | owner | Requires the household name. Revokes every gateway key; deletes devices, telemetry, incidents, commands, invitations and notifications; ends all memberships. The household record (name) and revoked gateway records remain, marked deleted; audit events expire under the retention policy. |

## Members

| Action | Endpoint | Permission | Rule |
|---|---|---|---|
| List | `GET /members` | `members.read` | Email addresses are shown only to callers with `members.manage`. |
| Change role | `PATCH /members/:userId` | `members.manage` | Actor must outrank both the member's current role and the new role. Owner cannot be granted. |
| Remove | `DELETE /members/:userId` | `members.manage` | Same rank rule. Owner cannot be removed. |
| Leave | `DELETE /members/<your user ID>` | any member except owner | Owners transfer ownership or delete the household first (409). |
| Activity | `GET /audit` | `audit.read` | Member-related events (`member.*`, `invitation.*`) appear in the household activity log. |

## Invitations

* `POST /invitations` (`members.invite`) creates an invitation for a role the
  inviter may grant, optionally restricted to an email address, expiring in
  1–168 hours (default 72).
* The token is 256-bit random, returned **once** in the create response and
  stored only as a hash. Links have the form `${APP_BASE_URL}/invite#token=…`;
  the token sits in the URL fragment so it is not sent to servers or written to
  access logs. The web page moves it to `sessionStorage` and clears the hash.
* `POST /invitations/preview` (signed in) shows household name, role, inviter
  and expiry. `POST /invitations/accept` joins. Email-restricted invitations require the
  account's email to match; once an email provider is configured, that email
  must also be verified (without a provider, verification cannot be completed,
  so it is not enforced).
* A household can have at most 50 members and 20 pending invitations.
* Invitations can be revoked (`DELETE /invitations/:id`), expire automatically,
  are single-use, and are removed 30 days after expiry (TTL index).
* Previewing and accepting invitations has its own rate limit (30 / 15 min per IP) against token guessing; tokens are 256-bit random in any case.

## Verification status

All rows above: VERIFIED by server integration tests (`server/test/phase2.test.ts`)
including cross-household probes, rank escalation attempts, expired/revoked/reused
invitations and email-restricted acceptance. The web flows were exercised
manually in a browser against the local API (invite link, accept, role change,
remove). Android and iOS member screens: IMPLEMENTED, NOT VERIFIED on a device.
