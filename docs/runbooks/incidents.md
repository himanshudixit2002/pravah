# Incident response

What to do when production misbehaves: classify, stabilise, communicate, fix, learn. Pair it with [deploys.md](deploys.md) (rollback), [restore.md](restore.md) (data recovery) and [security-review.md](security-review.md) (access regressions).

## 1. Severity

| Level | Meaning | Pravah examples | Response |
| --- | --- | --- | --- |
| SEV1 | Data exposed or money wrong, or the product is down for most users | a member of one organization sees another's data; a voucher redeemed twice or a cap exceeded; a ledger that does not balance; sign-in or the marketplace down | Everyone on it now; status updates every 30 minutes; postmortem required |
| SEV2 | A core flow is broken or badly delayed for many users | invoices cannot be issued; vouchers or notifications stuck because events are not dispatched; payments not confirming | Lead plus one engineer within 30 minutes; updates hourly; postmortem required |
| SEV3 | One feature degraded, a workaround exists | report exports slow; one business's storefront images missing | Next working hours; postmortem optional |

When in doubt, pick the higher level and downgrade later. Anything that may involve personal data is at least SEV2 until proven otherwise.

## 2. Roles

- **Incident lead**: owns the decision log, assigns work, decides on rollback. Not the person typing fixes.
- **Communications**: updates businesses and customers (status page, email, in-app announcement) and support.
- **Scribe**: keeps the timeline in the incident document (times in IST and UTC).

One person can hold two roles in a small team, never all three in a SEV1.

## 3. First 15 minutes

1. Open an incident document from the template in section 7 and name the lead.
2. Establish scope: which surface (web, mobile, Edge Functions, database), which organizations, since when. Note the last deploy time and commit for web, functions and migrations.
3. If a deploy in the last few hours is the likely cause, roll it back first and investigate after ([deploys.md](deploys.md), "Rollback").
4. If data may be exposed or corrupted, stop the bleeding: revoke the grant or ship the policy fix (section 5.4), pause the scheduled job or worker that keeps writing, and record the time so the restore point is known.
5. Post the first status update, even if it only says "investigating".

## 4. Where to look

- **Web**: Vercel deployment and runtime logs for the production deployment; the browser console on the failing page.
- **Supabase**: the project dashboard's logs (API, Postgres, Auth, Storage, Edge Functions) and its status page. Locally the same services are the containers `supabase_<service>_pravah` (`docker logs supabase_rest_pravah`, `supabase_auth_pravah`, `supabase_db_pravah`, `supabase_edge_runtime_pravah`).
- **Correlation**: every event row carries `correlation_id` and `causation_id` (`public.outbox_events`), and every audit entry a `correlation_id` (`public.audit_entries`), so one request can be followed from the action through its events and handlers.
- **Who did what**: `public.audit_entries` (actor, action, subject, before/after, ip, device; append-only, ADR-0122).

Database health queries (run as a privileged role in the SQL editor, or locally with `docker exec -it supabase_db_pravah psql -U postgres`):

```sql
-- Event backlog: undispatched, parked after 10 attempts, oldest waiting
select count(*) filter (where dispatched_at is null) as undispatched,
       count(*) filter (where dispatched_at is null and attempts >= 10) as parked,
       min(created_at) filter (where dispatched_at is null) as oldest_undispatched
from public.outbox_events;

-- Queue depth and age (pgmq)
select queue_name, queue_length, newest_msg_age_sec, oldest_msg_age_sec, total_messages
from pgmq.metrics('domain_events');

-- Recent dispatch errors
select name, attempts, last_error, created_at
from public.outbox_events where last_error is not null
order by created_at desc limit 20;

-- What the database is doing, longest first
select pid, now() - query_start as running_for, state, wait_event_type, wait_event, left(query, 120) as query
from pg_stat_activity where state <> 'idle' order by running_for desc nulls last limit 20;

-- Who blocks whom
select blocked.pid as blocked_pid, blocking.pid as blocking_pid, left(blocking.query, 120) as blocking_query
from pg_stat_activity blocked
join pg_stat_activity blocking on blocking.pid = any (pg_blocking_pids(blocked.pid));
```

