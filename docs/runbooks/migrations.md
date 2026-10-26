# Database migrations

How schema changes are written, tested and applied. The rules come from `docs/CONVENTIONS.md` section 7, ADR-0005 and ADR-0006 and the binding lessons in `docs/handoff/agent-rules.md`; this runbook turns them into steps.

## 1. Files and order

- Migrations live in `supabase/migrations/` and apply in filename order. The 14-digit prefix encodes the dependency wave, not a date: `20261021000001_foundation.sql`, then wave 1 from `20261021010100_identity-access.sql` to `20261021011000_accounting.sql`, wave 2 from `20261021020100` (inventory), wave 3 from `20261021030100` (orders-fulfillment), and `20261021040100_jobs.sql` is reserved for the scheduled-jobs helpers of the edge-functions item. The prefix of every module is in [docs/modules/README.md](../modules/README.md).
- A file must end in `_<module>.sql`: that suffix is how `scripts/db-test.sh` finds a module's own files (a module may have several; the last one decides which committed migrations are applied before its tests).
- Each module owns its migration file(s) and its pgTAP file `supabase/tests/<module>.sql`; it never edits another module's migration.
- History: Supabase records applied versions in `supabase_migrations.schema_migrations`. `supabase db push` applies only versions that are not recorded yet, so **an edited file whose version is already recorded is never re-applied**.

## 2. What a migration must contain

Checklist (reviewers check every item):

