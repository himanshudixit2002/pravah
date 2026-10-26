# ADR-0066: Purchasing moves stock in its own transaction and feeds the ledger through events

Status: Accepted · Date: 2026-10-26

## Context

Receiving goods must change stock atomically with the receipt (ADR-0005), and inventory publishes
`inventory_receive` for that (ADR-0064). Accounting already posts `GoodsReceived` as Dr Inventory / Cr
Goods Received Not Invoiced (GRNI) and the stock lines of `VendorBillRecorded` as Dr GRNI, so the
receipt and the bill must agree on values. Returns to a vendor and debit notes reduce stock and
payables, but the catalog had no event for them, and inventory has no "return to vendor" reference
type: stock can only leave through an issue (a sale, which posts cost of goods sold) or an adjustment.

## Decision

- `purchasing_receive_goods` calls `inventory_receive(org, location, 'goods_receipt', receipt_id,
  lines, received_at)` inside its transaction and appends `GoodsReceived`; inventory's
  `GoodsReceived` handler is then a replay keyed by the receipt id. Line values are unit cost ×
  quantity rounded half up to the paisa everywhere (TypeScript `lineValue`, SQL
  `app.purchasing_value`, inventory and accounting), so GRNI clears exactly when a bill takes the
  receipt's cost.
- Stock lines of a bill must reference a goods receipt line of the same vendor and never bill more
  than was received and not yet billed (the 3-way match); expense and asset lines need no receipt.
- Returns to a vendor are debit notes whose stock lines carry `returnedQuantity`.
  `purchasing_issue_debit_note` takes the goods out of the receipt's location through
  `inventory_adjust` (one call per location, one line per tracked variant, idempotency key
  `debit_note:<id>:<location>`, reason `Returned to vendor: <DN number>`), so the member also needs
  `inventory.adjust`. `StockAdjusted` follows from inventory; accounting does not post it.
- New events in `packages/events/src/catalog/purchasing.ts`: `DebitNoteIssued` (lines with kind,
  quantity, returned quantity, taxable value and tax, plus the breakup and the reverse-charge flag),
  `VendorBillVoided` (a recorded bill voided before any payment or debit note) and `VendorBillDue`
  (payables reminder, once per bill and stage: due soon, overdue).
- A payment that settles several bills is one row per bill sharing a `group_id`, so each
  `VendorBillPaid` has its own `paymentId` (accounting posts one journal per source id).

## Alternatives

- Stock through the `GoodsReceived` handler only: stock would lag the receipt and a failed handler
  would leave a received document without stock; rejected.
- A separate "return to vendor" event and an inventory reference type: needs an inventory change
  (ADR-0064 marks signatures as contracts); the adjustment path exists and is idempotent.
- One payment row allocating several bills: accounting would deduplicate the second bill's
  `VendorBillPaid` (same payment id) and under-post payables; rejected.

## Consequences

- Follow-ups outside purchasing: accounting needs a posting rule for `DebitNoteIssued` (Dr AP;
  Cr GRNI for stock lines, the category's expense account or fixed assets for the others; Cr GST
  Input; under reverse charge Dr GST Output instead of crediting AP with the tax) and a reversal of
  the bill's journal on `VendorBillVoided`; tax should reverse the vendor bill's ledger row on
  `VendorBillVoided`; notifications should turn `VendorBillDue` into a reminder for members with
  `purchase.manage`.
- Inventory values a returned unit at its valuation cost while the debit note credits the
  purchase price; the difference is the usual purchase price variance and stays visible in GRNI.
