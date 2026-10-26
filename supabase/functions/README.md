# Edge Functions

Supabase Edge Functions (Deno) that run Pravah's background work: the event worker that drains the
transactional outbox (ADR-0004) and the scheduled jobs pg_cron triggers. They reuse the module
packages unchanged: every function builds the same use cases the web app builds, on the service-role
client. Operations (cadences, manual runs, replaying and parking events, deploys) are in
[docs/runbooks/edge-functions.md](../../docs/runbooks/edge-functions.md).

| Function | Trigger | What it does |
| --- | --- | --- |
| `event-worker` | pg_cron every 10 s, or by hand | Reads pgmq `domain_events` in batches, parses each envelope (`parseDomainEvent`), dispatches it to every registered handler (`EventDispatcher` with the `processed_events` store), archives it on success, retries failures with exponential backoff, parks an event after 10 deliveries (or at once when its payload is invalid). |
| `scheduled` | pg_cron per job, or by hand | `POST /scheduled?job=<name>` runs one registered job in the service context and records the run. |

Both refuse requests without the shared `X-Job-Secret` (`JOB_SECRET`), accept `POST` only, answer
JSON (`{ ok, correlationId, ... }` or `{ ok: false, correlationId, error: { code, message } }`) and log
one JSON object per line (`fn`, `correlationId`, `job`, `eventId`, `handler`).

## Layout

| Path | Contents |
| --- | --- |
| `<function>/main.ts` | The function's composition root: validate the environment, build the handler, `Deno.serve` it. |
| `<function>/index.ts` | The entry point the CLI serves and deploys: imports the bundle `../_dist/<function>.js`. |
| `_shared/worker-core.ts` | Runtime-agnostic worker loop: batching, time budget, backoff, parking decisions. |
| `_shared/queue.ts`, `processed-events.ts` | pgmq queue and `processed_events` store over direct SQL (`postgres.js`). |
| `_shared/jobs.ts` | Job registry, runner (service context) and run recorder. |
| `_shared/events.ts` | `allHandlers` / `allJobs`: every registered module's handlers and jobs. |
| `_shared/modules/<module>.ts` | One registry file per module (its handlers and jobs); `registrations.ts` lists them. |
| `_shared/container.ts` | Service-role client, per-request services, worker session. |
| `_shared/env.ts`, `http.ts`, `logger.ts`, `messaging.ts`, `runtime.ts` | Zod environment, HTTP helpers (errors, job secret, user JWT check), JSON logger, channel adapters chosen by env, Deno entry helpers. |
| `_build/bundle.ts`, `_build/check.sh` | The bundler and the static checks plus unit tests. |
| `deno.json` | The import map: `@pravah/*` onto the workspace sources, npm packages pinned to the workspace versions. |

## Building

The edge runtime (1.77, Deno 2.1) cannot load the workspace packages directly. With the import map
and `"unstable": ["sloppy-imports"]` its module graph builds, but its loader then fails on the
packages' extensionless relative imports (`Module not found: .../packages/kernel/src/brand`), and the
CLI mounts only the files an import map names. So each function is bundled with esbuild (shipped with
the root `tsx`, no extra install), the brief's fallback:

```bash
pnpm exec tsx supabase/functions/_build/bundle.ts   # writes supabase/functions/_dist/<function>.js
```

`deno.json` stays the single source of module resolution: the bundler aliases `@pravah/*` onto the
workspace sources and leaves `npm:` packages external, so the runtime fetches `zod`,
`@supabase/supabase-js` and `postgres` itself. `_dist` is generated and ignored by git: bundle before
`supabase functions serve`, `supabase start` or `supabase functions deploy` (the smoke script does).

The worker talks to Postgres directly (`SUPABASE_DB_URL`) because pgmq and the `app.*` helpers are
not exposed through PostgREST; module handlers and jobs use the service-role supabase-js client.
Worker-only SQL functions (`identity_due_deletions`, `notifications_due`, `org_set_verified`, ...)
are executable by `service_role` alone, and the function environment has no anon key: nothing in
the worker or the jobs can run as anon or as a user (`_shared/service-role.test.ts`).

## Local setup

```bash
cp supabase/functions/.env.example supabase/functions/.env   # once; read by start and serve
pnpm exec tsx supabase/functions/_build/bundle.ts
pnpm exec supabase functions serve                           # or let `supabase start` serve them
```

`supabase/seed/cron.sql` (run by `supabase db reset`) schedules the jobs with the same local job
secret as `.env.example`. `supabase start` injects `SUPABASE_DB_URL` with the host
`supabase_db_<project>`, which Deno cannot resolve, so `.env.example` points `WORKER_DB_URL` at the
`db` network alias.

## Tests

```bash
bash supabase/functions/_build/check.sh   # typechecks, lint, unit tests, bundle
bash scripts/functions-smoke.sh           # against the running local stack
```

`supabase/functions` is not a workspace package (adding one needs `pnpm install`), so the check uses
the root TypeScript and the catalog ESLint and Vitest installed for `@pravah/events`;
`vitest.config.mts` resolves `@pravah/*` through `deno.json`. `tsconfig.runtime.json` typechecks the
runtime code without Node types. The smoke test keeps the worker's queue in a throwaway database, so it
never writes to the main `postgres` database.

## Wiring status

Registered now (handler and job names are pinned by `_shared/registrations.test.ts`):

