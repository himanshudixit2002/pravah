# Backup and restore

How Pravah's data is backed up, how to restore it, and the drill that proves the restore works. The SPEC asks for "backups with point-in-time recovery, and a tested restore runbook"; the drill in section 4 was run against the local stack on 2026-10-26 and its output is recorded there.

## 1. What has to come back

| Part | Where it lives | Backed up by | Notes |
| --- | --- | --- | --- |
| Tenant and platform data | Postgres schema `public` (75 tables at commit `528b165`) | Supabase backups, `pg_dump` / `supabase db dump` | The source of truth for everything, including the outbox (`public.outbox_events`) |
| Accounts | Postgres schema `auth` (managed by Supabase Auth) | Supabase backups; the CLI data dump includes it | A logical restore into a new project keeps user ids, so `auth.users` foreign keys hold |
| Event queue | pgmq tables `pgmq.q_domain_events` / `pgmq.a_domain_events` | **Nothing: logical dumps skip them** (section 4) | Rebuilt from `public.outbox_events` by the post-restore step in section 5 |
| Scheduled jobs | `cron.job` (pg_cron, `postgres` database) | Supabase backups | Re-register from `supabase/seed/cron.sql` if missing; the file has no schedules yet (the edge-functions item fills it) |
| Uploaded files | Supabase Storage buckets (object store; only `storage.objects` metadata is in Postgres) | Not covered by database backups | See section 6 |
| Secrets | Supabase Vault, Edge Function secrets, Vercel and EAS environment variables | Your secret manager | Never in the repository or in dumps you share |

## 2. Backups in production

- **Supabase managed backups.** Supabase offers daily backups and, as an add-on, point-in-time recovery (PITR); which plan includes what, the retention, and the restore steps change over time, so confirm them in the current Supabase documentation (nothing in this repository can verify the hosted side). Turn PITR on for the production project before launch (SPEC) and record the retention here.
- **Our own logical copy.** Keep an off-platform copy that does not depend on the Supabase account, with the CLI the repository already pins (`supabase` 2.121 in the root `package.json`). Run it from a trusted machine or a scheduled CI job with the production connection string in a secret:

  ```bash
  pnpm exec supabase db dump --db-url "$PROD_DB_URL" -f roles.sql --role-only
  pnpm exec supabase db dump --db-url "$PROD_DB_URL" -f schema.sql
  pnpm exec supabase db dump --db-url "$PROD_DB_URL" -f data.sql --use-copy --data-only
  ```

  Encrypt the three files and store them outside Supabase with their own retention. What these dumps contain was read from the CLI itself (`supabase db dump --dry-run` against a scratch database, 2026-10-26):

  - the schema dump excludes the platform-managed schemas `auth`, `storage`, `realtime`, `vault`, `extensions`, `cron`, `net`, `pgmq`, `supabase_migrations` and others, so it carries our `public` and `app` objects only;
  - the data dump runs with `SET session_replication_role = replica` (no triggers) and includes the data of `auth`, `storage`, `cron` and `public`, but not `supabase_migrations`;
  - the role dump is `pg_dumpall --roles-only --no-role-passwords` without Supabase's reserved roles.

## 3. Choosing a restore

| Situation | Restore | Then |
| --- | --- | --- |
| Whole project lost or corrupted (bad migration, mass deletion) | PITR to just before the incident, or the latest daily backup, from the Supabase dashboard | Section 5 |
| Project or account unusable | New Supabase project, then the logical restore below | Section 5, plus `supabase migration repair` |
| One tenant's rows or one table damaged | Restore a backup into a **separate** project or scratch database and copy the rows back with reviewed SQL | Section 5 checks on the copied tables |

Logical restore into a new, empty Supabase project (the same order the CLI expects; the data file disables triggers itself):

```bash
psql --single-transaction --variable ON_ERROR_STOP=1 \
  --file roles.sql --file schema.sql \
  --command 'SET session_replication_role = replica' --file data.sql \
  --dbname "$NEW_DB_URL"
```

`psql` is not installed on the development Mac; the client inside the local database container works for remote targets too (`docker exec -i supabase_db_pravah psql "$NEW_DB_URL" ...` with the files piped in or copied into the container). The history table `supabase_migrations.schema_migrations` is not in the dumps, so mark every migration as applied before the next `supabase db push`, or the CLI will try to run them again:

```bash
pnpm exec supabase link --project-ref "$NEW_PROJECT_REF"
pnpm exec supabase migration repair --status applied $(ls supabase/migrations | cut -d_ -f1)
pnpm exec supabase migration list --linked
```

