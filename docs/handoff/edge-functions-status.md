# Edge functions (item 17): status

## Done

- Committed (579c017, 0ab389a): `event-worker` and `scheduled`, esbuild bundles, `_shared/`, registry files for identity-access, organizations, billing-plans, files, audit, notifications, customers, tax, reporting, accounting, inventory, platform-admin (`AdminJobsRunRecorder` writes `admin_jobs`), `cron.sql`, smoke script, runbook, README.
- Uncommitted, complete: purchasing (e6bd7a5: no handlers; jobs `recurring_expenses` 01:15 IST and `payables_reminders` 09:00 IST) and marketplace (ee957a6: 17 handlers; jobs `announcement_publish` every minute and `listing_refresh` every 15 min). Notifications now takes announcement audiences from marketplace (`followerLookup`, `segmentAudienceLookup`, ADR-0126) instead of customers. `cron.sql` lists 16 jobs.
- Left on purpose (other agents are adding them): `depreciation_run` (accounting cross-organization sweep) and scheduled report delivery (notifications `report.ready`); `scheduled_reports` records `WORKER_CAPABILITY_UNAVAILABLE` per due schedule until then.
- No migration, no `supabase/config.toml` change. Local `supabase/functions/.env` (gitignored) copied from `.env.example`.

## Current check results (2026-10-26)

- `bash supabase/functions/_build/check.sh`: PASS with purchasing and marketplace (3 typechecks, ESLint 0 warnings, 99 unit tests in 16 files, bundle ~2.1 MiB per function).
- `bash scripts/functions-smoke.sh`: PASS (17 checks) with purchasing and marketplace wired; the edge runtime container was restored and is running.
- `supabase/seed/cron.sql`: 16 jobs in a rolled-back transaction on the local database, idempotent, nothing persisted.

## Left

- Later modules (item 16): payments (`razorpay-webhook`), engagement (`draw-runner`, its draw-participant lookup for notifications), rewards, sales, reviews, orders-fulfillment.
- Blocked: `export-user-data` / `data_export_jobs` (files has no user-owned JSON export purpose nor a server-side upload).

## Next steps

1. Commit the uncommitted files (coordinator).
2. When accounting's depreciation sweep and notifications' `report.ready` land: schedule `depreciation_run`, and build the report file store and delivery adapters together (`_shared/modules/accounting.ts`, `reporting.ts`, `cron.sql`, tests).
