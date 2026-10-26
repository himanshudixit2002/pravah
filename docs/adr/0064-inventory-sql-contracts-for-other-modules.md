# ADR-0064: Inventory SQL functions other modules call inside their own transactions

Status: Accepted · Date: 2026-10-26

## Context

Issuing an invoice, receiving goods, confirming or delivering an order and voiding or crediting an
invoice must change stock atomically with the document (ADR-0005). The documents live in sales,
purchasing and orders-fulfillment, whose migrations come after inventory's. The event catalog does
not carry everything inventory needs: `CreditNoteIssued` has no returned lines and
`OrderStatusChanged` has no lines at all.

## Decision

- Inventory publishes SQL functions with stable names and signatures that other modules call from
  their own security-definer functions (documented with their jsonb shapes in
  `docs/modules/inventory.md`):
  `inventory_issue`, `inventory_receive`, `inventory_return`, `inventory_reserve`,
  `inventory_release` (plus `inventory_adjust` and the transfer functions for the dashboard).
- Every function checks the end user's permission with `auth.uid()` (which survives a nested
  definer call), refuses anonymous callers, treats a call without a JWT as the event worker, and
  row-locks the stock positions it touches (`select ... for update` on `stock_levels`, positions
  locked in variant order) so concurrent issues of the last unit serialise.
- Every write is idempotent by its document: a repeated reference returns the first result with
  `replayed = true` and appends no event. Retries of one reference serialise on a transaction
  advisory lock; a unique index on `stock_movements (organization, reference, variant, type, batch)`
  is the backstop. Returns of one issue also serialise, so two returns can never over-return.
- Errors use the module convention `CODE: message`; `INSUFFICIENT_STOCK` carries no prefix so that
  sales and orders can surface it from inside their functions.
- Contracts the other modules must follow:
  - sales: `sales_issue_invoice` calls `inventory_issue(org, branch, 'invoice', invoice_id, lines)`;
    `sales_issue_credit_note` calls `inventory_return(org, null, 'credit_note', credit_note_id,
    'invoice', invoice_id, returned_lines)` for goods that come back; voids may call
    `inventory_return(..., 'invoice_void', invoice_id, 'invoice', invoice_id, null)` (the
    `InvoiceVoided` handler does the same idempotently).
  - purchasing: `purchasing_receive_goods` calls `inventory_receive(org, location, 'goods_receipt',
    receipt_id, lines, received_at)`.
  - orders-fulfillment: `orders_transition` calls `inventory_reserve(org, branch, 'order', order_id,
    lines)` on confirm, `inventory_release(org, 'order', order_id)` on cancel (and when an invoice
    issued the stock), `inventory_issue(org, null, 'order', order_id, null)` on delivery without an
    invoice (issues what is reserved).
- The event handlers stay as an idempotent safety net: `OrderPlaced` stages an order's lines
  (`inventory_stage_reservation`, worker only) so `OrderStatusChanged` can reserve, release or issue
  without lines; `CreditNoteIssued` returns only lines a `CreditNoteReturnSource` supplies (none in
  production, where sales returns synchronously).

## Alternatives

- Event handlers only: stock would lag documents and could not refuse an oversold invoice; rejected.
- Other modules writing inventory tables directly: breaks ownership, locking and valuation; rejected.

## Consequences

- Changing a signature or a jsonb shape is a breaking change for sales, purchasing and orders and
  needs a new ADR.
- The functions are executable by `authenticated` (each checks permissions inside) and the service
  role; `inventory_stage_reservation` is service-role only; `inventory_public_availability` is the
  only one anonymous callers may use.
