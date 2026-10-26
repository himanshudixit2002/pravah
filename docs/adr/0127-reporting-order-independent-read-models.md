# ADR-0127: Reporting read models are order-independent event projections

Status: Accepted · Date: 2026-10-26 · Area: reporting (affects every module that publishes events reporting consumes)

## Context

The dashboard, report center, campaign analytics and platform analytics must answer in milliseconds for businesses with years of invoices, without querying other modules' tables (each module owns its schema) and without foreign keys across modules. The event dispatcher delivers at least once and in no particular order: a payment can arrive before its invoice, a void before the issue, a status change before the order placement, a stock delta before the snapshot it adjusts. A crash between a projection write and the dispatcher's `processed_events` mark redelivers an event whose effect is already stored. Indian businesses read their figures by local day and by the April-March fiscal year, and many have several branches with branch-restricted staff.

## Decision

1. **Projections owned by reporting, ids only.** Every read model (`rm_*`) is fed by catalog events through `reporting.on<Event>` handlers and stores other modules' ids without foreign keys. The two exceptions read other schemas defensively and never write: the dashboard search (`reporting_search`, each table guarded with `to_regclass` and a column check) and plan prices for MRR (`reporting_plan_price`, billing-plans' tables guarded the same way).
2. **Idempotent twice.** The dispatcher dedupes per (event, handler) with `processed_events`; every additive write also claims `(event_id, aggregate)` in `reporting_applied_events` inside the same transaction and returns `'duplicate'` when the claim exists. Writes are `security definer` SQL functions granted to `service_role` only.
3. **Facts, not deltas, where order matters.** Whichever event of a document arrives first creates its fact row (invoice, order, bill, campaign, claim, draw). An invoice counts iff it is issued and not voided; its contribution is added when both hold and removed when the void lands, in either order. Payments, credit notes and refunds whose document's branch is not yet known are parked at branch `null` and moved to the branch when it is learnt. State-like projections (order status, campaign status, claim decisions, draws, subscriptions, stock snapshots) are last-writer-wins by event time with explicit rank tie-breaks; stock deltas are kept 90 days so a late snapshot still sees them. Concurrency: a stub row plus `select … for update` per fact, an advisory lock per stock item. A fast-check property test applies random permutations with duplicates and expects the same read models; pgTAP replays the out-of-order cases in SQL.
4. **Local days at write time.** Events are bucketed into local days of the reporting timezone (`Asia/Kolkata`) when projected; periods use the Indian fiscal year; "to date" periods compare with the same elapsed span of the previous period, capped at its end.
5. **One source per measure.** Business collections come from `InvoicePaymentRecorded` only; `PaymentCaptured` feeds platform volume, since sales records each gateway capture against its invoice and counting both would double collections. Costs are organization-level (cost events carry no branch), so branch-scoped dashboards hide expenses, profit, balances, cash and new customers instead of misattributing them.
6. **Ageing from reporting's own facts.** Receivables and payables snapshots are computed nightly from `rm_invoice_facts` and `rm_bill_facts` (issued, voided, paid, credited, due day), not from the `invoices` table the brief mentions, so both balances use one mechanism and reporting never depends on another module's columns. A settled organization gets a zero snapshot.
7. **One currency per organization's sales.** Sales aggregates are kept in the organization's currency and an event in another currency fails (the worker retries it and parks it after 10 attempts, ADR-0004) rather than mixing amounts; platform aggregates are INR. Multi-currency rows are deferred (`TODO(later-multi-currency)`).
8. **Reporting publishes no events.** It is a sink. Scheduled reports call `ReportDeliveryPort` (notifications' email channel, template `report.ready`) directly; there is no `packages/events/src/catalog/reporting.ts`.
9. **The report registry lives in code.** Reports are `defineReport` definitions (id `category.name`, Zod parameter schema, optional permission, `run`) registered at composition; modules own their reports and pass them to `createReportingModule(deps, { reports })`. The registry publishes each schema as JSON Schema for the UI and validates saved filters, schedules and exports against it. Only CSV is rendered in-house (RFC 4180, BOM, formula neutralisation); the production composition registers CSV alone, so XLSX and PDF answer `REPORT_EXPORT_FORMAT_UNAVAILABLE` until real renderers exist, while the in-memory composition uses mock renderers for demos.
10. **Scheduled delivery as leased job rows.** `reporting_claim_due_schedules` leases due schedules for 10 minutes with `for update skip locked`; each run records its own outcome and advances to the next slot, so one failing report never blocks or loops.
11. **Rule-based insights first.** `RuleBasedInsights` applies fixed, injectable thresholds (sales drop, stock-outs, refund rate) and parses a closed set of English and Hindi questions; an LLM adapter can replace it behind `InsightsPort` (`TODO(later-ai-insights)`).

## Alternatives considered

- *Aggregate live from source tables.* Rejected: couples reporting to every module's schema, scans grow with history, and each query pays the source tables' RLS.
- *Materialized views over other modules' tables.* Rejected for the same coupling, plus refresh lag and no way to re-home adjustments; only `mv_kpi_monthly`, over reporting's own table, is materialized.
- *Rely on `processed_events` alone.* Rejected: a crash after the projection commit but before the mark double-counts additive aggregates.
- *Buffer events until their predecessors arrive.* Rejected: needs ordering metadata the outbox does not carry and parks state indefinitely when a predecessor is lost; facts with re-homing converge without waiting.
- *Bucket by UTC day.* Rejected: sales after 18:30 IST would land on the next day.
- *Publish a `ReportReady` event.* Rejected: notifications is the only consumer and owns the wording; a port is simpler and testable with a mock.
- *A database table of report definitions.* Rejected: report logic is code; storing only metadata in a table would let the two drift.

## Consequences

- A new event that should move a dashboard needs a handler, a store method in both adapters and an `apply` SQL function; the permutation property test covers it once added to the generators.
- Producers must keep payloads complete (branch, currency, local timestamps); reporting relies on the catalog shapes, not on reading producers' tables.
- The reporting timezone is fixed per deployment; per-organization timezones would require re-bucketing history.
- The worker must schedule `report_refresh` nightly and `scheduled_reports` every 15 minutes, and wire `ReportFileStore`, `ReportDeliveryPort` and (with accounting) `CashPositionSource`.
- Rebuilding a read model means truncating it together with its `reporting_applied_events` rows and replaying the events; there is no replay tool yet.
