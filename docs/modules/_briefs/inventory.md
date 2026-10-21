# inventory brief

Wave 2 · `@pravah/inventory` · migration `20261021020100_inventory.sql` · pgTAP `supabase/tests/inventory.sql` · LLD `docs/modules/inventory.md` · ADR range 0063-0065

## Scope (SPEC: Inventory; plan tiers basic stock / full inventory / batches, expiry, multi-location transfers)

Stock per location (branch), a movements ledger recording every change and reason (sale, purchase receipt, adjustment, transfer_out/in, return, prize, damage, opening), adjustments with reasons, transfers between branches (two-step: dispatched → received, with in-transit quantity), reorder levels and low-stock alerts (`StockLow`), optional batch and expiry tracking (FEFO for issue), optional serial numbers, valuation FIFO or weighted average (organization setting) feeding COGS through `InventoryIssued`, non-negative stock enforcement where configured (org setting `allowNegativeStock`), stock check for POS/mobile, stock reports (on hand, valuation, movements, expiring soon). Entitlements: `inventory.basic` (stock + adjustments), `inventory.full` (transfers, movements reports), `inventory.advanced` (batches, expiry, serials).

## Depends on

Foundation, catalog (`product_variants` with `track_inventory`, `reorder_level_scaled`; FK to `product_variants(id)`; `ProductSnapshot`). Consumed by: sales (reserve/issue stock on invoice/POS), purchasing (receipts), orders (reservations), engagement (prize stock), marketplace (availability), reporting.

## Public API (minimum)

- Domain: `StockLevel` (variant, location, onHand, reserved, available = onHand − reserved, Quantity), `StockMovement` (type, quantity signed, reason, reference type/id, unit cost Money, batch, serials), `Batch` (number, expiry, cost), `Transfer` aggregate (draft → dispatched → received | cancelled; lines; partial receipt), `ValuationPolicy` strategies `FifoValuation` and `WeightedAverageValuation` (pure, property-tested: issued cost never exceeds total received cost; FIFO consumes oldest layers; weighted average recomputes on receipt), `CostLayer`.
- Ports: `StockRepository`, `MovementRepository`, `TransferRepository`, `BatchRepository`, `SerialRepository`, `InventorySettingsSource` (valuation method, allowNegativeStock).
- Use cases: `ReceiveStock` (purchase receipt or opening; batches/serials optional), `IssueStock` (for an invoice/order: validates availability unless negative allowed, picks batches FEFO, computes cost via policy, writes movements, emits `InventoryIssued` with cost; idempotent by reference), `ReserveStock`/`ReleaseReservation` (orders), `AdjustStock` (reason required; permission `inventory.adjust`), `CreateTransfer`/`DispatchTransfer`/`ReceiveTransfer`/`CancelTransfer` (`inventory.transfer`, feature `inventory.full`), `SetReorderLevel`, `CheckLowStock` (job + after issue; emits `StockLow` once per variant until replenished: dedupe via `low_stock_alerts`), `GetStockLevels` (per location, search), `GetMovements` (keyset, filters), `GetValuationReport`, `GetExpiringBatches(days)`, `LookupSerial`, `ReturnStock` (from credit notes/returns: reverse issue at original cost).
- Event handlers: `GoodsReceived` (purchasing) → ReceiveStock, `InvoiceIssued` → IssueStock for lines with variantId and `track_inventory` (idempotent by invoice id; the sales module may instead call IssueStock synchronously inside its SQL function—choose: sales calls the SQL function `inventory_issue` from within `sales_issue_invoice` for atomicity, so your handler must be a no-op when a movement with that reference already exists), `InvoiceVoided` → ReturnStock, `CreditNoteIssued` (with returned lines) → ReturnStock, `OrderStatusChanged` (confirmed → reserve, cancelled → release, delivered without invoice → issue), `PrizeFulfilled` (costSource inventory → issue), `StockAdjusted` none (you emit).
- Contracts: DTOs for stock levels, movements, transfers, adjustments, reports.

## Tables

- `stock_levels` (organization_id, location_id (branches.id), variant_id, on_hand_scaled, reserved_scaled, unit, avg_cost_minor, currency, updated_at; pk (variant_id, location_id); check on_hand ≥ 0 enforced by the SQL function when org disallows negatives).
- `stock_movements` (id, organization_id, location_id, variant_id, product_id, type, quantity_scaled signed, unit, unit_cost_minor, total_cost_minor, currency, reason, reference_type, reference_id, batch_id, serial_numbers text[], occurred_at, created_by; unique (organization_id, reference_type, reference_id, variant_id, type) for idempotency where reference present; indexes by variant/location/time).
- `cost_layers` (id, organization_id, location_id, variant_id, received_at, quantity_remaining_scaled, unit_cost_minor, movement_id) for FIFO.
- `batches` (id, organization_id, variant_id, batch_number, expiry_date, manufactured_date, cost_minor; unique per variant) and `batch_stock` (batch_id, location_id, quantity_scaled).
- `serial_numbers` (id, organization_id, variant_id, serial unique per org, status in_stock|sold|returned|transferred, location_id, movement_id).
- `stock_transfers` (id, organization_id, number (series TRF), from_location_id, to_location_id, status, notes, dispatched_at, received_at, version, audit) + `stock_transfer_lines` (transfer_id, variant_id, quantity_scaled, received_scaled, batch_id).
- `low_stock_alerts` (organization_id, variant_id, location_id, alerted_at, cleared_at).

## RLS

`inventory.view` read with branch scoping on `location_id` via `app.has_branch_access`; `inventory.adjust` / `inventory.transfer` writes through functions.

## SQL functions

- `inventory_issue(p_org, p_location, p_reference_type, p_reference_id, p_lines jsonb, p_allow_negative bool)` returns jsonb lines with unit costs (FIFO/weighted per org setting read from `organization_settings`), row-locks `stock_levels` (`select ... for update`), idempotent by reference; appends `InventoryIssued`. Callable by `authenticated` with `invoice.issue`/`pos.use`/`order.manage` **and** by other SQL functions (sales will call it inside its own transaction).
- `inventory_receive(...)`, `inventory_adjust(...)`, `inventory_reserve(...)`, `inventory_release(...)`, `inventory_transfer_dispatch(...)`, `inventory_transfer_receive(...)`, `inventory_return(...)`.
- Concurrency test in pgTAP: two sessions cannot both issue the last unit (simulate with `pg_advisory` free approach: run issue twice within one test sequentially and assert the second fails with `INSUFFICIENT_STOCK`; document that the row lock serialises real concurrency).

## Tests

Valuation property tests (FIFO/weighted), FEFO batch picking, transfer state machine, idempotent issue, negative stock policy, low-stock dedupe, handlers with sample payloads. pgTAP: isolation for every table, branch-scoped member sees only own location, insufficient stock rejection, idempotent issue, transfer two-step.
