# Pravah hand-off runbook

You are continuing an existing, half-built project. Read this whole file before you change anything, then keep `docs/PROGRESS.md` up to date after every item. If your context fills up or your session restarts, re-read this file and `docs/PROGRESS.md` and continue from the first unfinished item.

Repository root: `/Users/himanshudixit/Developer/Products/pravah`. Run every command from there.

## 1. What you are building

Pravah lets small Indian businesses run everything from one dashboard (products, stock, GST invoices, double-entry accounting, customers, coupon and voucher campaigns, lucky draws, loyalty) while their customers discover them, claim vouchers with invoices and win prizes. India first: INR, GST, UPI, ₹1,00,000 formatting, English and Hindi.

| Document | What it gives you |
| --- | --- |
| `docs/SPEC.md` | The full product specification. The source of every requirement. |
| `docs/HLD.md` | Architecture: modules, events, where logic runs, tenancy, deployment. |
| `docs/CONVENTIONS.md` | Coding rules that the linter and the reviews enforce. |
| `docs/adr/` | Decisions already made. Do not reverse them. |
| `docs/modules/_briefs/_common.md` | Rules and deliverables for every backend module, plus "Lessons from wave 1". |
| `docs/modules/_briefs/<module>.md` | The exact spec of one backend module. |
| `docs/briefs/*.md` | The exact spec of every app, platform and verification item. `_web-common.md` applies to every web item. |
| `docs/modules/<module>.md` | The design document (LLD) of a finished module: read it before you use that module. |

Monorepo layout:

| Path | Contents |
| --- | --- |
| `packages/kernel` | Money (bigint paise), Result, DomainError, ids, Clock, Email, Phone, ActorContext, entitlements. Finished. |
| `packages/events` | Typed, versioned event catalog and dispatcher. Finished; a module adds events only to its own `src/catalog/<module>.ts`. |
| `packages/modules/<name>` | One bounded context per package: `src/domain`, `src/application`, `src/contracts`, `src/infrastructure`, public API in `src/index.ts`. |
| `packages/ui-web`, `packages/ui-native` | Design systems. Finished. |
| `apps/web` | Next.js 16 app: public marketplace, customer account, business dashboard, admin console. |
| `apps/mobile` | Expo SDK 58 app: customer mode and business mode. |
| `supabase/migrations` | One SQL migration per module, applied in filename order. |
| `supabase/tests` | One pgTAP test file per module. |

## 2. Rules you must never break

1. Work on one item at a time, in the order of section 5. Finish it completely, commit it, update `docs/PROGRESS.md`, then start the next one.
2. An item is finished only when every check in its "Done when" column passes. Never weaken a check to make it pass: do not delete or skip tests, do not use `any`, `@ts-ignore` or `as unknown as`, do not add `eslint-disable` comments, do not loosen `tsconfig` or ESLint settings.
3. Write no placeholder code. Every function does what its name says. The only unfinished parts allowed are the spec's "designed now, built later" features: give them a port with a working mock adapter and a `TODO(later-<feature>)` comment.
4. Money is the kernel `Money` type (bigint minor units) in TypeScript and `<name>_minor bigint` plus `currency char(3)` in SQL. Never floating point.
5. Every database table has RLS enabled, policies that stop a member of organization A from reading or writing organization B's rows, the standard audit columns, and a pgTAP test that proves the isolation.
6. Do not add, remove or upgrade dependencies. Everything you need is installed. TypeScript stays at 5.9.3 (ADR-0002). If something is genuinely missing, write it under "Blocked" in `docs/PROGRESS.md` and move to the next item that does not need it.
7. Do not rewrite finished modules. Change one only to fix a real bug that blocks you, add a test for that bug, and say so in the commit message.
8. The installed library versions are newer than your training data (Next 16, React 19.3, Expo SDK 58, React Native 0.88, Zod 4, Vitest 5, ESLint 10, Tailwind 4 on web, NativeWind 4 with Tailwind 3.4 on mobile). Before you call any library API, open its type definitions under `node_modules` and check the real signature.
9. Never run destructive git commands (`git reset --hard`, `git checkout -- .`, `git clean`, `git push --force`). The one exception: `git restore <file>` on a single file to discard an interrupted, uncommitted edit that `docs/PROGRESS.md` tells you to finish or revert. Never commit `.env.local` files.

## 3. Environment

Docker runs through Colima. Start everything like this:

```bash
cd /Users/himanshudixit/Developer/Products/pravah
colima status || colima start --cpu 4 --memory 6 --disk 40
pnpm install
pnpm db:start
```

If `pnpm db:start` fails with "container is not ready", wait half a minute and run it again: the database was still starting. `docker ps` should list the `supabase_*_pravah` containers as healthy. `pnpm db:start` prints the local keys; `apps/web/.env.local` and `apps/mobile/.env.local` already contain them. The local database runs in the Docker container `supabase_db_pravah`.

