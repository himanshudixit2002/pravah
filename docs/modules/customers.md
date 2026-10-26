# customers

Wave 1 · `@pravah/customers` · migration `20261021010700_customers.sql` · pgTAP `supabase/tests/customers.sql` · ADRs [0074](../adr/0074-customer-link-codes-stored-server-side.md) (link codes and QR links server-side only) and [0075](../adr/0075-customer-merge-repoints-references-owners-fold-aggregates.md) (merge repoints references, owners fold aggregates)

## Responsibilities

The CRM of one business and the bridge between a business's records and a platform account:

- customer profiles (contacts, GSTIN for B2B, birthday, tags, notes, consent flags) and postal addresses,
- a purchase-stats read model (visit count, lifetime spend, outstanding, first/last purchase) kept current from sales events, whatever order they arrive in,
- rule-based segments: a small JSON DSL evaluated in TypeScript (Customer 360, rewards facts) and in SQL (previews, membership, notifications audiences), both proven equal on shared fixtures,
- CSV import with a validation preview and per-row results, CSV export (`customer.export`) that spreadsheets open safely,
- duplicate detection (trigram names) and merge (field precedence, references repointed, stats re-summed, stale plans refused),
- **customer linking**: a platform user sees a business's documents only after verifying the phone or email the business recorded, by one-time code or through an invoice QR whose contact they already verified. Never on an unverified match; the code's hash is stored by the server only (ADR-0074).
- the customer side: "my linked businesses", and `CustomerFacts` for the rewards rule engine.

It does not own invoices or orders (sales, orders-fulfillment reference `customers.id`), loyalty balances (engagement) or message delivery (the OTP sender is a port with a mock until a provider is wired).

## Entities and invariants

