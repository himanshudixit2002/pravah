# ADR-0128: Admin writes audit in their own transaction, carrying the event id

Status: Accepted · Date: 2026-10-26 · Area: platform-admin (affects audit, organizations, reviews)

## Context

Every platform-admin action must be audited (brief, SPEC "admin console ... full audit trail"),
and the task requires proving it in pgTAP. ADR-0122 gives two write paths into the audit log: the
`AuditTrail` port (`audit_record`) and `app.audit_append` inside another module's SQL function. It
also says the audit module records ten sensitive catalog events itself (`audit.on<Event>`), and that
producers of those events "must not also call the trail for the same fact". Three of them are
produced here: `VerificationDecided`, `OrganizationSuspended` and `ReviewModerated`.

Relying on the handlers alone for those three would leave the audit entry eventually consistent
(written when the worker drains the outbox) and impossible to assert in pgTAP, while every other
admin action would be audited synchronously. Writing a second entry in the transaction would
violate ADR-0122.

## Decision

1. **Every admin write is a `security definer` SQL function** that checks
   `app.is_platform_admin()`, changes state, appends its events and calls
   `app.admin_record_action`, which writes the audit entry through `app.audit_append` **and** a
   `platform_admin_actions` row (the console's fast admin view) in the same transaction.
2. **For the sensitive events the entry carries the event id and the handler's exact action**
   (`verification.decided`, `organization.suspended`, `review.moderated`). `app.append_event`
   returns the id; `app.audit_append` stores it. When `audit.on<Event>` later records the same
   event, `(event_id, action)` is unique and `audit_append` returns the existing row: one entry
   per fact, committed with the decision. This keeps ADR-0122's rule (no second entry) and makes
   the entry synchronous.
3. **Other admin actions** (reactivation, grants, settings, taxonomy, moderation of non-review
   subjects, risk triage, blocklist, outbox retries, impersonated actions) record their own
   `subject.verb` action; event ids are attached where an event exists, for traceability.
4. **Changes made through another module's API are audited by that module.** A plan override
   goes through billing-plans' `AdminOverrideSubscriptionUseCase`; billing emits
   `SubscriptionChanged` (sensitive, recorded centrally), so platform-admin only adds the admin log
   row through `admin_log_action`, which accepts an allow-list of such actions (`plan.overridden`).
   Impersonation start and end are audited by the audit module's own functions; the admin log row
   links to that entry.
5. **The in-memory adapters mirror the SQL**: use cases stamp events before the write, the
   adapter records through the audit module's `AuditTrail` with trusted provenance (the admin as
   actor, the action time, the stamped event id), and the in-memory trail deduplicates on
   `(eventId, action)` just like SQL. Tests run the audit module's real handlers against the bus
   and assert a single entry.
6. **`platform_admin_actions` is append-only** (immutability trigger, no write privilege for any
   role, the service role included), like `audit_entries`.

## Alternatives

- *Handlers only for the sensitive events*: eventual, untestable in pgTAP, inconsistent with the
  other admin actions.
- *A different action name in the transaction* (`platform.organization.suspended`): two entries for
  one fact, exactly what ADR-0122 forbids.
- *Audit from TypeScript after the RPC*: a crash between the two leaves an unaudited change; the
  outbox exists precisely to avoid that class of gap.

## Consequences

- pgTAP proves each admin function writes its entry, that the sensitive ones carry the outbox
  event id, and that a handler-style `audit_record` call with that id returns the same row.
- A module that adds a sensitive event produced by an admin action must use the handler's action
  name in its `admin_record_action` call (the mapping table is `SENSITIVE_EVENT_MAPPINGS`).
- New indirect admin actions (through another module's API) must be added to the
  `admin_log_action` allow-list rather than logged freely.
