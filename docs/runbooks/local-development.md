# Local development

Everything runs on one machine with zero real keys: Postgres, Auth, Storage, Realtime and the Edge runtime come from the Supabase CLI in Docker, and every external service sits behind a port with a mock adapter. This page covers the stack as it exists on 2026-10-26: the backend modules, migrations and tests. The web and mobile apps are still being built; their READMEs (`apps/web/README.md`, `apps/mobile/README.md`) describe how to run them once their shells land.

## 1. Prerequisites

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | 26 (`.nvmrc`); at least 22 (`engines` in `package.json`) | `nvm use` or `fnm use` picks up `.nvmrc` |
| pnpm | 11.15.0 (`packageManager` in `package.json`) | `corepack enable` installs the pinned version |
| Docker | any runtime the Supabase CLI supports | this project's Mac uses Colima; Docker Desktop also works |
| Supabase CLI | 2.121 | a dev dependency: use `pnpm exec supabase ...` or the `pnpm db:*` scripts, no global install |

With Colima, give the VM enough room for the Supabase containers:

```bash
colima status || colima start --cpu 4 --memory 6 --disk 40
```

## 2. First start

```bash
pnpm install
pnpm db:start
```

`pnpm db:start` runs `supabase start`. The first run downloads the Supabase images (several gigabytes; this is what makes the first start slow), creates the `supabase_*_pravah` containers, and on a fresh database applies every migration in `supabase/migrations` in filename order, then the seed files listed under `[db.seed]` in `supabase/config.toml`: `seed/test-helpers.sql` (pgTAP helpers), `seed/seed.sql` (the demo data, still empty: item 18 of `docs/HANDOFF.md`) and `seed/cron.sql` (the pg_cron schedules, still empty: edge-functions item). It ends by printing the URLs and keys.

If it fails with "container is not ready", wait half a minute and run it again: the database was still starting. `docker ps` should list the containers as healthy.

## 3. What runs where

| Service | Address | Notes |
| --- | --- | --- |
| API gateway | http://127.0.0.1:54321 | REST `/rest/v1`, Auth `/auth/v1`, Storage `/storage/v1`, Realtime, Edge Functions `/functions/v1` |
| Postgres | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` | container `supabase_db_pravah`; `psql` is inside it, not on the Mac |
| Studio | http://127.0.0.1:54323 | tables, SQL editor, auth users |
| Mailpit | http://127.0.0.1:54324 | every email Auth sends locally lands here |
| Edge runtime inspector | port 8083 | Chrome DevTools for functions (`[edge_runtime]`, policy `oneshot`) |

`pnpm exec supabase status` prints the same addresses and the local anon and service-role keys at any time. They are fixed development values; keep them in `.env.local` files (ignored by git), never in code. `apps/mobile/.env.example` lists the mobile variables; the web app's `.env.example` arrives with the web shell.

Sign-in: `[auth.sms.test_otp]` in `supabase/config.toml` maps five test phone numbers (`919876543210` to `919876543212`, `919000000001`, `919000000002`) to the code `123456`. Phone sign-in only works once an SMS provider is enabled in `supabase/config.toml` (HANDOFF section 9 explains the fix); email sign-ins work out of the box and their mails appear in Mailpit. There are no demo accounts until the seed item lands.

## 4. Everyday commands

| Command | What it does |
| --- | --- |
| `pnpm --filter @pravah/<pkg> typecheck` / `lint` / `test` | one package, for example `@pravah/tax` |
| `pnpm typecheck` / `pnpm lint` / `pnpm test` | the whole monorepo through Turborepo (slow; packages under construction may fail) |
| `bash scripts/db-test.sh <module>` | that module's pgTAP tests in a throwaway database ([migrations.md](migrations.md) section 3) |
| `pnpm test:db` | every migration and pgTAP file in one throwaway database |
| `bash scripts/status.sh --quick` | per module: source files, migration, pgTAP file, LLD, uncommitted state (seconds) |
| `bash scripts/status.sh <module>` | the same plus typecheck, lint, unit and database tests for one module (or `web`, `mobile`) |
| `pnpm todo:collect` | regenerate `docs/TODO.md` from `TODO(<tag>)` comments (`-- --check` fails when it is stale) |
| `pnpm exec tsx scripts/check-docs-links.ts` | check relative links and anchors in `docs/` and `README.md` |
| `pnpm exec tsx --test scripts/check-docs-links.test.ts` | the link checker's unit tests |
| `pnpm db:types` | regenerate `packages/db-types/src/database.types.ts` from the local schema |
| `pnpm format` | Prettier over the repository (Markdown is excluded by `.prettierignore`) |

Database shell: `docker exec -it supabase_db_pravah psql -U postgres`.

Git hooks (Husky): `pre-commit` runs lint-staged (Prettier on staged code, JSON, CSS and YAML), `commit-msg` runs commitlint with Conventional Commits (`feat`, `fix`, `docs`, `test`, `chore`, optional scope).

## 5. Changing the database

- New migration file: `pnpm exec supabase migration up --local` applies files whose version the local database has not recorded.
- Edited migration file: `pnpm db:reset` rebuilds the local database from all migrations and seeds. It deletes every local row, so never run it while someone else uses the same stack (parallel agents included).
- Test without touching your stack: `bash scripts/db-test.sh <module>`.

## 6. Stopping and cleaning up

- `pnpm db:stop` stops the containers and keeps the data in Docker volumes; `pnpm db:start` brings it back.
- `colima stop` frees the VM's memory when you are done for the day.

## 7. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Cannot connect to the Docker daemon` | `colima start` (or start Docker Desktop) |
| `container is not ready` on `pnpm db:start` | wait 30 seconds and rerun |
| Port 54321 to 54324 already in use | another Supabase project is running: stop it with `pnpm exec supabase stop --project-id <its id>` from anywhere, or stop its containers in Docker |
| A database test cannot connect | the stack is down: `colima status || colima start`, then `pnpm db:start` |
| `db-test` fails on another module's migration | that module is mid-edit; wait or run your module with `DB_TEST_WITH` only for finished dependencies |
| Docker runs out of disk | `colima stop && colima start --disk 60` grows the disk; `docker system prune` removes unused images |
| Phone OTP says no SMS provider | see HANDOFF section 9 (enable a provider in `supabase/config.toml`, restart the stack) |
