# ADR-0007: Money as bigint minor units with explicit rounding

Status: Accepted · Date: 2026-10-21

## Decision

- `Money` in the kernel wraps a `bigint` amount of minor units and a `Currency`. Postgres stores `amount_minor bigint` plus `currency char(3)`. JSON carries `{ amount: "12345", currency: "INR" }`.
- Every lossy operation takes a `RoundingMode`; the default is `HALF_UP` (half away from zero), which matches Indian invoice rounding. Tax uses line-level or invoice-level rounding as configured by the organization (tax module).
- Allocation uses the largest-remainder method so splits never lose a paisa.
- Display is hand-grouped for Indian locales (₹1,00,000.00) so output is identical on V8, Hermes and Deno.

## Alternatives

- `numeric` columns with floats in TypeScript: floating point in JavaScript makes 0.1 + 0.2 wrong; rejected.
- A decimal library: an extra dependency outside the fixed stack; `bigint` is enough.

## Consequences

- Property-based tests in `@pravah/kernel` guard the invariants.