Only the logical path in this section was not exercised end to end here: it needs a hosted project. The local drill below covers the same `pg_dump` and `pg_restore` mechanics and the post-restore repair.

## 4. The restore drill (tested on the local stack)

Rules: it runs in the `supabase_db_pravah` container, creates and drops its own scratch databases (`pravah_restore_src_<pid>`, `pravah_restore_dst_<pid>`) and never touches the main `postgres` database, so it is safe while other people use the stack. It loads the migrations as committed at `HEAD` (`git show HEAD:<file>`), not the working tree, so half-edited migrations cannot break it. Scratch databases lack Supabase's `auth` schema, so it first applies `supabase/test-harness/auth-stub.sql`, exactly like `scripts/db-test.sh`.

Save this as a file and run it with `bash` from the repository root while the local stack is up (`pnpm db:start`):

```bash
set -euo pipefail
C=supabase_db_pravah
SRC=pravah_restore_src_$$
DST=pravah_restore_dst_$$
WORK="${TMPDIR:-/tmp}/pravah-restore-drill-$$"
mkdir -p "$WORK"
psql_c() { docker exec -i -e PGOPTIONS='-c client_min_messages=warning' "$C" psql -U postgres -v ON_ERROR_STOP=1 -q "$@"; }

echo "1. scratch source database $SRC with the migrations committed at HEAD"
psql_c -c "create database $SRC"
psql_c -d "$SRC" -o /dev/null < supabase/test-harness/auth-stub.sql
for f in $(git ls-tree --name-only HEAD supabase/migrations/ | grep '\.sql$' | sort); do
  git show "HEAD:$f" | psql_c -d "$SRC" -o /dev/null
done

echo "2. a few rows, written through the real SQL functions"
cat > "$WORK/rows.sql" <<'SQL'
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000000a', 'drill-owner-a@example.com'),
  ('00000000-0000-4000-8000-00000000000b', 'drill-owner-b@example.com');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a"}', false);
select public.create_organization('Drill Cafe', 'drill-cafe', 'starter', 'food_and_beverage', array['cafe']);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b"}', false);
select public.create_organization('Drill Salon', 'drill-salon', 'starter', 'services', array['salon-and-spa']);
select set_config('request.jwt.claims', '', false);
insert into public.customers (organization_id, display_name, phone)
select o.id, c.name, c.phone from public.organizations o
cross join (values ('Asha Rao', '+919800000001'), ('Vikram Singh', '+919800000002'), ('Meera Iyer', '+919800000003')) as c (name, phone)
where o.slug = 'drill-cafe';
insert into public.customers (organization_id, display_name, email)
select id, 'Kabir Khan', 'kabir@example.com' from public.organizations where slug = 'drill-salon';
select app.next_document_number(id, 'invoice', '2026-27', 'INV') from public.organizations where slug = 'drill-cafe';
select app.next_document_number(id, 'invoice', '2026-27', 'INV') from public.organizations where slug = 'drill-cafe';
select app.idempotency_store(id::text, 'drill.restore', 'key-1', '{"ok": true}') from public.organizations where slug = 'drill-cafe';
SQL
psql_c -d "$SRC" -o /dev/null < "$WORK/rows.sql"

cat > "$WORK/fingerprint.sql" <<'SQL'
select n.nspname || '.' || c.relname,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text,
       (xpath('/row/h/text()', query_to_xml(format('select md5(coalesce(string_agg(t::text, %L order by t::text), %L)) as h from %I.%I t', E'\n', '', n.nspname, c.relname), false, true, '')))[1]::text
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p') and n.nspname in ('public', 'auth')
order by 1;
select 'rls_enabled=' || count(*) filter (where c.relrowsecurity) || '/' || count(*)
from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r';
select 'policies=' || count(*) from pg_policies where schemaname = 'public';
select 'functions=' || count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'app');
select 'table_acl=' || md5(string_agg(c.relname || ':' || coalesce(c.relacl::text, ''), ',' order by c.relname))
from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'v');
select 'function_acl=' || md5(string_agg(p.oid::regprocedure::text || ':' || coalesce(p.proacl::text, ''), ',' order by p.oid::regprocedure::text))
from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'app');
SQL
psql_c -d "$SRC" -At < "$WORK/fingerprint.sql" > "$WORK/before.txt"
grep -v '|0|' "$WORK/before.txt"
psql_c -d "$SRC" -At -c "select 'queue ' || queue_name || ': ' || (select count(*) from pgmq.q_domain_events) || ' messages' from pgmq.meta"

echo "3. back up to the host, then lose the source"
docker exec "$C" pg_dump -U postgres -d "$SRC" --format=custom > "$WORK/backup.dump"
echo "backup: $(wc -c < "$WORK/backup.dump" | tr -d ' ') bytes"
psql_c -c "drop database $SRC with (force)"

echo "4. restore into a new database $DST"
psql_c -c "create database $DST"
docker exec -i "$C" pg_restore -U postgres -d "$DST" --exit-on-error < "$WORK/backup.dump"

echo "5. verify"
psql_c -d "$DST" -At < "$WORK/fingerprint.sql" > "$WORK/after.txt"
/usr/bin/diff "$WORK/before.txt" "$WORK/after.txt" && echo "public and auth: $(grep -c '|' "$WORK/after.txt") tables, counts and content identical"
psql_c -d "$DST" -At -c "select 'pgmq queues after restore: ' || count(*) from pgmq.meta"
psql_c -d "$DST" -c "select set_config('request.jwt.claims', '{\"sub\":\"00000000-0000-4000-8000-00000000000a\"}', false); select public.create_organization('Drill Bakery', 'drill-bakery');" >/dev/null 2>"$WORK/write.err" \
  && echo "UNEXPECTED: write succeeded without the queue" || echo "write before repair failed: $(grep -m1 ERROR "$WORK/write.err")"

echo "6. post-restore repair: recreate the queue and re-enqueue undispatched outbox events"
cat > "$WORK/post-restore.sql" <<'SQL'
select pgmq.create('domain_events');
do $$
declare r public.outbox_events;
begin
  for r in select * from public.outbox_events where dispatched_at is null order by created_at loop
    perform pgmq.send('domain_events', jsonb_build_object(
      'id', r.id, 'name', r.name, 'version', r.version,
      'occurredAt', to_char(r.occurred_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'organizationId', r.organization_id, 'actorId', r.actor_id,
      'correlationId', r.correlation_id, 'causationId', r.causation_id, 'payload', r.payload));
  end loop;
end $$;
SQL
psql_c -d "$DST" -o /dev/null < "$WORK/post-restore.sql"
psql_c -d "$DST" -At -c "select 're-enqueued ' || count(*) || ' of ' || (select count(*) from public.outbox_events where dispatched_at is null) || ' undispatched events' from pgmq.q_domain_events"
psql_c -d "$DST" -At -c "select set_config('request.jwt.claims', '{\"sub\":\"00000000-0000-4000-8000-00000000000a\"}', false)" -c "select case when public.create_organization('Drill Bakery', 'drill-bakery') is not null then 'write after repair: ok' end" | tail -1
psql_c -d "$DST" -At -c "select 'queue now holds ' || count(*) || ' messages' from pgmq.q_domain_events"

echo "7. clean up"
psql_c -c "drop database $DST with (force)"
docker exec "$C" psql -U postgres -At -c "select 'scratch databases left: ' || count(*) from pg_database where datname like 'pravah_restore_%_$$'"
rm -rf "$WORK"
```