| Module | Event handlers | Jobs |
| --- | --- | --- |
| identity-access | none (consumes no events) | `account_deletions` |
| organizations | `organizations.markVerified`, `.applyVerificationDecision`, `.syncPlanCode` | none |
| billing-plans | `billing-plans.ensure-subscription`, `.record-platform-payment`, `.start-dunning`, `.invalidate-entitlements` | `subscription_renewal` |
| files | none | `storage_cleanup` |
| audit | `audit.on<Event>` for its 10 sensitive events | `audit_retention` |
| notifications | the 19 `notifications.*` handlers; announcement audiences come from marketplace's follower and segment lookups (ADR-0126) | `notification_pending`, `notification_digests`, `push_receipts` |
| customers | the 5 `customers.stats.*` handlers | none |
| tax | `tax.invoice-issued`, `.invoice-voided`, `.credit-note-issued`, `.vendor-bill-recorded` | none |
| reporting | the 33 `reporting.on<Event>` handlers | `report_refresh` (00:15 IST), `scheduled_reports` (every 15 min; each due schedule records a failed run until the two adapters below exist) |
| accounting | the 17 `accounting.on<Event>` handlers (auto-posting, `InvoiceVoided`, `OrganizationCreated`) | `recurring_journals` (06:00 IST) |
| inventory | the 7 `inventory.on<Event>` handlers | `low_stock_check` (hourly) |
| platform-admin | `platform-admin.foldMergedCustomers` | none; `AdminJobsRunRecorder` records every scheduled run in `admin_jobs` (`RecordJobRun`) after the log line |
| purchasing | none (it publishes but consumes no events) | `recurring_expenses` (01:15 IST), `payables_reminders` (09:00 IST) |
| marketplace | the 17 `marketplace.*` handlers | `announcement_publish` (every minute), `listing_refresh` (every 15 min) |
| catalog | none (consumes no events, runs no jobs): nothing to register | none |

Still to wire (item 16), once each module is finished and its package typechecks:

| Module | Handlers | Jobs (brief name, suggested schedule) | Functions and other wiring |
| --- | --- | --- | --- |
| sales | its handlers | `recurring_invoices` (daily 01:00 IST), `invoice_reminders` (09:00 IST), `mark_overdue` (daily 01:00 IST) | `pos-checkout` (user-facing: `authenticateUser`) |
| payments | its handlers | `payment_reconciliation` (02:00 IST) | `razorpay-webhook`: raw body and `x-razorpay-signature` to `HandleWebhook`, answer 200 fast, store every event; deploy with `--no-verify-jwt` (Razorpay sends no JWT) and add `[functions.razorpay-webhook] verify_jwt = false` to `supabase/config.toml` |
| rewards | its handlers (and `CustomerMerged`, ADR-0075) | `campaign_schedule_tick` (every minute), `voucher_expiry` (daily 01:00 IST), `voucher_expiry_reminders` (09:00 IST) | `claim-evaluate`, `voucher-redeem` (user-facing) |
| engagement | its handlers (and `CustomerMerged`) | `points_expiry`, `prize_forfeit` (daily 01:00 IST) | `draw-runner` (`RunDraw`); pass its draw-participant lookup to notifications |
| reviews, orders-fulfillment | their handlers | | |

Blocked: `export-user-data` and the `data_export_jobs` job. identity-access's
`ProcessDataExportJob` stores a JSON archive owned by the user through an `ExportFileStore`, but the
files module allows user-owned files only for `avatar` and `claim_upload` (`files_user_purposes`), its
`export` purpose is organization-owned PDF/CSV/XLSX, `app.files_max_bytes` refuses
`application/json`, and `FileStorage` has no server-side upload. A files change (a user-owned private
export purpose that accepts the archive, plus a service-context upload) must come first; then the
adapter and the function are a registry file and a `main.ts`.

Not scheduled: accounting's `depreciation_run`. `RunDepreciation` works for the organization in its context, and accounting exposes no cross-organization sweep (the way `RunRecurringJournals` sweeps every template), so a platform-wide monthly job needs that sweep in accounting first; then it is one more job in `_shared/modules/accounting.ts` and `cron.sql`. The brief's `announcement_publish` is marketplace's `PublishDueAnnouncements`.

Partly wired: reporting's `scheduled_reports` needs a `ReportFileStore` and a `ReportDeliveryPort`. The worker passes adapters that refuse with `WORKER_CAPABILITY_UNAVAILABLE` (`_shared/modules/reporting.ts`), so a due schedule records a failed run and moves on instead of pretending to deliver. The file store can be built over the files module (organization-owned `export` purpose, CSV allowed; upload through a signed upload URL with the service role); delivery needs notifications to add its `report.ready` template first (notifications owns the wording). Build both together: storing files alone would leave an undelivered file behind on every run. `receivables_snapshot` from the brief is covered by `report_refresh`, which takes the ageing snapshots.

To wire a module:

1. Add `@pravah/<module>` to `deno.json` `imports` and to `tsconfig.json` `paths` (same path).
2. Add `_shared/modules/<module>.ts` exporting a `ModuleRegistration`: handlers from the module's
   factory on `services.supabase` (the service role), jobs with `name`, `schedule` (UTC),
   `description` and `run`. List it in `_shared/modules/registrations.ts`.
3. Add each job to the list in `supabase/seed/cron.sql` (`cron.test.ts` fails until the two match) and
   update `EXPECTED_HANDLERS` / `EXPECTED_JOBS` in `_shared/registrations.test.ts`.
4. A new function is a `<name>/main.ts` (bundled automatically) plus a one-line `<name>/index.ts`.
5. Run `bash supabase/functions/_build/check.sh` and `bash scripts/functions-smoke.sh`.
