# Architecture Decision Records

One record per decision: context, decision, alternatives, consequences. Numbers are allocated in blocks so
parallel work never collides:

| Range | Area |
| --- | --- |
| 0001-0049 | Platform-wide (stack, architecture, tenancy, events, money, security) |
| 0050-0059 | identity-access, organizations, billing-plans |
| 0060-0069 | catalog, inventory, purchasing |
| 0070-0079 | sales, orders-fulfillment, customers |
| 0080-0089 | accounting, tax |
| 0090-0099 | payments |
| 0100-0119 | rewards, engagement |
| 0120-0129 | marketplace, reviews, notifications, files, audit, reporting, platform-admin |
| 0130-0139 | web app |
| 0140-0149 | mobile app |
| 0150-0159 | infrastructure, edge functions, jobs, CI/CD |

Status values: Proposed, Accepted, Superseded by ADR-NNNN.

## Index

Every record in this folder on 2026-10-26 (28 records). Add a row in the same change that adds a record.

### Platform-wide (0001-0049)

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](./0001-kickoff-decisions.md) | Kick-off decisions (name, brand, categories, build approach) | Accepted, 2026-10-21 |
| [0002](./0002-typescript-version.md) | TypeScript 5.9 until the ecosystem supports TypeScript 7 | Accepted, 2026-10-21 |
| [0003](./0003-modular-monolith-clean-architecture.md) | Modular monolith with Clean Architecture per bounded context | Accepted, 2026-10-21 |
| [0004](./0004-transactional-outbox-on-pgmq.md) | Transactional outbox with pgmq transport and idempotent handlers | Accepted, 2026-10-21 |
| [0005](./0005-transactional-writes-as-sql-functions.md) | Multi-table writes are Postgres functions called through RPC | Accepted, 2026-10-21 |
| [0006](./0006-row-level-security-strategy.md) | Row Level Security on every table, helpers in the `app` schema | Accepted, 2026-10-21 |
| [0007](./0007-money-as-integer-minor-units.md) | Money as bigint minor units with explicit rounding | Accepted, 2026-10-21 |
| [0008](./0008-multi-tenancy-and-identity-model.md) | Tenancy and identity model | Accepted, 2026-10-21 |
| [0009](./0009-payments-default-collection-mode.md) | Business collections default to marketplace split settlement (Razorpay Route) | Accepted, 2026-10-21 |
| [0010](./0010-tailwind-versions-web-and-mobile.md) | Tailwind v4 on web, Tailwind v3 + NativeWind 4 on mobile, one token source | Accepted, 2026-10-21 |
| [0011](./0011-just-in-time-workspace-packages.md) | Workspace packages are consumed from TypeScript source | Accepted, 2026-10-21 |
| [0012](./0012-voucher-and-discount-accounting-treatment.md) | Accounting treatment of coupons, vouchers, gifts and points | Accepted, 2026-10-21 |
| [0013](./0013-supabase-auth-methods-and-sessions.md) | Supabase Auth for every sign-in method; SSR cookies on web, SecureStore on mobile | Accepted, 2026-10-21 |
| [0014](./0014-search-with-postgres-fts.md) | Search with tsvector + pg_trgm behind a SearchIndex port | Accepted, 2026-10-21 |

### Identity, organizations, billing (0050-0059)

| ADR | Decision | Status |
| --- | --- | --- |
| [0050](./0050-user-profiles-mirror-auth-contacts.md) | `user_profiles` mirrors the auth contact columns; linking requires a verified contact | Accepted, 2026-10-21 |
| [0051](./0051-write-adapters-own-event-append.md) | Write adapters own the event append for user-scoped writes | Accepted, 2026-10-21 |
| [0053](./0053-organizations-server-held-invariants.md) | Organizations keeps its invariants and worker-side writes in SQL | Accepted, 2026-10-21 |

### Catalog, inventory, purchasing (0060-0069)

| ADR | Decision | Status |
| --- | --- | --- |
| [0063](./0063-inventory-settings-valuation-and-negative-stock.md) | Inventory settings, valuation and the negative-stock policy | Accepted, 2026-10-26 |
| [0064](./0064-inventory-sql-contracts-for-other-modules.md) | Inventory SQL functions other modules call inside their own transactions | Accepted, 2026-10-26 |

### Sales, orders, customers (0070-0079)

| ADR | Decision | Status |
| --- | --- | --- |
| [0066](./0066-purchasing-stock-and-ledger-integration.md) | Purchasing moves stock in its own transaction and feeds the ledger through events | Accepted |
| [0067](./0067-purchasing-amounts-and-vendor-bank-details.md) | Purchase document amounts and vendor bank details | Accepted |
| [0074](./0074-customer-link-codes-stored-server-side.md) | Customer link codes are stored and QR links resolved server-side only | Accepted, 2026-10-26 |
| [0075](./0075-customer-merge-repoints-references-owners-fold-aggregates.md) | A customer merge repoints references; owners fold per-customer aggregates on `CustomerMerged` | Accepted, 2026-10-26 |

### Accounting, tax (0080-0089)

| ADR | Decision | Status |
| --- | --- | --- |
| [0080](./0080-accounting-plan-gating.md) | The ledger is never plan-gated; the tooling on top of it is | Accepted, 2026-10-26 |
| [0081](./0081-ledger-integrity-in-sql.md) | Ledger integrity is enforced by the database, and constrained paths build their own journals | Accepted, 2026-10-26 |
| [0082](./0082-accounting-owned-settings.md) | Accounting keeps its policy in its own `accounting_settings` table | Accepted, 2026-10-26 |
| [0085](./0085-tax-contract-suites-test-entry-point.md) | Tax contract suites ship through a test-only entry point | Accepted, 2026-10-26 |

### Files, audit, notifications and other platform modules (0120-0129)

| ADR | Decision | Status |
| --- | --- | --- |
| [0120](./0120-file-ownership-buckets-and-signed-access.md) | Files have an owner, two buckets and signed private access | Accepted, 2026-10-21; decision 3 amended by ADR-0121 |
| [0121](./0121-private-file-rows-and-split-storage-clients.md) | File rows stay private; bytes and rows use separate clients | Accepted, 2026-10-26 |
| [0122](./0122-audit-trail-recording-and-retention.md) | Audit trail recording, immutability and retention | Accepted |
| [0125](./0125-marketplace-public-read-models.md) | Anonymous marketplace reads go through public read models with column grants | Accepted |
| [0126](./0126-targeted-message-audience-fixed-at-publish.md) | A targeted message's audience is fixed at publish time; one message per segment per hour | Accepted |
| [0127](./0127-reporting-order-independent-read-models.md) | Reporting read models are order-independent projections | Accepted, 2026-10-26 |
| [0128](./0128-platform-admin-audit-in-transaction.md) | Platform-admin writes its audit entry in the same transaction | Accepted, 2026-10-26 |
| [0129](./0129-impersonation-tokens.md) | Impersonation ("view as") tokens | Accepted, 2026-10-26 |

No records yet in 0090-0099 (payments), 0100-0119 (rewards, engagement), 0130-0139 (web), 0140-0149 (mobile) or 0150-0159 (infrastructure).

## Writing a record

Copy the shape of an existing record, for example [ADR-0085](./0085-tax-contract-suites-test-entry-point.md):

```text
# ADR-NNNN: <the decision in one sentence>

Status: Proposed · Date: YYYY-MM-DD · Area: <module or platform> (affects <who>)

## Context
## Decision
## Alternatives
## Consequences
```

Take the next free number in your area's range, never reuse or renumber one, and supersede rather than edit an accepted decision (set the old record's status to "Superseded by ADR-NNNN").
