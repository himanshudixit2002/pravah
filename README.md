# Pravah

Small businesses run everything from one dashboard; their customers discover them, claim vouchers with invoices and win prizes.

India first (INR, GST, UPI, ₹1,00,000 formatting, English and Hindi), with every country-specific part behind an interface.

| Surface | Where |
| --- | --- |
| Public marketplace | `apps/web` `(public)` routes, `apps/mobile` `(public)` |
| Customer account | `apps/web` `(customer)`, `apps/mobile` `(customer)` |
| Business dashboard | `apps/web` `(dashboard)/[orgSlug]`, `apps/mobile` `(business)` |
| Platform admin console | `apps/web` `(admin)` |

## Run it in under 10 minutes

Prerequisites: Node 22+ (`.nvmrc` says 26), pnpm 11 (`corepack enable` or `npm i -g pnpm`), Docker (Colima or Docker Desktop).

```bash
pnpm install                 # workspace dependencies
pnpm db:start                # local Supabase (Postgres, Auth, Storage, Realtime, Edge runtime, Mailpit)
pnpm db:reset                # applies every migration and loads the demo seed
cp apps/web/.env.example apps/web/.env.local
# paste the anon and service_role keys printed by `pnpm db:start` into apps/web/.env.local
pnpm --filter @pravah/web dev
```

Open http://localhost:3000. Demo accounts and OTPs are listed in [docs/runbooks/local-development.md](docs/runbooks/local-development.md). Emails land in Mailpit at http://127.0.0.1:54324.

Mobile (Android dev build):

```bash
cp apps/mobile/.env.example apps/mobile/.env.local
pnpm --filter @pravah/mobile android     # needs Android Studio or an attached device
```

## Everyday commands

| Command | What it does |
| --- | --- |
| `pnpm typecheck` / `pnpm lint` / `pnpm test` | Across the monorepo through Turborepo |
| `pnpm build` | Web production build, design tokens |
| `pnpm test:db` | pgTAP: tenant isolation for every table, constraints, concurrency |
| `scripts/db-test.sh <module>` | The same, for one module, in a throwaway database |
| `pnpm test:e2e` | Playwright journeys against the seeded local stack |
| `pnpm db:types` | Regenerate `packages/db-types` from the local schema |
| `pnpm todo:collect` | Refresh `docs/TODO.md` from `TODO(<tag>)` comments |

## Where to read next

- [docs/HLD.md](docs/HLD.md): system context, containers, module map, event flows, deployment, security, scaling.
- [docs/modules/](docs/modules/): one low-level design per bounded context.
- [docs/adr/](docs/adr/): every decision with its alternatives.
- [docs/CONVENTIONS.md](docs/CONVENTIONS.md): the rules the code follows and the lint enforces.
- [docs/guides/](docs/guides/): how to add a payment provider, a tax regime, a rule condition or action, a notification channel, a report.
- [docs/runbooks/](docs/runbooks/): deploys, migrations, incidents, restore.

## Switching from mocks to real providers

Every external service sits behind a port with a mock adapter. The product runs locally with zero real keys. Setting the variables listed in each app's `.env.example` (validated with Zod at startup) switches an adapter; no code changes.
