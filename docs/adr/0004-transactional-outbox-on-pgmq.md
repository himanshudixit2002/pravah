# ADR-0004: Transactional outbox with pgmq transport and idempotent handlers

Status: Accepted · Date: 2026-10-21

## Context

Modules must react to each other's state changes (InvoiceIssued -> accounting, rewards, notifications, reporting) without knowing each other, and no event may be lost or applied twice.

## Decision

- `app.append_event(...)` inserts into `public.outbox_events` **and** sends to the pgmq queue `domain_events` inside the caller's transaction. SQL functions that change state call it, so state and event commit together.
- A worker (Edge Function `event-worker`, triggered by pg_cron through pg_net every 10 s and on demand) reads messages with a visibility timeout, parses them with `parseDomainEvent`, dispatches to handlers through `EventDispatcher`, archives on success and leaves failures to become visible again (exponential visibility timeout, parked after 10 attempts).
- Delivery is at least once. Every handler has a unique name; `public.processed_events (event_id, handler_name)` makes a second delivery a no-op.
- When pgmq is unavailable (ephemeral test databases), `app.claim_outbox_batch` offers the same semantics by polling `outbox_events`.
- The catalog in `@pravah/events` is the single typed, versioned definition of every event. Adding a version means adding `EventV2` next to `EventV1` and keeping both parsers.

## Alternatives

- Database triggers calling handlers synchronously: couples modules and makes a failing handler fail the user's request; rejected.
- An external broker (Kafka, SQS): not in the fixed stack; rejected.

## Consequences

- Handlers must be idempotent and tolerate reordering.
- Replaying history is possible from `outbox_events`.