## 4. Step 1: find out the real state

A previous AI may have stopped in the middle of an item, so the code is the truth, not `docs/PROGRESS.md`.

```bash
git status --short
git log --oneline | head -20
bash scripts/status.sh
```

`scripts/status.sh` prints one row per module: source-file count, whether the migration, pgTAP file and LLD exist, the result of typecheck, lint, unit tests and database tests, and whether files are uncommitted. It takes 10 to 20 minutes; `bash scripts/status.sh --quick` shows only the files, and `bash scripts/status.sh <module>` checks one module.

Then, for each module:

1. Uncommitted and all four checks pass: compare it with the deliverables list in its brief. If everything is there, commit it (section 7).
2. Files exist but a check fails, or a deliverable is missing: it was interrupted. Make it your next item. Audit what exists against the brief, keep what is right, finish what is missing, fix what is wrong.
3. Only two source files: not started.

Finally rewrite the status column of `docs/PROGRESS.md` to match reality and commit it.

## 5. Work queue, in this exact order

Skip an item only when Step 1 proved it finished.

| # | Item | Follow | Done when |
| --- | --- | --- | --- |
| 1 | Every interrupted item found in Step 1 | its brief | its own "Done when" |
| 2 | accounting module | `docs/modules/_briefs/accounting.md` | `bash scripts/status.sh accounting` shows pass in all four check columns |
| 3 | inventory module | `docs/modules/_briefs/inventory.md` | same, for inventory |
| 4 | sales module | `docs/modules/_briefs/sales.md` | same |
| 5 | purchasing module | `docs/modules/_briefs/purchasing.md` | same |
| 6 | marketplace module | `docs/modules/_briefs/marketplace.md` | same |
| 7 | reporting module | `docs/modules/_briefs/reporting.md` | same |
| 8 | platform-admin module | `docs/modules/_briefs/platform-admin.md` | same |
| 9 | payments module | `docs/modules/_briefs/payments.md` | same |
| 10 | rewards module (the core differentiator: be most careful here) | `docs/modules/_briefs/rewards.md` | same, plus `scripts/concurrency/rewards-redeem.sh` run once with its result recorded in the LLD |
| 11 | reviews module | `docs/modules/_briefs/reviews.md` | same |
| 12 | orders-fulfillment module | `docs/modules/_briefs/orders-fulfillment.md` | same |
| 13 | engagement module | `docs/modules/_briefs/engagement.md` | same |
| 14 | Web shell | `docs/briefs/web-shell.md` and `docs/briefs/_web-common.md` | `bash scripts/status.sh web` passes and `pnpm --filter @pravah/web test:e2e` passes the smoke spec |
| 15 | Mobile shell | `docs/briefs/mobile-shell.md` | `bash scripts/status.sh mobile` passes |
| 16 | Wire every module into both apps | section 6.3 | both app rows pass and both README "Wiring status" tables say every module is wired |
| 17 | Edge Functions, event worker, scheduled jobs | `docs/briefs/edge-functions.md` | its tests pass and `bash scripts/functions-smoke.sh` succeeds |
| 18 | Demo seed data | `docs/briefs/seed.md` | `pnpm db:reset && pnpm db:seed` succeeds and `pnpm test:db` still passes |
| 19 | Web: sign-in, sign-up, onboarding | `docs/briefs/web-auth-onboarding.md` | web checks pass and `pnpm --filter @pravah/web exec playwright test e2e/auth-onboarding.spec.ts` passes |
| 20 | Web: public marketplace | `docs/briefs/web-public.md` | web checks pass and its Playwright spec passes |
| 21 | Web: customer account | `docs/briefs/web-customer.md` | same |
| 22 | Web: dashboard home, company, team, settings, billing | `docs/briefs/web-dashboard-company.md` | same |
| 23 | Web: products, inventory, purchasing | `docs/briefs/web-dashboard-catalog.md` | same |
| 24 | Web: invoices, POS, orders, customers | `docs/briefs/web-dashboard-sales.md` | same |
| 25 | Web: accounting, reports, GST | `docs/briefs/web-dashboard-finance.md` | same |
| 26 | Web: campaigns, vouchers, claims, draws, loyalty, reviews | `docs/briefs/web-dashboard-growth.md` | same |
| 27 | Web: platform admin console | `docs/briefs/web-admin.md` | same |
| 28 | Mobile: customer mode | `docs/briefs/mobile-customer.md` | `bash scripts/status.sh mobile` passes |
| 29 | Mobile: business mode | `docs/briefs/mobile-business.md` | same |
| 30 | Documentation | `docs/briefs/docs.md` | its link checker passes and `pnpm todo:collect -- --check` passes |
| 31 | End-to-end verification | `docs/briefs/e2e.md` | `scripts/verify-all.sh` passes and `docs/verification-report.md` is written |

