# Common brief for every module agent

You are implementing one bounded context of **Pravah** (see `docs/SPEC.md` for the product, `docs/HLD.md` for the architecture, `docs/CONVENTIONS.md` for the rules the lint enforces). Read those three first, then your module brief, then the kernel (`packages/kernel/src/index.ts`), your events file (`packages/events/src/catalog/<module>.ts`) and the events you consume, the foundation migration (`supabase/migrations/20261021000001_foundation.sql`), the pgTAP pattern (`supabase/tests/foundation.sql`, `supabase/seed/test-helpers.sql`) and the public `src/index.ts` of every module your brief lists as a dependency.

## Deliverables (all required)

1. `src/domain/`: entities/aggregates, value objects, explicit state machines, `errors.ts` (`defineError`), `ports.ts` (repository and gateway interfaces). Pure TypeScript; only `@pravah/kernel` and `@pravah/events` imports.
2. `src/application/`: one use case per file (`execute(input, ctx: ActorContext)` returning `AsyncResult`), queries for read models, event handlers (`defineHandler` from `@pravah/events`) for the events you consume. Permission checks with `requirePermission`; entitlement checks with `ensureFeature`/`ensureRemaining` where the brief says so.
3. `src/contracts/`: Zod schemas + inferred types for inputs/outputs that cross process boundaries (server actions, edge functions, mobile).
4. `src/infrastructure/`: `InMemory*` adapters (used by tests, demo and other modules' tests) and `Supabase*` adapters (rows mapped through Zod row schemas; multi-table writes call the SQL functions you create via `supabase.rpc`). External services get a `Mock*` adapter plus the real one where the brief names it. Export a `createInMemory<Module>()` factory and a `create<Module>Module(deps)` composition helper from `src/index.ts`.
5. `src/index.ts`: the public API. Export use cases, queries, handlers, contracts, ports, domain types, errors, the factories. Nothing else in the package may be imported by others.
6. Tests: Vitest unit tests for domain and use cases (deterministic: `FixedClock`, `SequentialIdGenerator`, `SeededRandomnessSource`, `createTestHarness` from `@pravah/testing`), fast-check property tests where the brief names them, contract suites (`describeContract`) run against both the in-memory and (where feasible without a live DB) the Supabase adapter's pure mapping logic. Aim for near-complete coverage of domain and application code.
7. Migration `supabase/migrations/<prefix>_<module>.sql`: tables with the standard columns (`organization_id`, `created_at`, `updated_at`, `created_by`, `updated_by`, `version` where editable, `deleted_at` for master data), indexes for every query path, `select app.add_standard_triggers('public.<table>')` per table, RLS enabled with policies, SQL functions for atomic writes (`security definer`, `set search_path = public`, permission checks via `app.has_permission`, events via `app.append_event`), and `insert into public.permissions` for any new permission keys. Money columns: `*_minor bigint` + `currency char(3)`. Grant execute on functions to `authenticated` (or `service_role` only for worker-side functions).
8. pgTAP `supabase/tests/<module>.sql`: for **every** table you create, prove a member of organization A cannot select/insert/update rows of organization B (use `tests.two_tenants`, `tests.authenticate_as`, psql `\gset` variables; never temp tables across role switches). Add tests for each SQL function's happy path, permission failure, and the invariants your brief lists (constraints, state transitions, concurrency where asked).
9. `docs/modules/<module>.md` (LLD): responsibilities, entities and invariants, ports, use cases, state machines (Mermaid), sequence diagram for the main flow, tables and RLS summary, events published/consumed, extension points, open TODO(later-*) items.
10. Optional ADRs in your allocated range for decisions that affect other modules.

## Verification before you finish

```
pnpm --filter @pravah/<module> typecheck lint test
bash scripts/db-test.sh <module>
pnpm --filter @pravah/events typecheck lint test   # only if you changed the catalog
```

All must pass. `scripts/db-test.sh` builds a throwaway database on the running local Supabase container and is safe to run concurrently with other agents.

## Rules

- Touch only: `packages/modules/<module>/**`, your migration file(s), your pgTAP file, `docs/modules/<module>.md`, ADRs in your range, `packages/events/src/catalog/<module>.ts` (add events only), new files under `packages/testing/src/<module>/`. Nothing else.
- No new npm dependencies and no `pnpm install`. Available: `zod`, `@supabase/supabase-js`, `@pravah/kernel`, `@pravah/events`, `@pravah/testing`, `fast-check`, `vitest`. If something is genuinely missing, write `packages/modules/<module>/NEEDS.md` and implement a minimal local alternative.
- Do not commit.
- Spec items marked "designed now, built later" become ports/extension points plus `TODO(later-<feature>)` comments; nothing else is left as a placeholder.
- No `any`, no `@ts-ignore`, zero lint warnings, Prettier formatting (run `pnpm prettier --write packages/modules/<module>` at the end).
- Keep files small (prefer < 300 lines), one use case per file, TSDoc on the public API, comments explain why.
- Zod 4 is installed (`z.uuid()`, `z.iso.datetime()`, `z.email()`). TypeScript is 5.9 with `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`.
- `@supabase/supabase-js` is used untyped (`SupabaseClient`), rows validated with Zod. `supabase.rpc('fn', args)` returns `{ data, error }`.
- Use the `ActorContext` from `@pravah/kernel` (`requirePermission`, `requireOrganization`, `requireBranchAccess`). Customer-facing use cases use `requireActor` and the customer's own identity.
- Return `Result`; throw only for programmer errors. Map Supabase errors to `CommonErrors.Unexpected` (with the message in details) or to specific domain errors when the SQL function raises a known `errcode`/message (convention: SQL functions `raise exception 'CODE: message'` and adapters parse the leading `CODE`).

## Lessons from wave 1 (binding for every later module)

- **ESLint domain rule** is fixed in `@pravah/config` (regex allow-list). Domain files may import `@pravah/kernel`, `@pravah/events` and relative siblings; domain tests may also import `vitest`, `fast-check`, `@pravah/testing`. Never add per-module ESLint overrides or `eslint-disable` comments for `no-restricted-imports`.
- **Workspace dependencies** on other modules are already declared in your `package.json` and installed. Import them only through `@pravah/<module>`. If you need a module that is not declared, do not add it: use domain events or define a port, and note it in `NEEDS.md`.
- **Uncommitted dependencies**: modules finished earlier in the same run are in the working tree but not committed. `scripts/db-test.sh` applies only committed migrations plus your own, so run it with `DB_TEST_WITH=<dep1>,<dep2> bash scripts/db-test.sh <module>`; your task prompt gives the exact command.
- **supabase-js typing**: its query-builder generics hit TS2589 ("type instantiation is excessively deep") when wrapped. Follow the identity-access pattern: depend on a narrow structural client interface (`SupabaseClientLike`-style) in your adapters, validate every row with a Zod row schema, and add one test that constructs a real `createClient(...)` and passes it to your adapter factory to prove compatibility.
- **Outbox in production**: when the SQL function appends the event (`app.append_event`), the Supabase adapter must not also publish it; inject the no-op publisher pattern from `@pravah/organizations` (`outboxAppendedBySql`) and keep in-memory adapters publishing through the injected `EventPublisher`.
- **Grants**: Supabase grants `execute` on new functions to `anon` and `authenticated` by default through default privileges. Every function that is not meant for end users must `revoke execute ... from public, anon, authenticated` and grant only `service_role` (worker) or `authenticated` (user-facing, with in-function permission checks). Reviewers check this.
- **Keyset cursors** must include a unique tiebreaker (`(occurred_at, id)`), never a millisecond-truncated timestamp alone.
- **Public read paths** (anon) never read tenant tables directly; use dedicated public tables, views with masked columns, or `security definer` functions that return only public fields.
- Contract suites that import Vitest live under `src/infrastructure/__contracts__/` and are not re-exported from `src/index.ts`.
