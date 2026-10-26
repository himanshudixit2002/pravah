# platform-admin

Wave 2 · `@pravah/platform-admin` · migration `20261021020600_platform-admin.sql` · pgTAP `supabase/tests/platform-admin.sql` · ADR-0128, ADR-0129

## Responsibilities

Everything the platform owner does from the admin console:

- **Businesses**: search (name, slug, id, GSTIN; status, plan, verified, type filters), the detail drawer (counts, plan and usage from billing-plans, verification history, recent admin actions), plan overrides through billing-plans, suspension and reactivation with a reason.
- **Verification queue**: organizations' `verification_requests`, documents through short-lived file URLs, approve or reject with a reason.
- **Platform admins**: grant and revoke (never yourself, never the last one).
- **Global settings** (typed key/value, per-key versions) and the **category taxonomy** (seeded with the ADR-0001 tree).
- **Moderation**: reports of reviews, listings, products, businesses, campaigns and announcements; decisions dispatched to the owning module (`ModerationActionPort`), `ReviewModerated` for reviews.
- **Fraud and risk**: `risk_signals` written by rewards and engagement through `RiskSignalSink`, triage, and phone/email/device/IP/user blocklists read through `BlocklistLookup`.
- **"View as" impersonation** with recorded consent, 30-minute time box and an audited trail (ADR-0129).
- **Operations**: system health (pgmq depth, outbox backlog and failures, pg_cron runs, job runs), failed-event retry, scheduled job runs (`RecordJobRun`), payment webhook logs, the admin action log.

Out of scope: platform analytics (MRR, GMV, campaign volume) are served by reporting; editing plans is billing-plans' `AdminUpdatePlan`; webhook replay belongs to payments; the console UI is `docs/briefs/web-admin.md`.

## Entities and invariants

| Entity | Key invariants |
| --- | --- |
| `BusinessSummary` / `BusinessOverview` (read models over `organizations`) | Status machine mirrors organizations' `organizationStatusMachine` (a test compares every transition). Admins suspend only `active` businesses and reactivate only `suspended` ones, always with a reason of 3-500 characters; `closed` is terminal. Members keep access only while the business is `onboarding` or `active`. |
| `VerificationQueueItem` | Decided once (`pending → approved | rejected`); rejection needs a reason, approval may carry a note; closed businesses are not decided. Approval emits `VerificationDecided` and `OrganizationVerified`; organizations stamps `verified_at` from either. |
| `GlobalSettings` | Six keys (`support_email`, `support_phone`, `default_trial_days`, `fees`, `maintenance`, `report_rate_limit_per_hour`); each validated by its Zod schema and by `app.admin_check_setting`; per-key optimistic concurrency; public keys reach anyone. Fees use basis points and a `MoneyJson` fixed fee (integer minor units). |
| `PlatformCategory` | Key `^[a-z][a-z0-9_]{1,39}$`, immutable once created; parent must exist; no cycles; at most three levels counting the moved subtree; reorders list every sibling exactly once; an inactive node hides its subtree from the public view. |
| `ModerationCase` | One open report per reporter and subject; `report_rate_limit_per_hour` reports per reporter per hour (RPC and direct insert alike); `open → actioned (hide | remove, note required) | dismissed`; a decision closes every open report of the subject. |
| `RiskSignal` | Score 0-100; `source` plus optional `dedupeKey` make the sink idempotent; a customer only of the signal's own organization (composite FK); `open → resolved | blocked` with a note; `blocked` requires 1-10 blocklist entries. |
| `BlocklistEntry` | Values normalised the same way in TypeScript and SQL (phone E.164 via the kernel rules, email lower case, device trimmed, IP in Postgres `host(inet)` text, user lower-case UUID); unique `(kind, value)`; a check constraint refuses non-normalised values; optional expiry in the future. |
| `ImpersonationTokenRecord` | One per audit session; only the SHA-256 is stored; usable while not ended, not expired, the admin still an admin and the target still an active member of an active business. |
| `JobRun` | `running → ok | failed`; failed runs need an error (truncated to 4000 chars); idempotent per run id. |
| `PlatformAdminAction` | Append-only; every admin write adds one, linked to its audit entry. |

Keyset timestamps of this module's tables (`moderation_cases.created_at`, `risk_signals.created_at`, `blocklist_entries.created_at`, `admin_jobs.started_at`, `platform_admin_actions.at`) are stored at millisecond precision with a check, as ADR-0122 recommends; lists over other modules' tables (`organizations`, `verification_requests`, `outbox_events`, `payment_events`) compare `date_trunc('milliseconds', ...)`.

## Ports (`src/domain/ports.ts`)