### Recorded run

2026-10-26 12:34 UTC, commit `528b165` (the twelve committed migrations, foundation to inventory), Postgres 17.11 and `pg_dump` / `pg_restore` 17.11 in `supabase_db_pravah`, Colima on Apple silicon. The whole drill took 2 seconds. Output, unedited:

```text
1. scratch source database pravah_restore_src_95979 with the migrations committed at HEAD
2. a few rows, written through the real SQL functions
auth.users|2|1de03bfc28f1512c382035c5cde7a114
public.branches|2|2d885f645a3c165ef178a73ff22dec67
public.customers|4|cc08e7852434ddf74e2b3db3ef9d63b3
public.document_sequences|1|88a966c23b131fbfb4055934a12899c3
public.gst_rate_schedule|332|ac4c997fb2dd228282e185e82cc484b4
public.hsn_master|257|b76f4492a7419e305a8d432b281176ee
public.idempotency_keys|1|10e46c8aa26dfe6cf4dc856c0ca5cee8
public.organization_members|2|99fe3fbd14b5fb2900ace7158d29532f
public.organizations|2|1fd99f844698f32de965c3abbd39b468
public.outbox_events|4|f0051513082430a7333ae96185fd114e
public.permissions|47|23fdbc26a03f50cf12258ad7c89a6717
public.plan_features|36|08381a7d4b10d516e6bcf92a6c262b64
public.plan_limits|15|f58eccdfe8e5ab16a6181571dae49e02
public.plans|3|e98c0cba58ee0e4fc8347756c88f9b46
public.roles|8|c61ceb1cf411069d2473b11037c7d7ba
public.user_profiles|2|4cc9e21341cbd1ff97c249783f2759a2
rls_enabled=75/75
policies=119
functions=631
table_acl=6aa5312492f881d3b7c464beee67c7cb
function_acl=3c1111a31b4b8cae3ef311418d4be9b4
queue domain_events: 4 messages
3. back up to the host, then lose the source
backup: 1203578 bytes
4. restore into a new database pravah_restore_dst_95979
5. verify
public and auth: 76 tables, counts and content identical
pgmq queues after restore: 0
write before repair failed: ERROR:  relation "pgmq.q_domain_events" does not exist
6. post-restore repair: recreate the queue and re-enqueue undispatched outbox events
re-enqueued 4 of 4 undispatched events
write after repair: ok
queue now holds 6 messages
7. clean up
scratch databases left: 0
```

