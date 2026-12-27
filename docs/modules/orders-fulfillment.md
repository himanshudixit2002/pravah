# orders-fulfillment

Wave 3 · `@pravah/orders-fulfillment` · migration `20261021030100_orders-fulfillment.sql` · pgTAP `supabase/tests/orders-fulfillment.sql` · ADRs 0076 (settings, storefront, stock and money flows), 0077 (delivery OTPs)

## Responsibilities

- Storefront orders placed by signed-in customers in the storefront's ordering mode: enquiry, pay at
  the store (pickup) or on delivery, or pay online. Cart validation against current catalog prices
  (`QuoteCart`), stock availability, minimum order, delivery fee and free-delivery bar, service-area
  check (PIN code / city list or radius) and delivery slots with capacity.
- The order lifecycle placed → confirmed → packed → shipped | out_for_delivery → delivered, plus
  cancelled and returned, each with its timestamp and a timeline (status changes, notes, payments,
  proof, invoice, refunds, returns).
- Fulfilment: pickup at a branch, own staff (assignee) or courier (tracking number and link through
  `CourierPort`; `ManualCourier` today, `TODO(later-courier-integrations)`), proof of delivery by
  photo or OTP.
- Stock through inventory (reserve on confirm, release on cancel, issue on delivery), invoices and
  credit notes through sales, refunds through payments, returns with refund and restock.
- Customer views: purchases hub across businesses, live tracking (Realtime on `orders`), timeline.

Not responsible for: payment orders and checkout (payments creates the gateway order for an order's
total), invoices and GST splits (sales), stock valuation (inventory), push messages (notifications
consumes `OrderStatusChanged`), storefront configuration (marketplace).

## Entities and invariants

| Entity | Invariants | Where enforced |
| --- | --- | --- |
| `Order` (`src/domain/order.ts`) | transitions only through `orderStatusMachine` + `checkTransition` (who, which fulfilment method, paid before confirming an online order); one number `ORD/<fy>/<n>` per organization and fiscal year (gapless); totals = Σ line totals + fee; refunded ≤ total; cancelled ⇔ `cancelled_at`; delivery ⇒ address | domain; `app.orders_transition_allowed`, `orders_transition`; `app.next_document_number`; `orders_refund_within_total`, `orders_cancelled_consistent`, `orders_delivery_has_address` |
| `OrderLine` (`PricedLine` + id) | frozen `LineSnapshot` (no cost); unit price × qty (3-decimal quantities, half up); wholesale tier as discount, never above the selling price; tax on top or carved out; taxable + tax = total | `pricing.ts` (fast-check); `orders_place` mirrors it; `order_lines_total_consistent` |
| `Fulfilment` / `ProofOfDelivery` | proof only while the parcel is with the deliverer (packed for pickup, shipped/out for delivery otherwise), once; courier details validated (https link) | `Order.checkProofWindow`; `orders_capture_proof`; `order_fulfilments_proof_consistent` |
| Delivery OTP | six digits, hash only, locked after 5 wrong tries, expires | `delivery-otp.ts`; `orders_issue_delivery_otp` (service role), column grants (ADR-0077) |
| `DeliverySlot` / `SlotSettings` | aligned to a weekday window, slot length, within the horizon, after the lead time (org time zone); capacity per slot | `delivery-slot.ts`; `app.orders_take_slot` under an advisory lock per slot |
| `ReturnRequest` (`return-request.ts`) | delivered and inside the window copied onto the order; one open request per order; lines and quantities from the order; refund = line totals pro rata (delivery fee stays); requested → approved → completed, requested → rejected | domain; `orders_request_return`, `order_returns_one_open_idx` |
| `OrderSettings` | return window 0-90, OTP TTL, radius 1-100 km, unpaid auto-cancel, valid slots | `settings.ts`; `orders_save_settings` and column checks |

### State machine

```mermaid
stateDiagram-v2
  [*] --> placed: PlaceOrder (OrderPlaced)
  placed --> confirmed: ConfirmOrder / PaymentCaptured (reserve stock)
  placed --> cancelled: customer, business, worker
  confirmed --> packed: PackOrder
  confirmed --> cancelled: customer, business (release)
  packed --> shipped: ShipOrder (courier, tracking)
  packed --> out_for_delivery: StartDelivery (own staff, OTP)
  packed --> delivered: MarkDelivered (pickup only)
  packed --> cancelled: business only (release)
  shipped --> out_for_delivery: courier's last mile
  shipped --> delivered: MarkDelivered
  out_for_delivery --> delivered: MarkDelivered (issue stock, invoice)
  delivered --> returned: CompleteReturn (credit note, refund, restock)
  cancelled --> [*]
  returned --> [*]
```

