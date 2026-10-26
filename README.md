# Pravah

Small businesses run everything from one dashboard; their customers discover them, claim vouchers with invoices and win prizes.

India first (INR, GST, UPI, ₹1,00,000 formatting, English and Hindi), with every country-specific part behind an interface.

| Surface | Where |
| --- | --- |
| Public marketplace | `apps/web` `(public)` routes, `apps/mobile` `(public)` |
| Customer account | `apps/web` `(customer)`, `apps/mobile` `(customer)` |
| Business dashboard | `apps/web` `(dashboard)/[orgSlug]`, `apps/mobile` `(business)` |
| Platform admin console | `apps/web` `(admin)` |

## Where the project stands

The build is in progress; [docs/PROGRESS.md](docs/PROGRESS.md) has the live status and `bash scripts/status.sh --quick` shows what is in the tree. On 2026-10-26 the committed, finished parts are the kernel, the event catalog, the design systems (`packages/ui-web`, `packages/ui-native`), the identity-access, organizations, billing-plans, files, audit, notifications, customers, catalog, tax, accounting and inventory modules with their migrations and database tests, and the Expo mobile shell. The other modules, the web app, the Edge Functions and the demo seed are still being built, so there is no demo to click through yet.

## Run it in under 10 minutes

Prerequisites: Node 22 or newer (`.nvmrc` pins 26), pnpm 11 (`corepack enable` picks up the pinned 11.15.0), and Docker (this project uses Colima; Docker Desktop works too). The Supabase CLI comes with `pnpm install`.

```bash
colima status || colima start --cpu 4 --memory 6 --disk 40   # skip with Docker Desktop
pnpm install
pnpm db:start        # local Supabase: Postgres, Auth, Storage, Realtime, Edge runtime, Mailpit
```

`pnpm db:start` applies every migration in `supabase/migrations` to a fresh local database and prints the local URLs and keys. Its first run downloads the Supabase images (several gigabytes), which can take longer than everything else together; after that a start takes seconds. If it stops with "container is not ready", run it again half a minute later.

Then check that everything works, for example with the tax module:

```bash
bash scripts/status.sh --quick           # every module: files, migration, database tests, design doc
pnpm --filter @pravah/tax test           # unit, property and contract tests (233 tests, about 2 seconds)
bash scripts/db-test.sh tax              # pgTAP in a throwaway database (143 assertions, about 3 seconds)
pnpm exec tsx scripts/check-docs-links.ts
```

Open Supabase Studio at http://127.0.0.1:54323 to browse the schema; emails sent by Auth land in Mailpit at http://127.0.0.1:54324. Ports, keys, test phone numbers and troubleshooting are in [docs/runbooks/local-development.md](docs/runbooks/local-development.md).

Mobile: the shell runs in an Android development build (Android Studio or an EAS build); the steps are in [apps/mobile/README.md](apps/mobile/README.md). The web app's run steps arrive with its shell.

## Everyday commands

| Command | What it does |
| --- | --- |
| `pnpm --filter @pravah/<package> typecheck` / `lint` / `test` | One package, for example `@pravah/tax` |
| `pnpm typecheck` / `pnpm lint` / `pnpm test` | Across the monorepo through Turborepo (packages under construction may fail) |
| `bash scripts/db-test.sh <module>` | One module's pgTAP tests (tenant isolation for every table, constraints, functions) in a throwaway database |
| `pnpm test:db` | Every migration and pgTAP file in one throwaway database |
| `bash scripts/status.sh [<module> \| web \| mobile]` | Deliverables and checks per module or app; `--quick` lists files only |
| `pnpm db:types` | Regenerate `packages/db-types` from the local schema |
| `pnpm todo:collect` | Refresh `docs/TODO.md` from `TODO(<tag>)` comments |
| `pnpm exec tsx scripts/check-docs-links.ts` | Check relative links and anchors in `docs/` and this file |
| `pnpm build`, `pnpm test:e2e` | Web production build and Playwright journeys, once the web app exists |

## Where to read next

- [docs/HLD.md](docs/HLD.md): system context, containers, module map, event flows, deployment, security, scaling.
- [docs/modules/](docs/modules/): one low-level design per bounded context.
- [docs/adr/](docs/adr/): every decision with its alternatives.
- [docs/CONVENTIONS.md](docs/CONVENTIONS.md): the rules the code follows and the lint enforces.
- [docs/guides/](docs/guides/): how to extend the system; today [adding a tax regime](docs/guides/add-tax-regime.md) and [adding a notification provider or channel](docs/guides/add-notification-channel.md).
- [docs/runbooks/](docs/runbooks/): local development, deploys, migrations, incidents, backup and restore, security review, mobile release.
- [docs/launch-checklist.md](docs/launch-checklist.md): what has to be true before launch, and what is.

## Switching from mocks to real providers

Every external service sits behind a port with a mock adapter, so the product runs locally with zero real keys. The mobile app lists its variables in `apps/mobile/.env.example` and validates them with Zod at launch (`apps/mobile/src/env.ts`); the web app follows the same pattern once its shell lands. Setting a provider's variables switches its adapter without code changes; adding a provider is described in the guides above.
