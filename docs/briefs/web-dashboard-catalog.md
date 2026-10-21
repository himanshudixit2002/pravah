# web-dashboard-catalog brief

Owns `apps/web/src/app/(dashboard)/app/[orgSlug]/{products,categories,collections,inventory,purchasing}/**`, `src/features/catalog/**`, `src/features/inventory/**`, `src/features/purchasing/**`, message namespace `dashboard.catalog`, `dashboard.inventory`, `dashboard.purchasing`; e2e `e2e/dashboard-catalog.spec.ts`. Read `_web-common.md`. Modules: catalog, inventory, purchasing, files, tax (HSN suggest), billing-plans (limits).

## Pages

- `/products`: data table (virtualised, column visibility, bulk select → bulk edit dialog: price %, tax rate, category, tags, publish/unpublish), filters, search, quick stock column, plan-limit meter; `/products/new` and `/products/[id]`: form with variants builder (option axes → generated variant grid with SKU/barcode/prices), pricing (MRP/selling/cost/wholesale tiers), tax (HSN/SAC with suggestions, rate, cess, inclusive), units, media uploader (drag reorder, primary), rich description (simple markdown editor), tags, category picker (tree), custom attributes, marketplace publish switch + featured, scheduled collections membership; `/products/import`: CSV/Excel upload → validation preview table with per-row errors → commit; export button.
- `/categories`: tree editor (drag to move, max depth 4). `/collections`: list, create with scheduled visibility window, product picker.
- `/inventory`: stock levels per location with low-stock badges, reorder level editing inline, adjust dialog (reason required), `/inventory/movements` ledger with filters, `/inventory/transfers` (create → dispatch → receive with partial), `/inventory/batches` (expiring soon), serials lookup, valuation report; stock check scanner (camera barcode via `BarcodeDetector` fallback to input).
- `/purchasing/vendors`, `/purchasing/orders` (PO flow: create, send, receive goods with batches), `/purchasing/bills` (record from PO/receipt or standalone, GST input, pay), `/purchasing/expenses` (quick add with receipt photo, categories, recurring), debit notes/returns.

## Tests

RTL: variant grid generation, pricing validation (selling ≤ MRP), import preview rendering, transfer stepper. Playwright: create a product with two variants and an image, adjust stock, create a PO and receive it, record a bill, record an expense with a receipt upload.
