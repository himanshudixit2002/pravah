# Edge functions (item 17): status

## Done

- Committed in 579c017: `event-worker` and `scheduled` (esbuild bundles, `_shared/`, registry files for identity-access, organizations, billing-plans, files, audit, notifications, customers, tax), `supabase/seed/cron.sql`, `scripts/functions-smoke.sh`, runbook, README.
- Uncommitted, complete and passing: registry files for reporting (6647e53: 33 handlers, `report_refresh` 00:15 IST, `scheduled_reports` every 15 min), accounting (fc3596d: 17 handlers, `recurring_journals` 06:00 IST), inventory (353a71a: 7 handlers, `low_stock_check` hourly) and platform-admin (4c7b13f: `foldMergedCustomers`; `AdminJobsRunRecorder` records every scheduled run in `admin_jobs` through `RecordJobRun` after the log line, never failing the job). `@pravah/catalog` mapped (inventory imports it). `cron.sql` lists 12 jobs. The JSON logger keeps its own `level`/`time`/`message` when a field has the same name (`field_<key>`).
- Not scheduled (README): `depreciation_run` (accounting has no cross-organization sweep). `scheduled_reports` records `WORKER_CAPABILITY_UNAVAILABLE` per due schedule until notifications adds `report.ready` (then build the files-backed `ReportFileStore` and the delivery adapter together).
- No migration, no `supabase/config.toml` change. Local `supabase/functions/.env` (gitignored) copied from `.env.example`.

## Current check results (2026-10-26)

- `bash supabase/functions/_build/check.sh`: PASS (3 typechecks, ESLint 0 warnings, 99 unit tests in 16 files, bundle ~1.6 MiB per function).
- `bash scripts/functions-smoke.sh`: PASS (17 checks); the edge runtime container was restored and is running.
- `supabase/seed/cron.sql`: 12 jobs in a rolled-back transaction on the local database, idempotent, nothing persisted.
- The local main database predates the platform-admin, reporting and accounting migrations: `admin_jobs` recording logs a warning there until the next `supabase db reset`.

## Left

- Later modules (item 16): payments (`razorpay-webhook`), engagement (`draw-runner`), rewards, sales, purchasing, marketplace, reviews, orders-fulfillment (README "Wiring status").
- Blocked: `export-user-data` / `data_export_jobs` (files has no user-owned JSON export purpose nor a server-side upload); `scheduled_reports` delivery (notifications `report.ready`); `depreciation_run` (accounting sweep).

## Next steps

1. Commit the uncommitted files listed above (coordinator).
2. For each later module: registry file, `deno.json` + `tsconfig.json` paths, `registrations.ts`, `cron.sql`, expected lists in `registrations.test.ts`; then `check.sh` and the smoke test.
