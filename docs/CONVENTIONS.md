# Engineering conventions

Every contributor, human or agent, follows this document. The full product specification is in [SPEC.md](./SPEC.md); the architecture overview is in [HLD.md](./HLD.md); decisions are in [adr/](./adr/).

## 1. Repository shape

```
apps/web       Next.js 16 (App Router, RSC). Route groups: (public), (customer), (dashboard)/[orgSlug], (admin), (auth)
apps/mobile    Expo SDK 58 + Expo Router. Route groups: (public), (customer), (business)
packages/kernel         shared kernel (Money, Result, DomainError, ids, Clock, ...)
packages/events         typed, versioned event catalog + dispatcher contracts
packages/modules/<ctx>  one bounded context per package: src/domain, src/application, src/infrastructure, src/contracts, src/index.ts
packages/ui-web, ui-native, design-tokens, db-types, config, testing
supabase/migrations     SQL migrations, one or more per module, numbered by dependency wave
supabase/functions      Edge Functions (Deno) with a composition root each
supabase/tests          pgTAP tests: tenant isolation for every table, constraints, concurrency
docs/                   HLD, module LLDs, ADRs, ERD, events, runbooks, guides
```

Packages are consumed **just-in-time**: `exports` points at `src/index.ts`, nothing is prebuilt (ADR-0011). Next.js transpiles workspace packages, Vitest and Metro resolve TypeScript directly.

## 2. Architecture rules (enforced by ESLint)

- Dependency rule inside a module: `infrastructure -> application -> domain`, `contracts` may only use `domain`. `src/index.ts` is the only file other packages may import at runtime; the one exception is the test-only `@pravah/<module>/testing` entry for contract suites (ADR-0085), which only test files import.
- `src/domain/**` imports **only** `@pravah/kernel`, `@pravah/events` and sibling domain files. No Zod, no Supabase, no React.
- `src/application/**` and `src/contracts/**` are runtime-agnostic: no Supabase, React, Next or Expo imports. Zod is allowed (contracts).
- Cross-module calls go through the other module's public API (`@pravah/<module>`) or through domain events. Never `@pravah/x/src/...`.
- `Math.random` is banned; use the `RandomnessSource` port.

## 3. Domain layer

- Entities and aggregates are plain classes or readonly objects with behaviour; value objects from the kernel (`Money`, `Quantity`, `Percentage`, `Email`, `Phone`, `DateRange`).
- Expected failures return `Result<T, DomainError>` (`ok()` / `err()`); exceptions only for programmer errors.
- Every module defines its errors with `defineError('MODULE_CODE', 'friendly message')` in `src/domain/errors.ts`. Codes are stable and UI translates them.
- State machines are explicit: a `transition(from, event)` table plus a `canTransition` guard; invalid transitions return `CommonErrors.InvalidStateTransition`.
- Aggregates collect domain events (`pullEvents()`); the application layer hands them to the `EventPublisher` as part of the same unit of work.
- Ports (interfaces) live in `src/domain/ports.ts`: repositories, gateways, calculators. They are small and specific.

## 4. Application layer

- One use case per file, named `<Verb><Noun>UseCase` exposing `execute(input, ctx): AsyncResult<Output>`.
- `ctx` is `{ organizationId, actorId, permissions, correlationId, clock, logger }` (see `packages/modules/organizations` `ActorContext`). Permission checks happen here with `requirePermission(ctx, 'invoice.create')` **and** again in RLS.
- Entitlement checks (`EntitlementService.can(orgId, feature)` / `remaining(orgId, limit)`) happen in the use case before the write.
- Mutations that can be retried accept an `idempotencyKey`; the repository/SQL function must make the second call a no-op returning the first result.
- Optimistic concurrency: editable records carry `version`; updates pass the expected version and return `CommonErrors.Conflict` on mismatch.

## 5. Contracts

- `src/contracts/` holds Zod schemas for every input and output that crosses a process boundary (server actions, edge functions, mobile). Types are inferred from schemas; the UI imports these.
- Money in contracts is `{ amount: string, currency: 'INR' }` (minor units). Dates are ISO strings. Ids are UUID strings.

## 6. Infrastructure

- Two adapters per repository port: `InMemory<Name>Repository` (tests, demos) and `Supabase<Name>Repository`.
- Transactional writes that touch several tables or must append outbox events are **Postgres functions** called via `supabase.rpc(...)` (ADR-0005). The function appends events with `app.append_event(...)` inside the same transaction. supabase-js has no client-side transactions; never fake atomicity with sequential calls.
- Supabase repositories map rows through Zod row schemas (`src/infrastructure/rows.ts`); do not trust `any` from the client.
- External services sit behind ports with a mock adapter: `MockPaymentGateway`, `MockPushSender`, `MockCaptchaVerifier`, `MockEmailSender`... Switching to the real adapter needs only environment variables validated with Zod at startup.
- Every adapter passes the shared contract suite for its port (`describeContract` from `@pravah/testing`).

