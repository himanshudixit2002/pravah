# Deploys

How a commit reaches staging and production. Status on 2026-10-26: database migrations to staging are automated by CI; production migrations, Edge Functions and pg_cron schedules are manual steps written down here; the web app deploys through Vercel's Git integration, which is configured in the Vercel dashboard rather than in this repository; the mobile app ships through EAS ([mobile-release.md](mobile-release.md)).

## 1. Environments

| Environment | Supabase | Web | Mobile |
| --- | --- | --- | --- |
| local | `pnpm db:start` (Docker; [local-development.md](local-development.md)) | `pnpm --filter @pravah/web dev` | Expo dev client |
| staging | project `pravah-staging`; its ref is the CI secret `SUPABASE_STAGING_PROJECT_REF` | Vercel preview deployments | EAS `preview` profile |
| production | project `pravah-prod` | Vercel production | EAS `production` profile, Play Store, EAS Update |

The project names come from `docs/HLD.md` section 7. Each environment has its own keys; each app lists its variables in its `.env.example` (the web app's arrives with its shell), and the SPEC requires the apps to validate them with Zod at startup.

## 2. What ships where

| Part | Source | How it deploys | Automated |
| --- | --- | --- | --- |
| Database schema | `supabase/migrations/*.sql` | `supabase db push` | staging only: CI job `migrations-deploy` on `main` ([migrations.md](migrations.md)) |
| Edge Functions | `supabase/functions/<name>/` | `supabase functions deploy` | no; the functions are being built (edge-functions item) and none is committed yet |
| Scheduled jobs | `supabase/seed/cron.sql` (pg_cron calling the functions through pg_net) | run the file against the environment's database | no; the file holds no schedules yet |
| Function secrets | your secret manager | `supabase secrets set --env-file <file> --project-ref <ref>` | no |
| Web app | `apps/web` | Vercel Git integration: a preview per pull request, production from `main` | by Vercel |
| Mobile app | `apps/mobile` | EAS Build, Play Console, EAS Update | no ([mobile-release.md](mobile-release.md)) |

## 3. Release order

Always deploy in this order, so that each step works with what is already live (expand and contract, [migrations.md](migrations.md) section 6):

1. **Merge to `main` with CI green.** `.github/workflows/ci.yml` runs `quality` (frozen install, `pnpm audit --audit-level=high --prod`, format check, typecheck, lint, unit tests, `pnpm todo:collect -- --check`), `database` (`supabase start`, `supabase db lint --level warning`, `supabase test db`), `build-web` (build, bundle budget, Lighthouse, the last one not yet blocking), `e2e-web` and `mobile` (`export:check`).
2. **Staging database.** `migrations-deploy` applies new migrations to staging automatically after `quality` and `database` pass.
3. **Staging functions, secrets and schedules** (sections 5 and 6), then check the staging web deployment and a preview mobile build against staging.
4. **Production database** (section 4).
5. **Production functions, secrets and schedules.**
6. **Production web**: promote in Vercel (section 7).
7. **Mobile**: store build or EAS Update ([mobile-release.md](mobile-release.md)). JavaScript-only fixes can go over the air; anything that changes native code needs a store build.

## 4. Production database

```bash
export SUPABASE_ACCESS_TOKEN=...      # personal access token
export SUPABASE_DB_PASSWORD=...       # production database password
pnpm exec supabase link --project-ref "$PROD_PROJECT_REF"
pnpm exec supabase migration list --linked
pnpm exec supabase db push --linked --dry-run
pnpm exec supabase db push --linked
```

Before launch, replace this manual step with a CI job that mirrors `migrations-deploy` and uses a protected `production` environment with a required reviewer.

## 5. Edge Functions and secrets

```bash
pnpm exec supabase secrets set --env-file ./functions.prod.env --project-ref "$PROD_PROJECT_REF"
pnpm exec supabase functions deploy --project-ref "$PROD_PROJECT_REF"            # every function
pnpm exec supabase functions deploy <name> --project-ref "$PROD_PROJECT_REF"     # one function
```

Keep the env file outside the repository. `--no-verify-jwt` is only for functions that authenticate their callers another way: per the edge-functions brief, the payment webhook will check the provider's signature and the scheduled jobs a shared secret header; that item documents its functions in `docs/runbooks/edge-functions.md` and `docs/runbooks/jobs.md`. To roll back a function, deploy it again from the previous commit.

## 6. Scheduled jobs (pg_cron)

`supabase/config.toml` loads `supabase/seed/cron.sql` locally (it is the last of the seed files). `supabase db push` does not run seed files unless given `--include-seed`, which would also load the pgTAP test helpers and the demo data, so after the functions of a release are deployed, run the cron file alone against each environment's database with any `psql` 17 client; the one in the local database container works for remote hosts too:

```bash
docker exec -i supabase_db_pravah psql "$PROD_DB_URL" -v ON_ERROR_STOP=1 < supabase/seed/cron.sql
```

Then check the schedules with `select jobname, schedule, active from cron.job;`. Today the file holds only comments: the schedules, the job secret in Vault and their idempotent re-registration arrive with the edge-functions item.

## 7. Web app (Vercel)

- Project settings: root directory `apps/web`, Next.js framework, and a Node.js version that satisfies the root `engines.node` (`>=22`; `.nvmrc` pins 26 for development). Vercel detects pnpm from `pnpm-lock.yaml`; to build with exactly the pnpm of the root `packageManager` field (11.15.0), enable Corepack for the project (Vercel's `ENABLE_EXPERIMENTAL_COREPACK=1` variable) and check the build log. Set every variable of `apps/web/.env.example` per environment (Preview uses staging values, Production uses production values); never put a service-role key in a `NEXT_PUBLIC_*` variable.
- Previews: every pull request gets a deployment; review it against staging.
- Production: merging to `main` deploys, or promote a checked preview.
- Rollback: promote the previous production deployment (instant rollback). It does not touch the database, which is why migrations must stay backward compatible.

## 8. Checklists

Before a production release:

- [ ] CI green on the commit; the same commit is on staging and was smoke-tested there.
- [ ] Migrations reviewed for locks and backward compatibility; `db push --dry-run` lists only the expected files.
- [ ] New environment variables exist in Vercel, EAS and Supabase secrets for production.
- [ ] Database audit from [security-review.md](security-review.md) section 1 shows no new findings.
- [ ] Someone who can roll back is available for the next hour.

After it:

- [ ] `supabase migration list --linked` shows every version applied.
- [ ] Web smoke test: home, sign-in, one dashboard page, one public storefront.
- [ ] Event backlog query from [incidents.md](incidents.md) section 4 shows the queue draining.
- [ ] Note the release (commit, time, migrations) in the team channel.

## 9. Rollback

| Part | How |
| --- | --- |
| Web | Promote the previous Vercel deployment |
| Edge Function | `supabase functions deploy <name>` from the previous commit |
| Schedule | `select cron.unschedule('<job name>');`, or re-run the previous `cron.sql` |
| Database | No down migrations: ship a corrective migration; restore only for data loss ([restore.md](restore.md)) |
| Mobile | Republish the previous EAS Update to the channel; a native regression needs a new store build ([mobile-release.md](mobile-release.md)) |
