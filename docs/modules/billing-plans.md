# billing-plans

Wave 1 · `@pravah/billing-plans` · migration `20261021010300_billing-plans.sql` · pgTAP `supabase/tests/billing-plans.sql` · ADR range 0056-0059 (none needed yet)

## Responsibilities

- Plans as data: prices per month and year, trial length, feature flags and numeric limits, editable by the platform admin without a deploy.
- One subscription per organization: trial of a higher tier at registration, upgrades with proration, downgrades at the period end, renewals, cancellation at the period end, dunning after a failed payment (7-day grace), expiry, re-subscription, platform-admin overrides.
- The `EntitlementService` every other module gates on (`can(org, feature)`, `limit(org, key)`), with usage meters backed by live SQL counts and a 60-second per-organization cache.
- Upgrade prompts: the cheapest public plan that unlocks a feature or raises a limit, with what it adds and what it costs now.
- Platform invoices (what the business pays the platform) and their settlement by the payments module.

Not here: charging cards. The payments module (wave 2) creates gateway orders for `billing_invoices`, and its `PaymentCaptured` / `PaymentFailed` events drive activation and dunning.

## Entities and invariants

| Entity | Key rules |
| --- | --- |
| `Plan` | `code` matches `^[a-z][a-z0-9_]{1,31}$`; prices are non-negative `Money` in one currency; `trialDays` 0-365; features are kernel `FeatureKey`s; limits are kernel `LimitKey`s with `null` = unlimited (a missing key is also unlimited). Retired with `isPublic = false`, never deleted (subscriptions reference it). |
| `Subscription` (aggregate) | One per organization (`organization_id` unique). `currentPeriodEnd > currentPeriodStart`; `trialing` implies `trialEndsAt`; `past_due` implies `graceUntil`; `scheduledPlanCode` and `scheduledAt` are set together. Every mutation records a `SubscriptionChange` (history row) and, when the plan or status changed, publishes `SubscriptionChanged`. |
| `Proration` (pure function) | See formula below. `0 <= net <= newPrice`, `net = 0` for downgrades. Property-tested in TypeScript; fixed inputs asserted in pgTAP against the SQL twin. |
| `BillingInvoice` | `total = amount + tax`, tax is 18% GST (`PLATFORM_GST_BASIS_POINTS`, SAC 9983) on the plan price, HALF_UP. Gapless number `PRV/<fiscal year>/<0001>` from `app.next_document_number`. `draft -> due -> paid`, `draft|due -> void`. Paid implies `paidAt` and `paymentId`. Never deleted. |
| `UsageMeter` | `remaining = max(limit - used, 0)`, `null` when unlimited; `percentUsed` rounded; `exhausted` when nothing remains. |

### Proration formula (defined once here; mirrored by `prorate()` and `public.billing_proration`)

```
totalDays     = max(1, ceil((periodEnd - periodStart) / 1 day))
remainingDays = min(totalDays, max(0, ceil((periodEnd - now) / 1 day)))
credit        = roundHalfUp(currentPrice x remainingDays / totalDays)   -- unused days of the old plan
charge        = roundHalfUp(newPrice x remainingDays / totalDays)       -- remaining days of the new plan
net           = max(charge - credit, 0)                                 -- invoiced now, period unchanged
```

Rounding is HALF_UP on integer minor units (`(2a + b) div 2b`), so TypeScript bigint arithmetic and SQL bigint arithmetic agree bit for bit. Fixed example (Growth to Pro monthly, 10 of 30 days used): credit 66600, charge 199933, net 133333 paise.

### Plan-change rules (`planChange()` and `billing_change_plan`)

