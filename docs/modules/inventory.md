# inventory

Wave 2 · `@pravah/inventory` · migration `20261021020100_inventory.sql` · pgTAP `supabase/tests/inventory.sql` · ADRs [0063](../adr/0063-inventory-settings-valuation-and-negative-stock.md), [0064](../adr/0064-inventory-sql-contracts-for-other-modules.md)

## Responsibilities

- Stock per location (branch): on hand, reserved, available (= on hand − reserved), incoming from
  transfers, value and average cost, in scaled quantities (x 1000, kernel `Quantity`) and minor units.
- An immutable, signed movements ledger recording every change with its reason and document
  (opening, purchase, sale, adjustment, damage, transfer out/in, return, prize).
- Valuation by FIFO cost layers or a weighted-average pool (organization setting), feeding cost of
  goods sold through `InventoryIssued`; returns come back at their original cost (`InventoryReturned`).
- Optional batches with expiry (FEFO picking) and optional serial numbers.
- Reservations for orders, adjustments with reasons, two-step transfers with in-transit quantity,
  reorder levels (catalog default, per-location override) and low-stock alerts (`StockLow` once per
  position until replenished), stock reports (levels, ledger, valuation, expiring soon, serials).
- The SQL functions sales, purchasing and orders call inside their own transactions (ADR-0064).

Not responsible for: products, variants, prices and the `track_inventory` / `reorder_level_scaled`
defaults (catalog), documents (sales, purchasing, orders), journals (accounting consumes
`InventoryIssued`), notifications (consume `StockLow`).

Plan gates (TypeScript use cases): `inventory.basic` for adjustments, opening stock, reorder levels and
the valuation report; `inventory.full` for transfers and the movements ledger; `inventory.advanced`
for batches, expiry and serial numbers. Stock that follows a sales, purchase or order document is
never gated.

## Entities and invariants

| Entity | Invariants | Where enforced |
| --- | --- | --- |
| `StockPosition` (`domain/stock-level.ts`, `stock_levels`) | one row per (variant, location); reserved, incoming, value ≥ 0; value = 0 when on hand ≤ 0; on hand ≥ 0 while the organization disallows negative stock | `checkAvailability`, column checks, trigger `stock_levels_guard_negative` |
| `ValuationState` / `CostLayer` (`domain/valuation.ts`, `cost_layers`) | FIFO: open layers hold exactly max(on hand, 0) units worth exactly the value; issued cost ≤ received cost; a complete sell-out costs exactly what was received | property tests, `app.inventory_outflow` / `app.inventory_inflow` |
| `StockMovement` (`domain/movement.ts`, `stock_movements`) | never updated or deleted; sign follows the type; adjustments carry a reason; one movement per (reference, variant, type, batch) | `stock_movements_immutable` trigger, `stock_movements_sign_matches_type`, unique `stock_movements_reference_idx` |
| `Batch` (`domain/batch.ts`, `batches`, `batch_stock`) | number unique per variant; manufactured ≤ expiry; a receipt cannot change a set expiry; batch stock never negative | `mergeBatch`, `batches_dates_valid`, check on `batch_stock` |
| `SerialRecord` (`domain/serial.ts`, `serial_numbers`) | serial unique per organization; status machine below; a location exactly while in stock or returned | `SERIAL_RULES`, `serial_numbers_location_matches_status` |
| `Transfer` (`domain/transfer.ts`, `stock_transfers`, `stock_transfer_lines`) | two different locations; one line per (variant, batch); received ≤ dispatched, value received ≤ value; gapless `TRF/<fiscal year>/<n>`; status machine below | aggregate, checks, `stock_transfers_guard_status` trigger, `app.next_document_number` |
| Reservation (`stock_reservations`) | one row per (document, variant, location); pending → active → released / consumed | `inventory_reserve`, unique key |
| `LowStockAlert` (`domain/low-stock.ts`, `low_stock_alerts`) | at most one open alert per position; opened at or below the reorder level, cleared above it | `decideLowStock`, unique partial index `low_stock_alerts_open_idx` |
| `InventorySettings` (`domain/settings.ts`, `inventory_settings`) | defaults: weighted average, negatives allowed, 30 days; callers can only tighten the policy | `effectiveAllowNegative`, `inventory_update_settings` (ADR-0063) |

Rounding: every split is HALF_UP and hands the remainder to the last part (`domain/scaled.ts` ≡
`app.inventory_share`, `app.inventory_value_of`, `app.inventory_unit_cost`), so no paisa is created or
lost across batches, layers, partial receipts and partial returns.

## Ports (`src/domain/ports.ts`)