| Entity                 | Key fields                                                                                                                                                         | Invariants                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Customer` (aggregate) | id, organizationId, displayName, phone (E.164), email (lower-cased), gstin, isB2b, birthday, tags, notes, consent {marketing, whatsapp}, userId, linkedAt, mergedIntoId, source, status, version, createdAt | Identity is the organization plus a normalised phone and/or email: a live row holds each at most once per tenant (partial unique indexes; `CUSTOMER_DUPLICATE`). A GSTIN implies `isB2b`. Tags are lower-cased, trimmed, de-duplicated, sorted, at most 20 of 40 chars. Notes are appended as dated lines, capped at 5000 chars. `status` follows the state machine below; `merged` rows point at the survivor of the same organization (composite foreign key); retired rows free their contacts. `userId` is set only by a verified link and never changes hands (`CUSTOMER_ALREADY_LINKED`): clients can neither insert a linked, merged or retired row nor change those columns later (`customers_guard_insert`, `customers_protect_columns`). `createdAt` is stored at millisecond precision and set by the server, so keyset cursors carried as JavaScript dates match their row exactly. |
| `Address`              | id, customerId, label, line1, line2, city, stateCode, pincode, country ('IN'), latitude, longitude, isDefault                                                       | Indian addresses need a six-digit PIN and a two-digit GST state code when given; coordinates come in pairs; one default per customer (SQL trigger demotes the previous one, inside the writer's tenant). `(customerId, organizationId)` references the customer, so no tenant can hang an address off another tenant's customer (`CUSTOMER_NOT_FOUND`).                                                                                       |
| `Segment`              | id, organizationId, key (slug, stable once referenced), name, conditions, isSystem, version                                                                        | Conditions are a validated DSL (below); name and key unique per tenant among live segments; the key never changes and system segments are read-only, in the aggregate and in SQL (`customer_segments_guard`); segments are soft-deleted only. Membership is computed, never stored.                                                                                                                                                          |
| `CustomerStats`        | customerId, visitCount, lifetimeSpend, outstanding, firstPurchaseAt, lastPurchaseAt                                                                                | Derived: re-summed from `InvoiceBalance` rows after every sales fact, so merges and replays are exact. Only issued, open invoices count; credit notes reduce lifetime spend; outstanding is never negative.                                                                                                                                                                                                                                        |
| `InvoiceBalance`       | invoiceId, customerId, grandTotal?, issuedAt?, remaining?, fullyPaid, credits {creditNoteId → amount}, status open/void                                              | One per invoice. The outbox redelivers failed events later (ADR-0004), so facts arrive in any order: whichever comes first creates the row (`openBalance`), each fact sets only its own field, and the result is independent of order and redelivery (fast-check property). Total and issue date stay empty until `InvoiceIssued`; the smallest `remaining` reported wins; `InvoicePaid` and void are sticky; a credit note is recognised by id. A fact naming a customer the organization lacks is `CUSTOMER_NOT_FOUND`; an invoice another organization holds is `CONFLICT`. |
| `MergePlan`            | survivorId, loserIds, profile, expectedVersions                                                                                                                    | Survivor keeps every value it has; blanks fill from losers newest first; tags union; notes concatenated (refused, never truncated, beyond 5000 chars); consent stays the survivor's (a merge never widens marketing consent); B2B when anyone recorded a GSTIN; losers must be live, same tenant, ≤ 20, not linked to a different account. `expectedVersions` holds the version of every row the plan read; the merge refuses with `CONFLICT` if any moved. |
| `LinkVerification`     | id, userId, contact, contactMasked, otpHash, expiresAt, attempts, maxAttempts, verifiedAt                                                                           | The code is never stored: `otpHash = sha256(id ':' otp)`, written by the server only. Six digits, 10-minute TTL and 5 attempts, both capped by the store whatever was asked (`capVerification`); 3 starts per user per rolling hour, no-match probes included (stored exhausted). A wrong code consumes an attempt and the counter commits (rejections are values, not exceptions).                                                             |

### Segment DSL

`{ all: [...] }` / `{ any: [...] }` groups (nesting ≤ 4, ≤ 50 leaves, enforced by both validators) of leaves `{ fact, op, value }`:

| Fact                                                             | Ops                              | Value                                     |
| ---------------------------------------------------------------- | -------------------------------- | ----------------------------------------- |
| `lifetime_spend` (minor units), `visit_count`, `last_purchase_days_ago`, `first_purchase_days_ago` | `= != > >= < <=`                 | non-negative integer                      |
| `tags`                                                           | `contains`, `not_contains`, `contains_any` | tag / list of tags                      |
| `city` (default address)                                         | `= != in not_in`                 | string / list of strings (≤ 100 chars)    |
| `is_b2b`                                                         | `=`                              | boolean                                   |

Strings are trimmed, lower-cased and whitespace-collapsed on validation. Null facts (no purchase, no address) make every comparison false, as in SQL three-valued logic. `segmentToSql` (TS) and `app.segment_to_sql` (SQL) emit byte-identical expressions over the view `app.customer_segment_facts f`; `SEGMENT_FIXTURES` are asserted by both `segment-dsl.test.ts` and the pgTAP file, including the three fixture customers' memberships.

### CSV

`rfc4180Csv` parses and serializes with quoting (property-tested round trip). Exported free text (name, email, tags, notes) goes through `spreadsheetSafe`: a cell starting with `= + - @`, a tab or a carriage return gets a leading apostrophe, so a spreadsheet shows it as text instead of running it as a formula; `fromSpreadsheetSafe` undoes it on import, so an exported file imports back unchanged (property-tested).

## Ports

| Port                         | Purpose                                                                                                                       | Adapters                                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `CustomerRepository`         | insert (→ `CustomerCreated`), find by id/ids/contacts, save (version), list (search, filters, keyset), duplicate groups, `upsertImport`, `merge` (expected versions, → `CustomerMerged`), `findUserIds` | `InMemoryCustomerRepository`, `SupabaseCustomerRepository` (`customers_create`, `customers_search`, `customers_find_duplicates`, `customers_upsert_import`, `customers_merge`, `customers_user_ids`) |
| `AddressRepository`          | insert (customer of the same organization only), list per customer                                                            | in-memory, Supabase (table under RLS; a foreign-key violation maps to `CUSTOMER_NOT_FOUND`)                                    |
| `SegmentRepository`          | insert, find, save, list live, `preview(conditions)`, `membersOf(segment)`                                                    | in-memory, Supabase (`customers_segment_preview`, `customers_in_segment`)                                                      |
| `CustomerStatsRepository`    | get/getMany, `recordInvoiceIssued/Payment/Paid/Voided`, `recordCreditNote` (each re-sums, any order)                           | in-memory, Supabase (`customers_record_sales_fact`, service role)                                                              |
| `CustomerFactsReader`        | one-shot facts for rewards                                                                                                    | in-memory, Supabase (`customers_facts`)                                                                                        |
| `LinkVerificationRepository` | start (caps, rate limit, `LINK_NO_MATCH`), findById (safe view), confirm (links every tenant's row, → `CustomerLinked`), verified contacts, linkByQr, linked businesses | in-memory, Supabase over two clients: the session for `customers_confirm_link`, the safe columns and `customers_my_linked_businesses`; the service role for `customers_start_link` and `customers_link_by_qr` (ADR-0074) |
| `ContactVerificationSender`  | delivers the code by SMS or email (`renderOtpMessage` gives one wording for both)                                             | `MockContactVerificationSender` (records sends); real SMS/email adapters: `TODO(later-sms-provider)` / `TODO(later-email-provider)` in notifications |
| `OtpHasher`                  | SHA-256 hex, keeps the application layer free of runtime crypto                                                               | `WebCryptoOtpHasher`                                                                                                           |
| `CsvCodec`                   | RFC 4180 parse/serialize with quoting (property-tested round trip)                                                            | `rfc4180Csv`                                                                                                                   |

Contract suites in `src/infrastructure/__contracts__` run against the in-memory adapters and against the Supabase adapters over `FakeSupabase`, a store-backed stand-in for supabase-js that renders the same rows and function results Postgres does (including the service-role-only functions, refused through the session client), so argument mapping and row parsing are exercised without a database. The suites import Vitest, so `src/index.ts` does not export them; test code in other packages imports them from the test-only entry `@pravah/customers/testing` (the ADR-0085 pattern). The Supabase adapters depend on the structural `SupabaseLike`; `asSupabaseLike` bridges a real `createClient(...)`, which a test wires into `createSupabaseCustomers`.

Event ownership follows ADR-0051: the adapter that performs the write appends the event (the SQL function inside its transaction, the in-memory adapter to the injected `EventPublisher`); use cases never publish, so the Supabase composition needs no outbox publisher.

## Use cases and queries

All take `(input, ctx: ActorContext)` and return `AsyncResult`. Every input is re-validated against its Zod contract at the boundary (`parseInput`, `VALIDATION_FAILED`). Organization-side use cases check `customer.view` / `customer.manage` / `customer.export` with `requirePermission` (RLS re-checks); customer-side ones use `requireActor`.

- `CreateCustomer`: normalises, dedupes on phone/email → `CUSTOMER_DUPLICATE` with `existingCustomerId`, or returns the existing row for POS (`onDuplicate: 'return_existing'`).
- `UpdateCustomer`, `DeleteCustomer` (soft delete, frees contacts), `AddAddress`, `TagCustomer`, `AddNote`: optimistic concurrency on `version`.
- `ImportCustomers`: `preview` parses the CSV, validates every row (per-row errors, in-file duplicates) and says create/update/invalid; `commit` upserts the valid rows in one transaction (`customers_upsert_import`, at most 5000 rows), per-row results. Consent changes only for the flags the file states; tags union; B2B never flips back.
- `ExportCustomers` (`customer.export`): every matching customer with stats, `EXPORT_COLUMNS`, spreadsheet-safe free text, capped by `exportMaxRows`.
- `FindDuplicates`: groups of live customers with similar names (`DUPLICATE_NAME_THRESHOLD` 0.5, pg_trgm `similarity`, pruned by the trigram index).
- `MergeCustomers`: `planMerge` then one unit of work; `CONFLICT` when a row changed since it was read.
- `CreateSegment`, `UpdateSegment`, `PreviewSegment` (count + sample); queries `ListSegments`, `ListCustomers` (search + filters + keyset, with stats; phone digits are searched only for phone-like queries), `GetCustomer360` (profile + addresses + stats + current segments).
- Customer side: `StartLinkVerification` (the store refuses a contact no live row holds with `LINK_NO_MATCH`, and that probe still spends one of the 3 hourly starts; otherwise the code is sent), `ConfirmLinkVerification` (wrong code → `LINK_OTP_INVALID` with `attemptsRemaining`; then every live, unlinked row with that contact in every organization is linked), `LinkByInvoiceQr` (server code, after the sales module verified the QR signature: links at once when the row's contact is already verified, else starts a verification for the recorded contact; the code goes to the contact the business recorded, never to the scanner), `ListMyLinkedBusinesses`.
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

`transition(from, event)` / `canTransition` in `domain/state-machine.ts`; the column guards allow clients only plain active inserts and `active → deleted` (with `deleted_at`); everything else happens inside SQL functions.

```mermaid
stateDiagram-v2
  [*] --> pending: start, contact recorded (3 per hour)
  [*] --> exhausted: start, no business recorded the contact (counts toward the 3)
  pending --> pending: wrong code (attempts + 1)
  pending --> verified: right code before expiry and below max attempts
  pending --> expired: expires_at reached (at most 10 minutes)
  pending --> exhausted: attempts = max_attempts (at most 5)
  verified --> [*]
  expired --> [*]
  exhausted --> [*]
