# customers brief

Wave 1 · `@pravah/customers` · migration `20261021010700_customers.sql` · pgTAP `supabase/tests/customers.sql` · LLD `docs/modules/customers.md` · ADR range 0074-0075

## Scope (SPEC: Customers (CRM); Customer linking; Customer account "every business a customer buys from")

CRM per organization: profiles (contacts, addresses, GSTIN for B2B, tags, notes, consent flags), purchase stats read model (outstanding, lifetime value, visit count, first purchase date, last purchase date — updated from sales events), rule-based segments (JSON conditions evaluated in SQL and TS), import/export CSV with validation preview, duplicate detection and merge, and **customer linking**: a platform user sees a business's documents only after verifying the phone/email the business recorded (OTP through identity-access/Supabase phone verification or an email OTP you issue), never on an unverified match. Also the customer-side view: "my linked businesses".

## Depends on

Foundation. Consumed by: sales (customer ref + stats), rewards (facts: visit count, lifetime spend, first purchase, segment membership), engagement (loyalty), orders, reviews, notifications (`CustomerUserLookup`), marketplace.

## Public API (minimum)

- Domain: `Customer` aggregate (identity: phone and/or email normalised with kernel `Phone`/`Email`; `userId` once linked; status active/merged/deleted), `Address`, `Segment` (name, conditions DSL: `{ all: [{ fact: 'lifetime_spend', op: '>=', value: ... }] }` facts: lifetime_spend, visit_count, last_purchase_days_ago, first_purchase_days_ago, tags, city, is_b2b; pure `evaluateSegment(conditions, facts)` + SQL translation `segmentToSql` for `customers_in_segment`), `MergePlan` (survivor + losers, field precedence).
- Ports: `CustomerRepository`, `SegmentRepository`, `CustomerStatsRepository`, `LinkVerificationRepository`, `OtpSender` (reuse notifications? no: define `ContactVerificationSender` port with mock; email OTP body), `CsvCodec` (parse/serialize with quoting; property-tested).
- Use cases: `CreateCustomer` (dedupe check by phone/email → returns existing or `CUSTOMER_DUPLICATE`), `UpdateCustomer` (version), `AddAddress`, `TagCustomer`, `AddNote`, `ImportCustomers` (preview: parse, validate rows, report errors per row; commit: upsert), `ExportCustomers` (requires `customer.export`), `FindDuplicates`, `MergeCustomers` (emits `CustomerMerged`; stats re-summed), `CreateSegment`/`UpdateSegment`/`PreviewSegment` (count + sample), `ListCustomers` (search by name/phone/email with trigram, filters, keyset), `GetCustomer360` (profile + stats + segments), customer-side: `StartLinkVerification(businessCustomerMatch)` (user enters phone/email; if a customer row with that contact exists in any org, send OTP; rate-limited 3/hour), `ConfirmLinkVerification(otp)` (links **all** customer rows with that verified contact across organizations to the user; emits `CustomerLinked` per org), `LinkByInvoiceQr(customerId from signed QR)` (used by rewards claims; links if the QR's customer contact matches a verified contact of the user, else creates a pending verification), `ListMyLinkedBusinesses`.
- `CustomerFacts` provider: `getFactsForRewards(orgId, customerId)` → `{ visitCount, lifetimeSpend: Money, firstPurchaseAt, lastPurchaseAt, segmentKeys, tags, isB2b, birthday }` used by rewards.
- Event handlers: `InvoiceIssued` (visit count +1, lifetime spend += grandTotal, first/last purchase), `InvoiceVoided` (reverse), `InvoicePaymentRecorded`/`InvoicePaid` (outstanding), `CreditNoteIssued` (lifetime spend −), `CustomerMerged` (none, you emit it).
- Contracts: `CustomerDto`, `Customer360Dto`, `CreateCustomerInput`, `ImportPreviewDto`, `SegmentDto`, `LinkVerificationInput`.

## Tables

- `customers` (id, organization_id, display_name, phone (E.164), email citext, gstin, is_b2b, birthday date, tags text[], notes, consent jsonb {marketing, whatsapp}, user_id null (set on link), merged_into_id, source, version, audit, deleted_at; unique partial (organization_id, phone) where phone not null and deleted_at is null; same for email; trigram index on display_name, index on phone, email, user_id).
- `customer_addresses` (id, customer_id, organization_id, label, line1, line2, city, state_code, pincode, country 'IN', latitude, longitude, is_default).
- `customer_stats` (customer_id pk, organization_id, visit_count, lifetime_spend_minor, outstanding_minor, currency, first_purchase_at, last_purchase_at, updated_at).
- `customer_segments` (id, organization_id, name, conditions jsonb, is_system, version, audit) and a function `customers_in_segment(p_segment_id)` returning customer ids.
- `customer_link_verifications` (id, user_id, contact_type phone|email, contact_value, otp_hash, expires_at, attempts, verified_at, created_at).
- `customer_contacts_verified` (user_id, contact_type, contact_value, verified_at, pk) — the user's verified contacts; linking joins `customers.phone/email` on these.

## RLS

Org members with `customer.view` read; `customer.manage` writes; a linked user may read **their own** customer row (`user_id = auth.uid()`) and stats; verification tables: owner only. Export requires `customer.export` (check in use case; RLS same as view).

## SQL functions

- `customers_upsert_import(p_org, p_rows jsonb)` (transactional import with per-row result), `customers_merge(p_org, p_survivor, p_losers uuid[])` (repoints `customer_id` FKs in tables that exist: guard each with `to_regclass`), `customers_confirm_link(p_verification_id, p_otp)` (verifies hash + expiry + attempts, links all matching rows, appends `CustomerLinked` events), `customers_facts(p_org, p_customer)`.

## Tests

Segment DSL evaluation (TS) vs SQL translation agreement on fixtures, dedupe/merge precedence, CSV round-trip property test, link verification (wrong OTP, expiry, max attempts, cross-org linking of two rows with same phone), stats handlers (issue → void nets to zero). pgTAP: isolation for all tables, linked user reads only own row, unverified match exposes nothing, merge repoints.