1. Tables with the standard columns (`organization_id`, `created_at`, `updated_at`, `created_by`, `updated_by`, `version` where editable, `deleted_at` for master data), money as `<name>_minor bigint` + `currency char(3)`, quantities as `quantity_scaled bigint`.
2. `select app.add_standard_triggers('public.<table>');` per table (or a documented exception, like the append-only `audit_entries`).
3. `alter table ... enable row level security;` and policies built from `app.is_member`, `app.has_permission`, `app.has_branch_access` or `auth.uid()` ownership. Deny by default.
4. `revoke all on public.<table> from anon;` for every tenant table: Supabase's default privileges grant `anon` everything on new tables (see [security-review.md](security-review.md)). Public data reaches `anon` only through dedicated public tables, masked columns or definer functions returning public fields.
5. An index for every query path, with `-- explain:` comments on non-obvious ones; keyset cursors on a unique tiebreaker such as `(created_at, id)`.
6. Same-organization composite foreign keys when referencing catalog or customers rows: `(organization_id, <x>_id)`.
7. SQL functions for atomic and multi-table writes: `security definer`, `set search_path = public`, a permission check (`app.has_permission` or the module's guard helper), events through `app.append_event(...)` in the same transaction, errors as `raise exception 'CODE: message'`.
8. Grants by name: `revoke execute on function public.<fn>(<args>) from public, anon, authenticated;` then `grant execute ... to authenticated` (user-facing, guarded) or `to service_role` (worker). Revoking from `public` alone is not enough on Supabase.
9. New permission keys inserted into `public.permissions`.
10. pgTAP: isolation for every table (organization A cannot select, insert or update organization B's rows), happy path, permission failure and invariants for every function, an exact `select plan(n)`.

## 3. Test a migration locally

```bash
bash scripts/db-test.sh <module>                       # throwaway database: committed migrations up to <module>, plus its own file
DB_TEST_WITH=inventory,sales bash scripts/db-test.sh payments   # also apply uncommitted dependencies
pnpm test:db                                           # every migration and every pgTAP file
```

`scripts/db-test.sh` creates `pravah_test_<module>_<pid>` in the `supabase_db_pravah` container, applies `supabase/test-harness/auth-stub.sql` (a minimal `auth` schema), the migrations and `supabase/seed/test-helpers.sql`, runs the pgTAP file and drops the database. It fails on any `not ok`, on a stale `plan(n)` and on a missing plan line. It never touches the main `postgres` database, so it is safe while others use the stack. Its databases do not carry Supabase's default privileges: grant tests must simulate them (`supabase/tests/tax.sql` and `supabase/tests/audit.sql` show how).

Then apply it to your local stack:

```bash
pnpm exec supabase migration up --local     # new files only (versions not yet recorded locally)
pnpm db:reset                               # after editing an applied file: rebuilds the local database (all local data is lost)
pnpm exec supabase db lint --local --level warning
pnpm db:types                               # regenerate packages/db-types/src/database.types.ts
```

Do not run `pnpm db:reset` while someone else is using the same stack.

## 4. Before launch vs after launch

- **Until the first production deploy** the per-module files are still edited in place when a module is fixed (the accounting migration was rewritten this way before commit `fc3596d`). That is only safe for databases rebuilt from scratch: local stacks (`pnpm db:reset`) and throwaway test databases. A shared staging project that already recorded the version will not see the edit: reset or recreate staging after such an edit.
- **After a version is applied to staging or production, never edit it.** Add a new file `<prefix>_<module>.sql` whose prefix sorts after every version already applied, for example the current UTC time (`20261102093000_organizations.sql`), and give it its own pgTAP assertions. `supabase db push` refuses local files that sort before the last applied version unless it is given `--include-all`, so do not squeeze a fix into the module's old wave range.

## 5. Apply to staging and production

Staging is automatic: on every push to `main`, the CI job `migrations-deploy` (`.github/workflows/ci.yml`) runs after the `quality` and `database` jobs, links the staging project (`SUPABASE_STAGING_PROJECT_REF`) and runs `supabase db push` with `SUPABASE_ACCESS_TOKEN` and `SUPABASE_STAGING_DB_PASSWORD` from the `staging` environment's secrets.

Production has no CI job yet. Promote a commit that is green on staging, from a trusted machine:

```bash
export SUPABASE_ACCESS_TOKEN=...          # personal access token with access to the project
export SUPABASE_DB_PASSWORD=...           # production database password
pnpm exec supabase link --project-ref "$PROD_PROJECT_REF"
pnpm exec supabase migration list --linked          # local versus remote history
pnpm exec supabase db push --linked --dry-run       # what would run
pnpm exec supabase db push --linked
```

`supabase db push` also updates Vault secrets declared in `supabase/config.toml` unless `--skip-vault` is given; the file declares none today. Add a production job with a required reviewer (a GitHub environment with protection rules) before launch, so production follows the same reviewed path as staging (SPEC: "database migrations applied through CI after review").

## 6. Zero-downtime changes (expand and contract)

Web, mobile and Edge Functions deploy separately from the database, and old mobile builds stay in use for weeks, so every migration must work with the code that is already deployed:

1. **Expand**: add tables, nullable columns or columns with defaults, new functions (new names or new signatures), new policies. Never rename or drop in the same release.
2. **Migrate**: deploy code that writes both shapes and reads the new one; backfill in batches from a job or a separate migration.
3. **Contract**: once no deployed client uses the old shape (check the mobile versions still in use), drop it in a later migration.

Long locks hurt: adding a `not null` constraint or a foreign key to a large table, or rewriting it, blocks writes. Try such migrations on staging with production-like volumes first and schedule them for low traffic.

## 7. When it goes wrong

- **A migration failed half way on a remote project**: read the error in the CLI output, fix forward with a new migration, and if the history table disagrees with reality, repair it explicitly: `pnpm exec supabase migration repair --status applied <version> --linked` (or `--status reverted`).
- **A migration did damage**: there are no down migrations; write a corrective migration. Restore only for data loss ([restore.md](restore.md)), and follow [incidents.md](incidents.md).
- **Extensions**: `pgmq`, `pg_cron` and `pg_net` are created inside exception handlers in the foundation migration, so throwaway databases without them still migrate; `app.append_event` publishes to the queue only when `pgmq` exists.