- `StockRepository`: `issue`, `receive`, `adjust`, `reserve`, `stageReservation`, `release`,
  `returnStock`, `setReorderLevel`, `checkLowStock` (units of work, idempotent by reference) and the
  reads `findLevel`, `listLevels`, `valuation`, `listLowStock`, `publicAvailability`.
- `MovementRepository.list` (keyset `(occurredAt desc, id desc)`).
- `TransferRepository`: `create`, `findById`, `list`, `dispatch`, `receive`, `cancel`.
- `BatchRepository`: `findById`, `listForVariant`, `expiring`. `SerialRepository`: `lookup`, `findById`.
- `InventorySettingsSource` / `InventorySettingsRepository` (`get`, `save` with version).
- `VariantCatalog` (in-memory adapters only; SQL joins the catalog tables): `InMemoryVariantCatalog`
  and `CatalogVariantCatalog` over `@pravah/catalog`'s `ProductRepository`.
- `CreditNoteReturnSource`: lines a credit note returns (the event carries none);
  `SalesReturnsStockSynchronously` (production: sales calls `inventory_return`) and
  `InMemoryCreditNoteReturnSource`.

Adapters: `InMemory*` over one `InMemoryInventoryDatabase` (same rules as the SQL, failed operations
roll back) and `Supabase*` over a narrow structural client (`InventoryClient`; a real supabase-js
client fits), every RPC result validated by Zod schemas in `infrastructure/supabase/results.ts`.
Events: the in-memory adapters return outcomes; use cases build the events (`domain/events.ts`) and
publish them; the Supabase composition injects `outboxAppendedBySql` because the SQL functions append
the same payloads inside their transaction. Contract suites (`@pravah/inventory/testing`):
`stockRepositoryContract`, `transferRepositoryContract`, `settingsRepositoryContract`.

## Use cases (`src/application`)

| Use case | Guard | Effect |
| --- | --- | --- |
| `ReceiveStock` | goods_receipt: `purchase.manage`; opening: `inventory.adjust` + `inventory.basic`; batches/serials: `inventory.advanced` | inflow at the given cost (else catalog cost), batches created by number, serials registered |
| `IssueStock` | invoice: `invoice.issue` or `pos.use`; order: `order.manage`; prize: `gift.manage` | availability, FEFO, cost, movements, `InventoryIssued`, `StockLow` |
| `ReserveStock` / `ReleaseReservation` | order: `order.manage`; sales_order: `quotation.manage` | hold / free stock; null lines activate staged lines |
| `AdjustStock` | `inventory.adjust` + `inventory.basic` | deltas or counts with a reason, `StockAdjusted`, optional idempotency key |
| `ReturnStock` | credit_note / invoice_void: `invoice.void`; order_return: `order.manage` | original cost back, `InventoryReturned` |
| `CreateTransfer` / `DispatchTransfer` / `ReceiveTransfer` / `CancelTransfer` | `inventory.transfer` + `inventory.full`, branch access to the acting side | two-step transfer |
| `SetReorderLevel` | `inventory.adjust` + `inventory.basic` | location override, alert evaluated at once |
| `CheckLowStock` | `inventory.adjust` (member) or `runScheduled` (worker) | opens and clears alerts |
| `UpdateInventorySettings` | `organization.manage` | method switch re-expresses positions |
| `GetStockLevels`, `GetMovements` (`inventory.full`), `GetValuationReport`, `GetExpiringBatches` (`inventory.advanced`), `LookupSerial` (`inventory.advanced`), `GetTransfer`, `ListTransfers`, `ListLowStock`, `GetInventorySettings` | `inventory.view` (branch scoped) | read models |
| `GetPublicAvailability` | none (public) | in stock or not, listed variants of active businesses |

