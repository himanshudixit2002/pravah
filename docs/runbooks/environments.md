# Environments and where their settings live

Pravah runs in three places: the local stack on a developer's Mac, a hosted Supabase project and a Vercel project. This runbook records how the hosted ones are configured and where every secret is kept. It holds names only, never values.

## Local development

`pnpm db:start` runs the whole Supabase stack in Docker (Colima). `apps/web/.env.local`, `apps/mobile/.env.local` and `supabase/functions/.env` point at it and are never committed. See [local-development.md](./local-development.md).

## Hosted Supabase

| Setting | Value |
| --- | --- |
| Project | `pravah`, ref `ejvvyjpkkcroqxkjzxeb` |
| Organization | Watch |
| Region | `ap-south-1` (Mumbai) |
| Dashboard | https://supabase.com/dashboard/project/ejvvyjpkkcroqxkjzxeb |
| API URL | `https://ejvvyjpkkcroqxkjzxeb.supabase.co` |
| Database password | macOS Keychain, service `pravah-supabase-db-password` |

The repository is linked (`supabase/.temp/project-ref`, gitignored). Read the API keys with `pnpm exec supabase projects api-keys --project-ref ejvvyjpkkcroqxkjzxeb`.

### Schema

On 2026-10-27 the 16 committed migrations (foundation through platform-admin) were pushed. Modules still being built (sales, payments, orders-fulfillment, rewards, engagement, reviews) are not in the hosted database yet; their migrations have earlier timestamps than some pushed ones, so push them with `--include-all`.

Never run `supabase db push` from a working tree that holds uncommitted migrations: it pushes every file in `supabase/migrations`. Push from a clean copy of the committed migrations instead:

```bash
W=$(mktemp -d); mkdir -p "$W/supabase/migrations"
git show HEAD:supabase/config.toml > "$W/supabase/config.toml"
for f in $(git ls-files supabase/migrations); do git show "HEAD:$f" > "$W/$f"; done
export SUPABASE_DB_PASSWORD=$(security find-generic-password -s pravah-supabase-db-password -w)
pnpm exec supabase link --project-ref ejvvyjpkkcroqxkjzxeb --workdir "$W"
pnpm exec supabase db push --workdir "$W" --include-all
```

After every push, audit anonymous access against the hosted database with the same queries as `scripts/audit-grants.sh`.

### Edge Functions

Set with `supabase secrets set`: `APP_ENV`, `LOG_LEVEL`, `JOB_SECRET`, `QR_SIGNING_SECRET`, `PUSH_PROVIDER`, `EMAIL_PROVIDER`, `SMS_PROVIDER`, `WHATSAPP_PROVIDER` (all providers `mock`). The platform injects `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_DB_URL`. `JOB_SECRET` lives in the Keychain as `pravah-job-secret`; it was rotated on 2026-10-27 after a test printed it, so the Keychain, the function secret and the Vault entry hold the new value.

`event-worker` and `scheduled` were deployed on 2026-10-27 from a clean export of commit 31d82d8 (committed module code only). Deploy with server-side bundling, because Colima shares only the home folder with Docker:

```bash
bash supabase/functions/_build/check.sh   # typecheck, lint, tests and the bundles in _dist
pnpm exec supabase functions deploy event-worker scheduled --project-ref ejvvyjpkkcroqxkjzxeb --use-api
```

Checked live: a request without or with a wrong `X-Job-Secret` gets 401; with the secret the worker drains the queue and `push_receipts` and `audit_retention` succeed.

### Vault secrets for pg_cron