| Port | Purpose | In-memory | Supabase |
| --- | --- | --- | --- |
| `BusinessDirectory` | search, overview, status change | `InMemoryBusinessDirectory` | `SupabaseBusinessDirectory` (`admin_search_businesses`, `admin_business_overview`, `admin_suspend_org`, `admin_reactivate_org`) |
| `BillingGateway` | plan, usage, override | `InMemoryBillingGateway` | `BillingPlansGateway` over billing-plans' use cases (context scoped to the business) |
| `VerificationQueueRepository` | queue and decision | `InMemoryVerificationQueue` | `SupabaseVerificationQueue` |
| `DocumentUrlSigner` | signed document URLs | `InMemoryDocumentUrlSigner` | `FilesDocumentUrlSigner` over files' `GetFileUrlUseCase` |
| `PlatformAdminRepository`, `PlatformSettingsRepository`, `CategoryRepository` | admins, settings, taxonomy | `InMemory*` | `Supabase*` |
| `ModerationCaseRepository` | reports and decisions | `InMemoryModerationCaseRepository` | `SupabaseModerationCaseRepository` |
| `ModerationActionPort` | per-subject handlers registered by owning modules | `ModerationActionRegistry` (domain, open/closed) | same |
| **`RiskSignalSink`** | rewards, engagement, sign-in flows record suspicious activity | `InMemoryRiskSignalSink` | `SupabaseRiskSignalSink` (service-role client) |
| `RiskSignalRepository` | triage, `CustomerMerged` repoint | `InMemoryRiskSignalRepository` | `SupabaseRiskSignalRepository` |
| **`BlocklistLookup`** | anti-fraud matching | `InMemoryBlocklistLookup` | `SupabaseBlocklistLookup` (service-role client) |
| `BlocklistRepository` | blocklist administration | `InMemoryBlocklistRepository` | `SupabaseBlocklistRepository` |
| `ImpersonationTokens` | start, validate, end, record action | `InMemoryImpersonationTokens` (audit's in-memory sessions + `TokenHasher`) | `SupabaseImpersonationTokens` |
| `JobRunRepository` | job runs | `InMemoryJobRunRepository` | `SupabaseJobRunRepository` (records with the service client) |
| `SystemHealthProbe`, `OutboxMonitor`, `WebhookLogReader`, `AdminActionLog` | operations | `InMemory*` | `Supabase*` |

**`ReportContent`** (used by reviews) is the interface `ReportContentUseCase` implements: `execute({ subjectType, subjectId, organizationId, reason, details? }, ctx) → ModerationCaseDto`. Factories for other modules' composition roots: `createSupabaseRiskSignalSink(serviceClient)`, `createSupabaseBlocklistLookup(serviceClient)`, `createSupabaseReportContent(sessionClient)`, `createSupabaseImpersonationValidator(client)`; in tests, `createInMemoryPlatformAdmin().module.ports` or `createPlatformAdminTestBed()` (seed with `kit.business`, `kit.block`, `kit.riskSignal`, ...).

Contract suites (`@pravah/platform-admin/testing`, ADR-0085): `blocklistLookupContract`, `riskSignalSinkContract`, `reportContentContract`, `impersonationTokensContract`, `jobRunRepositoryContract`. They run against the in-memory adapters here; the Supabase adapters are covered by scripted-client tests (`adapters.test.ts`: RPC names and arguments, row mapping, health parsing, cursors, error mapping, a real `createClient`) and by pgTAP on the SQL side.

The Supabase adapters depend on a narrow structural client (`PlatformAdminClient` with `never` parameters, so a real `SupabaseClient` is assignable without TS2589) and validate every row with a Zod schema (`infrastructure/supabase/rows.ts`).

## Use cases (`src/application`)

All admin use cases call `requireAdmin` (signed-in platform admin); SQL checks `app.is_platform_admin()` again.

| Use case / query | Who | Notes |
| --- | --- | --- |
| `SearchBusinessesQuery`, `GetBusinessDetailQuery` | admin | detail degrades without plan/usage when billing fails (logged) |
| `SuspendBusinessUseCase`, `ReactivateBusinessUseCase` | admin | `OrganizationSuspended` / `OrganizationReactivated` |
| `OverridePlanUseCase` | admin | billing-plans override + admin log row (audit via `SubscriptionChanged`) |
| `ListVerificationQueueQuery`, `GetVerificationRequestQuery`, `DecideVerificationUseCase` | admin | documents signed per file; failures listed per document |
| `GrantPlatformAdminUseCase`, `RevokePlatformAdminUseCase`, `ListPlatformAdminsQuery` | admin | revocation ends the admin's open "view as" sessions |
| `GetGlobalSettingsQuery`, `UpdateGlobalSettingsUseCase` | admin | per-key versions |
| `GetPublicSettingsQuery` | anyone | `platform_public_settings()` |
| `ListCategoryTaxonomyQuery` | anyone (inactive only for admins) | tree + flat keys |
| `UpsertCategoryUseCase`, `ReorderCategoriesUseCase` | admin | |
| `ReportContentUseCase` (`ReportContent`) | any signed-in user | limits enforced atomically in SQL |
| `ListMyReportsQuery` | the reporter | |
| `ListModerationQueueQuery`, `DecideModerationUseCase` | admin | handler first, then the decision |
| `ListRiskSignalsQuery`, `ResolveRiskSignalUseCase` | admin | `RiskSignalResolved` |
| `RecordRiskSignalUseCase` | service role | the sink behind a process boundary |
| `AddToBlocklistUseCase`, `RemoveFromBlocklistUseCase`, `ListBlocklistQuery` | admin | |
| `CheckBlocklistQuery` | admin or service role | never end users |
| `StartImpersonationUseCase`, `EndImpersonationUseCase` | admin | |
| `ValidateImpersonationTokenUseCase`, `RecordImpersonatedActionUseCase` | the token's admin or the service role | feed `buildImpersonatedActorContext` |
| `GetSystemHealthQuery` | admin or service role | graded by `assessSystemHealth` |
| `ListFailedEventsQuery`, `RetryFailedEventUseCase` | admin | retry is audited |
| `RecordJobRunUseCase` | service role | `start` / `finish` / `complete` |
| `ListJobRunsQuery`, `ListWebhookLogsQuery`, `ListAdminActionsQuery` | admin | |

Handler: `platform-admin.foldMergedCustomers` (`CustomerMerged`, ADR-0075) repoints `risk_signals.customer_id` from the merged customers to the survivor (`admin_repoint_merged_customers`, service role); repeating it changes nothing.

## State machines

```mermaid
stateDiagram-v2
  [*] --> onboarding
  onboarding --> active: activate (organizations)
  active --> suspended: suspend (admin, reason)
  suspended --> active: reactivate (admin, reason)
  onboarding --> closed
  active --> closed
  suspended --> closed
  closed --> [*]
```

```mermaid
stateDiagram-v2
  state Verification {
    [*] --> pending
    pending --> approved
    pending --> rejected: reason required
  }
  state Moderation {
    [*] --> open
    open --> actioned: hide or remove, note required
    open --> dismissed
  }
  state RiskSignal {
    [*] --> r_open
    r_open --> resolved: note
    r_open --> blocked: note + blocklist entries
  }
  state JobRun {
    [*] --> running
    running --> ok
    running --> failed: error required
  }
```

Impersonation: `active → ended` (end, or revocation of the admin) and `active → expired` (derived from `expires_at`, 30 minutes).

## Main flow: suspending a business

```mermaid
sequenceDiagram
  participant UI as Admin console
  participant UC as SuspendBusinessUseCase
  participant DB as admin_suspend_org (SQL)
  participant Q as outbox / pgmq
  participant AUD as audit.onOrganizationSuspended
  UI->>UC: execute({ organizationId, reason }, adminCtx)
  UC->>UC: requireAdmin, planSuspension (active → suspended, reason)
  UC->>DB: rpc admin_suspend_org(org, reason, correlation)
  DB->>DB: lock org, check state and reason, status = suspended
  DB->>Q: append_event(OrganizationSuspended) → event id
  DB->>DB: audit_append(organization.suspended, event id) + platform_admin_actions row
  DB-->>UC: business row
  Note over DB: app.is_member / has_permission now exclude the business
  Q->>AUD: OrganizationSuspended
  AUD->>DB: audit_record(event id) → returns the existing entry (ADR-0128)
```

## Tables and RLS

| Table | Contents | anon | authenticated (RLS) | Writes |
| --- | --- | --- | --- | --- |
| `platform_settings` | key/value settings, versioned | none | select: platform admins | `admin_update_settings` |
| `platform_categories` | taxonomy | select active | select active, admins all | `admin_upsert_category`, `admin_reorder_categories` |
| `moderation_cases` | reports and decisions | none | select: admins or own reports; insert: own report (guard trigger applies the limits) | `admin_report_content`, `admin_decide_moderation` |
| `risk_signals` | signals for triage | none | select: admins | `admin_record_risk_signal` (service role), `admin_resolve_risk_signal` |
| `blocklist_entries` | blocklists | none | select: admins | `admin_add_to_blocklist`, `admin_remove_from_blocklist`, `admin_resolve_risk_signal` |
| `impersonation_tokens` | token hashes per audit session | none | select: admins | `admin_start_impersonation`, `admin_end_impersonation`, `admin_revoke_platform_admin` |
| `admin_jobs` | job runs | none | select: admins | `admin_record_job` (service role) |
| `platform_admin_actions` | append-only admin log | none | select: admins | the admin functions only (no role, not even the service role, may write directly) |

Table privileges match the policies exactly (`revoke all` from anon and authenticated, then `select` back, plus `insert` on `moderation_cases`), because Supabase's default privileges grant everything. Members and owners of every organization, customers and anon read and write none of the closed tables; pgTAP proves it per table and role, and proves platform admins too write only through the audited functions.

**Membership helpers**: `app.is_member`, `app.has_permission`, `app.has_branch_access` and `app.member_organization_ids` are recreated with the same signatures and now require the organization to be `onboarding` or `active` and not deleted, so suspending (or closing) a business removes its members' access everywhere RLS uses them; platform admins keep access through the `app.is_platform_admin()` arm of each policy.

### SQL functions

| Function | Who | Notes |
| --- | --- | --- |
| `admin_search_businesses`, `admin_business_overview` | platform admins | definer; owner contact from `user_profiles` |
| `admin_suspend_org`, `admin_reactivate_org` | platform admins | row lock, events, audit with event id |
| `admin_list_verification_requests`, `admin_decide_verification` | platform admins | |
| `admin_list_platform_admins`, `admin_grant_platform_admin`, `admin_revoke_platform_admin` | platform admins | revocation locks the admin rows |
| `admin_update_settings`, `platform_public_settings` | admins / everyone | |
| `admin_upsert_category`, `admin_reorder_categories` | platform admins | advisory lock for cycle/depth checks |
| `admin_report_content`, `admin_list_my_reports` | any signed-in user | |
| `admin_list_moderation_cases`, `admin_decide_moderation` | platform admins | |
| `admin_record_risk_signal`, `admin_repoint_merged_customers`, `admin_record_job` | service role | role checked in the body as well |
| `admin_list_risk_signals`, `admin_resolve_risk_signal`, `admin_add_to_blocklist`, `admin_remove_from_blocklist`, `admin_list_blocklist` | platform admins | |
| `admin_blocklist_match`, `admin_system_health`, `admin_validate_impersonation`, `admin_record_impersonated_action` | service role or platform admins | |
| `admin_start_impersonation`, `admin_end_impersonation` | platform admins | call the audit module's session functions |
| `admin_list_failed_events`, `admin_retry_event`, `admin_list_job_runs`, `admin_list_webhook_logs`, `admin_list_actions`, `admin_log_action` | platform admins | webhook logs read `payment_events` only when payments created it |
| `app.admin_append_risk_signal`, `app.admin_is_blocked` | other modules' SQL (service role) | in-transaction anti-fraud |
| `app.admin_normalize_blocklist_value`, `app.admin_token_hash`, `app.admin_check_setting`, `app.admin_record_action`, ... | internal | |

Every function is revoked by name from `public`, `anon`, `authenticated` and `service_role` and granted back only to the roles above; pgTAP checks the whole matrix. Errors follow `'CODE: message'`; `mapSupabaseError` turns codes into `PlatformAdminErrors` / `CommonErrors`, unique-constraint names into the matching errors, SQLSTATE `42501` into `FORBIDDEN`.

## Events

Published: `VerificationDecided`, `OrganizationVerified` (approval), `OrganizationSuspended`, `OrganizationReactivated`, `ReviewModerated` (review decisions), `RiskSignalResolved` (added to this module's catalog: lets rewards and engagement react to triage).

Consumed: `CustomerMerged` (`platform-admin.foldMergedCustomers`).

All events are appended by the SQL functions; the Supabase composition injects `outboxAppendedBySql`, tests use the in-memory bus.

## Extension points

- **Reportable subjects**: add the type to `MODERATION_SUBJECT_TYPES` and the SQL check, and have the owning module register a `ModerationActionHandler` (open/closed: no switch here).
- **Settings**: add a definition, a Zod schema and a branch in `app.admin_check_setting`, plus a seed row.
- **Health checks**: `assessSystemHealth` thresholds are injectable (`GetSystemHealthQuery`); new facts go into `admin_system_health()` and the row schema.
- **Risk producers**: any module records through `RiskSignalSink` (or `app.admin_append_risk_signal` inside its own transaction) with its `source` and a dedupe key.
- **Indirect admin actions**: add the action to the `admin_log_action` allow-list (ADR-0128).

## Open items and limitations

- No `TODO(later-*)`: nothing in this scope is "designed now, built later".
- The in-memory adapters keep their own business and verification data (seeded through `PlatformAdminTestKit`), independent of organizations' in-memory store.
- Edge-function status is not visible from SQL; the health page shows job runs (`admin_jobs`) recorded by every scheduled job.
- Webhook replay and platform analytics belong to payments and reporting.
- `docs/adr/README.md` needs index rows for ADR-0128 and ADR-0129 (shared file, left to the coordinator).
