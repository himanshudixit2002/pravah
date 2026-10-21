# organizations

Wave 1 · `@pravah/organizations` · migration `20261021010200_organizations.sql` · pgTAP `supabase/tests/organizations.sql` · ADR range 0053-0055

## Responsibilities

The tenant itself: organization profile and lifecycle, branches, sectioned settings, the onboarding
wizard and the sample-data flag, the team (invites, members, built-in and custom roles, branch
scoping), the organization switcher, verification-badge requests and account closure. Almost every
other module depends on it for membership (`resolveMembership`), branches and settings.

Out of scope: user identity and sessions (identity-access), plan rules (billing-plans: this module
only consumes `EntitlementService` and mirrors `plan_code`), the verification decision and
suspension (platform-admin), the data export job itself (files / a worker that calls
`CompleteClosure`).

## Entities and invariants

| Entity                  | Key invariants                                                                                                                                                                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Organization`          | Slug: 3-60 chars, `[a-z0-9-]`, starts/ends alphanumeric, not reserved (`admin`, `api`, `app`, `www`, `dashboard`, `login`, ...). Display name 2-120. GSTIN/PAN/state-code formats. Closed organizations refuse profile edits. `status`, `plan_code`, `verified_at`, `owner_user_id`, `slug` change only through SQL functions or platform admins (trigger `app.org_protect_columns`). |
| `Branch`                | Code `[A-Z0-9][A-Z0-9_-]{0,19}`, unique per organization. Exactly one default branch, which cannot be deactivated. Opening hours `HH:MM` ranges per weekday, holidays as ISO dates. Latitude and longitude go together.                               |
| `Role`                  | System roles (`organization_id null`) are immutable. Custom roles: key `[a-z][a-z0-9_]{1,39}`, not a system key, 1-200 permissions that exist in the catalog, never `*`, deduplicated and sorted. An author can only grant permissions they hold. |
| `Membership`            | One seat per (organization, user). Status `invited → active ↔ suspended`. The owner of record cannot be removed or suspended; the last active holder of the owner role cannot be demoted, suspended or removed. Only an owner can assign the owner role. |
| `Invite`                | Email or phone (normalised), 7-day validity, one pending invite per contact per organization. Accepting requires the token to be pending, unexpired and addressed to the user's email or phone.                                                 |
| `OrganizationSettings`  | Eight typed sections (below), one row per organization, `version` for optimistic concurrency. A missing row reads as defaults at version 0 and is seeded on first write.                                                                       |
| `OnboardingChecklist`   | Ten wizard steps; completing the three required ones (`business_type`, `profile`, `address`) activates an onboarding organization atomically.                                                                                                  |
| `VerificationRequest`   | 1-10 document file ids, one pending request per organization, refused once verified. Decided by platform-admin.                                                                                                                                  |
| `ClosureRequest`        | One pending request per organization, scheduled 30 days out, needs the slug retyped. Completion attaches the export file and closes the organization.                                                                                           |

### Settings sections

| Section             | Fields                                                                                        | Written through to `organizations`                  |
| ------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `documentSeries`    | per series key (`invoice` INV, `quotation` QTN, `sales_order` SO, `credit_note` CN, `challan` DC, `proforma` PI, `receipt` RCP, `purchase_order` PO, `bill` BILL, `expense` EXP, `journal` JV): `prefix`, `padding` 1-8, `resetYearly`; prefixes unique | no                                                  |
| `fiscal`            | `startMonth` 1-12 (default April)                                                             | `fiscal_year_start_month`                           |
| `tax`               | `gstin`, `pan`, `stateCode`, `compositionScheme`, `roundingMode` `line` \| `invoice`; GSTIN must start with the state code | `gstin`, `pan`, `state_code`                        |
| `locale`            | `currency`, `locale`, `timezone`, `dateFormat`                                                | `currency`, `locale`, `timezone`                    |
| `paymentTerms`      | `defaultDueDays` 0-365, `lateFeeBasisPoints` 0-10000 or null, `notes`                         | no                                                  |
| `delivery`          | `mode` `enquiry` \| `pay_at_store` \| `pay_on_delivery` \| `pay_online`, `serviceAreas`, `deliveryFeeMinor`, `minimumOrderMinor`, `currency` | no (exposed on the public profile)                  |
| `templates`         | `invoiceTemplateKey`, `showLogo`, `footerNote`, `termsAndConditions`, `signatureFileId`       | no                                                  |
| `notificationPrefs` | `channels` (email/sms/push/whatsapp), `digest` `none` \| `daily` \| `weekly`, `lowStockAlerts`, `dailySummary`, `newOrderAlerts` | no                                                  |

The section documents are owned by the TypeScript contracts (camelCase keys, validated by Zod at
the boundary and by `validateSection` in the domain). SQL reads only the keys it writes through.

## Ports (`src/domain/ports.ts`)

`OrganizationRepository` (create via the foundation function, find, save with version check,
`listForUser`, `getPublicProfile`), `SettingsRepository`, `OnboardingRepository`,
`BranchRepository`, `RoleRepository`, `MembershipRepository` (`changeRole` and `remove` go through
SQL functions), `InviteRepository` (`accept` wraps the foundation's `accept_invite`),
`PermissionCatalog`, `VerificationRequestRepository`, `ClosureRequestRepository`.

Two adapters each: `InMemory*` (shared `InMemoryOrganizationsDatabase`, mirrors the cross-table
effects of the SQL functions) and `Supabase*` (rows validated with Zod row schemas, multi-table
writes through `supabase.rpc`). The `__contracts__` suites prove both behave alike.

Dependencies from the kernel: `EntitlementService` (limits `locations`, `staff`), `IdGenerator`,
`RandomnessSource` (invite tokens), `Clock` and `Logger` from the `ActorContext`.

## Use cases

| Use case                                        | Permission            | Notes                                                                                                   |
| ----------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------- |
| `CreateOrganization`                            | signed in             | `org_create_organization` wraps `create_organization`, seeds settings + checklist. Events: `OrganizationCreated`, `BranchCreated`. |
| `UpdateProfile`                                 | `organization.manage` | versioned                                                                                               |
| `UpdateSettings`                                | `organization.manage` | one section at a time, `org_update_settings`, `CONFLICT` on stale version                               |
| `CompleteOnboardingStep`                        | `organization.manage` | `org_complete_onboarding_step`; activates the organization after the required steps                     |
| `MarkSampleDataLoaded`                          | `organization.manage` | sets the flag once; the seed itself is a script                                                         |
| `CreateBranch` / `UpdateBranch` / `DeactivateBranch` / `ReactivateBranch` | `organization.manage` | `locations` limit on create; event `BranchCreated`                                |
| `InviteMember` / `RevokeInvite`                 | `team.manage`         | `staff` limit; owner role only by owners; event `MemberInvited` (notifications delivers the link)       |
| `AcceptInvite`                                  | signed in             | foundation `accept_invite`; event `MemberJoined`                                                        |
| `ChangeMemberRole` / `SetMemberBranches` / `SuspendMember` / `ReactivateMember` / `RemoveMember` | `team.manage` | owner rules checked in the use case and again in SQL; event `MemberRemoved`  |
| `CreateCustomRole` / `UpdateCustomRole` / `DeleteCustomRole` | `team.manage` | catalog validation, grant-subset rule, `RoleInUse` while members or pending invites reference it |
| `RequestVerification`                           | `organization.manage` | event `VerificationRequested`; platform-admin decides                                                   |
| `RequestClosure` / `CancelClosure`              | `organization.close`  | slug confirmation; stamps / clears `closure_requested_at`                                               |
| `CompleteClosure`                               | platform admin / worker | attaches the export file and closes the organization (`org_complete_closure`, service role only)      |

Queries: `getOrganization`, `getOrganizationBySlug` (membership required), `listMyOrganizations`
(switcher), `listBranches` (filtered by the actor's branch scope), `listMembers` (`team.view`),
`listInvites`, `listRoles`, `listPermissions`, `getSettings`, `getOnboardingChecklist`,
`getPublicProfile` (anonymous, `org_public_profile`), `resolveMembership(userId, organizationId)`
→ `{ membershipId, roleKey, permissions, branchIds, status }` for `buildActorContext`.

Every use case re-validates its input with the contract schema (`parseInput`), checks the
permission with `requirePermission`, applies the domain rules, writes through the port and
publishes the events the aggregates collected (`publishFrom`).

## State machines

```mermaid
stateDiagram-v2
  [*] --> onboarding
  onboarding --> active: activate (required steps done)
  active --> suspended: suspend (platform admin)
  suspended --> active: reactivate
  onboarding --> closed: close
  active --> closed: close (export complete)
  suspended --> closed: close
  closed --> [*]