`pravah_functions_url` (the project's `/functions/v1` URL), `pravah_functions_auth` (the anon JWT the gateway verifies) and `pravah_job_secret` (equal to `JOB_SECRET`) exist. `supabase/seed/cron.sql` ran on 2026-10-27: 17 schedules (the event worker every 10 seconds and 16 jobs); in the first 10 minutes 84 runs succeeded and the functions answered HTTP 200. Rerun it after registering new jobs.

### Auth

Site URL `https://pravah-gamma.vercel.app`. Allowed redirects: the production domain, preview deployments (`https://pravah-*-himanshudixitchatgpt-1417.vercel.app/**`), `http://localhost:3000/**`, `http://127.0.0.1:3000/**` and the mobile scheme `pravah://**`. Phone sign-in stays off until an SMS provider is configured, and email uses Supabase's rate-limited built-in sender until SMTP is set.

## Vercel

| Setting | Value |
| --- | --- |
| Project | `pravah` (`prj_WdprdDKTjgPsKMfcziMjz43OVHJa`), team `himanshudixitchatgpt-1417` |
| Root directory | `apps/web` (framework Next.js, Node 24.x) |
| Production domain | `https://pravah-gamma.vercel.app` |
| Git | not connected; deploys come from the CLI |

The repository root is linked (`.vercel/`, gitignored). Environment variables, all set for production and preview:

| Variable | Production | Preview |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | hosted project | hosted project |
| `SUPABASE_SERVICE_ROLE_KEY` | sensitive | sensitive |
| `NEXT_PUBLIC_APP_URL` | production domain | production domain |
| `APP_ENV` | `production` | `staging` |
| `QR_SIGNING_SECRET` | sensitive, Keychain `pravah-qr-signing-secret-production` | sensitive, Keychain `pravah-qr-signing-secret-preview` |
| `NEXT_PUBLIC_DEFAULT_LOCALE` | `en-IN` | `en-IN` |
| `PAYMENT_PROVIDER`, `PUSH_PROVIDER`, `EMAIL_PROVIDER`, `SMS_PROVIDER`, `WHATSAPP_PROVIDER`, `ANALYTICS_PROVIDER` | `mock` | `mock` |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1` (Vercel uses pnpm 11 from `packageManager`) | `1` |

Development-target variables are deliberately unset: local development uses the local stack, so do not run `vercel env pull` over `apps/web/.env.local`.

Vercel builds with `turbo run build`, and Turborepo passes a task only the environment variables it declares, so `apps/web/turbo.json` lists every variable the web build reads; add new ones there. The root `postinstall` generates the design tokens (`packages/design-tokens/dist`, gitignored), which the web and mobile builds import.

**First deploy (2026-10-27).** The web items are not committed yet, so production was built from a local snapshot: commit 31d82d8 plus the working-tree `apps/web`, minus the areas that did not typecheck (campaigns and rewards, admin pages, sales, POS, orders and customers, purchasing, public draws). It passed `next build` locally and on Vercel. Checked live: public pages, pricing (plans read from the hosted database), the health route (database reachable), sign-in redirects for `/app`, `/account` and `/admin`, and the security headers. Redeploy from git (`vercel deploy --prod` from a clean checkout, or by connecting the GitHub repository) once the web items are committed.

## Mobile

`apps/mobile/.env.production.local` (gitignored) points release builds made on this Mac (`expo export`) at the hosted project. EAS cloud builds need the same `EXPO_PUBLIC_*` values as EAS environment variables (`eas env:create`) once the EAS CLI is logged in.

## Not configured yet

These need accounts or keys the project does not have yet; every one has a working mock adapter until then:

- Razorpay (`PAYMENT_PROVIDER=razorpay` plus `RAZORPAY_*`).
- Expo push (`PUSH_PROVIDER=expo`, `EXPO_ACCESS_TOKEN`) and the EAS project id.
- An SMS provider for phone OTP, and SMTP for email.
- Sentry, Cloudflare Turnstile and a custom domain.

## Remaining deployment steps

1. When every module is committed and `pnpm test:db` passes, push the remaining migrations (above) and rerun the anonymous-access audit.
2. Redeploy the Edge Functions with every module registered, and rerun `supabase/seed/cron.sql`.
3. Redeploy the web app from git with every web item committed, and check sign-in, onboarding and a public storefront on the production domain.
