# Security review

A repeatable review of Pravah's security posture: run it before every release that adds tables, SQL functions, routes or providers, before launch (the OWASP Top 10 pass in [launch-checklist.md](../launch-checklist.md)), and quarterly. Record the findings in the launch checklist and open one issue per finding.

## 1. Database audit (automated, 5 minutes)

The database is the last line of defence: RLS on every table (ADR-0006), permission checks inside `security definer` functions (ADR-0005), and grants that keep worker functions away from end users. Audit a database that has **Supabase's default privileges**, because they are what production has. On a Supabase database, objects that `postgres` creates in `public` are granted to `anon`, `authenticated` and `service_role` automatically (read from `pg_default_acl` of the local stack: tables `arwdDxtm`, functions `EXECUTE`, sequences `rwU`). The throwaway databases of `scripts/db-test.sh` do not have these default grants, so pgTAP alone can pass while production is exposed.

Build the audit database from the committed migrations and add the default grants first (never touches the main `postgres` database):

```bash
C=supabase_db_pravah; DB=pravah_security_audit_$$
P=(docker exec -i -e PGOPTIONS='-c client_min_messages=warning' "$C" psql -U postgres -v ON_ERROR_STOP=1 -q)
"${P[@]}" -c "create database $DB"
"${P[@]}" -d "$DB" -c "alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;"
"${P[@]}" -d "$DB" -o /dev/null < supabase/test-harness/auth-stub.sql
for f in $(git ls-tree --name-only HEAD supabase/migrations/ | grep '\.sql$' | sort); do git show "HEAD:$f" | "${P[@]}" -d "$DB" -o /dev/null; done
"${P[@]}" -d "$DB" -At -F ' | ' < audit.sql     # the queries below, saved as audit.sql
docker exec "$C" psql -U postgres -q -c "drop database $DB with (force)"
```

`audit.sql`:

```sql
\echo '-- 1. public tables without RLS (expected: none)'
select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity order by 1;
\echo '-- 2. tables with RLS and no policy: deny-all for API roles (expected: worker-only tables)'
select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
  and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)
order by 1;
\echo '-- 3. table privileges held by anon (expected: none on tenant tables)'
select table_name, string_agg(privilege_type, ',' order by privilege_type)
from information_schema.role_table_grants
where grantee = 'anon' and table_schema = 'public' group by table_name order by 1;
\echo '-- 4. policies that apply to anon or public (expected: public reference data only)'
select tablename, policyname, cmd, roles from pg_policies
where schemaname = 'public' and (roles @> array['anon']::name[] or roles @> array['public']::name[]) order by 1, 2;
\echo '-- 5. security definer functions in public that anon can execute, with the guard they start with'
select p.oid::regprocedure,
       coalesce(substring(pg_get_functiondef(p.oid) from '(app\.[a-z_]+\([^;]*\))'), '-') as first_app_call,
       pg_get_functiondef(p.oid) ~* 'auth\.uid\(\)' as reads_auth_uid
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')
order by 1;
\echo '-- 6. security definer functions without a pinned search_path (expected: none)'
select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'app') and p.prosecdef
  and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
order by 1;
\echo '-- 7. views and their invoker setting (a view owned by postgres bypasses RLS unless security_invoker)'
select c.relname, coalesce(array_to_string(c.reloptions, ','), '') as options,
       has_table_privilege('anon', c.oid, 'select') as anon_select
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('v', 'm') order by 1;
```

How to read section 5: every function listed is reachable by anyone holding the public anon key, through PostgREST (`POST /rest/v1/rpc/<name>`), because `public` is an exposed API schema (`[api] schemas` in `supabase/config.toml`). Each one must either be public by design (returns public fields only) or start with a guard: `auth.uid()` ownership, `app.org_require_permission(...)`, `app.billing_can_manage(...)`, `app.billing_is_admin_or_service()`, `app.identity_require_user()`, `app.is_platform_admin()`. A worker function (called by the event worker or a job with the service role) must not be listed at all: revoke it **by name** from `anon` and `authenticated`, because `revoke ... from public` does not remove Supabase's direct grants.

```sql
revoke execute on function public.<name>(<argument types>) from public, anon, authenticated;
grant execute on function public.<name>(<argument types>) to service_role;
```

### Results on 2026-10-26 (commit `528b165`, twelve migrations: foundation to inventory)

| Check | Result |
| --- | --- |
| 1. Tables without RLS | none (75 of 75 tables have RLS) |
| 2. RLS without policies | `document_sequences`, `idempotency_keys`, `notification_deliveries`, `outbox_events`, `processed_events`: worker-only, as intended |
| 3. `anon` table privileges | 46 tables keep Supabase's default `anon` grants: 35 from the foundation, identity-access, organizations, billing-plans, notifications and catalog (for example `organizations`, `organization_members`, `platform_admins`, `outbox_events`, `products`, `subscriptions`) and all 11 inventory tables (`stock_levels`, `stock_movements`, `batches`, ...). RLS has no `anon` policy on them, so no row is readable or writable through the API, but the grants are wider than the binding rule ("`revoke all on public.<table> from anon` for every tenant table", `docs/handoff/agent-rules.md`). Customers, files, audit (select only), tax and accounting tables are already revoked |
| 4. Policies for `anon` | `plans`, `plan_features`, `plan_limits`, `hsn_master`, `gst_rate_schedule`: select only, public reference data |
| 5. Definer functions callable by `anon` | 62 in `public` (exposed through PostgREST) and 11 helpers in `app` (not an API schema; `app.next_document_number` and `app.idempotency_store` among them, worth revoking for defence in depth). In `public`, all are guarded or public by design (`org_slug_available`, `org_public_profile`, `files_public_ref`, `tax_rate_for`, `tax_suggest_hsn`, `inventory_public_availability`; the two `handle_*` trigger functions cannot be called through the API) **except 10 worker functions with no caller check** (below) |
| 6. Unpinned `search_path` | none (231 definer functions) |
| 7. Views | none in `public` |

