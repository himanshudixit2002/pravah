# web-dashboard-catalog (item 23) status

Owned: `apps/web/src/app/(dashboard)/app/[orgSlug]/{products,categories,collections,inventory,purchasing}/**`,
`apps/web/src/features/{catalog,inventory,purchasing}/**`, `dashboard.{catalog,inventory,purchasing}` in
`apps/web/messages/*.json`, `apps/web/e2e/dashboard-catalog.spec.ts`.

## Done (uncommitted, in the working tree)
- Catalog complete: `features/catalog/**`, routes `products`, `products/{new,[productId],import}`,
  `categories`, `collections` (loading/error each), `dashboard.catalog` messages (486 keys).
- Inventory complete: `features/inventory/**` (stock + inline reorder level + adjust dialog +
  barcode scanner, movements ledger, transfers with stepper/partial receipt, batches + serial
  lookup, valuation), routes `inventory/{,movements,transfers,batches,valuation}`,
  `dashboard.inventory` messages (245 keys), interim `getInventory()` wiring.
- `SHELL_REQUESTS.md` "web-dashboard-catalog (item 23)" #1-3.
- Checks: typecheck + eslint clean on owned paths; 66 tests pass
  (`pnpm --filter @pravah/web exec vitest run src/features/catalog src/features/inventory`).

## Left
1. Purchasing screens (module committed e6bd7a5): vendors, POs (send, receive with batches),
   bills (from PO/receipt or standalone, pay), expenses (receipt upload, categories, recurring),
   debit notes; `dashboard.purchasing` messages; interim `getPurchasing()` wiring.
2. `e2e/dashboard-catalog.spec.ts` (needs seed item 18). 3. Full web checks; prettier.
