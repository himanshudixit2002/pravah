# sales: status (in progress)

Updated 2026-10-27. Owner files: `packages/modules/sales/**`, `supabase/migrations/20261021020200_sales.sql`, `supabase/tests/sales.sql`, `docs/modules/sales.md`, ADRs 0070-0073, `packages/events/src/catalog/sales.ts`.

## Done
- Events `InvoiceWrittenOff`, `CashSessionClosed` added; events package typecheck/lint/test pass.
- Domain, contracts, application (30 use cases, 24 queries, 5 jobs, 5 handlers), in-memory infra, mocks, tax/QR/catalog/customers/inventory adapters, factories, test kit, `./testing` contract suites. Exports `CreateInvoiceFromOrderUseCase`, `VerifyPurchaseQuery`, outstanding/ownership lookups.
- Migration complete: grants by name, `inventory_issue` on issue, `inventory_return` on credit notes and voids, ADR-0076 skip when `orders.stock_issued_by = 'order'`.
- pgTAP: 173 assertions incl. tenant isolation for all 15 tables, no-double-issue case, grant matrix.

## Left (in order)
1. Supabase adapters (`src/infrastructure/supabase/`), `createSupabaseSales`, row schemas, fake-client tests, real `createClient` test.
2. LLD `docs/modules/sales.md`, ADRs 0070-0072.
3. Lint, prettier on owned paths, `bash scripts/status.sh sales`, delete this file.

## Checks now
typecheck: pass · test: 90 pass · db-test: PASS (173) · lint: not re-run since the last application changes.
