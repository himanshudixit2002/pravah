# ADR-0053: Organizations keeps its invariants and worker-side writes in SQL

Status: Accepted · Date: 2026-10-21

## Context

The organizations context enforces its rules three times: in the use cases, in the SQL functions the
Supabase adapters call, and through RLS. An adversarial review found gaps between those layers:

- The handlers for `OrganizationVerified`, `VerificationDecided` and `SubscriptionChanged` wrote
  `verified_at` / `plan_code` on the aggregate and called `save`, but `save` deliberately sends only
  profile columns (`app.org_protect_columns` forbids the rest for `authenticated`), so the writes were
  silently dropped in production while the in-memory adapter made the tests pass.
- The foundation policies on `organization_members` and `roles` are `for all` on `team.manage`, so a
  manager could promote themselves to owner, delete the owner of record or give a custom role `*`
  with a plain PostgREST update, bypassing `org_change_member_role`, `org_remove_member` and
  `app.org_check_permissions`.
- `org_complete_onboarding_step` took the required-step list and the completion time from the caller,
  so any manager could flip `onboarding -> active` with an empty list.
- `org_invite_member` accepted a caller-supplied accept token.

## Decision

1. **Worker-side setters are SQL functions granted to `service_role` only.** `org_set_verified`
   (first stamp wins) and `org_set_plan_code` back the new port methods
   `OrganizationRepository.markVerified` / `setPlanCode`; the consumed-event handlers call those and
   never `save`. `save` stays profile-only by contract.
2. **Direct table writes re-run the invariants in triggers.** `organization_members_guard` and
   `roles_guard` apply the owner-of-record, last-owner, owner-role-assignment and permission-catalog
   rules for `current_user = 'authenticated'` (platform admins exempt), the same shape as
   `org_protect_columns`. Security-definer functions run as their owner and are untouched, so the
   functions keep their own checks and the direct `update` used by `SuspendMember` /
   `SetMemberBranches` becomes safe without a new RPC.
3. **Server-held lists for state-machine gates.** The onboarding step catalogue and the required
   list live in `app.org_onboarding_step_keys()` / `app.org_required_onboarding_steps()` (a mirror of
   `ONBOARDING_STEPS`); `org_complete_onboarding_step(p_org, p_step, p_data)` validates the key,
   stamps `now()` and ignores nothing because it accepts nothing else. The port drops
   `requiredStepKeys` so the in-memory adapter cannot drift either.
4. **Tokens are generated where they are stored.** `org_invite_member` creates the 48-hex accept token
   itself (core functions only, no pgcrypto dependency); the TypeScript aggregate's token is used by
   the in-memory adapter and discarded by the Supabase one. The raw token travels in `MemberInvited`
   because notifications needs it for the link and the outbox is service-role only.
5. **`VerificationRequested` is a pointer.** The platform-admin catalog event carries
   `{ organizationId, requestId, requestedAt }` and this module does not edit that file; the
   document file ids are read from the `verification_requests` row (RLS lets platform admins read
   every tenant's rows). This deviates from the brief's wording on purpose.
6. **`org_complete_closure` accepts platform admins.** The function checks `app.is_platform_admin()`
   when a uid is present and is granted to `authenticated` as well as `service_role`, matching the
   use case's `requirePlatformAdmin` gate.

## Alternatives

- Letting the handlers update the columns directly with the service-role client: works today but
  leaves the write unaudited and ties the handler to a column list; a function names the intent.
- Revoking direct writes on `organization_members` / `roles` and routing suspend / scope through
  new functions: stricter, but it would also break the foundation's `for all` policies that other
  modules' tests rely on; triggers protect the rows whichever path writes them.
- A table for onboarding step definitions: more schema for a list that the TypeScript domain already
  owns; two constants with a sync note are enough until steps become tenant-specific.

## Consequences

- Modules consuming `VerificationRequested` read the request row for documents.
- Any module that writes `organization_members` or `roles` directly as a user must satisfy the
  guards; writes through the organizations SQL functions or the service role are unaffected.
- Adding an onboarding step means editing `domain/onboarding.ts` and the migration constants.
- The pgTAP suite covers the RPC path, the direct-write path and the worker setters, so a regression
  in any layer fails `scripts/db-test.sh organizations`.
