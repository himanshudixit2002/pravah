# audit brief

Wave 1 · `@pravah/audit` · migration `20261021010500_audit.sql` · pgTAP `supabase/tests/audit.sql` · LLD `docs/modules/audit.md` · ADR range 0122

## Scope (SPEC: audit log of every sensitive action; owners view and export; impersonation audit)

An append-only audit log: who, what, when, before/after values, IP or device, correlation id. A `AuditTrail` port other modules call from use cases (`record({ action, subjectType, subjectId, before, after })`), an event-driven recorder for the catalog's sensitive events (InvoiceVoided, MemberRemoved, PeriodLocked, SubscriptionChanged, VerificationDecided, OrganizationSuspended, ClaimApproved/Rejected, DrawCompleted, ReviewModerated), queries with filters, CSV export, retention policy (configurable, default 7 years for financial actions), and platform-level audit (admin actions, impersonation sessions with consent reference).

## Depends on

Foundation. Consumed by: every module (port), platform-admin, organizations.

## Public API (minimum)

- Port `AuditTrail` + `InMemoryAuditTrail` + `SupabaseAuditTrail` (insert via RPC `audit_record` so service-role and user contexts both work), contract suite.
- `redactSensitive(before/after)` pure helper that masks fields named like password, token, secret, otp, pan, gstin (keep last 4), phone (mask), email (mask).
- Use cases/queries: `RecordAuditEntry`, `ListAuditEntries` (filters: actor, action, subject, date range; keyset pagination), `ExportAuditCsv` (streams rows to a CSV string builder; property test that quoting round-trips), `ListPlatformAudit` (admin).
- Event handler `audit.recordSensitiveEvents` subscribed to the events listed above (one handler per event name is fine; names `audit.on<Event>`).
- Contracts: `AuditEntryDto`, `AuditFilterInput`.

## Tables

- `audit_entries` (id, organization_id null for platform actions, actor_id, actor_type user|service|system, action text, subject_type, subject_id, before jsonb, after jsonb, diff jsonb (computed shallow diff), ip inet, device text, correlation_id, event_id, occurred_at). Indexes: (organization_id, occurred_at desc), (subject_type, subject_id), (actor_id, occurred_at desc). No update/delete policies at all; a trigger raises on update/delete (`audit_entries_immutable`).
- `impersonation_sessions` (id, admin_user_id, organization_id, target_user_id, consent_reference, started_at, ended_at, reason).

## RLS

Org members with `audit.view` read their org's entries; platform admins read all; inserts only through the RPC (security definer) which validates membership or service role.

## Tests

Redaction, diff computation, CSV escaping property test, handler mapping for each subscribed event with sample payloads built from the catalog. pgTAP: isolation, immutability trigger, insert via RPC by a member without `audit.view` still allowed (recording ≠ viewing), viewer without permission denied select.
