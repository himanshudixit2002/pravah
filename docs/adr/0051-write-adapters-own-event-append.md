# ADR-0051: Write adapters own the event append for user-scoped writes

Status: Accepted · Date: 2026-10-21

## Context

ADR-0004/0005 put events on the transactional outbox through `app.append_event`, callable only by the service role from inside SQL functions. User-facing writes in identity-access (`identity_register_user`, `identity_record_login`) run as the signed-in user through `supabase.rpc`, so the application layer cannot append the event itself without faking atomicity with a second call. The same use cases must also run on the in-memory adapters in tests and demos, where no SQL function exists.

## Decision

- A port method whose write produces an event documents that fact (`register` → `UserRegistered`, `recordLogin` → `NewLoginDetected`), and every adapter guarantees the append happens with the write: the Supabase adapter calls the SQL function that appends inside its transaction; the in-memory adapter publishes to the injected `EventPublisher` as part of the same method.
- Use cases never publish these events themselves and tests assert on the bus the in-memory adapter publishes to.
- The event payload is built in one place per adapter from the persisted row, so SQL and TypeScript agree on the shape the catalog defines.

## Alternatives

- Use case publishes through an `EventPublisher` after the RPC: not atomic from a client (ADR-0005 forbids it), and the Supabase publisher would need the service role.
- Aggregates collect events and a unit-of-work flushes them: correct for server-side workers with the service role; for user-initiated writes it still ends in a SQL function, so the function is the unit of work.

## Consequences

- Modules whose writes run as the user follow the same pattern; worker-side writes with the service role may keep the "aggregate collects, application publishes" style.
- Contract suites for such ports must cover the event (the session-registry suite checks `isNewDevice`; the use-case tests check the bus).
