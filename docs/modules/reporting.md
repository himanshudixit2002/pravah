# reporting

Wave 2 · `@pravah/reporting` · migration `20261021020500_reporting.sql` · pgTAP `supabase/tests/reporting.sql` · ADR-0127

## Responsibilities

- Maintain **CQRS-lite read models** from 33 catalog events (sales, purchasing, payments, inventory, rewards, engagement, orders, billing, organizations, identity, customers). The read models store ids only, with no foreign keys to other modules, and stay correct under at-least-once, duplicated and out-of-order delivery.
- Serve the **dashboard home**: KPI cards with period comparison (today, 7d, 30d, MTD, QTD, YTD against the previous span), the sales trend, top products and customers, low stock, active campaigns, upcoming draws, tasks and alerts, insights, and a saved widget layout per user.
- Run the **report center**: a registry other modules add reports to, saved filters, scheduled email delivery (job rows; notifications sends the email), and export jobs (CSV built in, XLSX and PDF behind renderer ports).
- Provide **campaign analytics** (funnel, cost, attributed revenue, new vs returning customers, per-branch performance), **platform analytics** for admins (signups, new and active businesses, GMV, campaign volume, MRR), and the **command-palette search** over invoices, customers, products and campaigns.
- Answer questions and raise anomaly alerts through `InsightsPort` (`RuleBasedInsights` today).

Out of scope: the UI, reports owned by other modules (they register them here), notification wording (notifications owns template `report.ready`), file storage (files module), the LLM insights adapter (`TODO(later-ai-insights)`).

## Read models and invariants

Every handler is idempotent twice over: the dispatcher's `processed_events` per (event, handler), and `reporting_applied_events (event_id, aggregate)` claimed in the same transaction as each additive write. Days are **local days** in the reporting timezone (`Asia/Kolkata`, `DEFAULT_CALENDAR`). An organization's sales are in one currency; an event in another currency fails with `REPORTING_CURRENCY_MISMATCH` (`TODO(later-multi-currency)`).

