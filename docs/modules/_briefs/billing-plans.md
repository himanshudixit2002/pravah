# billing-plans brief

Wave 1 · `@pravah/billing-plans` · migration `20261021010300_billing-plans.sql` · pgTAP `supabase/tests/billing-plans.sql` · LLD `docs/modules/billing-plans.md` · ADR range 0056-0059

## Scope (SPEC: Plans and entitlements; Payments → Platform billing)

Plans as data (features + numeric limits), subscriptions per organization (trial of a higher tier at registration, upgrades/downgrades with proration and grace periods, renewal, dunning after failed payment), usage meters, `EntitlementService` implementation, upgrade-prompt data for the UI, platform billing invoices (what the business pays the platform) and their link to payments via events.

## Depends on

Foundation. Payments module (wave 2) will call `RecordPlatformPayment` through your public API and emit `PaymentCaptured`/`PaymentFailed` events that you consume. Consumed by: every module that gates features (`EntitlementService` from `@pravah/kernel`, implemented here as `SupabaseEntitlementService` + `InMemoryEntitlementService`).

## Public API (minimum)

- Domain: `Plan` (code, name, price per month and per year in Money, trial days, features: `FeatureKey[]`, limits: `Partial<Record<LimitKey, number | null>>`, isPublic, sortOrder), `Subscription` aggregate with status machine `trialing → active → past_due → cancelled | expired` and `scheduledPlanCode` for downgrades at period end, `Proration` pure function (credit for unused days, charge for new plan, rounding HALF_UP, property-tested: prorated charge never exceeds full price and never negative), `UsageMeter`.
- Ports: `PlanRepository`, `SubscriptionRepository`, `UsageCounterSource` (count products, invoices this month, staff, locations, active campaigns: implemented in Supabase with SQL counts and in-memory for tests), `BillingInvoiceRepository`.
- `SupabaseEntitlementService implements EntitlementService` with a 60-second in-memory cache keyed by org; `InMemoryEntitlementService` configurable per test.
- Use cases: `ListPlans`, `StartSubscription` (at registration: chosen plan, optional trial of higher tier), `ChangePlan` (upgrade immediately with proration charge; downgrade scheduled at period end unless `immediate`), `CancelSubscription` (at period end), `RenewSubscription` (job), `MarkPastDue`/`RecoverFromDunning` (from payment events), `RecordUsage` not needed (counts are live), `GetUsageSummary` query (all limits with used/remaining, for dashboard meters), `GetUpgradePrompt(org, feature|limit)` query returning the cheapest plan that unlocks it, `AdminUpdatePlan` (platform admin edits features/limits/prices), `AdminOverrideSubscription` (plan override with reason).
- Events published: `SubscriptionChanged`, `PlanLimitReached` (emitted by `ensureLimit` helper when a limit blocks an action: expose `reportLimitReached` use case other modules call after a `LIMIT_EXCEEDED` error).
- Consumes: `PaymentCaptured` (flow `platform_billing`: mark billing invoice paid, activate/renew), `PaymentFailed` (start dunning: past_due with 7-day grace), `OrganizationCreated` (ensure a subscription exists for the chosen plan).

## Tables

- `plans` (code pk, name, description, price_month_minor, price_year_minor, currency, trial_days, is_public, sort_order, version, audit).
- `plan_features` (plan_code, feature_key, enabled bool, pk) and `plan_limits` (plan_code, limit_key, max_value int null = unlimited, pk).
- `subscriptions` (id, organization_id unique, plan_code, status, billing_cycle month|year, current_period_start, current_period_end, trial_ends_at, scheduled_plan_code, scheduled_at, cancel_at_period_end bool, grace_until, override_reason, version, audit).
- `subscription_events` (id, subscription_id, type, from_plan, to_plan, proration_minor, at, actor).
- `billing_invoices` (id, organization_id, subscription_id, number (use `app.next_document_number(org,'platform_invoice',fy,'PRV')`), period_start, period_end, amount_minor, tax_minor, total_minor, currency, status draft|due|paid|void, due_at, paid_at, payment_id, pdf_file_id).
- Seed the three plans (Starter free, Growth ₹999/month ₹9,990/year, Pro ₹2,999/month ₹29,990/year, 14-day Pro trial) with the exact feature/limit table from the SPEC in your migration (insert statements, editable later).

## RLS

Plans readable by everyone (anon included). Subscriptions/billing invoices: members with `billing.manage` read/write own org; platform admin all.

## SQL functions

- `billing_change_plan(p_org, p_plan, p_immediate, p_expected_version)` computing proration in SQL identically to the TS pure function (document the formula once; test both agree in pgTAP with fixed inputs).
- `billing_usage(p_org)` returns jsonb of counts: products (`select count(*) from public.products where organization_id = p_org and deleted_at is null` guarded with `to_regclass` so it works before the catalog migration exists in test DBs; same for invoices this month, active campaigns, staff, locations). Use dynamic SQL with `to_regclass('public.products') is not null`.

## Tests

Proration property tests, state machine, entitlement cache invalidation on `SubscriptionChanged`, upgrade prompt selection, handlers for payment events. pgTAP: isolation, plan seed matches spec (Starter limits 1/2/50/100, Growth 3/10/unlimited/2000), `billing_change_plan` proration case, anon can read plans but not subscriptions.