```

## Main flow: linking a business's record to a platform account

```mermaid
sequenceDiagram
  participant App as Customer app
  participant UC as StartLinkVerification / ConfirmLinkVerification (server)
  participant SR as Postgres via service role (customers_start_link)
  participant DB as Postgres via user session (customers_confirm_link)
  participant S as ContactVerificationSender
  participant Q as outbox / pgmq
  App->>UC: start({ contact: "98765 43210" })
  UC->>UC: requireActor, parseInput, parseContact (E.164)
  UC->>UC: otp = 6 digits (RandomnessSource); hash = sha256(id:otp)
  UC->>SR: rpc customers_start_link(userId, id, contact, masked, hash, expiresAt, maxAttempts)
  SR->>SR: advisory lock per user, count starts in the last hour (< 3), cap expiry and attempts
  SR->>SR: matched = a live row holds the contact (stored exhausted when not)
  SR-->>UC: safe view + matched (no hash, no full contact, nothing about which business)
  UC->>S: sendOtp(contact, otp) when matched, else LINK_NO_MATCH
  UC-->>App: { id, contactMasked, expiresAt, attempts }
  App->>UC: confirm({ verificationId, otp })
  UC->>DB: rpc customers_confirm_link(id, otp)
  DB->>DB: row for update (owner only); already verified / expired / exhausted -> rejected value
  DB->>DB: hash matches? else attempts + 1 -> rejected value (commits)
  DB->>DB: verified_at, customer_contacts_verified, link every live unlinked row with the contact in every organization
  DB->>Q: append_event(CustomerLinked) per row
  DB-->>UC: { status: linked, linked: [{ organizationId, customerId }] }
  UC-->>App: linked businesses now visible (RLS: customers.user_id = auth.uid())
