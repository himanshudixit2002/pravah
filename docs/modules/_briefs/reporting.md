# reporting brief

Wave 2 · `@pravah/reporting` · migration `20261021020500_reporting.sql` · pgTAP `supabase/tests/reporting.sql` · LLD `docs/modules/reporting.md` · ADR range 0127

## Scope (SPEC: Dashboard home; Report center; Campaign analytics (data side); Platform analytics for admin; InsightsPort; Performance → dashboards read from read models)

CQRS-lite read models maintained from events: daily sales aggregates per org/branch (count, subtotal, tax, total, collections by method), top products and customers, receivables/payables snapshots (from sales/purchasing events), campaign funnel counters (issued/claimed/redeemed/expired, reward cost, attributed revenue), draw participation, low-stock list, KPI cards with period comparison (today/7d/30d/MTD/QTD/YTD vs previous), sales trend series, dashboard widget layout per user (rearrangeable, saved), report center registry (every report type registered with id, category, parameters schema, runner port → accounting/sales/inventory/tax/customers/campaign reports are *provided by their modules*; you own the registry, saved filters, scheduled email delivery (job rows; notifications sends), export job rows (CSV/XLSX/PDF generation ports with CSV implemented, others `TODO(later-xlsx-export)`/`TODO(later-pdf-report)`), `InsightsPort` (natural-language question → structured answer; `RuleBasedInsights` adapter producing anomaly alerts: sales drop > 30% vs same weekday average, stock-outs, unusual refund rate; `TODO(later-ai-insights)` for the LLM adapter), platform analytics read models for admin (MRR from billing events, active businesses, GMV, campaign volume, signups per day), global search index for the dashboard command palette (`DashboardSearch` over invoices/customers/products/campaigns by org via a SQL function with trigram).

## Depends on

Foundation. Events from sales, purchasing, payments, rewards, engagement, inventory, billing, organizations, orders. No table FKs to other modules (store ids).

## Public API (minimum)

- Read model types + queries: `GetDashboardKpis(org, branch?, period)`, `GetSalesTrend`, `GetTopProducts`, `GetTopCustomers`, `GetLowStock`, `GetActiveCampaignsSummary`, `GetUpcomingDraws`, `GetTasksAndAlerts`, `GetCampaignAnalytics(campaignId)`, `GetPlatformAnalytics` (admin), `DashboardSearch(org, q)`.
- Report registry: `ReportRegistry.register({ id, category, title, parametersSchema (zod), run(params, ctx) })`, `ListReports`, `RunReport`, `SaveReportFilter`, `ScheduleReport` (cron-like: daily/weekly/monthly + recipients), `RunScheduledReports` (job → emits `NotificationDispatched`? no: calls `NotificationService` port with a `ReportReadyTemplate` → define `ReportDeliveryPort` with mock), `ExportReport` (CSV builder with proper quoting; property test).
- Widgets: `GetWidgetLayout(user, org)`, `SaveWidgetLayout` (validated list of widget ids + positions).
- `InsightsPort` + `RuleBasedInsights` + `GetInsights`.
- Event handlers for every relevant event: `InvoiceIssued`, `InvoiceVoided`, `InvoicePaymentRecorded`, `CreditNoteIssued`, `VendorBillRecorded`, `ExpenseRecorded`, `PaymentCaptured`, `PaymentRefunded`, `StockLow`, `StockAdjusted`, `CampaignActivated`, `CampaignEnded`, `RewardGranted`, `VoucherIssued`, `VoucherRedeemed`, `VoucherExpired`, `ClaimSubmitted/Approved/Rejected`, `DrawScheduled`, `DrawCompleted`, `OrderPlaced`, `OrderStatusChanged`, `SubscriptionChanged`, `OrganizationCreated`, `CustomerCreated`, `UserRegistered`. Each handler is idempotent via `processed_events` (dispatcher) **and** uses upserts with additive deltas keyed by event id where double-application would corrupt (store applied event ids in `reporting_applied_events` for the additive aggregates).
- Contracts: DTOs for KPI cards (value Money/number, previous, delta %, sparkline), series, tables, layouts, report params.

## Tables

- `rm_daily_sales` (organization_id, branch_id, day date, invoice_count, subtotal_minor, tax_minor, total_minor, discount_minor, collected_minor, collected_by_method jsonb, refunds_minor, currency; pk (org, branch, day)).
- `rm_product_sales` (organization_id, day, product_id, variant_id, quantity_scaled, revenue_minor), `rm_customer_sales` (organization_id, day, customer_id, revenue_minor, invoice_count).
- `rm_receivables` (organization_id, snapshot_date, bucket_0_30, 31_60, 61_90, 90_plus) maintained daily by job from `invoices` (guard with to_regclass).
- `rm_campaign_funnel` (campaign_id pk, organization_id, issued, claimed, redeemed, expired, revoked, reward_cost_minor, attributed_revenue_minor, new_customers, returning_customers, by_branch jsonb, updated_at).
- `rm_draws` (draw_id, organization_id, entries, participants, status, scheduled_at).
- `rm_low_stock` (organization_id, variant_id, location_id, on_hand_scaled, reorder_scaled, alerted_at).
- `rm_platform_daily` (day pk, signups, new_orgs, active_orgs, gmv_minor, invoices, campaigns_active, mrr_minor).
- `reporting_applied_events` (event_id, aggregate text, pk).
- `dashboard_layouts` (user_id, organization_id, layout jsonb, pk).
- `saved_report_filters` (id, organization_id, user_id, report_id, name, params jsonb), `report_schedules` (id, organization_id, report_id, params, cadence, recipients text[], next_run_at, last_run_at, is_active), `report_exports` (id, organization_id, report_id, params, format, status, file_id, requested_by, created_at).
- Materialized view `mv_kpi_monthly` with `refresh materialized view concurrently` function `reporting_refresh()` for pg_cron.

## RLS

`report.view` read; `report.export` for exports/schedules; layouts owner-only; platform tables admin-only; writes by service role (handlers).

## SQL functions

`reporting_apply_daily_sales(...)` upsert deltas, `reporting_kpis(p_org, p_branch, p_from, p_to, p_prev_from, p_prev_to)` jsonb, `reporting_search(p_org, p_q)` (union over invoices/customers/products/campaigns guarded with `to_regclass`, trigram), `reporting_refresh()`.

## Tests

Period comparison math (delta % with zero previous), KPI assembly, funnel counters idempotency with duplicate events, rule-based insights thresholds, CSV property test, widget layout validation, registry extension. pgTAP: isolation for every table, kpis function per branch scope, search function respects org, applied-events dedupe.