```

```mermaid
stateDiagram-v2
  state Membership {
    [*] --> invited
    invited --> active: activate
    active --> suspended: suspend
    suspended --> active: reactivate
  }
  state Invite {
    [*] --> pending
    pending --> accepted: accept
    pending --> expired: expire
    pending --> revoked: revoke
  }
  state Verification {
    [*] --> v_pending
    v_pending --> approved
    v_pending --> rejected
  }
  state Closure {
    [*] --> c_pending
    c_pending --> completed: complete (export)
    c_pending --> cancelled: cancel
  }
```

All machines are declared with `defineStateMachine` (a transition table) and invalid moves return
`CommonErrors.InvalidStateTransition`.

## Main flow: inviting and onboarding a team member

```mermaid
sequenceDiagram
  participant UI as Dashboard (team page)
  participant UC as InviteMemberUseCase
  participant ENT as EntitlementService
  participant DB as Postgres (org_invite_member)
  participant Q as outbox / pgmq
  participant NOT as notifications handler
  participant Invitee
  participant AC as AcceptInviteUseCase
  UI->>UC: execute({ email, roleId, branchIds }, ctx)
  UC->>UC: requirePermission(team.manage), parse input
  UC->>ENT: limit(org, 'staff')
  UC->>UC: role assignable? owner role only by owners; branches exist?
  UC->>DB: rpc org_invite_member(id, org, email, role, branches, token, expiresAt)
  DB->>DB: re-check permission, role, branches, duplicate pending invite
  DB->>Q: append_event(MemberInvited { inviteId, token, roleKey, ... })
  DB-->>UC: invite row
  UC-->>UI: InviteDto (no token)
  Q->>NOT: MemberInvited
  NOT->>Invitee: email / SMS with the accept link
  Invitee->>AC: execute({ token }, ctx)
  AC->>DB: rpc accept_invite(token)
  DB->>DB: token pending + unexpired + addressed to auth.users email/phone; upsert membership
  DB->>Q: append_event(MemberJoined)
  AC-->>Invitee: { organizationId, member }
