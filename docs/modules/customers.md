# customers

Wave 1 · `@pravah/customers` · migration `20261021010700_customers.sql` · pgTAP `supabase/tests/customers.sql` · ADR range 0074-0075 (none needed yet)

## Responsibilities

The CRM of one business and the bridge between a business's records and a platform account:

- customer profiles (contacts, GSTIN for B2B, birthday, tags, notes, consent flags) and postal addresses,
- a purchase-stats read model (visit count, lifetime spend, outstanding, first/last purchase) kept current from sales events,
- rule-based segments: a small JSON DSL evaluated in TypeScript (Customer 360, rewards facts) and in SQL (previews, membership, notifications audiences), both proven equal on shared fixtures,
- CSV import with a validation preview and per-row results, CSV export (`customer.export`),
- duplicate detection (trigram names) and merge (field precedence, references repointed, stats re-summed),
- **customer linking**: a platform user sees a business's documents only after verifying the phone or email the business recorded, by one-time code or through an invoice QR whose contact they already verified. Never on an unverified match.
- the customer side: "my linked businesses", and `CustomerFacts` for the rewards rule engine.

It does not own invoices or orders (sales, orders-fulfillment reference `customers.id`), loyalty balances (engagement) or message delivery (the OTP sender is a port with a mock until a provider is wired).

## Entities and invariants

