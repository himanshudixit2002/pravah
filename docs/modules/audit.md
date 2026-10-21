# audit

Wave 1 · `@pravah/audit` · migration `20261021010500_audit.sql` · pgTAP `supabase/tests/audit.sql` · ADR-0122

## Responsibilities

- Keep an **append-only audit log** of every sensitive action: who (actor id and type), what (action, subject), when (`occurredAt`), before/after snapshots with secrets redacted, a shallow diff, IP or device, and the correlation id of the request.
- Offer a `AuditTrail` port every module records through from its use cases, and record the catalog's sensitive events on producers' behalf (`audit.on<Event>` handlers).
- Let owners (anyone with `audit.view`) list, filter and export their organization's log as CSV; let platform admins read platform-level entries and every organization.
- Keep **platform-level audit**: admin actions and "view as" impersonation sessions with a consent reference, visible to the organization they touched.
- Enforce **retention**: three years by default, seven for financial actions, configurable upwards only; the purge is itself audited.

Out of scope: the UI, alerting on suspicious entries, long-term cold storage of purged rows (see extension points).

## Entities and invariants

| Entity | Key fields | Invariants |
| --- | --- | --- |
| `AuditEntry` | `id`, `organizationId` (null = platform), `actorId`, `actorType` `user\|service\|system`, `action`, `subjectType`, `subjectId`, `before`, `after`, `diff`, `ip`, `device`, `correlationId`, `eventId`, `occurredAt` | Immutable once written. `action` matches `^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$` ("subject.verb"), `subjectType` matches `^[a-z][a-z0-9_]*$`. A `user` actor always has an id. `before`/`after` are stored **redacted**; `diff` is computed from the redacted values. `(eventId, action)` is unique, so a redelivered event is a no-op. |
| `ImpersonationSession` | `id`, `adminUserId`, `organizationId`, `targetUserId`, `consentReference`, `reason`, `status` `active\|ended`, `startedAt`, `expiresAt`, `endedAt`, `endedBy`, `version` | Admin ≠ target; consent reference 1..200 chars; reason 1..1000; 1..240 minutes; `ended ⇔ endedAt not null`. `expired` is derived from `expiresAt`, never stored. The target must be an active member of the organization. |
| `RetentionPolicy` (value) | `defaultDays`, `financialDays` | `defaultDays ≥ 365`, `financialDays ≥ 2555`; defaults 1095 / 2555. |

### Redaction (`redactSensitive`)

Keys are split on camelCase / snake_case / kebab-case boundaries and matched as whole tokens (plurals too), so `passwordHash` and `otp_code` match while `company` or `expand` do not.

| Tokens | Rule | Example |
| --- | --- | --- |
| password, passwd, token, secret, otp, pin, cvv, authorization, credential | full mask | `[REDACTED]` |
| pan, gstin, aadhaar | keep last 4 | `***********F1ZV` |
| phone, mobile, whatsapp | keep last 2 | `***********10` |
| email | first letter + domain | `t***@example.com` |

Arrays under a sensitive key keep their shape; objects under one become `[REDACTED]`.

### Shallow diff (`computeShallowDiff` ≡ `app.audit_shallow_diff`)

Top-level fields whose value changed, each as `{ before, after }`; nested values are compared structurally (key order ignored) and reported whole. `null` next to an object is a create/delete (every field from/to `null`); scalars or arrays compare whole under the `$value` key; both sides absent → `null`; identical → `{}`. The TypeScript and SQL implementations must agree; both test suites check the same cases.

### Actor resolution (`prepareAuditEntry`)

| Caller | Actor | `occurredAt` | Organization |
| --- | --- | --- | --- |
| Signed-in user (`ctx.actorId` set) | always `ctx.actorId`, type `user`; overrides in the input are ignored | `clock.now()` | `ctx.organizationId`; `null` only for platform admins |
| Service context (`permissions === '*'` and no actor: workers, edge functions with the service key) | `input.actor` (`{ id, type }`) or `service` | `input.occurredAt` or now | `ctx.organizationId` (may be null) |

`audit_record` applies the same rule server-side from the JWT role, so a user client cannot forge an actor even by calling the RPC directly.