Cancel rules (`CANCELLABLE_BY`): customer until packed, business until shipped, worker before
confirmation. The 64 (from, to) pairs are tested exhaustively in TypeScript and the 12 allowed pairs
in pgTAP.

## Ports (`src/domain/ports.ts`)

`OrderRepository` (place, transitions, proof, OTP, history, payments, refunds, invoice link, merge,
slot usage, stale unpaid), `ReturnRepository`, `OrderSettingsRepository`, `StorefrontOrderingSource`,
`OrderCatalog`, `StockAvailability`, `ServiceAreaChecker` (default `StorefrontServiceAreaChecker`),
`CourierPort` (`ManualCourier`), `DeliveryOtpSender` (`MockDeliveryOtpSender`), `OtpHasher`
(`WebCryptoOtpHasher`), `OrderInvoicing` + `InvoiceSourceLookup` (`MockOrderInvoicing`),
`PaymentRefunds` (`MockPaymentRefunds`), `StockReservations` (the in-memory twin of the SQL's
inventory calls: `RecordingStockReservations`, or `InventoryStockReservations` over
`@pravah/inventory`). Every repository write is a unit of work that appends its events (ADR-0051):
SQL functions in production, the injected bus in memory.

Adapters: in-memory (`InMemoryOrdersStore` + repositories reproducing the SQL rules), Supabase
(`src/infrastructure/supabase`: an RPC-only structural client, Zod rows for `app.orders_json` and
friends, `serviceClient` for OTP issuance and invoice-source lookup), and integrations over
`@pravah/catalog` (`CatalogOrderCatalog`) and `@pravah/inventory` (`InventoryStockReservations`).
Contract suites (`orderRepositoryContract`, `returnRepositoryContract`,
`orderSettingsRepositoryContract`) ship through `@pravah/orders-fulfillment/testing`.

## Use cases (`src/application`)

| Use case | Guard | Effect |
| --- | --- | --- |
| `PlaceOrder` | signed-in user | checkout rules, `orders_place` (number, customer row, slot), `OrderPlaced` + `OrderStatusChanged` |
| `ConfirmOrder` | `order.manage`, branch | reserve; paid online → invoice |
| `PackOrder` | `order.manage` | packed |
| `ShipOrder` | `order.manage` | `CourierPort.dispatch`, courier + tracking |
| `StartDelivery` | `order.manage`; assignee is an active member | own staff out; OTP issued and sent when enabled |
| `ResendDeliveryOtp` | `order.manage` | new OTP |
| `CaptureProofOfDelivery` | `order.manage` | photo or OTP (`DeliveryProofCaptured`) |
| `MarkDelivered` | `order.manage`; proof when required | issue stock unless invoiced; invoice (sales); cash collected → paid |
| `CancelOrder` | customer until packed / business until shipped | release; refund and credit note follow (handler) |
| `AddOrderNote` | `order.manage` | internal or customer-visible note |
| `RequestReturn` / `ApproveReturn` / `RejectReturn` / `CompleteReturn` | customer / `order.manage` | `OrderReturnRequested`, `OrderReturnDecided`, credit note + refund + restock + `returned` |
| `UpdateOrderSettings` | `organization.manage`, version | settings |
| `CancelStaleUnpaidOrders` (job) | worker | cancels online orders unpaid past the limit |
| Queries | `ListOrders`, `GetOrder`, `GetOrderTimeline` (`order.view`, branch-scoped); `ListMyOrders`, `TrackOrder`, `QuoteCart`, `ListDeliverySlots`, `CheckServiceArea` (signed-in customer); `ListReturns`, `GetOrderSettings` (`order.view`) | |

## Main flow