"Web checks" means `bash scripts/status.sh web` (typecheck, lint, unit tests and `next build`).

The briefs were written for many agents working in parallel, so they say "do not commit", "touch only these files" and "no pnpm install". You work alone: commit after every item (section 7), you may edit shared files such as message catalogs and navigation when your item needs it, and the no-install rule still applies.

## 6. How to do one item

### 6.1 A backend module

1. Read `docs/modules/_briefs/_common.md` completely, including "Lessons from wave 1", then the module's brief.
2. Read the public API (`packages/modules/<dep>/src/index.ts`) and design document (`docs/modules/<dep>.md`) of every module the brief lists under "Depends on". Its workspace dependencies are already declared in its `package.json`.
3. Open a finished module and copy its structure and patterns: `packages/modules/organizations` (layers, Supabase adapters with Zod row schemas, the no-op outbox publisher), its migration `supabase/migrations/20261021010200_organizations.sql`, and its test `supabase/tests/organizations.sql`. Also read `supabase/tests/foundation.sql` and `supabase/seed/test-helpers.sql` for the pgTAP helpers.
4. Build in this order, running `pnpm --filter @pravah/<module> test` after each step:
   1. Domain: entities, value objects, explicit state machines, `errors.ts`, `ports.ts`, with unit tests (and fast-check property tests where the brief asks).
   2. Application: one use case per file (`execute(input, ctx)` returning a `Result`), queries, event handlers, with tests that use the in-memory adapters.
   3. Contracts: Zod schemas for every input and output that crosses a process boundary.
   4. Infrastructure: in-memory adapters, Supabase adapters, and the factories `createInMemory<Module>()` and `create<Module>Module(deps)`.
   5. Public API in `src/index.ts`.
   6. Migration `supabase/migrations/<prefix>_<module>.sql` (the prefix is in the brief's first line): tables with standard columns and indexes, `select app.add_standard_triggers('public.<table>')`, RLS policies, SQL functions for every multi-table or atomic write (`security definer`, `set search_path = public`, permission check with `app.has_permission`, events with `app.append_event`, `revoke execute ... from public, anon, authenticated` then grant only who needs it), and any new permission keys.
   7. pgTAP `supabase/tests/<module>.sql`: tenant isolation for every table, plus happy path, permission failure and invariants for every SQL function.
   8. Design document `docs/modules/<module>.md`: responsibilities, entities and invariants, ports, use cases, state machines and sequence diagrams in Mermaid, tables and RLS, events published and consumed, extension points.
5. Run the full check until it passes: `bash scripts/status.sh <module>`. For a failure, read the full output by running the command directly, for example `pnpm --filter @pravah/<module> typecheck` or `bash scripts/db-test.sh <module>`.
6. Do the self-review in section 8 and fix what it finds.
7. Commit (section 7).

Size check: a finished module in this repo has 65 to 165 TypeScript files, 80 to 220 unit tests and 80 to 215 pgTAP assertions. If yours is much smaller, you skipped deliverables: go back to the brief.

`scripts/db-test.sh` applies only committed migrations plus the module's own, so commit each module before starting one that depends on it. If you must test against an uncommitted dependency, run `DB_TEST_WITH=<dep1>,<dep2> bash scripts/db-test.sh <module>`.

### 6.2 A web or mobile item

1. Read `docs/briefs/_web-common.md` (web) and the item's brief, then `apps/web/README.md` or `apps/mobile/README.md`. The shell's README documents the patterns every page must follow; copy them.
2. Read `packages/ui-web/README.md` or `packages/ui-native/README.md` and use the design-system components instead of writing new ones.
3. Build every screen with loading, empty and error states, both themes, and phone, tablet and desktop widths. Put every user-facing string in the message catalogs in English and Hindi.
4. Write the unit tests and the Playwright spec the brief asks for. Run Playwright specs only after item 18 (seed data) exists.
5. Run the checks in the "Done when" column until they pass, then self-review and commit.

### 6.3 Wiring every module into both apps (item 16)

The shells were built while some modules were unfinished, so their composition roots wire only some modules. For every module in `packages/modules` that is not wired yet:

1. Add `apps/web/src/server/modules/<module>.ts` following the existing files in that folder, and register it in `apps/web/src/server/container.ts`.
2. Do the same in `apps/mobile/src/lib/container.ts` for the modules the mobile briefs use.
3. Update the "Wiring status" tables in both READMEs.
4. Run `bash scripts/status.sh web` and `bash scripts/status.sh mobile`.

## 7. Committing

```bash
pnpm prettier --write <the paths you changed>
git add <the paths of this item only>
git commit -m "feat(<item>): <what you built>"
```

Git hooks run Prettier on staged files and check that the message follows Conventional Commits (`feat`, `fix`, `docs`, `test`, `chore`, with an optional scope). After the commit, update the item's row in `docs/PROGRESS.md` (status, commit hash, notes) and commit that with `docs: update progress`.

## 8. Self-review before every commit

Answer every question honestly. Fix anything that fails, then rerun the checks.

1. Does every deliverable in the brief exist? Go through the brief line by line.
2. Does every new table have RLS enabled, with policies that make cross-organization reads and writes impossible, and a pgTAP isolation test? Can `anon` read only public, masked data?
3. Is every SQL function `security definer` with `set search_path = public`, a permission check, and execute revoked from `public`, `anon` and `authenticated` unless end users must call it?
4. Are money, rounding, state machines, idempotency keys and concurrency (row locks, unique constraints) correct? Do keyset cursors use a unique tiebreaker such as `(created_at, id)`?
5. Does domain code import only `@pravah/kernel`, `@pravah/events` and sibling files? Are there no deep imports like `@pravah/x/src/...`, no `any`, no `@ts-ignore`, no `eslint-disable`?
6. Do the tests check behaviour (values, errors, state changes) rather than only that something runs?
7. Do published events match the catalog, and do the functions other modules call exist with the documented names and grants?
8. Did you silently skip or simplify anything the spec asks for? If so, build it now.

## 9. Known pitfalls and their fixes

- **supabase-js types**: wrapping its query builders triggers TS2589 ("type instantiation is excessively deep"). Depend on a narrow structural client interface and validate every row with Zod, as `packages/modules/identity-access/src/infrastructure` does (`asClientLike`), and add one test that passes a real `createClient(...)` to your adapter factory.
- **Outbox**: when a SQL function appends the event with `app.append_event`, the Supabase adapter must not publish it again. Use the no-op publisher pattern from `packages/modules/organizations` (`outboxAppendedBySql`). In-memory adapters publish through the injected `EventPublisher`.
- **Default grants**: Supabase lets `anon` and `authenticated` execute new functions by default. Revoke explicitly.
- **pgTAP**: build fixtures with `tests.two_tenants(...)`, capture ids with psql `\gset` variables, and switch roles with `tests.authenticate_as(...)` and `tests.clear_auth()`. Never use temp tables across role switches: the `authenticated` role cannot read them.
- **Zod 4**: `z.uuid()`, `z.email()`, `z.iso.datetime()`. Domain code must not import Zod; schemas live in `src/contracts`.
- **TypeScript flags**: `exactOptionalPropertyTypes` means an optional property that may receive `undefined` must be typed `?: T | undefined`; `noUncheckedIndexedAccess` means `array[i]` is `T | undefined`.
- **Next 16**: middleware is `src/proxy.ts`; `params` and `searchParams` are Promises; `cacheComponents` is on, so dynamic data must sit inside `<Suspense>`.
- **Expo SDK 58**: read `apps/mobile/AGENTS.md`. No device or emulator exists here; `pnpm --filter @pravah/mobile export:check` (an Android bundle export) is the build proof.
- **NativeWind**: mobile uses Tailwind 3.4 classes; values outside the token scale need arbitrary values such as `h-[52px]`.
- **Slow commands**: `next build`, Playwright and Expo export take minutes. Give them long timeouts instead of assuming they hung.
- **Database not running**: if a database test fails to connect, run `colima start` and `pnpm db:start`.
- **Phone OTP sign-in**: Supabase prints "no SMS provider is enabled. Disabling phone login" when no SMS provider is configured, even though `supabase/config.toml` lists fixed test codes under `[auth.sms.test_otp]`. Before the sign-in and seed items, enable a provider in `supabase/config.toml` (for example `[auth.sms.twilio]` with `enabled = true` and placeholder credentials read from env), restart with `pnpm db:stop && pnpm db:start`, and confirm the warning is gone and the test numbers sign in with code 123456.

## 10. When you are stuck

1. Re-read the brief and the matching part of `docs/SPEC.md`.
2. Look at how a finished module or page solved the same problem.
3. Read the library's type definitions in `node_modules`.
4. If a failure comes from outside your item, fix the root cause when it is small, with a test. Otherwise record it under "Blocked" in `docs/PROGRESS.md` with the exact error and continue with the next item that does not depend on it.
5. Never mark an item done when a check fails.

## 11. Definition of done for the whole project

All of these pass:

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm test:db && pnpm build
pnpm db:reset && pnpm db:seed && pnpm test:e2e
pnpm todo:collect -- --check
```

Every row of `docs/PROGRESS.md` is done, `docs/verification-report.md` states what ran and what could not run here (for example an Android device build), and the README's "run it in under 10 minutes" steps work from a fresh clone.
