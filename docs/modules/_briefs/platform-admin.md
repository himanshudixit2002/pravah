# platform-admin brief

Wave 2 · `@pravah/platform-admin` · migration `20261021020600_platform-admin.sql` · pgTAP `supabase/tests/platform-admin.sql` · LLD `docs/modules/platform-admin.md` · ADR range 0128-0129

## Scope (SPEC: Platform admin console; Verification badge flow (decision side); Moderation; Fraud and risk; "view as" impersonation; Platform analytics (served by reporting); System health, job and queue monitoring, webhook logs; Category taxonomy; Global settings)

Everything the platform owner does: business search and detail (plan, status, verification, usage), verification queue (documents from organizations' `verification_requests`; approve/reject with reason → emits `VerificationDecided`), plan overrides (via billing-plans API), suspend/reactivate (emits `OrganizationSuspended`/`OrganizationReactivated`; suspended orgs' members lose access: RLS helper `app.is_member` must exclude suspended orgs — add a migration altering the function to join organizations.status = 'active' or 'onboarding'), platform admin management (grant/revoke `platform_admins` with audit), global settings (key/value with Zod-typed schema: support email, default trial days, fees), category taxonomy (platform categories tree with keys used by organizations/catalog; seed the launch taxonomy from ADR-0001), moderation queue (reported reviews, listings, campaigns, announcements: generic `moderation_cases` with subject type/id, reporter, reason, status, decision; decisions emit `ReviewModerated` for reviews and set flags via the owning modules' public API ports: define `ModerationActionPort` with per-subject handlers registered by modules), fraud and risk (flagged claims, suspicious redemptions and referral abuse arrive as `risk_signals` rows written by rewards/engagement through your `RiskSignalSink` port; admin triage), impersonation ("view as": start session only with recorded consent reference, time-boxed 30 min, every action audited via audit module; the web app uses the impersonation token to build an `ActorContext` with `actorId = target user` and `impersonatorId`), system health (queue depth from `pgmq.metrics` if available, outbox backlog, failed events, cron job status from `cron.job_run_details` if available, webhook logs read from `payment_events` guarded), job monitoring (`admin_jobs` table every scheduled job writes to: name, started, finished, status, error).

## Depends on

Foundation, organizations (verification_requests, public API), billing-plans (overrides), files (document urls), audit (trail port). Consumed by: web admin console.

## Public API (minimum)

- Use cases (all `requirePlatformAdmin`): `SearchBusinesses`, `GetBusinessDetail`, `ListVerificationQueue`, `DecideVerification` (emit `VerificationDecided`; approval also emits `OrganizationVerified`), `OverridePlan`, `SuspendBusiness`/`ReactivateBusiness`, `GrantPlatformAdmin`/`RevokePlatformAdmin`, `GetGlobalSettings`/`UpdateGlobalSettings`, `ListCategoryTaxonomy`/`UpsertCategory`/`ReorderCategories`, `ListModerationQueue`/`ReportContent` (public: any user can report with rate limit)/`DecideModeration`, `ListRiskSignals`/`ResolveRiskSignal`/`AddToBlocklist` (phone/email/device/ip blocklists consumed by rewards anti-fraud through `BlocklistLookup` port you export with Supabase impl), `StartImpersonation`/`EndImpersonation`/`ValidateImpersonationToken`, `GetSystemHealth`, `ListJobRuns`, `RecordJobRun` (used by every scheduled job), `ListWebhookLogs`.
- Ports: `RiskSignalSink` (+ in-memory), `BlocklistLookup`, `ModerationActionPort` registry, `SystemHealthProbe` (Supabase impl using guarded SQL).
- Contracts: admin DTOs.

## Tables

- `platform_settings` (key pk, value jsonb, updated_by, updated_at), `platform_categories` (key pk, parent_key, name_en, name_hi, icon, sort_order, is_active) with seed from ADR-0001 taxonomy (retail: grocery, fashion, electronics, pharmacy; food_beverage: cafe, restaurant, bakery, sweets; services: salon_spa, repairs, fitness, education).
- `moderation_cases` (id, subject_type, subject_id, organization_id, reporter_user_id, reason, details, status open|actioned|dismissed, decision, decided_by, decided_at, created_at).
- `risk_signals` (id, organization_id, kind claim|redemption|referral|login, subject_type, subject_id, customer_id, score int, details jsonb, status open|resolved|blocked, resolved_by, resolved_at, created_at).
- `blocklist_entries` (id, kind phone|email|device|ip|user, value, reason, added_by, expires_at, created_at; unique (kind, value)).
- `impersonation_sessions` is owned by audit; you reference by id — create `impersonation_tokens` (id, admin_user_id, target_user_id, organization_id, consent_reference, token_hash, expires_at, ended_at).
- `admin_jobs` (id, name, started_at, finished_at, status running|ok|failed, error, meta jsonb; index name, started desc).
- `platform_admin_actions` (id, admin_user_id, action, target_type, target_id, details, at) in addition to the audit trail (fast admin audit view).

## RLS

All tables: platform admin only, except `platform_categories` (anon select), `platform_settings` public keys via a function `platform_public_settings()`, `moderation_cases` insert by any authenticated user (report) with select of own reports.

## SQL functions

`admin_decide_verification`, `admin_suspend_org`, `admin_reactivate_org`, `admin_start_impersonation` (returns token; hash stored), `admin_validate_impersonation(p_token)`, `admin_system_health()` (guards for pgmq/cron schemas), `admin_record_job(...)`. Also `alter function app.is_member` + `app.has_permission` to exclude suspended/closed organizations (recreate with the same signature).

## Tests

Decision flows, impersonation expiry/validation, blocklist matching normalisation (phone E.164, email lowercase), moderation registry dispatch, health probe parsing with fake rows. pgTAP: non-admin denied on every table, suspended org members lose `app.is_member`, impersonation token hash validation, categories public.