What it proves:

- Counts **and** content checksums of all 76 tables in `public` and `auth` are identical after the restore (the `diff` is empty), and so are the security posture fingerprints: RLS on 75 of 75 tables, 119 policies, 631 functions in `public` and `app`, and the same table and function ACLs (grants and revokes survive).
- The pgmq queue does not survive a logical dump. `pgmq.create` adds the queue tables to the `pgmq` extension, and `pg_dump` skips extension members, so after the restore `pgmq.meta` is empty and the 4 queued `OrganizationCreated` / `BranchCreated` messages are gone. Worse, every SQL function that calls `app.append_event` fails (`relation "pgmq.q_domain_events" does not exist`) until the queue is recreated: a restored database rejects every state-changing write.
- The repair in section 5 brings both back: the queue is recreated, the 4 undispatched outbox events are queued again, and writes work (the new organization added its 2 events: 6 messages).

Earlier runs the same day at commit `f7d83a2` (eleven migrations, 65 tables) gave the same result. The first of them, before the repair step existed, also fingerprinted the `pgmq` schema: before and after differed only in `pgmq.meta` (1 row before, 0 after) and the two missing queue tables. `pg_depend` confirms why: `pgmq.q_domain_events`, `pgmq.a_domain_events` and their sequence are extension members (`deptype = 'e'`) and pgmq declares no configuration tables, so `pg_dump` writes neither their definitions nor their rows.

## 5. After every restore

Do these in order, whatever the restore method, before reopening traffic:

1. **Event queue.** `select queue_name from pgmq.list_queues();` must list `domain_events`. If it does not, run the `post-restore.sql` block from section 4 (recreate the queue, re-enqueue `outbox_events` rows with `dispatched_at is null`). It is safe to run twice: `pgmq.create` skips existing tables, and handlers deduplicate by event id (`processed_events`, ADR-0004), so an event queued twice is processed once. Check `select * from pgmq.metrics('domain_events');`.
2. **Security posture.** Run `fingerprint.sql` from section 4 and compare `rls_enabled`, `policies` and the ACL hashes with a database built from the same commit; then run the queries in [security-review.md](security-review.md). A restore must not widen access.
3. **Migration history.** `pnpm exec supabase migration list --linked` must show every local migration as applied; repair it as in section 3 if not.
4. **Scheduled jobs.** `select jobname, schedule, active from cron.job;` (in the `postgres` database). Re-register from `supabase/seed/cron.sql` if the list is empty or stale.
5. **Files.** Spot-check that `storage.objects` rows for a few recent uploads still have their bytes (open a signed URL through the app), and see section 6.
6. **Smoke test.** Sign in, open a dashboard, create a test record in a test organization, and check that its event reaches the outbox (`select name, created_at, dispatched_at from public.outbox_events order by created_at desc limit 5;`).
7. **External systems.** Anything that happened between the restore point and now exists only outside the database: payment provider events (re-deliver webhooks or reconcile once the payments module ships), emails and pushes already sent. Record the restore point in the incident notes ([incidents.md](incidents.md)) so support can explain gaps.

## 6. Files in Storage

Database backups hold the `storage.objects` metadata, not the bytes. The files module keeps two buckets (ADR-0120, ADR-0121), and a restore of the database alone can leave rows pointing at missing objects or objects without rows. Until a storage backup job exists, a production launch needs one of: the provider's storage backup feature if the plan offers it, or a scheduled copy of both buckets through the S3-compatible endpoint (`[storage.s3_protocol]` is enabled in `supabase/config.toml`) to an external bucket with versioning. Track this as an open launch item ([launch-checklist.md](../launch-checklist.md)).

## 7. Run the drill again

- After any change to the outbox, pgmq usage or the backup tooling.
- Quarterly against a copy of production restored into a scratch project, recording the time to restore (the recovery time you can promise) and the age of the restore point (the data you would lose).
- Record each run in this file with the date, commit and output, like the run above.