The ten unguarded worker functions (first found at commit `f7d83a2`, unchanged at `528b165`), confirmed with a read-only `has_function_privilege` query on the running local stack's own database as well:

| Function | Module | What an anonymous caller can do |
| --- | --- | --- |
| `notifications_user_contacts(uuid[])` | notifications | read the email, phone, locale and time zone of any user id |
| `identity_due_deletions(timestamptz, integer)` | identity-access | read whole `user_profiles` rows of users awaiting deletion |
| `notifications_due(timestamptz, integer)` | notifications | read due notification rows (titles, bodies, user ids) |
| `notifications_enqueue(...)` | notifications | write a notification, with deliveries, to any user's inbox and devices |
| `org_set_verified(uuid, timestamptz)` | organizations | mark any organization verified (the public trust badge) |
| `org_set_plan_code(uuid, text)` | organizations | change any organization's `plan_code` |
| `notifications_user_by_contact(text, text)` | notifications | learn whether an email or phone has an account, and its user id |
| `notifications_member_user_ids(uuid, text)` | notifications | list the user ids of an organization's members holding a permission |
| `notifications_customer_users(uuid[])` | notifications | map customer ids to platform user ids |
| `identity_finalize_deletion(uuid)` | identity-access | run an overdue account deletion early in the worker's place |

The migrations revoke these from `public` only. They are launch blockers (OWASP A01 in the launch checklist); the fix is the two statements above in each owning module's migration, plus a pgTAP test that grants `execute` to `anon` and `authenticated` first (simulating the default privileges, as `supabase/tests/tax.sql` and `supabase/tests/audit.sql` do) and then asserts they are gone.

## 2. Tests that must pass

```bash
pnpm test:db                                   # every migration and pgTAP file in one throwaway database
bash scripts/db-test.sh <module>               # one module
pnpm --filter @pravah/<module> test            # unit, property and contract tests
```

Every table needs a pgTAP isolation test (organization A cannot select, insert or update organization B's rows) and every SQL function a permission-failure test (HANDOFF section 8, questions 2 and 3).

## 3. Code review checklist

For each change, answer yes to all:

1. **Access control.** The use case calls `requirePermission` / `requireOrganization` / `requireActor` (kernel `ActorContext`) and RLS or the SQL function checks again. No user path uses a service-role client; the files module's split clients are the pattern (ADR-0121).
2. **Input.** Every boundary input is parsed with the module's Zod contract (`src/contracts`); SQL functions validate again and raise `CODE: message`.
3. **SQL.** Dynamic SQL uses `format('%I', ...)` or `execute ... using`, never string concatenation of input. New functions are `security definer`, `set search_path = public`, guarded, and revoked by name (section 1).
4. **Tenancy.** References to catalog and customers rows use composite same-organization foreign keys (`(organization_id, <x>_id)`); keyset cursors use a unique tiebreaker.
5. **Public data.** Anonymous reads go through dedicated public tables, masked columns or definer functions returning public fields only (`files_public_ref`, `org_public_profile`, `tax_rate_for`), never a tenant table.
6. **Secrets.** Nothing secret in code, logs, URLs or `NEXT_PUBLIC_*` / `EXPO_PUBLIC_*` variables; new variables are added to the app's `.env.example` and validated at startup.
7. **Randomness and money.** No `Math.random` (use `RandomnessSource`); money is kernel `Money` / `*_minor bigint`.
8. **Events.** Handlers are idempotent per event id; worker-side functions are granted to `service_role` only.

## 4. Supply chain and secrets

- CI runs `pnpm audit --audit-level=high --prod` and installs with `--frozen-lockfile` (`.github/workflows/ci.yml`). Review new dependencies in the pull request; the SPEC requires an ADR for any library outside the fixed stack.
- Look for committed secrets before a release (the pattern list covers Razorpay live keys, PEM keys and Supabase JWTs):

  ```bash
  git grep -n -I -E 'rzp_live_[A-Za-z0-9]+|-----BEGIN [A-Z ]*PRIVATE KEY-----|eyJhbGciOiJIUzI1NiIs[A-Za-z0-9._-]{40,}' -- . ':!pnpm-lock.yaml'
  ```

  Local Supabase keys printed by `pnpm db:start` are well-known development values, but keep them in `.env.local` (ignored by git) all the same. `.gitignore` already excludes `.env*` (except `.env.example`), `*.pem`, `*.p12`, `*.p8`, `*.key`, `*.jks`, `*.keystore` and service-account JSON files.
- If a secret leaks, follow [incidents.md](incidents.md) (rotate first, then investigate).

## 5. Application checks still to add

These depend on items that are being built; check them when they land and record the result in the launch checklist:

- Web: security headers and a nonce-based Content-Security-Policy (web shell brief, `proxy.ts`), checked by its Playwright smoke spec; session cookies through `@supabase/ssr`.
- Web and mobile: env validation at startup that fails fast; no service-role key in any client bundle (search the built output for the key's prefix).
- Rate limits and CAPTCHA on claims, code validation and search (SPEC "Security"); today only Supabase Auth's limits (`[auth.rate_limit]` in `supabase/config.toml`) and the customers link-verification limit (three starts per rolling hour) exist, and `[auth.captcha]` is not enabled.
- Payment webhooks: signature verification on the raw body before any state change (payments module, edge functions).
- Mobile: tokens in SecureStore (ADR-0013).