`pg_cancel_backend(pid)` stops a runaway query; `pg_terminate_backend(pid)` ends its session. Prefer cancel.

## 5. Playbooks

### 5.1 Bad web deploy

Promote the previous production deployment in Vercel (instant rollback), confirm the error rate drops, then fix forward on a branch. A rollback does not undo database migrations: if the new code depended on a migration, the old code must still work with the new schema (the expand/contract rule in [migrations.md](migrations.md)).

### 5.2 Bad migration

Do not edit the applied migration. Write a corrective migration and ship it through the normal path ([migrations.md](migrations.md)). Restore from backup only for data loss, and then from a point before the migration ([restore.md](restore.md)).

### 5.3 Events not flowing (vouchers, notifications, ledger postings delayed)

Events are durable in `public.outbox_events` even when the queue or the worker is down; nothing is lost while they wait. Check the backlog queries above, then the worker: the `event-worker` Edge Function and its pg_cron schedule are being built by the edge-functions item (its runbooks, `docs/runbooks/edge-functions.md` and `docs/runbooks/jobs.md`, will hold the replay and parked-message procedures). If `pgmq.list_queues()` does not list `domain_events` (for example after a restore), every state-changing SQL function fails: recreate the queue with the post-restore step in [restore.md](restore.md#5-after-every-restore).

### 5.4 Possible cross-tenant exposure or privilege leak (SEV1)

1. Identify the table, view or function and the role that reached it (PostgREST logs show the path; `/rest/v1/rpc/<name>` for functions).
2. Close it: `revoke ... from anon, authenticated` for a function, or a policy fix for a table, applied as a migration (hotfix through the normal pipeline if it is fast enough, otherwise directly in the SQL editor and then committed as a migration the same day so environments do not drift).
3. Run the audit in [security-review.md](security-review.md) section 1 against production's schema to find siblings of the same mistake.
4. Scope the exposure with logs and `audit_entries`; list affected organizations and people.
5. Start the legal clock (section 6).

### 5.5 Leaked secret

Rotate first, investigate second. Which secret decides where: Supabase API keys and JWT secret (project settings; rotating invalidates sessions and needs new app builds or environment updates), the database password, Vault and Edge Function secrets (`supabase secrets set`), payment provider keys and webhook secrets, the QR signing secret, Expo and EAS tokens, Vercel environment variables. Redeploy every consumer, then search logs for use of the old value.

### 5.6 Supabase or Vercel outage

Check the provider's status page, post a status update that names the provider, and avoid deploys until it recovers. Nothing in the repository can work around a platform outage.

## 6. Personal data and legal obligations

If personal data may have been exposed, involve the person responsible for compliance in the first hour. India's CERT-In directions (April 2022) require reporting specified cyber security incidents to CERT-In within 6 hours of noticing them, and the Digital Personal Data Protection Act requires telling the Data Protection Board and the affected people about a personal data breach. Confirm the current rules and which provisions are in force with counsel (the SPEC asks to "verify the current rules"); keep the timeline in section 7 accurate because these reports need it.

## 7. Templates

Status update:

```text
[Investigating | Identified | Monitoring | Resolved] <time IST>
What is affected: <surface, flows, share of users>
What we are doing: <one sentence>
Next update: <time>
```

Incident document and blameless postmortem:

```text
Title, severity, lead, communications, scribe
Timeline (IST and UTC): detection, key decisions, mitigation, resolution
Impact: who, what, how long; data or money affected (organizations, records, amounts)
Root cause: the technical cause and the conditions that let it reach production
What went well / what did not
Action items: owner, due date, tracking issue (tests, alerts, runbook changes)
```

Write the postmortem within five working days of a SEV1 or SEV2 and add what you learned to the runbook that would have helped.