| Entity                 | Key fields                                                                                                                                                         | Invariants                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Customer` (aggregate) | id, organizationId, displayName, phone (E.164), email (lower-cased), gstin, isB2b, birthday, tags, notes, consent {marketing, whatsapp}, userId, linkedAt, mergedIntoId, source, status, version | Identity is the organization plus a normalised phone and/or email: a live row holds each at most once per tenant (partial unique indexes; `CUSTOMER_DUPLICATE`). A GSTIN implies `isB2b`. Tags are lower-cased, trimmed, de-duplicated, sorted, at most 20 of 40 chars. Notes are appended as dated lines, capped at 5000 chars. `status` follows the state machine below; `merged` rows point at the survivor; retired rows free their contacts. `userId` is set only by a verified link and never changes hands (`CUSTOMER_ALREADY_LINKED`). |
| `Address`              | id, customerId, label, line1, line2, city, stateCode, pincode, country ('IN'), latitude, longitude, isDefault                                                       | Indian addresses need a six-digit PIN and a two-digit GST state code when given; coordinates come in pairs; one default per customer (SQL trigger demotes the previous one).                                                                                                                                                                                                                                                                      |
| `Segment`              | id, organizationId, key (slug, stable once referenced), name, conditions, isSystem, version                                                                        | Conditions are a validated DSL (below); name and key unique per tenant among live segments; system segments are read-only. Membership is computed, never stored.                                                                                                                                                                                                                                                                                  |
| `CustomerStats`        | customerId, visitCount, lifetimeSpend, outstanding, firstPurchaseAt, lastPurchaseAt                                                                                | Derived: re-summed from `InvoiceBalance` rows after every sales fact, so merges and replays are exact. Voided invoices count for nothing; credit notes reduce lifetime spend; outstanding is never negative.                                                                                                                                                                                                                                       |
| `InvoiceBalance`       | invoiceId, customerId, grandTotal, paid, credits {creditNoteId → amount}, status open/void, issuedAt                                                                 | One per invoice; `paid = grandTotal − remaining` from the event (replay-safe, never decreases); a credit note is recognised by id.                                                                                                                                                                                                                                                                                                                 |
| `MergePlan`            | survivorId, loserIds, profile                                                                                                                                      | Survivor keeps every value it has; blanks fill from losers newest first; tags union; notes concatenated; consent stays the survivor's (a merge never widens marketing consent); B2B when anyone recorded a GSTIN; losers must be live, same tenant, ≤ 20, not linked to a different account.                                                                                                                                                       |
| `LinkVerification`     | id, userId, contact, contactMasked, otpHash, expiresAt, attempts, maxAttempts, verifiedAt                                                                           | The code is never stored: `otpHash = sha256(id ':' otp)`. Six digits, 10-minute TTL, 5 attempts, 3 starts per user per rolling hour. A wrong code consumes an attempt and the counter commits (rejections are values, not exceptions).                                                                                                                                                                                                              |

### Segment DSL

`{ all: [...] }` / `{ any: [...] }` groups (nesting ≤ 4, ≤ 50 leaves) of leaves `{ fact, op, value }`:

| Fact                                                             | Ops                              | Value                                     |
| ---------------------------------------------------------------- | -------------------------------- | ----------------------------------------- |
| `lifetime_spend` (minor units), `visit_count`, `last_purchase_days_ago`, `first_purchase_days_ago` | `= != > >= < <=`                 | non-negative integer                      |
| `tags`                                                           | `contains`, `not_contains`, `contains_any` | tag / list of tags                      |
| `city` (default address)                                         | `= != in not_in`                 | string / list of strings (≤ 100 chars)    |
| `is_b2b`                                                         | `=`                              | boolean                                   |

Strings are trimmed, lower-cased and whitespace-collapsed on validation. Null facts (no purchase, no address) make every comparison false, as in SQL three-valued logic. `segmentToSql` (TS) and `app.segment_to_sql` (SQL) emit byte-identical expressions over the view `app.customer_segment_facts f`; `SEGMENT_FIXTURES` are asserted by both `segment-dsl.test.ts` and the pgTAP file, including the three fixture customers' memberships.

## Ports

| Port                         | Purpose                                                                                                                       | Adapters                                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `CustomerRepository`         | insert (→ `CustomerCreated`), find by id/ids/contacts, save (version), list (search, filters, keyset), duplicate groups, `upsertImport`, `merge` (→ `CustomerMerged`), `findUserIds` | `InMemoryCustomerRepository`, `SupabaseCustomerRepository` (`customers_create`, `customers_search`, `customers_find_duplicates`, `customers_upsert_import`, `customers_merge`, `customers_user_ids`) |
| `AddressRepository`          | insert, list per customer                                                                                                     | in-memory, Supabase (table under RLS)                                                                                          |
| `SegmentRepository`          | insert, find, save, list live, `preview(conditions)`, `membersOf(segment)`                                                    | in-memory, Supabase (`customers_segment_preview`, `customers_in_segment`)                                                      |
| `CustomerStatsRepository`    | get/getMany, `recordInvoiceIssued/Payment/Paid/Voided`, `recordCreditNote` (each re-sums)                                      | in-memory, Supabase (`customers_record_sales_fact`, service role)                                                              |
| `CustomerFactsReader`        | one-shot facts for rewards                                                                                                    | in-memory, Supabase (`customers_facts`)                                                                                        |
| `LinkVerificationRepository` | start (rate limit), findById (safe view), contactExists, confirm (links every tenant's row, → `CustomerLinked`), verified contacts, linkByQr, linked businesses | in-memory, Supabase (`customers_start_link`, `customers_contact_exists`, `customers_confirm_link`, `customers_link_by_qr`, `customers_my_linked_businesses`) |
| `ContactVerificationSender`  | delivers the code by SMS or email (`renderOtpMessage` gives one wording for both)                                             | `MockContactVerificationSender` (records sends); real SMS/email adapters: `TODO(later-sms-provider)` / `TODO(later-email-provider)` in notifications |
| `OtpHasher`                  | SHA-256 hex, keeps the application layer free of runtime crypto                                                               | `WebCryptoOtpHasher`                                                                                                           |
| `CsvCodec`                   | RFC 4180 parse/serialize with quoting (property-tested round trip)                                                            | `rfc4180Csv`                                                                                                                   |

Contract suites in `src/infrastructure/__contracts__` run against the in-memory adapters and against the Supabase adapters over `FakeSupabase`, a store-backed stand-in for supabase-js that renders the same rows and function results Postgres does, so argument mapping and row parsing are exercised without a database.

Event ownership follows ADR-0051: the adapter that performs the write appends the event (the SQL function inside its transaction, the in-memory adapter to the injected `EventPublisher`); use cases never publish.

## Use cases and queries

All take `(input, ctx: ActorContext)` and return `AsyncResult`. Organization-side use cases check `customer.view` / `customer.manage` / `customer.export` with `requirePermission` (RLS re-checks); customer-side ones use `requireActor`.

- `CreateCustomer`: normalises, dedupes on phone/email → `CUSTOMER_DUPLICATE` with `existingCustomerId`, or returns the existing row for POS (`onDuplicate: 'return_existing'`).
- `UpdateCustomer`, `DeleteCustomer` (soft delete, frees contacts), `AddAddress`, `TagCustomer`, `AddNote`: optimistic concurrency on `version`.
- `ImportCustomers`: `preview` parses the CSV, validates every row (per-row errors, in-file duplicates) and says create/update/invalid; `commit` upserts the valid rows in one transaction (`customers_upsert_import`), per-row results. Consent changes only for the flags the file states; tags union; B2B never flips back.
- `ExportCustomers` (`customer.export`): every matching customer with stats, `EXPORT_COLUMNS`, capped by `exportMaxRows`.
- `FindDuplicates`: groups of live customers with similar names (`DUPLICATE_NAME_THRESHOLD` 0.5, pg_trgm `similarity`).
- `MergeCustomers`: `planMerge` then one unit of work.
- `CreateSegment`, `UpdateSegment`, `PreviewSegment` (count + sample); queries `ListSegments`, `ListCustomers` (search + filters + keyset, with stats), `GetCustomer360` (profile + addresses + stats + current segments).
- Customer side: `StartLinkVerification` (contact must exist on some live row, else `LINK_NO_MATCH`; code sent; 3/hour), `ConfirmLinkVerification` (wrong code → `LINK_OTP_INVALID` with `attemptsRemaining`; then every live, unlinked row with that contact in every organization is linked), `LinkByInvoiceQr` (links at once when the row's contact is already verified, else starts a verification for the recorded contact: the code goes to the contact the business recorded, never to the scanner), `ListMyLinkedBusinesses`.
- Providers for other modules: `CustomerFactsProvider.getFactsForRewards(orgId, customerId)`; `CustomerLookups.findUserIds` / `findSegmentUserIds` for notifications.

## State machines

```mermaid
stateDiagram-v2
  [*] --> active: create / import
  active --> active: update, tag, note, link, address
  active --> merged: merge (loser)
  active --> deleted: delete (soft)
  merged --> [*]
  deleted --> [*]