## Ports

```ts
interface AuditTrail {
  record(input: AuditRecordInput, ctx: ActorContext): AsyncResult<AuditEntry>;
}
interface AuditEntryQuery {
  list(filter: AuditFilter, page: PageRequest): AsyncResult<Page<AuditEntry>>;
  findById(id, scope): AsyncResult<AuditEntry | null>;
}
interface AuditRetention {
  purgeExpired(policy: RetentionPolicy): AsyncResult<{ deleted: number }>;
}
interface ImpersonationSessions {
  start(session: NewImpersonationSession, ctx): AsyncResult<ImpersonationSession>;
  end(id, ctx): AsyncResult<ImpersonationSession>;
  findById(id, filter): AsyncResult<ImpersonationSession | null>;
  list(filter, page): AsyncResult<Page<ImpersonationSession>>;
}
```

Adapters: `InMemoryAuditTrail` (implements all three audit ports), `InMemoryImpersonationSessions`, `SupabaseAuditTrail` (record + purge), `SupabaseAuditEntryQuery`, `SupabaseImpersonationSessions`. Every Supabase adapter talks to the database only through `rpc`, so `FakeAuditRpcClient` (an in-process stand-in for the SQL functions) lets them pass the same contract suites (`auditTrailContract`, `impersonationSessionsContract`) as the in-memory adapters.

How another module records:

```ts
// in a use case, with the request's ActorContext
await audit.trail.record(
  { action: 'invoice.voided', subjectType: 'invoice', subjectId: invoice.id, before, after },
  ctx,
);
```

Composition: `createAuditModule({ supabase | rpc, clock })` for production, `createInMemoryAudit()` for tests and demos (deterministic clock and ids), `assembleAuditModule(adapters)` for anything else.

## Use cases and queries

| Name | Who | What |
| --- | --- | --- |
| `RecordAuditEntryUseCase` | any signed-in member | Validates `RecordAuditEntryInput`, records with the actor from the context. No permission required: a cashier's actions are logged too. |
| `ListAuditEntriesQuery` | `audit.view` or platform admin | Organization log, filters (actor, actor type, action, action prefix, subject, correlation id, `[from, to)`), keyset pagination. |
| `GetAuditEntryQuery` | same | One entry within the caller's scope. |
| `ListPlatformAuditQuery` | platform admin | Scope `platform` (default: entries with no organization), `all`, or one `organizationId`. |
| `ExportAuditCsvUseCase` | `audit.view` or platform admin | Streams pages into a `CsvBuilder` (RFC 4180, formula-neutralised cells), up to `maxRows` (default 10k, max 100k, `truncated` flag), then records `audit.exported`. |
| `PurgeExpiredAuditEntriesUseCase` | service context or platform admin | Validates the policy against the floors and calls `AuditRetention.purgeExpired`. |
| `StartImpersonationSessionUseCase` | platform admin | Consent reference, reason, 1..240 minutes; session + `platform.impersonation.started` entry in the target organization. |
| `EndImpersonationSessionUseCase` | platform admin | Active sessions only; `platform.impersonation.ended` entry. |
| `GetImpersonationSessionQuery`, `ListImpersonationSessionsQuery` | platform admin, or `audit.view` for sessions that targeted the caller's organization | Members are pinned to their own organization whatever they ask for. |

Every use case re-validates its input with the contract schema (`parseInput`), so server actions and edge functions get `VALIDATION_FAILED` with issue paths.

## State machine: impersonation session

```mermaid
stateDiagram-v2
    [*] --> active: audit_start_impersonation (admin, consent, target is a member)
    active --> ended: audit_end_impersonation (any platform admin)
    active --> expired: now >= expiresAt (derived, no job)
    ended --> [*]
    expired --> [*]
```

`end` on `ended` or `expired` fails with `INVALID_STATE_TRANSITION` in the domain and `AUDIT_IMPERSONATION_NOT_ACTIVE` from SQL.

## Sequence: a voided invoice reaches the log twice (and is stored once)

