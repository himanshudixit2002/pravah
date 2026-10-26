# Runbook: Edge Functions, event worker and scheduled jobs

How Pravah's background work runs, how to operate it, and how to recover from failures. The code
and its wiring status are described in [supabase/functions/README.md](../../supabase/functions/README.md);
the design is ADR-0004 (transactional outbox on pgmq).

## What runs

| Function | Trigger | Auth | Does |
| --- | --- | --- | --- |
| `event-worker` | pg_cron job `pravah-event-worker`, every 10 seconds | gateway JWT + `X-Job-Secret` | Drains pgmq `domain_events` into the registered module handlers. |
| `scheduled` | pg_cron job `pravah-job-<job>` per job | gateway JWT + `X-Job-Secret` | `POST /scheduled?job=<job>` runs one job in the service context. |

pg_cron calls them through pg_net with three Vault secrets: `pravah_functions_url` (base URL of the
functions), `pravah_functions_auth` (a JWT the gateway accepts: the anon key) and `pravah_job_secret`
(equal to the functions' `JOB_SECRET`). The functions use the service-role client only; worker-only
SQL functions are executable by `service_role` alone.

## Jobs

Schedules are UTC (pg_cron's `cron.timezone` is GMT); IST is UTC+05:30.

| Job | Module and use case | Schedule (UTC) | IST | Idempotency |
| --- | --- | --- | --- | --- |
| `notification_pending` | notifications `SendPending` | `* * * * *` | every minute | Sends only due rows and failed attempts. Keep this single schedule: two overlapping runs could pick the same due row. |
| `notification_digests` | notifications `SendDigests` | `0 * * * *` | hourly | Assigns a batch id to the rows it sends, so they are not due again. |
| `push_receipts` | notifications `ProcessReceipts` | `*/15 * * * *` | every 15 min | Checks receipts at least 15 min after a send, gives up after 24 h; re-running only re-reads. |
| `subscription_renewal` | billing-plans `RunDueRenewals` | `15 * * * *` | hourly at :45 | `billing_renew_subscription` locks each due row and advances it; a second run finds nothing due. |
| `scheduled_reports` | reporting `RunScheduledReports` | `*/15 * * * *` | every 15 min | Leases due schedules (`for update skip locked`, 10-minute lease) and moves each to its next slot after recording the outcome. Until the worker has a report file store and notifications a `report.ready` template, each run records `WORKER_CAPABILITY_UNAVAILABLE`. |
| `report_refresh` | reporting `RefreshReadModels` | `45 18 * * *` | 00:15 | Recomputes the read models for the closed local day (ageing snapshots, campaign metrics, `mv_kpi_monthly`); rerunning recomputes the same values. |
| `recurring_journals` | accounting `RunRecurringJournals` | `30 0 * * *` | 06:00 | Posts each due template with source `(recurring, template:date)`, catching up missed runs; a run never posts twice. Runs when the UTC date (which the use case uses) is already the Indian date. |
| `low_stock_check` | inventory `CheckLowStock` (`runScheduled`) | `30 * * * *` | hourly at :00 | Opens one alert (`StockLow`) per position at or below its reorder level and clears replenished ones; an open alert is never raised twice. |
| `announcement_publish` | marketplace `PublishDueAnnouncements` | `* * * * *` | every minute | Publishes each due announcement in its own transaction (`AnnouncementPublished` once, published is final); a refusal (segment cooldown) is reported and retried next run. |
| `listing_refresh` | marketplace `RefreshStaleListings` | `*/15 * * * *` | every 15 min | Rebuilds only cards whose sources changed after `refreshed_at`; a rebuild of an unchanged card writes the same row. |
| `recurring_expenses` | purchasing `RunRecurringExpenses` | `45 19 * * *` | 01:15 | Records each due occurrence once (`unique (recurring_expense_id, occurrence_on)`), in each organization's local day, catching up at most 24 per template. |
| `payables_reminders` | purchasing `RemindPayablesDue` | `30 3 * * *` | 09:00 | Raises `VendorBillDue` for bills due within three days and overdue ones, once per bill and stage (`vendor_bill_reminders`). |
| `account_deletions` | identity-access `FinalizeAccountDeletions` | `30 19 * * *` | 01:00 | Finalised profiles are no longer due; the auth soft delete is idempotent. |
| `audit_retention` | audit `PurgeExpiredAuditEntries` | `30 20 * * *` | 02:00 | Deletes entries past retention (3 years, 7 for financial and reward actions); a rerun deletes nothing new. Ignores `limit`. |
| `storage_cleanup` | files `PurgeDeletedFiles` | `30 21 * * *` | 03:00 | Bytes first, then rows; storage deletes are idempotent and a row goes only once its bytes are gone. |

A run that returns an error answers with the error's status (pg_net records it) and is logged as
`job run` with `status: failed`. Every run is logged with its summary and recorded in platform-admin's
`admin_jobs` (`RecordJobRun`), the console's job history; a run that cannot be recorded there is
logged as a warning (`job run was not recorded in admin_jobs`) and the job's own result stands. Jobs of modules not finished yet are listed in the
README ("Wiring status"); calling them answers `404 JOB_NOT_FOUND`.

## The event worker

Each invocation reads up to `WORKER_BATCH_SIZE` (25) messages with a visibility timeout of
`WORKER_VISIBILITY_TIMEOUT_SECONDS` (60), handles them one by one, reads the next batch when the
batch was full, and stops when the queue is empty or `WORKER_TIME_BUDGET_MS` (8000) is spent, handing
any unstarted message back at once. For every message:

1. The envelope is parsed with the catalog (`parseDomainEvent`).
2. The dispatcher runs every handler subscribed to the event that has not run for it yet
   (`processed_events`), isolating failures per handler.
3. All handlers succeeded (or none subscribe): the message is archived (`pgmq.a_domain_events`) and
   the outbox row gets `dispatched_at`.
4. A handler failed: the message stays in the queue, invisible for 15 s × 2^(attempt − 1) (15 s,
   30 s, 1 min, ... capped at 1 h), and the outbox row keeps `attempts` and `last_error`
   (`<handler>: <CODE> <message>`).
5. On the 10th delivery (`WORKER_MAX_ATTEMPTS`) a still-failing event is parked: archived, with
   `last_error` = `parked: after 10 attempts: ...`. An invalid envelope or payload is parked at once
   (`parked: EVENT_PAYLOAD_INVALID ...`); an unknown event name or version is retried (a newer worker
   may know it) and parked on the 10th delivery.

Handlers that already succeeded never run again for that event, so retries and replays only rerun
the failed ones.

## Running by hand

```bash
FUNCTIONS=http://127.0.0.1:54321/functions/v1        # https://<ref>.supabase.co/functions/v1 when deployed
AUTH="Authorization: Bearer $ANON_KEY"               # the gateway's JWT check
SECRET="X-Job-Secret: $JOB_SECRET"

curl -X POST "$FUNCTIONS/event-worker" -H "$AUTH" -H "$SECRET"
curl -X POST "$FUNCTIONS/scheduled?job=subscription_renewal" -H "$AUTH" -H "$SECRET" \
  -H 'content-type: application/json' -d '{"limit": 50}'
```

From SQL, run a job's own command once: `select command from cron.job where jobname =
'pravah-job-push_receipts' \gexec`. Pass `X-Correlation-Id: <id>` to find a run in the logs.

## Watching

```sql
select * from pgmq.metrics('domain_events');                       -- backlog and oldest message
select jobname, status, return_message, start_time
  from cron.job_run_details order by start_time desc limit 20;     -- did pg_cron fire
select id, status_code, left(content::text, 300) from net._http_response
  order by created desc limit 20;                                  -- what the functions answered
select id, name, attempts, last_error from public.outbox_events
  where dispatched_at is null and last_error is not null order by created_at desc;  -- failing
```

Function logs (Supabase dashboard, or the `functions serve` output locally) are JSON lines: filter
on `message` = `event worker run`, `event parked`, `event delivery failed, will retry` or `job run`.

## Parked events

Find them:

```sql
select id, name, attempts, last_error, occurred_at from public.outbox_events
 where last_error like 'parked: %' order by occurred_at;
```

Fix the cause (deploy the handler fix, restore the missing row), then replay each event; handlers
that already succeeded are skipped:

```sql
select pgmq.send('domain_events', jsonb_build_object(
  'id', o.id, 'name', o.name, 'version', o.version,
  'occurredAt', to_char(o.occurred_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'organizationId', o.organization_id, 'actorId', o.actor_id,
  'correlationId', o.correlation_id, 'causationId', o.causation_id, 'payload', o.payload))
from public.outbox_events o where o.id = '<event id>';
update public.outbox_events set last_error = null where id = '<event id>';
```

To drop a parked event on purpose (it can never succeed and nothing must happen), record the
decision instead of deleting it: `update public.outbox_events set dispatched_at = now(), last_error
= 'dropped by <who>: <why>' where id = '<event id>';`. The archived message stays in
`pgmq.a_domain_events` for inspection.

Replaying history works the same way: select the outbox rows by name and time and send them again.
Handlers are idempotent per event id, so a replay only runs handlers that never succeeded.

## Local setup

```bash
cp supabase/functions/.env.example supabase/functions/.env   # once
pnpm exec tsx supabase/functions/_build/bundle.ts            # after every change to functions or modules
pnpm exec supabase functions serve                           # foreground, or let `supabase start` serve them
```

`supabase db reset` runs `supabase/seed/cron.sql`, which creates the local Vault defaults and the
schedules. `supabase functions serve` removes the edge runtime container when it stops and
`supabase start` does not recreate it while the stack runs: `scripts/functions-smoke.sh` restores it.

## Deploying (staging, production)

1. Bundle: `pnpm exec tsx supabase/functions/_build/bundle.ts`.
2. Deploy: `pnpm exec supabase functions deploy event-worker scheduled --project-ref <ref>`. Add
   `--no-verify-jwt` if the project has no JWT anon key (new API keys only): the job secret then
   protects the functions on its own.
3. Secrets: `pnpm exec supabase secrets set --project-ref <ref> APP_ENV=production JOB_SECRET=<long
   random> PUSH_PROVIDER=expo EXPO_ACCESS_TOKEN=<token>`. Leave `WORKER_DB_URL` unset unless the
   worker should use a pooler URL or a dedicated role.
4. Vault, in the SQL editor:
   `select vault.create_secret('https://<ref>.supabase.co/functions/v1', 'pravah_functions_url');`
   `select vault.create_secret('<anon key>', 'pravah_functions_auth');`
   `select vault.create_secret('<the same JOB_SECRET>', 'pravah_job_secret');`
5. Schedules: run `supabase/seed/cron.sql` once (it keeps existing secrets and replaces `pravah-*`
   jobs). Check `cron.job` and, a minute later, `net._http_response`.

Rotating the job secret: update Vault (`vault.update_secret`) and `JOB_SECRET` together; calls fail
with 401 between the two steps.

## Checks

```bash
bash supabase/functions/_build/check.sh   # typechecks, lint, 99 unit tests, bundle
bash scripts/functions-smoke.sh           # against the running local stack
```

The smoke test keeps the worker's queue in a throwaway database (foundation migration only), so it
never writes to the main database; handlers read the main database through PostgREST. Output of the
run on 2026-10-26:

```text
== bundling the functions
  supabase/functions/_dist/event-worker.js  2096 KiB
  supabase/functions/_dist/scheduled.js  2088 KiB
bundled 2 functions with esbuild 0.28.2
== throwaway queue database pravah_fn_smoke_42677
ok   the queue database has pgmq domain_events
== serving the functions (supabase functions serve --no-verify-jwt)
== event-worker
ok   event-worker refuses a request without X-Job-Secret
ok   one run delivers, retries and parks
ok   the delivered event is archived and stamped dispatched
ok   the invalid payload is parked at once
ok   the failing handler is named on its outbox row
ok   the failing event waits out its backoff in the queue
ok   the acknowledged and the parked message are archived
ok   a second run finds nothing visible yet
ok   the tenth delivery parks the still-failing event
ok   the parked reason keeps the attempts and the handler error
ok   the queue is empty
ok   no failing handler was marked processed
== scheduled
ok   scheduled runs push_receipts (notifications)
ok   scheduled asks for a job and lists the registered ones
ok   a job of a module not wired yet is unknown (rewards: item 16)
ok   scheduled refuses a wrong X-Job-Secret
skip razorpay-webhook: the payments module is not finished; item 16 adds the function
== stopping serve
== restoring supabase_edge_runtime_pravah as supabase start serves it
functions-smoke: PASS (17 checks)
```

`supabase/seed/cron.sql` was also checked against the local `postgres` database inside a transaction
that was rolled back: it registers the 16 `pravah-*` jobs, a second run keeps 16, and the generated
command executes; nothing persisted. In the throwaway databases, which lack pg_cron, it is a no-op.