```

`transition(from, event)` / `canTransition` in `domain/state-machine.ts`; the column guard trigger allows clients only `active → deleted` (with `deleted_at`), everything else happens inside SQL functions.

```mermaid
stateDiagram-v2
  [*] --> pending: start (3 per hour)
  pending --> pending: wrong code (attempts + 1)
  pending --> verified: right code before expiry and below max attempts
  pending --> expired: expires_at reached
  pending --> exhausted: attempts = max_attempts
  verified --> [*]
  expired --> [*]
  exhausted --> [*]
```

## Main flow: linking a business's record to a platform account

```mermaid
sequenceDiagram
  participant App as Customer app
  participant UC as StartLinkVerification / ConfirmLinkVerification
  participant DB as Postgres (customers_start_link / customers_confirm_link)
  participant S as ContactVerificationSender
  participant Q as outbox / pgmq
  App->>UC: start({ contact: "98765 43210" })
  UC->>UC: requireActor, parseContact (E.164)
  UC->>DB: rpc customers_contact_exists
  DB-->>UC: true (nothing about which business)
  UC->>UC: otp = 6 digits (RandomnessSource); hash = sha256(id:otp)
  UC->>DB: rpc customers_start_link(id, contact, masked, hash, expiresAt, maxAttempts)
  DB->>DB: advisory lock per user, count starts in the last hour (< 3), insert
  DB-->>UC: safe view (no hash, no full contact)
  UC->>S: sendOtp(contact, otp)
  UC-->>App: { id, contactMasked, expiresAt, attempts }
  App->>UC: confirm({ verificationId, otp })
  UC->>DB: rpc customers_confirm_link(id, otp)
  DB->>DB: row for update; already verified / expired / exhausted -> rejected value
  DB->>DB: hash matches? else attempts + 1 -> rejected value (commits)
  DB->>DB: verified_at, customer_contacts_verified, link every live unlinked row with the contact in every organization
  DB->>Q: append_event(CustomerLinked) per row
  DB-->>UC: { status: linked, linked: [{ organizationId, customerId }] }
  UC-->>App: linked businesses now visible (RLS: customers.user_id = auth.uid())
