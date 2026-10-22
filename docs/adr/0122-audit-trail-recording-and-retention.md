# ADR-0122: Audit trail recording, immutability and retention

Status: Accepted · Area: audit (affects every module, platform-admin, organizations)

## Context

The specification requires an audit log of every sensitive action (who, what, when, before/after, IP or device), viewable and exportable by owners, with a full trail for admin impersonation. Every bounded context produces such actions, several of them already publish domain events for the same facts, and the log must be trustworthy: nobody, including the service role, may edit or delete entries outside a controlled retention purge.

Open questions this record settles for other modules: how to record, what to pass, whether to record when an event already exists, and what "immutable" means operationally.

## Decision

1. **One write path, two entry points.** Modules record through the `AuditTrail` port (`record(input, ctx)`) or `RecordAuditEntryUseCase`; both end in the SQL function `audit_record`, which is the only way rows enter `audit_entries`. Other modules' SQL functions may call `app.audit_append` inside their own transaction when the audit entry must commit with the state change.
2. **The context decides the actor.** A signed-in user is always the actor of what it records, at the current time, in an organization it belongs to; overrides are ignored (in TypeScript and again in SQL from the JWT role). Only the service role (workers, edge functions) may name the actor, the time and the event id, which is how event handlers attribute entries to the real person and deduplicate redeliveries. A user-supplied event id is dropped because `(event_id, action)` is unique platform-wide and would otherwise let a member pre-empt the handler's entry.
3. **Sensitive catalog events are recorded centrally.** `audit.on<Event>` handlers record `InvoiceVoided`, `MemberRemoved`, `PeriodLocked`, `SubscriptionChanged`, `VerificationDecided`, `OrganizationSuspended`, `ClaimApproved`, `ClaimRejected`, `DrawCompleted` and `ReviewModerated`. Producers of these events must **not** also call the trail for the same fact; `(event_id, action)` is unique so redelivery never duplicates. Actions without an event (edits, exports, settings) are recorded directly from the use case.
4. **Redaction happens before persistence.** `before`/`after` are passed as whole snapshots; `redactSensitive` masks password/token/secret/otp/pin and API, private, access or signing keys (fully), pan/gstin/GST numbers (last 4), phone (last 2) and email before the value leaves the process, and the diff is computed from the redacted values. Postal PIN codes (`pinCode`) are address data and stay readable.
5. **Immutable means immutable.** Triggers raise `AUDIT_ENTRIES_IMMUTABLE` on update, delete and truncate for every role; insert/update/delete privileges are revoked from `anon`, `authenticated` and `service_role`. The only delete path is `audit_purge_expired`, which sets a transaction-local flag the trigger honours and records the purge as a platform entry.
6. **Retention is a platform setting with floors.** Three years by default, seven for financial actions (recognised by action prefix), configurable upwards per environment, never below 365 / 2555 days. Retention is not per organization in this version. The purge is platform-wide, so only the service role runs it (execute granted to `service_role` alone, revoked by name from `anon`/`authenticated` because of Supabase's default privileges, and a role check inside the function), in bounded batches that each commit and audit themselves.
7. **Action vocabulary.** Actions are `subject.verb` identifiers (`^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$`), subject types are single identifiers. Financial prefixes are listed in `FINANCIAL_ACTION_PREFIXES` and `app.audit_is_financial_action`; a module introducing a new money-bearing subject adds its prefix to both. Reward claims, draws, prizes and rewards (`claim.`, `draw.`, `prize.`, `reward.`) are financial: they decide who receives something of value and prizes post to accounting.
8. **The audit log publishes no events.** It is a sink. Alerting or analytics subscribe to the same domain events or query the log.
9. **Keyset timestamps have millisecond precision.** `audit_entries.occurred_at` and `impersonation_sessions.started_at` are truncated to milliseconds on write (and checked), because cursors round-trip through JavaScript `Date`s; with microseconds, rows sharing one transaction's `now()` would be skipped by the next page and the CSV export. Other modules' SQL functions calling `app.audit_append` get the truncation for free.

## Alternatives considered

- *Each module writes its own audit table.* Rejected: no single place to view/export, inconsistent redaction, no shared immutability guarantee.
- *Generic row-change capture (triggers on every table).* Rejected: captures noise, not intent (no action names, no actor context from the application), and would store unredacted secrets.
- *Record only from events.* Rejected: many sensitive actions (exports, settings edits, impersonation) have no event, and events would then need to carry before/after snapshots.
- *Allow the service role to delete for GDPR erasure.* Rejected: erasure requests are handled by redaction at write time plus the retention purge; the log must not be editable by any online credential.
- *Per-organization retention now.* Deferred: legal minima make shortening pointless and lengthening is a platform concern; the policy value object already supports it when needed.

## Consequences

- Every module depends on `@pravah/audit` (the port and the use case) and passes the `ActorContext` it already has; tests use `createInMemoryAudit()`.
- Producers of the ten sensitive events get audit entries for free and must avoid double recording.
- Adding a sensitive field name to the redaction vocabulary is a change in one place (`redaction.ts`) and applies to every module.
- The purge must be scheduled (service role) and the platform must decide the retention per environment; until it runs, the log only grows.
- `audit_entries` rows cannot be fixed by hand; a wrong entry is corrected by recording a new one that references the first (same subject, action `*.corrected`).