```mermaid
sequenceDiagram
    participant UC as sales VoidInvoiceUseCase
    participant DB as Postgres (sales fn)
    participant OB as outbox / dispatcher
    participant H as audit.onInvoiceVoided
    participant AR as audit_record (service role)
    UC->>DB: void_invoice(...) appends InvoiceVoided
    DB-->>OB: event (at least once)
    OB->>H: handle(event)
    H->>H: mapSensitiveEvent → action invoice.voided, actor from envelope, eventId
    H->>AR: rpc audit_record(p_event_id = event.id, p_actor_id, p_occurred_at)
    AR->>AR: app.audit_append: unique (event_id, action) → insert or return existing
    AR-->>H: row
    OB->>H: handle(event) again (redelivery)
    H->>AR: same call
    AR-->>H: the existing row (no duplicate)
```

A module may also call `trail.record` directly from its use case for actions that have no event (edits, exports, settings changes). The handler path and the direct path never collide: direct records carry no `eventId`.

## Tables and RLS

### `audit_entries`

Columns as in the entity, plus `created_at` (insert time; `occurred_at` is the action time). No `updated_*`/`version`: rows never change. `organization_id` references `organizations` (no cascade: the log outlives nothing by accident); `actor_id` has no FK so deleted accounts keep their history.

Indexes: `(organization_id, occurred_at desc, id desc)` keyset listing; `(organization_id, action, occurred_at desc)`; `(subject_type, subject_id, occurred_at desc)`; `(actor_id, occurred_at desc) where actor_id is not null`; `(occurred_at desc, id desc) where organization_id is null` platform scope; `(correlation_id)`; `(occurred_at)` purge; unique `(event_id, action) where event_id is not null`.

Immutability: trigger `audit_entries_immutable` (before update or delete, per row) and `audit_entries_no_truncate` raise `AUDIT_ENTRIES_IMMUTABLE`, for every role including superusers. The only exception is a delete while the transaction-local setting `app.audit_purge = 'on'` is set, which `audit_purge_expired` sets and resets.

RLS: `select` for `authenticated` when `app.is_platform_admin()` or (`organization_id is not null and app.has_permission(organization_id, 'audit.view')`). No insert/update/delete policies. `insert, update, delete, truncate` are revoked from `anon`, `authenticated` **and** `service_role`: inserts only through `audit_record` / `app.audit_append` (security definer).

### `impersonation_sessions`

Standard columns (`version`, `created_*`, `updated_*`, standard triggers). FKs to `auth.users` (admin, target) and `organizations`. Checks: `expires_at > started_at`, `(status = 'ended') = (ended_at is not null)`, `admin_user_id <> target_user_id`.

Indexes: `(organization_id, started_at desc, id desc)`, `(admin_user_id, started_at desc)`, `(target_user_id, started_at desc)`, `(expires_at) where status = 'active'`.

RLS: `select` for `authenticated` when platform admin or `app.has_permission(organization_id, 'audit.view')`. Writes revoked from `anon` and `authenticated`; only `audit_start_impersonation` / `audit_end_impersonation` write.

### SQL functions

| Function | Security | Who | Notes |
| --- | --- | --- | --- |
| `app.audit_shallow_diff(before, after)` | immutable helper | - | mirrors `computeShallowDiff` |
| `app.audit_is_financial_action(action)` | immutable helper | - | mirrors `FINANCIAL_ACTION_PREFIXES` |
| `app.audit_append(...)` | definer, `service_role` | other modules' SQL functions | no auth checks; dedupes on `(event_id, action)`; computes the diff |
| `audit_record(...)` | definer, `authenticated` + `service_role` | everyone | JWT role `service_role` → trusted actor/time; `authenticated` → actor = `auth.uid()`, must be a member (or platform admin; platform-level needs admin); anything else → `UNAUTHENTICATED` |
| `audit_list_entries(...)` | invoker (RLS applies), stable | `authenticated` + `service_role` | explicit checks raise `FORBIDDEN` / `VALIDATION_FAILED`; keyset `(occurred_at, id) < (cursor)`; limit ≤ 101 |
| `audit_purge_expired(default_days, financial_days, limit)` | definer, `service_role` only | scheduled job | floors 365 / 2555; deletes by age with `for update skip locked`; records `platform.audit.purged` |
| `audit_start_impersonation(...)`, `audit_end_impersonation(...)` | definer, `authenticated` | platform admins (never the service role) | session + audit entry in one transaction |
| `audit_list_impersonation_sessions(...)` | invoker (RLS applies), stable | `authenticated` + `service_role` | admins: all; members: own organization with `audit.view` |