```

Sales facts: `InvoiceIssued` / `InvoicePaymentRecorded` / `InvoicePaid` / `InvoiceVoided` / `CreditNoteIssued` → `customers.stats.*` handlers → `CustomerStatsRepository.record*` → `customers_record_sales_fact` upserts the invoice balance and re-sums the stats row. Each fact is idempotent on its own; the dispatcher's processed-event store makes redelivery a no-op on top. Facts about a merged customer land on the survivor (`app.customers_resolve_merged`).

## Tables and RLS

| Table                         | Purpose                                                            | Select                                                                 | Insert / update                                                     |
| ----------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `customers`                   | profiles; `user_id` + `linked_at` once linked; `merged_into_id`; soft delete | `customer.view`, or `user_id = auth.uid()` (own row only)              | `customer.manage`; guard trigger blocks linking/merging/provenance and any status change but `active → deleted`; no delete grant |
| `customer_addresses`          | postal addresses, one default per customer (trigger + partial unique) | `customer.view`                                                        | `customer.manage`                                                   |
| `customer_stats`              | read model (pk `customer_id`)                                      | `customer.view`, or the linked owner of the row                        | service role only (`customers_record_sales_fact`)                   |
| `customer_invoice_balances`   | one row per invoice (pk `invoice_id`), credits as jsonb            | `customer.view`                                                        | service role only                                                   |
| `customer_segments`           | name, key, conditions jsonb (validated by trigger), `is_system`    | `customer.view`                                                        | `customer.manage`; unique key and lower(name) per tenant among live rows |
| `customer_link_verifications` | otp_hash, contact, attempts, expiry                                | owner, safe columns only (column grant; `otp_hash` and `contact_value` never readable) | functions only                                                      |
| `customer_contacts_verified`  | pk (user_id, contact_type, contact_value)                          | owner                                                                  | functions only                                                      |

Indexes: partial unique `(organization_id, phone)` / `(organization_id, email)` where live; `(organization_id, created_at desc, id desc)` for keyset lists; GIN trigram on `display_name`; `phone`, `email` (cross-tenant linking), `user_id`, GIN `tags`, `merged_into_id`; addresses by customer; verifications by `(user_id, created_at desc)` for the rate limit.

SQL functions (all `security definer`, `set search_path = public`, errors raised as `CODE: detail` and mapped by `mapSupabaseError`):

- members (`authenticated`, also the worker): `customers_create` (→ `CustomerCreated`), `customers_search`, `customers_find_duplicates`, `customers_upsert_import` (savepoint per row, → `CustomerCreated` per created row), `customers_merge` (repoints `customer_id` in every table that exists: addresses, balances, and `to_regclass`-guarded `invoices`, `orders`, `claims`, `vouchers`, ... → `CustomerMerged`), `customers_user_ids`, `customers_segment_preview`, `customers_in_segment(p_segment_id, p_org?)`, `customers_facts`;
- worker (`service_role`): `customers_record_sales_fact(org, customer, invoice, kind, amount, currency, at, ref)`;
- customer (`authenticated`, `auth.uid()`): `customers_contact_exists`, `customers_start_link`, `customers_confirm_link` (→ `CustomerLinked` per row), `customers_link_by_qr` (→ `CustomerLinked`), `customers_my_linked_businesses`;
- helpers in `app`: `customers_require_permission` (service role passes, members need the key), `customers_require_user`, `customers_resolve_merged`, `customers_resum_stats`, `customers_current_stats`, `customers_tags`, `customers_merge_tags`, `customers_consent`, `customers_credited_minor`, `customers_iso`, `segment_to_sql` and its string/list/literal helpers, the view `customer_segment_facts`.

No new permission keys: `customer.view`, `customer.manage` and `customer.export` come from the foundation.

## Events

Published: `CustomerCreated` (`customers_create`, `customers_upsert_import`; in-memory `insert` / `upsertImport`), `CustomerLinked` (`customers_confirm_link`, `customers_link_by_qr`; in-memory `confirm` / `linkByQr`, one per row, `via` = `phone_otp` | `email_otp` | `invoice_qr`), `CustomerMerged` (`customers_merge`; in-memory `merge`).

Consumed (handler name → event): `customers.stats.invoice_issued` → `InvoiceIssued`, `customers.stats.invoice_payment_recorded` → `InvoicePaymentRecorded`, `customers.stats.invoice_paid` → `InvoicePaid`, `customers.stats.invoice_voided` → `InvoiceVoided`, `customers.stats.credit_note_issued` → `CreditNoteIssued`. Invoices without a customer are ignored.

## Composition

- `createInMemoryCustomers({ clock, ids, random, publisher, hasher, config, linkStartsPerHour })`: everything on fakes with `fakes.*` exposed (`store`, repositories, `sender`, `hasher`); `fakes.store.registerOrganization(id, { slug, name })` feeds "my linked businesses".
- `createSupabaseCustomers({ client, sender, hasher?, ids?, random?, config? })`: production wiring; `asSupabaseLike(client)` bridges supabase-js (a user session for the apps, the service role for the event worker).
- `createCustomersModule(deps)`: explicit wiring. The result exposes `useCases`, `queries`, `handlers`, `facts`, `lookups` and `deps`.

## Extension points

- Verification delivery: implement `ContactVerificationSender` (SMS, WhatsApp, email) and pass it to `createSupabaseCustomers`; `renderOtpMessage` already gives the text.
- New segment fact: add it to `SEGMENT_FACTS`, `SQL_COLUMNS`, `evaluateLeaf`/`leafToSql`, `app.segment_to_sql` and the view, plus a fixture in `SEGMENT_FIXTURES` (both test suites fail until they agree).
- New table referencing customers: add it to the repoint list in `customers_merge` (guarded by `to_regclass`, so order of migrations does not matter).
- System segments (`is_system`): seeded by later product work; read-only through the aggregate.
- Search: `customers_search` is Postgres FTS/trigram per ADR-0014; a `SearchIndex` port can replace it for the marketplace without touching the CRM.

## Open items

- The OTP is delivered through the mock sender until the notifications providers exist (`TODO(later-sms-provider)`, `TODO(later-email-provider)` live there); phone verification through Supabase Auth is an alternative start path the use case can adopt once identity-access exposes it.
- `LINK_NO_MATCH` tells the caller that no business recorded the contact; starts are rate-limited but existence probes are not, so a determined caller can learn whether a phone is on the platform. Acceptable for now; revisit with a per-user probe budget if abused.
- Duplicate detection is name-only (contacts are already unique per tenant); address-based matching is a possible later heuristic.
- Rewards and notifications consume `CustomerFactsProvider` / `CustomerLookups` directly; once those modules exist their composition roots wire these providers into their own ports.