```mermaid
sequenceDiagram
  participant C as Customer app
  participant UC as PlaceOrder / ConfirmOrder / MarkDelivered
  participant DB as Postgres (orders_*)
  participant INV as inventory_*
  participant W as event worker
  participant S as sales (OrderInvoicing)
  C->>UC: PlaceOrder(cart, idempotencyKey)
  UC->>UC: storefront, settings, catalog, stock, area, slot → buildOrderDraft
  UC->>DB: orders_place (re-prices, customer row, ORD number, OrderPlaced)
  Note over DB,INV: nothing reserved yet
  UC->>DB: orders_transition(confirmed) by staff (or PaymentCaptured via worker)
  DB->>INV: inventory_reserve(order lines)
  UC->>DB: orders_transition(delivered)
  DB->>INV: inventory_issue(order) unless the invoice issued it
  UC->>S: invoiceOrder(order, stockAlreadyIssued)
  UC->>DB: orders_link_invoice
  DB-->>W: OrderStatusChanged (notifications push, reporting, inventory safety net)
  W->>S: orders.followUpStatusChange retries invoice / refund / credit note
```

## Tables and RLS

| Table | Purpose | Notes |
| --- | --- | --- |
| `orders` | order header, totals, payment, timestamps, `stock_issued_by` | unique `(organization_id, number)`, `(organization_id, id)`; composite FK to customers; keyset `(placed_at, id)`; Realtime publication |
| `order_lines` | frozen snapshot, quantity, prices, tax | composite FKs to orders and products |
| `order_fulfilments` | method, assignee, courier, proof, OTP state | `proof_otp_hash` unreadable (column grants) |
| `order_status_history` | timeline | customer sees `visibility = 'customer'` only; refunds unique per refund id |
| `order_returns` | return requests | one open per order |
| `order_settings` | policy and slots | members read; function writes |

RLS: members with `order.view` and branch access (`app.has_branch_access`), the customer who placed
the order (`user_id = auth.uid()`), platform admins; children follow the order. `anon` has no table
privileges; `authenticated` has no insert/update/delete (every write is a function).

SQL functions (security definer, `CODE: message` errors): user-facing `orders_place`,
`orders_transition`, `orders_capture_proof`, `orders_add_note`, `orders_link_invoice`,
`orders_request_return`, `orders_decide_return`, `orders_complete_return`, `orders_get_settings`,
`orders_save_settings`, `orders_storefront`, `orders_storefront_items`, `orders_slot_usage`,
`orders_list_mine`; invoker reads `orders_get`, `orders_list`, `orders_history`, `orders_get_return`,
`orders_list_returns`; service role only `orders_issue_delivery_otp`, `orders_record_payment`,
`orders_record_refund`, `orders_merge_customers`, `orders_list_stale_unpaid`, `orders_invoice_order`.
Every function is revoked from `public, anon, authenticated` and granted by name (pgTAP grant matrix).

## Concurrency and idempotency

| Write | Guard |
| --- | --- |
| Place | advisory lock on (user, idempotency key) + `app.idempotency_lookup/store`; slot capacity under an advisory lock per slot; gapless number via row-locked counter |
| Transitions, proof, returns | `select ... for update`; expected version → `CONFLICT` |
| Stock | inventory functions are idempotent per reference (order, order_return) |
| Payments | `PaymentCaptured` confirms once (same payment id is a no-op); refunds once per refund id |

## Events

Published: `OrderPlaced`, `OrderStatusChanged` (including `null → placed`), `DeliveryProofCaptured`,
`OrderReturnRequested`, `OrderReturnDecided` (added to `packages/events/src/catalog/orders-fulfillment.ts`),
and `CustomerCreated` (source `storefront`) for a first order's customer row.
Consumed: `PaymentCaptured` / `PaymentFailed` / `PaymentRefunded` (reference type `order`),
`InvoiceIssued` (order-sourced, through `InvoiceSourceLookup`), `CustomerMerged` (ADR-0075: repoint
orders, idempotent), `OrderStatusChanged` (own follow-ups: invoice, refund, cancellation credit note).

## Extension points and open items

- `TODO(later-courier-integrations)`: courier booking/tracking adapters behind `CourierPort`.
- `OrderInvoicing` and `PaymentRefunds` adapters over `@pravah/sales` (`CreateInvoiceFromOrder`,
  credit notes) and `@pravah/payments` (`RefundPayment`) belong in the composition roots once those
  modules export them; sales must skip stock for order invoices whose delivery issued it (ADR-0076).
- `ServiceAreaChecker` can be replaced by a geofencing provider; `DeliveryOtpSender` is implemented by
  notifications.