- Upgrade (higher price for the subscription's cycle): applies now, the period stays, the net proration is invoiced (`kind = proration`, due in 7 days).
- Downgrade: scheduled for the period end; `immediate` applies it now and forfeits the remaining value (no credit note, a deliberate simplification).
- During a trial: the change picks the plan the trial converts to; `immediate` ends the trial now and starts a full paid period.
- Choosing the current plan clears a scheduled downgrade; otherwise `BILLING_SAME_PLAN`.
- `past_due` must settle the invoice first (`BILLING_SUBSCRIPTION_PAST_DUE`); `cancelled`/`expired` re-subscribe through StartSubscription.

### Registration and fallback

- StartSubscription: the chosen plan starts `active` with a full-period invoice when paid; with a trial plan it starts `trialing` on the higher (or equal) tier and converts to the chosen plan at `trialEndsAt`. Trials need `trialDays > 0`, a price not below the chosen plan, and the same visibility as the chosen plan (a hidden or retired plan is no trial offer: `BILLING_PLAN_NOT_PUBLIC`).
- Trials are a registration offer: a cancelled or expired organization re-subscribes on the same row (`reactivate`) but never with a trial (`BILLING_TRIAL_NOT_AVAILABLE`), otherwise cancel -> expire -> start would hand out a fresh trial every time.
- The `OrganizationCreated` handler may race the sign-up flow in either order. Handler second: calling StartSubscription again with the same plan and no trial returns the existing subscription (`created: false`). Handler first: a trial requested for an untouched first start on the same plan (`isUntouchedStart`: version 1, active, no trial, no schedule, no cancellation, no dunning) turns that start into the trial (`Subscription.adoptTrial`), and the first-period invoice, if any, is voided because the trial replaces that period. Any other request against a live subscription is `BILLING_SUBSCRIPTION_EXISTS`.
- Effective plan (`effectivePlanCode`, `billing_entitlements`): `trialing`/`active` use the plan; `past_due` keeps it until `graceUntil`; `cancelled`, `expired`, lapsed grace and "no subscription yet" fall back to the free plan (`starter`), never to nothing.

## Ports (`src/domain/ports.ts`)

| Port | Methods | In-memory | Supabase |
| --- | --- | --- | --- |
| `PlanRepository` | `findByCode`, `listPublic`, `listAll`, `save(plan, expectedVersion)` | `InMemoryPlanRepository` | `SupabasePlanRepository` (select with embedded `plan_features`/`plan_limits`; `billing_admin_update_plan`) |
| `SubscriptionRepository` | `findByOrganization`, `findById`, `listDue`, `start`, `changePlan`, `cancel`, `renew`, `markPastDue`, `recover`, `adminOverride` | `InMemorySubscriptionRepository` (applies the aggregate, commits through `InMemoryBillingStore`) | `SupabaseSubscriptionRepository` (`findByOrganization` through `billing_subscription`, the member-visible read; `findById` under RLS; one `billing_*` function per command) |
| `BillingInvoiceRepository` | `findById`, `listByOrganization`, `recordPayment`, `attachPdf` | `InMemoryBillingInvoiceRepository` | `SupabaseBillingInvoiceRepository` (`billing_record_platform_payment`, `billing_attach_invoice_pdf`) |
| `UsageCounterSource` | `counts(org, keys?)` | `InMemoryUsageCounterSource` (`set`, `increment`) | `SupabaseUsageCounterSource` (`billing_usage`) |
| `EntitlementService` (kernel) + `EntitlementCache` | `can`, `limit`, `invalidate` | `InMemoryEntitlementService` (overrides per test, or backed by the store) | `SupabaseEntitlementService` (`billing_entitlements`, 60 s cache, usage counted live, fails closed) |
| `PlanLimitReporter` | `report` | `InMemoryPlanLimitReporter` | `SupabasePlanLimitReporter` (`billing_report_limit_reached`) |

Each command is one unit of work: snapshot, history row, invoice and events are persisted together or not at all. In production that is the SQL function (ADR-0005); in tests the `InMemoryBillingStore.commit` plays the same role against the in-memory bus. Contract suites in `src/infrastructure/__contracts__` run against the in-memory adapters; the Supabase adapters are tested over a scripted `FakeBillingDb` (row mapping, RPC arguments, `CODE:` error mapping, cache TTL and invalidation).

## Use cases and queries (`src/application`)

| Use case | Who | What |
| --- | --- | --- |
| `ListPlansUseCase` | anyone | public plans (admins may include hidden ones) |
| `GetSubscriptionQuery` | any member | subscription, plan, scheduled plan, effective plan |
| `StartSubscriptionUseCase` | `billing.manage`, service, admin | registration (plan, optional trial, cycle); idempotent for the same plan; adopts the trial on an untouched first start |
| `ChangePlanUseCase` | `billing.manage` | upgrade now with proration, downgrade scheduled or immediate; optimistic `expectedVersion` |
| `PreviewPlanChangeQuery` | any member | the same rules without writing: kind, effective date, proration, amount due now |
| `CancelSubscriptionUseCase` | `billing.manage` | cancel at the period end |
| `RenewSubscriptionUseCase` / `RunDueRenewalsUseCase` | service, admin | the job: trial end, renewal, scheduled downgrade, cancellation, expiry; failures isolated per subscription |
| `MarkPastDueUseCase` / `RecoverFromDunningUseCase` | service, admin | dunning in and out |
| `RecordPlatformPaymentUseCase` | service, admin (payments module) | settle an invoice (by invoice id or oldest due of a subscription) and end dunning atomically; idempotent per payment |
| `ListBillingInvoicesQuery` | `billing.manage` | platform invoices, newest first |
| `GetUsageSummaryQuery` | any member | meters for every limit of the effective plan |
| `GetUpgradePromptQuery` | any member | cheapest public plan unlocking a feature or limit, with proration and deltas |
| `AdminUpdatePlanUseCase` | platform admin | create or edit a plan (features, limits, prices) with version check |
| `AdminOverrideSubscriptionUseCase` | platform admin | put an organization on a plan with a reason (fresh period, complimentary) |
| `ReportLimitReachedUseCase` | any member | publish `PlanLimitReached` after a `LIMIT_EXCEEDED` elsewhere |

Authorization helpers: `requireBillingManager` (service, platform admin or `billing.manage`), `requireOperator` (service or platform admin), `requireMember`, `resolveOrganization`. A context with `permissions = '*'` and no actor is the service role (jobs, event handlers).

The "any member" queries (GetSubscription, PreviewPlanChange, GetUsageSummary, GetUpgradePrompt) must work with the request-scoped client of a cashier, whom RLS hides the `subscriptions` table from: `SubscriptionRepository.findByOrganization` therefore reads through `billing_subscription` (security definer, any active member), never through a table select that would answer `null` and silently fall back to the free plan.

### Event handlers

| Handler | Event | Behaviour |
| --- | --- | --- |
| `billing-plans.ensure-subscription` | `OrganizationCreated` | starts the event's plan when no subscription exists; unknown plan falls back to the free plan; otherwise a no-op. Works in either order with the sign-up flow's own StartSubscription call (see "Registration and fallback") |
| `billing-plans.record-platform-payment` | `PaymentCaptured` (flow `platform_billing`) | `RecordPlatformPayment` by `invoice` or `subscription` reference; other flows ignored |
| `billing-plans.start-dunning` | `PaymentFailed` (flow `platform_billing`) | `MarkPastDue` with 7-day grace; subscriptions that cannot be dunned (trial, cancelled, missing) are skipped with a warning |
| `billing-plans.invalidate-entitlements` | `SubscriptionChanged` | drops the organization's cached entitlements |

## State machines

```mermaid
stateDiagram-v2
  [*] --> active: start (paid or free plan)
  [*] --> trialing: start with trial plan
  trialing --> active: trial_end (renewal job) / immediate change
  trialing --> cancelled: cancel requested, at trial end
  active --> past_due: payment_failed (PaymentFailed)
  active --> cancelled: cancel requested, at period end
  past_due --> active: payment_recovered (PaymentCaptured)
  past_due --> expired: expire (grace lapsed, renewal job)
  past_due --> cancelled: cancel requested, at grace end
  cancelled --> active: reactivate (StartSubscription again)
  expired --> active: reactivate (StartSubscription again)
```

Plan changes do not change the status: upgrades switch `planCode` now; downgrades set `scheduledPlanCode`/`scheduledAt` and the renewal job applies them at the period end.

```mermaid
stateDiagram-v2
  [*] --> due: issued by start / renew / upgrade
  draft --> due: issue
  draft --> void: void
  due --> paid: billing_record_platform_payment
  due --> void: void
```

## Main flow: upgrade with proration

```mermaid
sequenceDiagram
  participant UI
  participant UC as ChangePlanUseCase
  participant DB as billing_change_plan (SQL)
  participant Q as outbox / pgmq
  participant W as event worker
  UI->>UC: execute({ planCode: 'pro', expectedVersion })
  UC->>UC: requireBillingManager, plan public, subscription exists
  UC->>DB: rpc billing_change_plan(org, 'pro', false, version)
  DB->>DB: lock subscription, version check, state checks
  DB->>DB: billing_proration(current, new, period, now) -> net
  DB->>DB: update plan_code; insert subscription_events(upgraded, proration)
  DB->>DB: billing_issue_invoice(net, kind = proration, due +7d)
  DB->>Q: app.append_event(SubscriptionChanged{reason: upgrade})
  DB-->>UC: { subscription, kind, proration, invoice }
  UC-->>UI: PlanChangeResultDto
  Q->>W: SubscriptionChanged
  W->>W: billing-plans.invalidate-entitlements (cache drop)
```

Dunning: `PaymentFailed` -> `billing_mark_past_due` (grace 7 days, entitlements continue) -> either `PaymentCaptured` -> `billing_record_platform_payment` (invoice paid, status active) or the renewal job -> `expired` -> free fallback.

Dunning starts only from a `PaymentFailed` event. The renewal job does not look at earlier invoices: an `active` subscription whose invoice is still `due` past `dueAt` renews and gets another invoice (see open items, `TODO(later-overdue-sweep)`).

## Tables and RLS

| Table | Purpose | RLS |
| --- | --- | --- |
| `plans` | plan master data (`version`, audit) | select: anon + authenticated; write: platform admins (normally through `billing_admin_update_plan`) |
| `plan_features` | `(plan_code, feature_key, enabled)` | same as plans |
| `plan_limits` | `(plan_code, limit_key, max_value null = unlimited)` | same as plans |
| `subscriptions` | one per organization; status, cycle, period, trial, schedule, grace, override reason, `version` | select: `billing.manage` members and platform admins; **no client writes** (functions only) |
| `subscription_events` | append-only history with proration and reason | select as subscriptions; writes by functions |
| `billing_invoices` | platform invoices, `PRV/<fy>/<n>`, `total = amount + tax` | select as subscriptions; writes by functions |

Writes are deliberately function-only (the brief's "read/write for billing managers" is satisfied by the functions, which check `billing.manage` themselves): the columns carry money and entitlements, so a client with table write access could upgrade itself for free. Members without `billing.manage` read their organization's subscription through `billing_subscription` (security definer, `app.is_member`), the same way they read `billing_entitlements` and `billing_usage`. pgTAP proves a member of A cannot read or write B's rows (tables and member functions alike), that direct inserts/updates are refused or no-ops even for the member's own organization (subscriptions, invoices, plans, plan_features, plan_limits), that anon reads plans but neither subscriptions nor invoices, that a cashier (no `billing.manage`) sees no billing rows but reads the subscription, entitlements and usage through the functions, and that the dynamic-SQL branch of `app.billing_count_table` counts a `products` table (stubbed until the catalog module lands).

Indexes: `plans(sort_order, code) where is_public`, `subscriptions(plan_code)`, three partial deadline indexes for the renewal job (`current_period_end` where active, `trial_ends_at` where trialing, `grace_until` where past_due), `subscription_events(subscription_id, at desc)` and `(organization_id, at desc)`, `billing_invoices(organization_id, created_at desc)`, `(subscription_id, due_at) where status = 'due'`, `(payment_id)`.

### SQL functions

| Function | Caller | Notes |
| --- | --- | --- |
| `billing_proration(current, new, start, end, now)` | anyone | pure, immutable; the SQL twin of `prorate()` |
| `billing_start_subscription(org, plan, cycle, trial_plan, correlation)` | `billing.manage` | registration / re-subscription (no trial) / trial adoption on an untouched first start (voids its invoice); first invoice |
| `billing_change_plan(org, plan, immediate, expected_version, correlation)` | `billing.manage` | plan-change rules, proration, invoice, history, event |
| `billing_cancel_subscription(org, expected_version, correlation)` | `billing.manage` | cancel at period end (no-op when already requested) |
| `billing_due_subscriptions(now, limit)` / `billing_renew_subscription(id, correlation, now)` | service role, platform admin | the renewal job |
| `billing_mark_past_due(org, grace_days, correlation)` / `billing_recover_subscription(org, correlation)` | service role, platform admin | dunning |
| `billing_record_platform_payment(org, invoice, subscription, payment, amount, currency, paid_at, correlation)` | service role, platform admin | settle + recover atomically; idempotent per payment; `BILLING_PAYMENT_AMOUNT_MISMATCH` on short payments |
| `billing_attach_invoice_pdf(invoice, file)` | service role, platform admin | TODO(later-platform-invoice-pdf) |
| `billing_admin_override_subscription(org, plan, reason, cycle, correlation)` / `billing_admin_update_plan(jsonb)` | platform admin | overrides and plan editing |
| `billing_usage(org, keys)` | any member | live counts; tables of later waves are guarded with `to_regclass` and a column check (missing = 0 with a warning) |
| `billing_subscription(org)` | any member | the organization's subscription row (null when none); the read behind every member query |
| `billing_entitlements(org)` | any member | effective plan, features, limits, trial/grace instants; a limit key the plan never set is unlimited (the entitlement service fills it with `null`) |
| `billing_report_limit_reached(org, key, limit, used, correlation)` | any member | appends `PlanLimitReached` |

All functions are `security definer` with `search_path = public`, raise `'CODE: message'` (the adapters map the leading code to `BillingErrors`/`CommonErrors`), and append events with `app.append_event` in the same transaction. The operator functions are granted to `authenticated` as well as `service_role` because `requireOperator` admits platform admins on the request-scoped client; each of them refuses everyone else with `FORBIDDEN` (`app.billing_is_admin_or_service`).

### Grants

Supabase's default privileges grant `EXECUTE` on every new public function, and every privilege on every new table, to `anon`, `authenticated` and `service_role` directly (not through `PUBLIC`). The migration revokes every function and table by name from all of them and grants back exactly its callers; the pgTAP grant matrix lists every `billing_*` function in `public` and `app` (an unlisted one fails) and checks the table privileges.

| Object | anon | authenticated | service_role |
| --- | --- | --- | --- |
| `billing_proration` | execute (pricing page; reads no table) | execute | execute |
| manager commands, member reads (`billing_start_subscription`, `billing_change_plan`, `billing_cancel_subscription`, `billing_usage`, `billing_subscription`, `billing_entitlements`, `billing_report_limit_reached`) | no | execute (`billing.manage` / membership checked inside) | execute (event handlers, other modules' entitlement checks) |
| operator and plan-admin commands (`billing_due_subscriptions`, `billing_renew_subscription`, `billing_mark_past_due`, `billing_recover_subscription`, `billing_record_platform_payment`, `billing_attach_invoice_pdf`, `billing_admin_override_subscription`, `billing_admin_update_plan`) | no | execute (platform admins only, checked inside) | execute (jobs, payments) |
| `app.billing_days_ceil`, `app.billing_share` | execute (the invoker-rights proration preview calls them) | execute | execute |
| other `app.billing_*` helpers | no | no | no (called inside the definer functions only) |
| `plans`, `plan_features`, `plan_limits` | select | select, insert, update, delete (platform-admin policies) | all (bypasses RLS) |
| `subscriptions`, `subscription_events`, `billing_invoices` | none | select | all |

`billing_usage` expects, when those modules land: `products(organization_id, deleted_at)`, `invoices(organization_id, status, issued_at)`, `campaigns(organization_id, status = 'active')`; `staff` and `locations` count `organization_members` (active) and `branches` (active, not deleted) from the foundation. The month boundary for `invoices_per_month` uses the organization's timezone.

## Events

Published: `SubscriptionChanged` (every plan or status change; reasons `registration`, `upgrade`, `downgrade`, `renewal`, `payment_failed`, `cancellation`, `admin_override`, `trial_ended`), `PlanLimitReached` (via `ReportLimitReached`). Scheduling a downgrade or a cancellation only writes history, it does not publish (entitlements did not change).

Consumed: `OrganizationCreated`, `PaymentCaptured` (`platform_billing`), `PaymentFailed` (`platform_billing`), `SubscriptionChanged` (own cache).

## Extension points

- New plans or changed features/limits: data only (`AdminUpdatePlan`); the kernel's `FEATURE_KEYS`/`LIMIT_KEYS` vocabulary grows when a module needs a new gate.
- New usage counters: add a branch to `app.billing_count` and the key to the kernel; `UsageCounterSource` adapters need no change.
- Different grace or trial lengths: `DEFAULT_GRACE_DAYS` (handler option `graceDays`) and `plans.trial_days`.
- Tax on platform fees: `PLATFORM_GST_BASIS_POINTS` / `app.billing_tax_minor`, one place each.
- Entitlement cache: `SupabaseEntitlementService` is per process; `SubscriptionChanged` invalidates the instance that handles it and the 60-second TTL bounds staleness elsewhere. A shared cache (for example Redis) would implement `EntitlementService` + `EntitlementCache` behind the same ports.
- Credits for immediate downgrades, invoice voiding and refunds: the invoice state machine already has `void`; a credit-note flow would add a `CreditNote` entity next to `BillingInvoice`.

## Open items

- `TODO(later-platform-invoice-pdf)`: the files module's PDF job renders platform invoices and calls `BillingInvoiceRepository.attachPdf`.
- `TODO(later-overdue-sweep)`: dunning only starts from `PaymentFailed`; neither `renewal()` nor `billing_renew_subscription` looks at unpaid invoices, so an organization that never attempts payment keeps renewing with invoices left `due`. The payments module's dunning job should call `MarkPastDue` for subscriptions with an invoice past `dueAt` before the renewal job runs (the brief asks for dunning after a failed payment only, so this is a documented gap, not a brief failure).
- The shared ESLint config's domain-import rule uses gitignore-style negations that cannot re-include `@pravah/kernel`; this module restates the same rule as a regex in its own `eslint.config.js`. The shared fix is to use `regex` patterns in `packages/config/eslint/index.js`.
- Contract suites import Vitest, so they are not re-exported from the public `src/index.ts` (which apps load at runtime); other packages run them by importing `src/infrastructure/__contracts__` directly.
