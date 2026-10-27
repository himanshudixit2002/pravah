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

### Edge Function secrets

Set with `supabase secrets set`: `APP_ENV`, `LOG_LEVEL`, `JOB_SECRET`, `QR_SIGNING_SECRET`, `PUSH_PROVIDER`, `EMAIL_PROVIDER`, `SMS_PROVIDER`, `WHATSAPP_PROVIDER` (all providers `mock`). The platform injects `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_DB_URL`. The functions are not deployed yet.

### Vault secrets for pg_cron

`pravah_functions_url` (the project's `/functions/v1` URL), `pravah_functions_auth` (the anon JWT the gateway verifies) and `pravah_job_secret` (equal to `JOB_SECRET`) exist. `supabase/seed/cron.sql` has not been run against the hosted database: run it once the functions are deployed, or pg_cron will call functions that do not exist.

### Auth

Site URL `https://pravah-gamma.vercel.app`. Allowed redirects: the production domain, preview deployments (`https://pravah-*-himanshudixitchatgpt-1417.vercel.app/**`), `http://localhost:3000/**`, `http://127.0.0.1:3000/**` and the mobile scheme `pravah://**`. Phone sign-in stays off until an SMS provider is configured, and email uses Supabase's rate-limited built-in sender until SMTP is set.

## Vercel

| Setting | Value |
| --- | --- |
| Project | `pravah` (`prj_WdprdDKTjgPsKMfcziMjz43OVHJa`), team `himanshudixitchatgpt-1417` |
| Root directory | `apps/web` (framework Next.js, Node 24.x) |
| Production domain | `https://pravah-gamma.vercel.app` |
| Git | not connected; nothing deployed yet |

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

Deploy once `bash scripts/status.sh web` passes: `vercel deploy --prod` from the repository root, or connect the GitHub repository in the Vercel dashboard for automatic deploys.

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
2. Bundle and deploy the Edge Functions (`bash supabase/functions/_build/check.sh`, then `pnpm exec supabase functions deploy`), then run `supabase/seed/cron.sql` against the hosted database.
3. Deploy the web app and check sign-in, onboarding and a public storefront on the production domain.