A branch-scoped member must name the location; full-access members and the worker may leave it out
(the organization's default branch).

## State machines

```mermaid
stateDiagram-v2
  [*] --> draft: CreateTransfer (TRF number)
  draft --> dispatched: dispatch (stock out at cost, incoming at destination)
  draft --> cancelled: cancel
  dispatched --> dispatched: receive (part)
  dispatched --> received: receive (last unit)
  dispatched --> cancelled: cancel (in-transit units back to the source)
```

```mermaid
stateDiagram-v2
  [*] --> in_stock: receive / adjust in
  in_stock --> sold: issue
  returned --> sold: issue
  sold --> returned: return
  in_stock --> transferred: dispatch
  returned --> transferred: dispatch
  transferred --> in_stock: receive / cancel
  in_stock --> written_off: adjust out
  returned --> written_off: adjust out
```

```mermaid
stateDiagram-v2
  [*] --> pending: OrderPlaced (stage)
  [*] --> active: reserve with lines
  pending --> active: reserve (confirmed)
  pending --> released: release
  active --> released: release (cancelled, or invoiced)
  pending --> consumed: order issue
  active --> consumed: order issue (delivered)
```

## Main flow: an invoice issues stock inside the sales transaction

```mermaid
sequenceDiagram
  participant UC as sales.IssueInvoiceUseCase
  participant S as sales_issue_invoice (definer)
  participant I as inventory_issue (definer)
  participant DB as stock tables
  participant O as outbox
  UC->>S: rpc(invoice_id, idempotency key)
  S->>I: inventory_issue(org, branch, 'invoice', invoice_id, lines)
  I->>I: permission of auth.uid() (invoice.issue | pos.use), advisory lock on the reference
  alt reference already issued
    I-->>S: first result, replayed = true
  else first time
    I->>DB: select stock_levels ... for update (variant order)
    I->>I: non-negative check, FEFO picks, FIFO / average cost
    I->>DB: movements, layers, batch stock, serials, alerts
    I->>O: InventoryIssued (cost), StockLow (new alerts)
    I-->>S: lines with unit costs, totalCostMinor
  end
  S->>O: InvoiceIssued (same transaction)
```

## Tables and RLS

| Table | Purpose | Notable indexes |
| --- | --- | --- |
| `inventory_settings` | method, negative-stock policy, expiry horizon | pk organization |
| `stock_levels` | positions | pk (variant, location); (organization, location) |
| `stock_movements` | ledger | unique reference index; (organization, occurred_at desc, id desc); (variant, location, occurred_at); related document |
| `cost_layers` | FIFO layers | open layers by (variant, location, received_at, seq) |
| `batches`, `batch_stock` | lots and their stock per location | unique (organization, variant, number); expiry per organization |
| `serial_numbers` | units | unique (organization, serial); (variant, status) |
| `stock_transfers`, `stock_transfer_lines` | transfers | unique number; (organization, created_at desc, id desc); one line per (variant, batch) |
| `stock_reservations` | holds per document | unique (document, variant, location) |
| `low_stock_alerts` | StockLow dedupe | unique open alert per position |

RLS: select only, for `inventory.view` holders, scoped with `app.has_branch_access` on the location
(transfers: either end; settings: any member). There are no write policies: every write goes through
the functions. Anonymous callers read nothing; `inventory_public_availability` returns booleans only.
Composite foreign keys keep products, batches and transfer lines inside their organization.

Grants: Supabase's default privileges grant every privilege on every new table and sequence to `anon`,
`authenticated` and `service_role` directly, so all eleven tables are revoked from `anon` and
`authenticated` by name and members get back `select` only, the one operation their policies govern
(a direct `update` or `delete` is refused with `42501`, not silently filtered). The identity sequences
of `stock_movements`, `cost_layers` and `stock_reservations` are revoked from both API roles: inserts
into an identity column check no sequence privilege, and only the definer functions insert. Function
grants are in the next section; pgTAP checks a named matrix of every public `inventory_*` function
(an unlisted one fails), the `app` helpers, the table privileges and the sequences.

## SQL functions (contracts for other modules)

All are `security definer`, `set search_path = public`, refuse anonymous callers, treat a call without
a JWT as the event worker, and are executable by `authenticated` and `service_role` unless noted.
Quantities are scaled integers as JSON numbers or digit strings; results carry them as strings.

| Function | Notes |
| --- | --- |
| `inventory_issue(p_org uuid, p_location uuid, p_reference_type text, p_reference_id uuid, p_lines jsonb, p_allow_negative boolean default null, p_correlation_id text default null) → jsonb` | reference types `invoice` (invoice.issue \| pos.use), `order` (order.manage), `prize` (gift.manage). Lines `[{variantId \| productId, quantityScaled, batchId?, serialNumbers?}]`; null lines (orders) issue what is reserved. Result `{organizationId, referenceType, referenceId, locationId, replayed, currency, totalCostMinor, lines:[{variantId, productId, unit, quantityScaled, tracked, unitCostMinor, totalCostMinor, allocations:[{batchId, quantityScaled, totalCostMinor, movementId}]}], alerts}`. Untracked lines come back with `tracked: false`. |
| `inventory_receive(p_org, p_location, p_reference_type, p_reference_id, p_lines, p_received_at timestamptz default null)` | `goods_receipt` (purchase.manage) or `opening` (inventory.adjust). Lines `[{variantId \| productId, quantityScaled, unitCostMinor?, currency?, batchId? \| batch:{batchNumber, expiryDate?, manufacturedDate?}, serialNumbers?}]`. |
| `inventory_return(p_org, p_location, p_reference_type, p_reference_id, p_original_type, p_original_id, p_lines jsonb default null, p_correlation_id default null)` | `credit_note`/`invoice_void` → `invoice` (invoice.void), `order_return` → `order` (order.manage). Null lines: everything still out; null location: where it was issued from. **Sales calls this from `sales_issue_credit_note` for returned goods.** |
| `inventory_reserve(p_org, p_location, p_reference_type, p_reference_id, p_lines jsonb default null, p_allow_negative default null)` | `order` (order.manage), `sales_order` (quotation.manage). |
| `inventory_release(p_org, p_reference_type, p_reference_id)` | frees pending and active lines. |
| `inventory_stage_reservation(p_org, p_location, p_reference_type, p_reference_id, p_lines)` | service role only (OrderPlaced handler). |
| `inventory_adjust(p_org, p_location, p_lines, p_reason, p_idempotency_key default null, p_correlation_id default null)` | inventory.adjust; lines `[{variantId \| productId, kind?, deltaScaled \| countedScaled, unitCostMinor?, currency?, batchId? \| batch?, serialNumbers?}]`, one per variant. |
| `inventory_transfer_create(p_org, p_id, p_from_location, p_to_location, p_lines, p_notes default null)`, `inventory_transfer_dispatch(p_org, p_transfer_id, p_expected_version default null, p_correlation_id default null)`, `inventory_transfer_receive(p_org, p_transfer_id, p_receipt_id, p_lines default null, p_expected_version default null)`, `inventory_transfer_cancel(p_org, p_transfer_id, p_reason default null, p_expected_version default null)` | inventory.transfer; result `{transfer, replayed, alerts}`. |
| `inventory_set_reorder_level(p_org, p_variant_id, p_location, p_reorder_level_scaled, p_correlation_id default null)` | inventory.adjust. |
| `inventory_check_low_stock(p_org default null, p_correlation_id default null)` | members: their organization (inventory.adjust); worker: all. |
| `inventory_get_settings(p_org)`, `inventory_update_settings(p_org, p_valuation_method, p_allow_negative_stock, p_expiry_alert_days, p_expected_version)` | members / organization.manage. |
| `inventory_list_stock`, `inventory_list_movements`, `inventory_list_transfers`, `inventory_get_transfer`, `inventory_valuation`, `inventory_expiring_batches`, `inventory_list_low_stock`, `inventory_lookup_serial` | inventory.view, branch scoped, catalog names included; keyset pages return `{items, nextCursor}` with exact timestamps. |
| `inventory_public_availability(p_org, p_variant_ids uuid[])` | anon too: `[{variantId, inStock}]` for listed variants of active organizations. |

Errors: `INSUFFICIENT_STOCK`, `INVENTORY_*` (location, variant, not tracked, quantity, reason,
reference, batch not found / insufficient / mismatch, serial not found / unavailable / exists / count,
transfer not found / same location / line / over-receipt, return exceeds issue, ledger immutable),
`FORBIDDEN`, `UNAUTHENTICATED`, `CONFLICT`, `INVALID_STATE_TRANSITION`, `VALIDATION_FAILED`.

Concurrency: positions are locked with `select ... for update` in variant order, so a second session
issuing the last unit waits and then fails with `INSUFFICIENT_STOCK` (pgTAP runs the two issues one
after the other in one session and asserts exactly that). Retries of one document and returns of one
issue serialise on transaction advisory locks.

## Events

Published (`packages/events/src/catalog/inventory.ts`): `InventoryIssued` (cost of the tracked lines;
accounting posts COGS, skipping `prize`), `InventoryReturned` (new; returned cost, `sourceType`
distinguishes credit notes from voids), `StockAdjusted` (per movement), `StockLow` (once per position
until replenished).

Consumed (handlers `inventory.on<Event>`, all idempotent): `GoodsReceived` → receive (replays when
purchasing already received); `InvoiceIssued` → issue (replays when sales already issued);
`InvoiceVoided` → return everything; `CreditNoteIssued` → return the lines a `CreditNoteReturnSource`
supplies; `OrderPlaced` → stage lines; `OrderStatusChanged` → confirmed: reserve, cancelled: release,
delivered without invoice: issue, delivered with invoice: release; `PrizeFulfilled` (cost source
inventory) → issue one unit of the product's default variant, keyed by the winner.

## Extension points

- New movement reasons: extend `MOVEMENT_TYPES` and the `stock_movements` type check together.
- New document kinds: add the reference type to the domain tables, the permission maps in
  `application/access.ts` and the SQL `case` lists.
- A real credit-note source: implement `CreditNoteReturnSource` if sales ever exposes returned lines
  instead of calling `inventory_return`.
- Variant facts from another catalog: implement `VariantCatalog`.

Open `TODO(later-*)` items: none.