Errors follow the `'CODE: message'` convention; `mapRpcError` turns them into `AuditErrors.*` / `CommonErrors.*`, SQLSTATE `42501` into `FORBIDDEN`, and anything else into `UNEXPECTED` with the raw failure in `details`.

## Events

Published: none. The audit log is a sink; it does not emit events of its own (ADR-0122).

Consumed (`audit.on<Event>`, one handler each, built by `createSensitiveEventHandlers({ trail, clock })` in the worker's service context):

| Event | Action | Subject | Actor |
| --- | --- | --- | --- |
| `InvoiceVoided` | `invoice.voided` | `invoice` / `invoiceId` | envelope actor |
| `MemberRemoved` | `organization_member.removed` | `organization_member` / `userId` | envelope actor |
| `PeriodLocked` | `accounting_period.locked` | `accounting_period` / `periodId` | envelope actor |
| `SubscriptionChanged` | `subscription.changed` | `subscription` / `subscriptionId` | envelope actor |
| `VerificationDecided` | `verification.decided` | `verification_request` / `requestId` | envelope actor, else `decidedBy` |
| `OrganizationSuspended` | `organization.suspended` | `organization` / `organizationId` | envelope actor, else `suspendedBy` |
| `ClaimApproved` / `ClaimRejected` | `claim.approved` / `claim.rejected` | `claim` / `claimId` | envelope actor, else `approvedBy` / `rejectedBy` when it is a UUID |
| `DrawCompleted` | `draw.completed` | `draw` / `drawId` | envelope actor |
| `ReviewModerated` | `review.moderated` | `review` / `reviewId` | envelope actor, else `moderatedBy` when it is a UUID |

The full payload is stored as `after` (redacted), `occurredAt` is the event time, `eventId` the envelope id, and the actor type is `user` when an actor is known, otherwise `system`.

## Retention

`audit_purge_expired` is meant to run nightly from the scheduled-jobs edge function with the service key (`PurgeExpiredAuditEntriesUseCase` in a service context). Financial actions are recognised by prefix (`invoice.`, `credit_note.`, `debit_note.`, `payment.`, `refund.`, `journal.`, `ledger.`, `accounting_period.`, `bank.`, `subscription.`, `billing.`, `expense.`, `purchase.`, `vendor_bill.`, `wallet.`, `payout.`, `tax.`, `voucher.`, `coupon.`) and keep seven years; everything else three. Operators may lengthen either period per environment, never shorten below the floors.

## Extension points

- **Cold storage before purge**: `AuditRetention` is the seam; an adapter can export expired rows to object storage before calling `audit_purge_expired`.
- **Per-organization retention**: add an `organization_id` override table and a parameter to `audit_purge_expired`; the TypeScript policy value object already carries both periods.
- **Alerting**: subscribe a handler to the same sensitive events, or query `audit_list_entries` by `correlationId`/`actionPrefix`; no change to the log is needed.
- **More sensitive events**: add a row to `SENSITIVE_EVENT_MAPPINGS`; the handler name and dedupe come for free.
- **Customer-facing impersonation** (customers without an organization): relax `impersonation_sessions.organization_id` and the membership check in `audit_start_impersonation`.

## Open TODO(later-*) items

None. Nothing in the audit scope is marked "designed now, built later".

## Known limitations and notes

- Redaction is key-based; a secret stored under an unrelated key name (`notes: 'password is x'`) is not masked. Callers should pass snapshots, not free text.
- The retention purge reads `now()` from the database; the in-memory adapter uses its injected clock so tests stay deterministic.
- `packages/modules/audit/eslint.config.js` carries a module-level override of the domain import rule because the shared config's gitignore-style negations reject every import; see `packages/modules/audit/NEEDS.md`.