```

Sales facts: `InvoiceIssued` / `InvoicePaymentRecorded` / `InvoicePaid` / `InvoiceVoided` / `CreditNoteIssued` → `customers.stats.*` handlers → `CustomerStatsRepository.record*` → `customers_record_sales_fact` (service role) creates or updates the invoice balance and re-sums the stats row. Each fact is idempotent and order-independent on its own; the dispatcher's processed-event store makes redelivery a no-op on top. Facts about a merged customer land on the survivor (`app.customers_resolve_merged`); a fact the function refuses (unknown customer, another organization's invoice) fails the handler, so the worker retries and finally parks it.

## Tables and RLS

| Table                         | Purpose                                                            | Select                                                                 | Insert / update                                                     |
| ----------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `customers`                   | profiles; `user_id` + `linked_at` once linked; `merged_into_id` (same organization); soft delete | `customer.view`, or `user_id = auth.uid()` (own row only)              | `customer.manage`; `customers_guard_insert` allows clients plain active rows only (server-set `created_at`, `created_by`, `version`); `customers_protect_columns` blocks identity, linking, merging, provenance and any status change but `active → deleted`; no delete grant |
| `customer_addresses`          | postal addresses, one default per customer (trigger + partial unique); `(customer_id, organization_id)` references the customer | `customer.view`                                                        | `customer.manage`                                                   |
| `customer_stats`              | read model (pk `customer_id`; `(customer_id, organization_id)` references the customer) | `customer.view`, or the linked owner of the row                        | service role only (`customers_record_sales_fact`)                   |
| `customer_invoice_balances`   | one row per invoice (pk `invoice_id`): total and issue date (null until issued), smallest remaining, fully paid, credits jsonb, status | `customer.view`                                                        | service role only                                                   |
| `customer_segments`           | name, key, conditions jsonb (validated by trigger), `is_system`    | `customer.view`                                                        | `customer.manage` insert and update; `customer_segments_guard` keeps keys immutable and system segments read-only; no delete grant (soft delete); unique key and lower(name) per tenant among live rows |
| `customer_link_verifications` | otp_hash, contact, attempts (≤ 5), expiry                          | owner, safe columns only (column grant; `otp_hash` and `contact_value` never readable) | functions only                                                      |
| `customer_contacts_verified`  | pk (user_id, contact_type, contact_value)                          | owner                                                                  | functions only                                                      |

`anon` holds no privilege on any of these tables (Supabase's default grants are revoked), and the cross-tenant view `app.customer_segment_facts` is readable only inside the security definer functions. Every table is revoked from `anon` and `authenticated` by name and members get back exactly the operations their policies allow: `customers` and `customer_segments` select, insert, update (no delete: soft delete); `customer_addresses` select, insert, update, delete; `customer_stats`, `customer_invoice_balances`, `customer_contacts_verified` select; `customer_link_verifications` select on the safe columns only. No truncate, references, trigger or maintain privilege remains for either API role; pgTAP checks the whole table matrix.

Indexes: partial unique `(organization_id, phone)` / `(organization_id, email)` where live; `(organization_id, created_at desc, id desc)` for keyset lists; unique `(id, organization_id)` for the composite foreign keys; GIN trigram on `display_name` (search and duplicate pairs); `phone`, `email` (cross-tenant linking), `user_id`, GIN `tags`, `merged_into_id`; addresses by customer; verifications by `(user_id, created_at desc)` for the rate limit.

SQL functions (all `security definer`, `set search_path = public` (plus `extensions` where pg_trgm or pgcrypto is used), errors raised as `CODE: detail` and mapped by `mapSupabaseError`; Supabase's default privileges grant `EXECUTE` on every new public function to `anon`, `authenticated` and `service_role` directly, so every function is revoked from `public`, `anon`, `authenticated` and `service_role` and granted back to exactly its callers, which the pgTAP grants matrix checks, failing on any public `customers_*` function it does not list):

- members (`authenticated`, also the worker): `customers_create` (→ `CustomerCreated`), `customers_search` (limit ≤ 101), `customers_find_duplicates`, `customers_upsert_import` (≤ 5000 rows, savepoint per row, → `CustomerCreated` per created row), `customers_merge(org, survivor, losers, profile, correlation, expected_versions)` (locks every row in id order, `CONFLICT` on a moved version, repoints `customer_id` in every listed table that exists: addresses, balances, and `to_regclass`-guarded `invoices`, `orders`, `claims`, `vouchers`, ... → `CustomerMerged` naming each loser once), `customers_user_ids`, `customers_segment_preview` (sample ≤ 50), `customers_in_segment(p_segment_id, p_org?)`, `customers_facts`;
- worker (`service_role`): `customers_record_sales_fact(org, customer, invoice, kind, amount, currency, at, ref)`;
- application server (`service_role`, ADR-0074): `customers_start_link(user, id, contact type, contact, masked, hash, expires_at, max_attempts)` (→ safe view + `matched`), `customers_link_by_qr(user, customer, correlation)` (→ `CustomerLinked`, or the recorded contact for the server);
- customer (`authenticated` only, `auth.uid()`; the service role has no user, so it holds no grant): `customers_confirm_link` (→ `CustomerLinked` per row), `customers_my_linked_businesses`;
- helpers in `app`: `customers_require_permission` (service role passes, members need the key), `customers_require_user`, `customers_require_worker` (refuses any session: the second line of defence behind the grants), `customers_resolve_merged`, `customers_resum_stats`, `customers_current_stats`, `customers_tags`, `customers_merge_tags`, `customers_consent`, `customers_credited_minor`, `customers_iso`, `segment_to_sql`, `segment_leaf_count` and the string/list/literal helpers, the view `customer_segment_facts`; triggers `customers_guard_insert`, `customers_protect_columns`, `customers_single_default_address`, `customer_segments_guard`, `customer_segments_validate`.

No new permission keys: `customer.view`, `customer.manage` and `customer.export` come from the foundation.

## Events

Published: `CustomerCreated` (`customers_create`, `customers_upsert_import`; in-memory `insert` / `upsertImport`), `CustomerLinked` (`customers_confirm_link`, `customers_link_by_qr`; in-memory `confirm` / `linkByQr`, one per row, `via` = `phone_otp` | `email_otp` | `invoice_qr`), `CustomerMerged` (`customers_merge`; in-memory `merge`; each loser once).

Consumed (handler name → event): `customers.stats.invoice_issued` → `InvoiceIssued`, `customers.stats.invoice_payment_recorded` → `InvoicePaymentRecorded`, `customers.stats.invoice_paid` → `InvoicePaid`, `customers.stats.invoice_voided` → `InvoiceVoided`, `customers.stats.credit_note_issued` → `CreditNoteIssued`. Invoices without a customer are ignored.

## Composition

- `createInMemoryCustomers({ clock, ids, random, publisher, hasher, config, linkStartsPerHour })`: everything on fakes with `fakes.*` exposed (`store`, repositories, `sender`, `hasher`); `fakes.store.registerOrganization(id, { slug, name })` feeds "my linked businesses".
- `createSupabaseCustomers({ client, serviceClient, sender, hasher?, ids?, random?, config? })`: production wiring over `asSupabaseLike(createClient(...))`. `client` is a member's or customer's session in the apps and the service role in the event worker; `serviceClient` is the service role, held by the server composition root only, used for the two linking writes (workers pass the same client twice).
- `createCustomersModule(deps)`: explicit wiring. The result exposes `useCases`, `queries`, `handlers`, `facts`, `lookups` and `deps`.

## Extension points

- Verification delivery: implement `ContactVerificationSender` (SMS, WhatsApp, email) and pass it to `createSupabaseCustomers`; `renderOtpMessage` already gives the text.
- New segment fact: add it to `SEGMENT_FACTS`, `SQL_COLUMNS`, `evaluateLeaf`/`leafToSql`, `app.segment_to_sql` and the view, plus a fixture in `SEGMENT_FIXTURES` (both test suites fail until they agree).
- New table with a plain `customer_id` reference: add it to the repoint list in `customers_merge` (guarded by `to_regclass`, so order of migrations does not matter). A table keyed by customer (loyalty accounts, per-customer counters) or an immutable ledger stays off the list; its owner folds the losers' rows when it consumes `CustomerMerged` (ADR-0075).
- System segments (`is_system`): seeded by the platform (service role or migrations); read-only for members.
- Search: `customers_search` is Postgres FTS/trigram per ADR-0014; a `SearchIndex` port can replace it for the marketplace without touching the CRM.

## Open items

- The OTP is delivered through the mock sender until the notifications providers exist (`TODO(later-sms-provider)`, `TODO(later-email-provider)` live there); phone verification through Supabase Auth is an alternative start path the use case can adopt once identity-access exposes it.
- `LINK_NO_MATCH` still tells the caller whether any business recorded a contact, but only within the 3 starts per user per hour (probes are stored exhausted and counted); a per-device or per-IP budget can tighten it if abused.
- Duplicate detection is name-only (contacts are already unique per tenant); address-based matching is a possible later heuristic.
- Rewards and notifications consume `CustomerFactsProvider` / `CustomerLookups` directly; once those modules exist their composition roots wire these providers into their own ports.
