# Rules for every sub-agent working on Pravah

Repository: `/Users/himanshudixit/Developer/Products/pravah`. Run every command from the repository root.

## Read first

- `docs/HANDOFF.md` sections 2 (rules you must never break), 6 (how to do one item), 8 (self-review) and 9 (known pitfalls with fixes). Where the HANDOFF tells you to commit or update `docs/PROGRESS.md`, do NOT: the coordinator does both after checking your work.
- `docs/modules/_briefs/_common.md` completely, including "Lessons from wave 1" (backend modules).
- Your item's brief, and the documents it points to.

## You are one of several agents working in this same checkout at the same time

- Touch only the files your task owns (listed in your task). Other agents are editing other modules right now; their packages, migrations and tests may be mid-edit. Never edit, format or revert another agent's files. Never edit shared packages (`packages/kernel`, `packages/events/src/*` other than your own catalog file, `packages/config`, `packages/testing` other than a new `packages/testing/src/<module>/` folder, `packages/ui-*`, `packages/design-tokens`, `packages/db-types`), root config, `pnpm-lock.yaml`, `docs/PROGRESS.md` or `docs/HANDOFF.md`. If you are convinced a shared file has a real bug that blocks you, stop and describe it in your final report instead of changing it.
- Git: read-only commands only (`git status`, `git diff`, `git log`, `git show`). Never run `git add`, `commit`, `stash`, `restore`, `checkout`, `reset`, `clean`, `rebase`, `merge` or `push`. To bring back an earlier version of one of YOUR files, write it with `git show <rev>:<path> > <path>`.
- Never run `pnpm install` or change dependencies. TypeScript stays 5.9.3.
- Run checks filtered to your package (`pnpm --filter @pravah/<pkg> typecheck|lint|test`). Do not run the whole-monorepo `pnpm typecheck`, `pnpm test`, `pnpm build` or `pnpm test:db`.
- The local Supabase stack is already running (Docker via Colima, container `supabase_db_pravah`). `bash scripts/db-test.sh <module>` builds a throwaway database and is safe to run concurrently. Never run `pnpm db:stop`, `pnpm db:reset`, `supabase db reset` or `supabase stop`, and never write to the main `postgres` database: other agents depend on it. If the container is not running, run `colima status || colima start` and `pnpm db:start`, nothing more.
- If a check fails because of a file another agent owns (for example a migration of another module that is mid-edit), wait a few minutes and rerun; if it persists, report it.
- Slow commands (`next build`, Playwright, `expo export`) take minutes: use long timeouts. Wrap `next build` and Playwright in `bash scripts/with-lock.sh web-build ...` / `bash scripts/with-lock.sh web-e2e ...`.

## Quality bar (never weaken a check)

- Do not delete, skip or weaken tests to make them pass. No `any`, `@ts-ignore`, `@ts-expect-error`, `as unknown as`, non-null assertions without a `// reason:` comment, or `eslint-disable` comments. Do not loosen `tsconfig`, ESLint or Vitest settings.
- No placeholder code. The only unfinished parts allowed are the spec's "designed now, built later" features: a port with a working mock adapter and a `TODO(later-<feature>)` comment.
- Money is the kernel `Money` (bigint minor units) in TypeScript and `<name>_minor bigint` + `currency char(3)` in SQL. Never floating point.
- Library versions are newer than your training data (Next 16, React 19.3, Expo SDK 58, RN 0.88, Zod 4, Vitest 5, ESLint 10, Tailwind 4 web / 3.4 mobile). Read the type definitions under `node_modules` before calling an API.
- Run `pnpm prettier --write <your paths>` at the end.

## Final report (your last message, under 400 words)

1. What you built or changed, in a few bullets.
2. The exact result of each check in your task's "Done when" (pass/fail), and the counts: TypeScript files, unit tests, pgTAP assertions where relevant.
3. Anything you could not do, deviations from the brief, `TODO(later-*)` items you added, and any problem you found outside your files.

## Repo-wide lessons from this run (binding)

- **Contract suites** import Vitest: never re-export them from `src/index.ts`. When other packages need them, publish them through a test-only `"./testing"` export in the module's `package.json` pointing at `src/infrastructure/__contracts__/index.ts`, and add an entry-points test like `packages/modules/organizations/src/entry-points.test.ts` (pattern: `docs/adr/0085-tax-contract-suites-test-entry-point.md`). Runtime (non-test) code never imports `@pravah/testing` or a `/testing` entry.
- **pgTAP plan**: `scripts/db-test.sh` fails when `select plan(n)` does not match the number of assertions that ran. Keep it exact.
- **Anon privileges**: the local Supabase grants `anon` (and `authenticated`) table privileges through default privileges. For every tenant table add `revoke all on public.<table> from anon;` (RLS still decides rows for `authenticated`), and revoke function execute by name as the common brief says. Public data reaches anon only through dedicated public tables, masked views or `security definer` functions returning public fields.
- **Same-organization foreign keys**: catalog (`products`, `categories`, `collections`) and customers tables expose `unique (organization_id, id)` / composite keys. When you reference them, prefer a composite FK `(organization_id, <x>_id)` so a row can never point at another tenant's record.
- **Catalog**: RLS reads of catalog tables need the `product.view` permission; catalog's Supabase adapters take a structural `CatalogClient`.
- **Customers**: `SupabaseCustomersOptions` requires a service-role `serviceClient`; link-code and QR-link resolution are server-side only (ADR-0074). Per ADR-0075, every module that keeps rows keyed by customer must handle the `CustomerMerged` event and fold the losers' rows into the survivor itself (idempotently), with tests.
- **Files**: `createSupabaseFiles({ storageClient, dbClient, ... })`: `storageClient` is the service role (signs URLs), `dbClient` is the caller's RLS-bound client. Anonymous code resolves public objects through `files_public_ref(uuid)`; nothing reads `files` rows anonymously.
- **Tax**: `TaxCalculator`, amount in words and the GST ledger are in `@pravah/tax`; its contract suites are at `@pravah/tax/testing`.
- **Default privileges in pgTAP**: `supabase/test-harness/auth-stub.sql` reproduces Supabase's default privileges (every new table, sequence and function in `public` is granted to `anon`, `authenticated` and `service_role`). Revoking from `public` alone leaves a function executable by `anon`. Set grants by name for every function (worker/system → `service_role` only; user-facing → `authenticated` with checks inside; deliberate anonymous paths → `anon`, public fields only), `revoke all on public.<table> from anon` for tenant tables, and prove the grant matrix in pgTAP. `scripts/audit-grants.sh` audits the main local database against `scripts/audit-grants.allow`.