| Read model | Fed by | Invariants |
| --- | --- | --- |
| `rm_daily_sales` per (org, branch or null, day) | invoices, payments, credit notes, refunds, orders | Additive measures: invoice count, subtotal, discount, tax, total, credit notes (and their taxable part), collected and `collected_by_method`, refunds, order count and value. Applying, reversing and re-homing are the same signed addition. |
| `rm_invoice_facts` | `InvoiceIssued`, `InvoiceVoided`, payments, credit notes | Created by whichever event of an invoice arrives first. Counted iff issued and not voided; the contribution is added when both hold and removed when the void arrives, in either order. |
| `rm_sales_adjustments` | `InvoicePaymentRecorded`, `CreditNoteIssued`, `PaymentRefunded` | Parked at branch `null` until the document's branch is known (invoice issued or order placed), then moved to that branch in the same transaction. |
| `rm_product_sales`, `rm_customer_sales` | invoice facts | Per day and branch; reversed with the invoice. |
| `rm_orders` | `OrderPlaced`, `OrderStatusChanged` | Last writer wins by event time, ties broken by lifecycle rank; counted once on the placement day. Open orders feed "tasks and alerts". |
| `rm_daily_expenses` per (org, day) | `ExpenseRecorded`, `VendorBillRecorded`, `InventoryIssued` | Expenses net of GST input (kept apart as `expense_tax`), bill expense lines, stock purchases, COGS (`reason = invoice`), promotional cost (`reason = prize`). Asset lines are capital, not cost. Organization-level only: cost events carry no branch. |
| `rm_bill_facts`, `rm_receivables` | bills and their payments; invoice facts | Ageing snapshots per (org, kind `receivable`/`payable`, date, currency) in buckets 0-30, 31-60, 61-90, 90+ days past due, built from reporting's own facts. A settled organization gets a zero snapshot, not a stale one. |
| `rm_low_stock` + `rm_stock_deltas` | `StockLow`, `StockAdjusted`, `GoodsReceived` | A newer `StockLow` snapshot replaces the row, an older one changes nothing. Deltas after the snapshot move `estimated_scaled`; deltas are kept 90 days so a late snapshot still sees them. Stock-out ⇔ estimate ≤ 0. |
| `rm_campaign_funnel` (+ `rm_campaign_invoices`, `rm_participants`) | campaign, reward, voucher, coupon and claim events | Each counter is fed by exactly one event type (commutative). The status follows event time with rank ties. Attributed revenue (counted invoices that redeemed the campaign's vouchers) and new vs returning participants are recomputed by the refresh job, and live for one campaign. |
| `rm_claims` | `ClaimSubmitted/Approved/Rejected` | A decision outranks the submission whatever the order; undecided claims are the review queue. |
| `rm_draws` | `RewardGranted` (draw entries), `DrawScheduled`, `DrawCompleted` | Completion is terminal and carries the authoritative entry count and the winners (alternates excluded). |
| `rm_customers` | `CustomerCreated` | First-seen time and local day: the "new customers" KPI and the new-vs-returning split. |
| `rm_platform_daily`, `rm_platform_org_days`, `rm_subscriptions` | invoices, payments, campaigns, vouchers, `OrganizationCreated`, `UserRegistered`, `SubscriptionChanged` | Platform counters per day; active businesses from activity days; MRR from the latest subscription per organization (effective time, then event id) priced through `PlanPricing`, yearly prices divided by 12. Platform volume is INR. |
| `mv_kpi_monthly` | `rm_daily_sales` | Monthly totals, refreshed concurrently by `reporting_refresh`. |

### Periods, comparison and KPI cards

`resolvePeriod(period, today)`: `today`, `7d` and `30d` compare with the same number of days just before; `mtd`, `qtd` and `ytd` (Indian fiscal year from April) compare with the same elapsed span of the previous month, quarter or year, capped at its end (31 March MTD compares with 1-28 February). `deltaBasisPoints` rounds half away from zero, is `null` on a zero baseline unless both are zero, and compares a negative baseline by magnitude.

| Card | Value | Branch scope |
| --- | --- | --- |
| `sales` | net sales: invoiced total − credit notes | shown |
| `collections` | collected against invoices | shown |
| `invoices` | count | shown |
| `newCustomers` | customers first recorded in the range | hidden (`branch_scope`) |
| `expenses` | expenses + bill expenses + promotional cost | hidden |
| `profit` | net taxable sales − COGS − operating expenses | hidden |
| `receivables`, `payables` | latest ageing snapshot vs the one before the period | hidden; `no_snapshot` before the first job run |
| `cashAndBank` | `CashPositionSource` (accounting's ledger) | hidden; `no_source` when not wired |

Each card carries value, previous value, delta (basis points), direction (`up`, `down`, `flat`, `new`) and a daily sparkline.

### Report center entities

| Entity | Invariants |
| --- | --- |
| `ReportDefinition` | Id `category.name` (lower kebab case), category in accounting/sales/inventory/tax/customers/campaigns, non-empty title, Zod parameter schema (published as JSON Schema), optional extra permission. Ids are unique in the registry. |
| `SavedFilter` | Owner only; name 1..80, unique per (user, report) ignoring case; params validated against the report's schema when saved. |
| `ReportSchedule` | Daily, weekly (day of week) or monthly (day 1..31, clamped to the last day of shorter months) at a local hour and minute in an IANA timezone; 1..20 distinct recipient emails; `next_run_at` moves to the next future slot after every run; a 10-minute lease (`lease_until`) so two workers never run the same slot; optimistic `version`. |
| `ReportExport` | One job row per export; at most 100 000 rows; failure text capped at 500 characters. |
| `DashboardLayout` | 1..16 placements of known widget ids on a 12-column grid, no overlaps, each at least its widget's minimum size; optimistic `version`; no row means the default layout. |

### Rule-based insights (`DEFAULT_INSIGHT_THRESHOLDS`)

- **Sales drop**: a day's net sales more than 30% below the average of the same weekday over the previous 4 weeks (at least 2 of them with sales); critical beyond 60%.
- **Stock-outs**: items whose estimate is at or below zero; critical from 5 items.
- **Unusual refund rate**: refunds ÷ collections over 7 days above 10% (with at least ₹1 000 collected) and at least twice the 90-day rate.

`ask` parses English and Hindi (Devanagari) questions ("sales today", "top 3 selling items last month", "आज की बिक्री", "कितना बकाया है") into an intent, a range and a limit, and answers from the read models; anything else is `unsupported`.

## Ports (`src/domain/ports.ts`, `src/domain/gateways.ts`)

```ts
// write side (event handlers, service role)
interface SalesProjectionStore { applyInvoiceIssued; applyInvoiceVoided; applyAdjustment; applyOrder }
interface CostProjectionStore { applyExpense; applyBill; applyStock }
interface GrowthProjectionStore { applyCampaign; applyClaim; applyDraw; applyCustomer }
interface PlatformProjectionStore { applyPlatform; applySubscription }
interface ReadModelMaintenance { refresh(today); snapshotAging(day) }
// read side
interface DashboardReadModel { kpiTotals; salesSeries; topProducts; topCustomers; lowStock; campaigns;
  campaignAnalytics; upcomingDraws; taskCounts; latestAging }
interface PlatformReadModel { analytics(range) }
interface DashboardSearchIndex { search(org, query, kinds, limit) }
// report center and dashboard
interface WidgetLayoutRepository; interface SavedFilterRepository
interface ReportScheduleRepository /* claimDue(now, limit) */; interface ReportExportRepository
// gateways
interface ReportFileStore { save(file): AsyncResult<FileId> }        // files module
interface ReportDeliveryPort { deliver(delivery): AsyncResult<void> } // notifications, template report.ready
interface ReportRenderer { format; render(table, meta) }              // csv | xlsx | pdf
interface CashPositionSource { cashAndBankBalance(org, asOf) }        // accounting
interface PlanPricing { priceOf(org, planCode) }                      // billing-plans
interface InsightsPort { alerts(request); ask(request) }
```

Adapters: in-memory (`InMemoryReportingDatabase` behind every port, `InMemoryReportFileStore`, `MockReportDelivery`, `StaticPlanPricing`, `InMemoryCashPosition`), Supabase (`Supabase*` classes: RPCs for every write and aggregate, PostgREST under RLS for lists, Zod-validated rows), renderers (`CsvReportRenderer`, `MockXlsxReportRenderer`, `MockPdfReportRenderer`) and `RuleBasedInsights`. The contract suites of the gateways and repositories are published only through the test entry point `@pravah/reporting/testing` (ADR-0085).

Composition: `createReportingModule(deps, { reports? })` (registers the 7 built-in reports plus any passed in), `createInMemoryReporting(options)` for tests and demos, `createSupabaseReporting({ supabase, files, delivery, cashPosition?, renderers? })` for production (CSV only by default). The web app passes the signed-in user's client (the read functions scope by membership); the worker passes the service-role client for handlers and jobs.

## Use cases and queries

| Name | Who | What |
| --- | --- | --- |
| `GetDashboardKpisQuery`, `GetSalesTrendQuery` | `report.view` | Period or explicit range, optional branch; day, week or month buckets with zero-filled gaps. |
| `GetTopProductsQuery`, `GetTopCustomersQuery` | `report.view` | Ranked by revenue (ties by id) with each item's share of the total. |
| `GetLowStockQuery`, `GetActiveCampaignsSummaryQuery`, `GetUpcomingDrawsQuery`, `GetTasksAndAlertsQuery` | `report.view` | Dashboard widgets; tasks are orders to confirm and fulfil, claims to review, low stock and stock-outs. |
| `GetCampaignAnalyticsQuery` | `report.view` | Funnel, rates, ROI, cost and redemptions per branch; `REPORTING_CAMPAIGN_NOT_FOUND` across organizations. |
| `GetPlatformAnalyticsQuery` | platform admin | Up to 366 days of platform counters with MRR. |
| `DashboardSearchQuery` | member; each kind needs its own view permission (`invoice.view`, `customer.view`, `product.view`, `campaign.view`) | Trigram search, at least 2 characters. |
| `GetInsightsQuery`, `AskInsightsQuery` | `report.view` | Alerts for yesterday (the last complete day), or the answer to a question. |
| `GetWidgetLayoutQuery`, `SaveWidgetLayoutUseCase`, `ResetWidgetLayoutUseCase` | the member, for themselves | Validated layout, optimistic version. |
| `ListReportsQuery`, `RunReportUseCase` | `report.view` (+ the report's own permission) | Lists runnable reports with JSON Schema parameters; runs one and returns a `ReportTable`. A throwing report becomes `REPORT_FAILED`. |
| `SaveReportFilterUseCase`, `DeleteReportFilterUseCase`, `ListSavedFiltersQuery` | `report.view`, owner only | Named parameter sets per report. |
| `ScheduleReportUseCase`, `SetReportScheduleActiveUseCase`, `DeleteReportScheduleUseCase`, `ListReportSchedulesQuery` | `report.export` | Creating checks that the creator may run the report now. |
| `ExportReportUseCase`, `ListReportExportsQuery`, `GetReportExportQuery` | `report.export` | Job row → run → render → file → `completed`, or `failed` with the reason. |
| `RunScheduledReportsUseCase` | service context (job `scheduled_reports`) | Leases due schedules, runs and stores each report, calls `ReportDeliveryPort`, records the outcome and moves to the next slot; one failure never blocks the others. |
| `RefreshReadModelsUseCase`, `SnapshotAgingUseCase` | service context (job `report_refresh`) | Ageing snapshots, campaign metrics, `mv_kpi_monthly`, stock-delta pruning. |

Every use case re-validates its input with the contract schema (`VALIDATION_FAILED` with issue paths).

## State machines

```mermaid
stateDiagram-v2
    [*] --> pending: ExportReport (job row)
    pending --> running: start
    pending --> failed: fail (abandoned before it started)
    running --> completed: complete (file id, row count)
    running --> failed: fail (report error, too many rows, render or storage error)
    completed --> [*]
    failed --> [*]
```

Permissions, parameters and an unavailable format are refused before the job row exists, so they never leave a failed job behind.

```mermaid
stateDiagram-v2
    [*] --> active: ScheduleReport
    active --> paused: SetReportScheduleActive(false)
    paused --> active: SetReportScheduleActive(true), next slot recomputed
    active --> leased: next_run_at <= now (claimed, 10 minute lease)
    leased --> active: run recorded (succeeded or failed), next_run_at advanced
    active --> [*]: DeleteReportSchedule
    paused --> [*]: DeleteReportSchedule
```

A campaign's status in the funnel moves `active → paused ⇄ active → ended`, decided by event time (rank on ties), so a late `CampaignActivated` never reopens an ended campaign.

## Main flow: an invoice reaches the dashboard, in any order

```mermaid
sequenceDiagram
    participant S as sales
    participant OB as outbox → dispatcher (processed_events)
    participant H as reporting.on<Event> (worker)
    participant DB as reporting_apply_* (service role)
    participant W as web dashboard (member JWT)
    S->>OB: InvoicePaymentRecorded (arrives first)
    OB->>H: deliver
    H->>DB: reporting_apply_daily_sales(event_id, payment)
    DB->>DB: claim (event_id, aggregate), stub invoice fact, park the payment at branch null
    S->>OB: InvoiceIssued
    OB->>H: deliver (and again after a crash)
    H->>DB: reporting_apply_invoice_issued(event_id, fact)
    DB->>DB: claim or return 'duplicate', lock the fact, add daily/product/customer/platform sales, re-home the parked payment
    W->>DB: reporting_kpis(org, branch, from, to, prev_from, prev_to)
    DB-->>W: totals, previous totals, series (scoped by app.reporting_scope)
```

## Tables and RLS

| Table | Read | Write |
| --- | --- | --- |
| `rm_daily_sales`, `rm_product_sales`, `rm_customer_sales`, `rm_orders`, `rm_low_stock` | `report.view` and branch access (`app.has_branch_access`) | service role through `reporting_apply_*` |
| `rm_daily_expenses`, `rm_receivables`, `rm_campaign_funnel`, `rm_claims`, `rm_draws` | `report.view` | service role |
| `reporting_applied_events`, `rm_invoice_facts`, `rm_sales_adjustments`, `rm_bill_facts`, `rm_stock_deltas`, `rm_campaign_invoices`, `rm_participants`, `rm_customers` | nobody (internal) | service role |
| `rm_platform_daily`, `rm_platform_org_days`, `rm_subscriptions` | platform admins | service role |
| `mv_kpi_monthly` | service role only (members read through the functions) | `reporting_refresh` |
| `dashboard_layouts` | owner (`user_id = auth.uid()`, a member) | owner |
| `saved_report_filters` | owner with `report.view` | owner: insert, delete |
| `report_schedules` | `report.export` | `report.export`; runs by the service role |
| `report_exports` | `report.export` | the requester, with `report.export` |

Supabase's default privileges grant every new table and function to `anon`, `authenticated` and `service_role`, so the migration revokes them by name and grants back exactly what the table above lists: `authenticated` holds only the privileges a policy covers (nothing on the internal tables and the monthly view), `anon` holds nothing, and the service role keeps plain DML for the jobs. pgTAP asserts the whole table and function grant matrix.

## SQL functions

All are `security definer set search_path = public` (search adds `extensions` for `pg_trgm`), raise `'CODE: message'`, and have execute revoked from `public`, `anon` and `authenticated` before the grants below.

| Function | Grant | Purpose |
| --- | --- | --- |
| `reporting_apply_invoice_issued`, `_invoice_voided`, `_daily_sales`, `_order`, `_expense`, `_bill`, `_stock`, `_campaign`, `_claim`, `_draw`, `_customer`, `_platform`, `_subscription` | service_role | Projection writes; each claims `(event_id, aggregate)` and returns `'applied'` or `'duplicate'`. Facts use a stub row and `select … for update`; stock takes an advisory lock per item. |
| `reporting_snapshot_aging(date)`, `reporting_refresh(date default null)` | service_role | Nightly maintenance; `refresh` also snapshots ageing and refreshes `mv_kpi_monthly` concurrently. |
| `reporting_claim_due_schedules(now, limit)` | service_role | Leases up to 100 due schedules with `for update skip locked`. |
| `reporting_plan_price(org, plan_code)` | service_role | billing-plans' price for the organization's cycle, guarded with `to_regclass`. |
| `reporting_kpis(p_org, p_branch, p_from, p_to, p_prev_from, p_prev_to)` | authenticated, service_role | Totals of both ranges (costs and new customers at organization scope only), the daily series and the currency. |
| `reporting_sales_series`, `reporting_top_products`, `reporting_top_customers`, `reporting_campaign_analytics`, `reporting_task_counts` | authenticated, service_role | Dashboard reads; `app.reporting_scope` enforces `report.view` and the caller's branches, and refuses a branch outside them. |
| `reporting_platform_analytics(from, to)` | authenticated (platform admins), service_role | Platform counters, active organizations, MRR. |
| `reporting_search(p_org, p_q, p_kinds default null, p_limit default 20)` | authenticated, service_role | Union over `invoices`, `customers`, `products` and `campaigns` (each guarded with `to_regclass` and a column check, each kind behind its view permission), ranked by trigram similarity. |

## Events

Published: none (ADR-0127). Consumed, one handler `reporting.on<Event>` each:

| Producer | Events |
| --- | --- |
| sales | `InvoiceIssued`, `InvoiceVoided`, `InvoicePaymentRecorded`, `CreditNoteIssued` |
| payments | `PaymentCaptured` (platform volume only), `PaymentRefunded` |
| purchasing, accounting | `VendorBillRecorded`, `VendorBillPaid`, `ExpenseRecorded` |
| inventory | `InventoryIssued`, `GoodsReceived`, `StockLow`, `StockAdjusted` |
| rewards | `CampaignActivated`, `CampaignPaused`, `CampaignEnded`, `RewardGranted`, `VoucherIssued`, `VoucherRedeemed`, `VoucherExpired`, `VoucherRevoked`, `CouponRedeemed` |
| engagement | `ClaimSubmitted`, `ClaimApproved`, `ClaimRejected`, `DrawScheduled`, `DrawCompleted` |
| orders-fulfillment | `OrderPlaced`, `OrderStatusChanged` |
| billing-plans, organizations, identity-access, customers | `SubscriptionChanged`, `OrganizationCreated`, `UserRegistered`, `CustomerCreated` |

## Jobs and wiring

The worker registers the module's handlers and two jobs (registry files under `supabase/functions/_shared/modules/`, outside this module): `report_refresh` once a night after local midnight (`RefreshReadModelsUseCase`) and `scheduled_reports` every 15 minutes (`RunScheduledReportsUseCase`). The app wires `ReportFileStore` to the files module's private bucket, `ReportDeliveryPort` to notifications' email channel and, when accounting is enabled, `CashPositionSource` to the ledger.

## Extension points

- **New reports**: a module writes `defineReport({ id, category, title, parametersSchema, requiredPermission?, run })` and passes it to `createReportingModule(deps, { reports })` (or `module.registry.register`). Nothing in reporting changes.
- **Export formats**: register a `ReportRenderer` for `xlsx` (`TODO(later-xlsx-export)`) or `pdf` (`TODO(later-pdf-report)`; the web app's pdf-lib renderer can plug in).
- **Insights**: an LLM adapter behind `InsightsPort` (`TODO(later-ai-insights)`), falling back to `RuleBasedInsights`; thresholds are injectable.
- **Currencies**: one daily row per currency instead of refusing the event (`TODO(later-multi-currency)`).
- **Widgets**: add the id to `WIDGET_IDS` with a minimum size, and to the web app's widget registry.