## 7. Database conventions (Postgres / Supabase)

- Tenant tables: `organization_id uuid not null references public.organizations(id)`, RLS enabled, policies built from `app.is_member(organization_id)` and `app.has_permission(organization_id, 'perm.key')`. Deny by default; service role bypasses.
- Customer-facing tables (wallet, claims, follows): policies on `auth.uid()` ownership plus org membership where the business must see them.
- Audit columns on every table: `created_at timestamptz not null default now()`, `updated_at timestamptz not null default now()` (trigger `app.set_updated_at()`), `created_by uuid`, `updated_by uuid`.
- Money: `amount_minor bigint not null` + `currency char(3) not null default 'INR'`. Never numeric/float for money.
- Quantities: `quantity_scaled bigint` (value x 1000) + `unit text`.
- Timestamps `timestamptz` in UTC; display converts to the org timezone.
- Soft delete on master data: `deleted_at timestamptz`. Financial records are never deleted: `status = 'void'` + reversal rows.
- Optimistic concurrency: `version integer not null default 1`, bumped by trigger `app.bump_version()`.
- Gapless document numbers: `app.next_document_number(org_id, series_key, fiscal_year)` (row-locked counter).
- Idempotency: `app.idempotency_keys(organization_id, scope, key, response jsonb)`; SQL functions check and store.
- Naming: snake_case tables (plural), columns singular, FKs `<table_singular>_id`, indexes `<table>_<cols>_idx`, policies `<table>_<action>_<who>`.
- Every query path has an index. Add `-- explain: <reason>` comments next to non-obvious indexes.
- Each module owns a migration `supabase/migrations/<wave><nn>_<module>.sql` and a pgTAP file `supabase/tests/<module>.sql` that proves tenant isolation for **every** table it creates (member of org A cannot read or write org B), plus constraint and concurrency tests where the LLD calls for them.
- Run `scripts/db-test.sh <module>` locally: it builds an ephemeral database, applies the foundation plus all committed migrations up to that module, then runs its pgTAP file.

## 8. Testing

- Vitest for domain/application/infrastructure(in-memory). Property tests with fast-check for money, tax, ledger balance, rule-engine determinism, code uniqueness.
- Coverage thresholds for critical packages are set in their `vitest.config.ts`.
- Contract suites in `src/infrastructure/__contracts__/<port>.contract.ts`, published through the test-only `@pravah/<module>/testing` entry (`package.json` `exports['./testing']` → `src/infrastructure/__contracts__/index.ts`) so adapters elsewhere can run them. They import Vitest, so `src/index.ts` never re-exports them; an `entry-points.test.ts` in each module guards this (ADR-0085).
- pgTAP for the database, Playwright for web journeys, Jest + RNTL for mobile components, Maestro flows under `apps/mobile/.maestro`.
- Tests are deterministic: `FixedClock`, `SequentialIdGenerator`, `SeededRandomnessSource`.

## 9. Code style

- TypeScript strict + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`. No `any`, no `@ts-ignore`, no non-null assertions without a `// reason:` comment.
- Zero ESLint warnings. Prettier formatting (100 cols, single quotes).
- Small files and functions; constants instead of magic strings; TSDoc on public API; comments explain why.
- No placeholder code without a `TODO(<tag>)` that `pnpm todo:collect` tracks in `docs/TODO.md`. Tags: `later-<feature>` for "designed now, built later" items (e.g. `TODO(later-einvoicing)`).
- No dead code, no commented-out code.

## 10. UI

- Web: Server Components by default; `'use client'` only where interaction needs it. Server Actions and Route Handlers call use cases through the composition root (`apps/web/src/server/container.ts`). Zod-validate every input.
- Every screen has loading (skeleton shimmer), empty, and error states. Both themes. Phone, tablet and desktop widths.
- Motion only on `transform`/`opacity`, respects `prefers-reduced-motion`, lazy-loads heavy animation code.
- Strings come from the i18n catalogs (`next-intl` on web, `i18next` on mobile); never hard-code user-facing text.
- Money renders through `Money.format()` or the `<Money />` component. Dates through locale-aware formatters in the org timezone.

## 11. Documentation

- Each module keeps `docs/modules/<module>.md`: responsibilities, entities and invariants, ports, use cases, state machines (Mermaid), tables and RLS, events published/consumed, extension points.
- Decisions that affect more than one module get an ADR (`docs/adr/NNNN-title.md`: context, decision, alternatives, consequences). ADR numbers are assigned in blocks per area (see `docs/adr/README.md`).
