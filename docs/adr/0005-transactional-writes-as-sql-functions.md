# ADR-0005: Multi-table writes are Postgres functions called through RPC

Status: Accepted · Date: 2026-10-21

## Context

supabase-js has no client-side transactions. Issuing an invoice touches invoices, lines, document sequences, stock and the outbox; redeeming a voucher must be atomic under concurrency.

## Decision

- Any write that spans tables or must be atomic is a `security definer` Postgres function in the owning module's migration (for example `sales_issue_invoice`, `rewards_redeem_voucher`). It validates the caller with `app.has_permission`, performs the writes, enforces caps with row locks, appends events and returns the result as jsonb.
- The application layer still owns the business rules: the TypeScript use case validates, computes (tax, totals, rule evaluation) and then calls the repository method that wraps the RPC. The SQL function re-checks invariants the database can express (balanced journals, caps, state transitions) so a bypassed client cannot break them.
- Single-table reads and simple writes use supabase-js with RLS.
- Idempotency keys are checked and stored inside the function (`app.idempotency_lookup/store`).

## Alternatives

- A direct Postgres connection from Next.js with real transactions: works on web but not on mobile, and bypasses RLS unless carefully re-applied; rejected as the primary path.
- Sequential supabase-js calls: not atomic; rejected.

## Consequences

- Business-critical SQL is covered by pgTAP tests, including concurrency tests with `pg_advisory`-free row locking.
- Infrastructure adapters are thin; in-memory adapters implement the same port for unit tests.
