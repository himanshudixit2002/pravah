-- =============================================================================
-- pg_cron schedules of the Edge Functions. `supabase db reset` runs this file locally (see
-- [db.seed] in supabase/config.toml); staging and production run it once after the functions are
-- deployed (docs/runbooks/edge-functions.md). Every job calls a function through pg_net with the
-- functions URL, a gateway JWT and the shared job secret read from Vault.
--
-- Guarded: a no-op (with a notice) where pg_cron, pg_net or Vault is missing, such as the throwaway
-- databases of scripts/db-test.sh. Idempotent: cron.schedule updates a job of the same name, and
-- `pravah-*` jobs that are no longer listed here are unscheduled.
--
-- Vault secrets (created with these local defaults only when absent; create real ones first in
-- staging and production):
--   pravah_functions_url   http://kong:8000/functions/v1 (the API gateway inside Docker)
--   pravah_functions_auth  the local anon key, the public Supabase demo JWT: the gateway verifies a
--                          JWT before the function checks the job secret
--   pravah_job_secret      pravah-local-job-secret-0000000000, the JOB_SECRET of
--                          supabase/functions/.env.example
--
-- Times are UTC (cron.timezone is GMT): 19:30 UTC is 01:00 IST. The jobs listed here must match the
-- job registry (supabase/functions/_shared/modules/*.ts); supabase/functions/_shared/cron.test.ts
-- fails when the two drift.
-- =============================================================================
do $schedules$
declare
  v_command constant text := $command$select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'pravah_functions_url') || %L,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'pravah_functions_auth'),
      'X-Job-Secret', (select decrypted_secret from vault.decrypted_secrets where name = 'pravah_job_secret'),
      'X-Correlation-Id', %L || ':' || to_char(clock_timestamp() at time zone 'utc', 'YYYYMMDD"T"HH24MISS')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  )$command$;
  v_secret record;
  v_job record;
  v_stale record;
  v_scheduled text[] := array['pravah-event-worker'];
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron')
     or not exists (select 1 from pg_extension where extname = 'pg_net')
     or not exists (select 1 from pg_extension where extname = 'supabase_vault') then
    raise notice 'pg_cron, pg_net or supabase_vault is missing: no Edge Function schedules registered';
    return;
  end if;

  for v_secret in
    select * from (values
      ('pravah_functions_url', 'http://kong:8000/functions/v1',
       'Base URL pg_cron calls the Edge Functions on'),
      ('pravah_functions_auth',
       'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0',
       'JWT pg_cron presents to the functions gateway'),
      ('pravah_job_secret', 'pravah-local-job-secret-0000000000',
       'X-Job-Secret of the event-worker and scheduled functions (their JOB_SECRET)')
    ) as defaults(name, value, description)
  loop
    if not exists (select 1 from vault.secrets where name = v_secret.name) then
      perform vault.create_secret(v_secret.value, v_secret.name, v_secret.description);
      raise notice 'Vault secret % was missing: created the local default', v_secret.name;
    end if;
  end loop;

  -- The event worker drains pgmq domain_events (ADR-0004).
  perform cron.schedule('pravah-event-worker', '10 seconds',
    format(v_command, '/event-worker', 'pravah-event-worker'));

  -- Scheduled jobs: (job, schedule). Keep in step with the registry.
  for v_job in
    select * from (values
      ('notification_pending', '* * * * *'),
      ('notification_digests', '0 * * * *'),
      ('push_receipts', '*/15 * * * *'),
      ('subscription_renewal', '15 * * * *'),
      ('scheduled_reports', '*/15 * * * *'),
      ('report_refresh', '45 18 * * *'),
      ('recurring_journals', '30 0 * * *'),
      ('low_stock_check', '30 * * * *'),
      ('announcement_publish', '* * * * *'),
      ('listing_refresh', '*/15 * * * *'),
      ('recurring_expenses', '45 19 * * *'),
      ('payables_reminders', '30 3 * * *'),
      ('account_deletions', '30 19 * * *'),
      ('audit_retention', '30 20 * * *'),
      ('storage_cleanup', '30 21 * * *')
    ) as jobs(job, schedule)
  loop
    perform cron.schedule('pravah-job-' || v_job.job, v_job.schedule,
      format(v_command, '/scheduled?job=' || v_job.job, 'pravah-job-' || v_job.job));
    v_scheduled := v_scheduled || ('pravah-job-' || v_job.job);
  end loop;

  for v_stale in
    select jobname from cron.job where jobname like 'pravah-%' and jobname <> all (v_scheduled)
  loop
    perform cron.unschedule(v_stale.jobname);
    raise notice 'unscheduled %, which is no longer listed', v_stale.jobname;
  end loop;
end
$schedules$;