```

## Events

Publishes: `OrganizationCreated`, `BranchCreated` (foundation `create_organization` and
`org_create_branch`), `MemberInvited` (added to the catalog by this module), `MemberJoined`
(foundation `accept_invite`), `MemberRemoved` (`org_remove_member`), `VerificationRequested`
(`org_request_verification`).

Consumes: `OrganizationVerified` (`organizations.markVerified`), `VerificationDecided`
(`organizations.applyVerificationDecision`: approval sets `verified_at`), `SubscriptionChanged`
(`organizations.syncPlanCode`: mirrors `toPlanCode` into `organizations.plan_code`).

Transport note: every event-producing write of this context is a SQL function that calls
`app.append_event` inside its own transaction (ADR-0005). The use cases still pull the events from
their aggregates and hand them to the injected `EventPublisher`: the in-memory bus in tests and
demos, and `outboxAppendedBySql` (a documented no-op) in the Supabase composition, so events are
never double-written.

## Tables and RLS

| Table                              | Purpose                                                   | Select                        | Insert                 | Update                 |
| ---------------------------------- | --------------------------------------------------------- | ----------------------------- | ---------------------- | ---------------------- |
| `organization_settings`            | one row per tenant, eight jsonb sections, `version`      | members, platform admin       | `organization.manage`  | `organization.manage`  |
| `organization_onboarding_steps`    | `(organization_id, step_key)`, `completed_at`, `data`    | members, platform admin       | `organization.manage`  | `organization.manage`  |
| `organization_closure_requests`    | status pending/completed/cancelled, `export_file_id`, `scheduled_for`; one pending per tenant (partial unique index) | members, platform admin | `organization.close` | platform admin |
| `verification_requests`            | status pending/approved/rejected, `document_file_ids[]`, decision columns; one pending per tenant | members, platform admin | `organization.manage` | platform admin |
| `organizations.closure_requested_at` | added column                                            | (foundation policies)         |                        |                        |

Trigger `organizations_protect_columns` stops `authenticated` callers (other than platform admins)
from changing `status`, `plan_code`, `verified_at`, `owner_user_id`, `closure_requested_at`,
`slug` and `deleted_at` through PostgREST; SQL functions run as their owner and are exempt.

SQL functions (all `security definer`, `search_path = public`, errors raised as `CODE: message`):
`org_create_organization`, `org_update_settings` (optimistic concurrency, seeds a missing row from
`p_defaults` at expected version 0, writes tax/fiscal/locale through), `org_mark_sample_data_loaded`,
`org_complete_onboarding_step`, `org_create_branch`, `org_invite_member`, `org_change_member_role`,
`org_remove_member`, `org_create_custom_role`, `org_update_custom_role`, `org_delete_custom_role`,
`org_request_verification`, `org_request_closure`, `org_cancel_closure`, `org_complete_closure`
(service role only), plus the public reads `org_slug_available` and `org_public_profile` (anon).

No new permission keys: `organization.manage`, `organization.close`, `team.view` and `team.manage`
from the foundation cover the context.

## Extension points

- `PermissionCatalog` is data: other modules add keys in their migrations; custom roles pick them up.
- `OnboardingChecklist` steps are declared in `domain/onboarding.ts`; `first_product`,
  `first_invoice` and `first_campaign` are completed by the catalog, sales and rewards modules
  through `CompleteOnboardingStepUseCase` once those modules ship.
- `DeliverySettings` and the public profile feed the marketplace storefront; `TemplateSettings`
  feeds document rendering in sales.
- `MarkSampleDataLoaded` is the hook for the seed script; the data itself lives in `scripts/`.
- `CompleteClosure` is the worker hook once the export job exists; `ClosureRequest.scheduledFor`
  gives the grace period.

## Open items

- TODO(later-data-export): the organization export job that produces `export_file_id` and calls
  `CompleteClosureUseCase`; until then closure is completed by platform admins.
- TODO(later-gstin-verification): GSTIN/PAN are format-checked only; verification through an
  adapter is a designed-later item (SPEC: "verified later through an adapter").
- `MemberDto` carries the seat only; display names and avatars come from identity-access and are
  composed by the UI.
- The shared ESLint `moduleConfig` domain-import group (`['**', '!@pravah/kernel', ...]`) is
  unsatisfiable under gitignore semantics; this package re-declares the rule with root-anchored
  patterns in its `eslint.config.js`. The fix belongs in `packages/config/eslint/index.js`.
