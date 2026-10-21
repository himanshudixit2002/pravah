# organizations brief

Wave 1 · `@pravah/organizations` · migration `20261021010200_organizations.sql` · pgTAP `supabase/tests/organizations.sql` · LLD `docs/modules/organizations.md` · ADR range 0053-0055

## Scope (SPEC: Business onboarding, Company management, Team roles and permissions, Settings)

The tenant itself: organization profile, branches/locations, settings (invoice series and formats, fiscal year, tax settings, currency/locale, payment terms, document templates, notification preferences, delivery options), onboarding wizard progress and sample-data flag, team (invites, members, built-in and custom roles, branch scoping), organization switcher, data export and account closure requests, verification badge request (documents go to platform-admin's queue; you emit the request).

## Depends on

Foundation (tables `organizations`, `branches`, `roles`, `permissions`, `organization_members`, `organization_invites`, functions `create_organization`, `accept_invite` already exist: build your repositories on them and extend with new tables/columns in your migration). Consumed by: almost every module (membership, branches, settings).

## Public API (minimum)

- Domain: `Organization` aggregate (status machine onboarding → active → suspended → closed), `Branch`, `Role` (system vs custom, permission set validated against the catalog), `Membership` (status invited/active/suspended; branch scope), `OrganizationSettings` value object with typed sections: `DocumentSeriesSettings` (per series key: prefix, padding, resetYearly), `FiscalSettings` (start month), `TaxSettings` (gstin, pan, state code, composition scheme flag, rounding mode line|invoice), `LocaleSettings`, `PaymentTermsSettings`, `DeliverySettings` (enquiry | pay_at_store | pay_on_delivery | pay_online), `OnboardingChecklist` (steps with done flags).
- Ports: `OrganizationRepository`, `BranchRepository`, `RoleRepository`, `MembershipRepository`, `InviteRepository`, `PermissionCatalog`.
- Use cases: `CreateOrganization` (wraps `create_organization` RPC; also writes default settings + onboarding checklist), `UpdateProfile`, `UpdateSettings` (sectioned, versioned), `CompleteOnboardingStep`, `LoadSampleData` (sets flag + emits nothing; seed is done by scripts: expose `markSampleDataLoaded`), `CreateBranch`/`UpdateBranch`/`DeactivateBranch` (entitlement limit `locations`), `InviteMember` (limit `staff`; email or phone; emits nothing, notifications module reacts to invite via your `MemberInvited` event: ADD it to the catalog file), `AcceptInvite` (RPC), `ChangeMemberRole`, `SetMemberBranches`, `SuspendMember`/`RemoveMember` (emit `MemberRemoved`), `CreateCustomRole`/`UpdateCustomRole`/`DeleteCustomRole`, `RequestVerification` (emit `VerificationRequested` with uploaded document file ids), `RequestClosure` (status → closed after export; emits nothing new), `SwitchOrganization` query (`listMyOrganizations`).
- Queries: `getOrganizationBySlug`, `listBranches`, `listMembers`, `listRoles`, `getSettings`, `getOnboardingChecklist`, `getPublicProfile` (safe public subset used by marketplace).
- `resolveMembership(userId, organizationId)` → `{ roleKey, permissions, branchIds }` used by `buildActorContext` in identity-access/composition roots (export it).
- Contracts for every input + `OrganizationDto`, `BranchDto`, `MemberDto`, `RoleDto`, `SettingsDto`.

## Tables (add to foundation)

- `organization_settings` (organization_id pk, document_series jsonb, fiscal jsonb, tax jsonb, locale jsonb, payment_terms jsonb, delivery jsonb, templates jsonb, notification_prefs jsonb, sample_data_loaded_at, version, audit).
- `organization_onboarding_steps` (organization_id, step_key, completed_at, data jsonb, pk(org, step)).
- `organization_closure_requests` (id, organization_id, requested_by, status, export_file_id, scheduled_for, completed_at).
- `verification_requests` (id, organization_id, status pending/approved/rejected, document_file_ids uuid[], notes, decided_by, decided_at, reason) — platform-admin reads/decides; you own creation.
- Add column `organizations.closure_requested_at` if needed via `alter table`.

## RLS

Members read settings; `organization.manage` writes. Verification requests: org members read own; platform admin all (use `app.is_platform_admin()`).

## SQL functions

- `org_update_settings(p_org, p_section, p_value jsonb, p_expected_version)` with optimistic concurrency (raise `CONFLICT: ...`).
- `org_invite_member(...)`, `org_change_member_role(...)`, `org_remove_member(...)` (owner cannot be removed; last owner cannot be demoted; append events), `org_create_custom_role(...)` validating permission keys exist.
- `org_request_verification(p_file_ids)`.

## Events

Publishes: `OrganizationCreated`, `BranchCreated`, `MemberJoined`, `MemberRemoved`, `MemberInvited` (add), `VerificationRequested`, `OrganizationVerified` is published by platform-admin (you consume it to set `verified_at`: handler `organizations.markVerified`). Consumes: `VerificationDecided` (set verified_at on approval), `SubscriptionChanged` (update `organizations.plan_code`).

## Tests

State machine, role permission validation, last-owner rule, branch limit via `EntitlementService` fake, invite acceptance flow with in-memory repos, `resolveMembership`. pgTAP: isolation for every new table, `org_remove_member` refuses last owner, custom role with unknown permission key fails, settings version conflict.

## Notes

- Document series defaults: invoice `INV`, quotation `QTN`, sales order `SO`, credit note `CN`, challan `DC`, proforma `PI`, receipt `RCP`, purchase order `PO`, bill `BILL`, expense `EXP`, journal `JV`.
- Slug rules: lowercase, 3-60 chars, `[a-z0-9-]`, reserved words list (admin, api, app, www, dashboard, login).
