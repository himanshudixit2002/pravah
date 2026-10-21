# orders-fulfillment brief

Wave 3 · `@pravah/orders-fulfillment` · migration `20261021030100_orders-fulfillment.sql` · pgTAP `supabase/tests/orders-fulfillment.sql` · LLD `docs/modules/orders-fulfillment.md` · ADR range 0076-0077

## Scope (SPEC: Orders and deliveries; Storefront ordering modes; Customer purchases hub (orders side))

Storefront orders placed by customers (enquiry | pay at store/on delivery | pay online), order lifecycle placed → confirmed → packed → shipped | out_for_delivery → delivered, plus cancelled and returned, each with timestamps and notes; delivery by own staff (assignment) or courier (tracking number + link; `CourierPort` with `ManualCourier` adapter and `TODO(later-courier-integrations)`), proof of delivery by photo (file id) or OTP (6-digit to customer via notifications port; verify), stock reservation on confirm and release on cancel (inventory API), invoice creation on delivery or at confirmation for paid-online orders (sales API `CreateInvoiceFromOrder` or your own call into sales use case), real-time status for customers (Realtime: you expose the table; the web/mobile subscribe), push on each status change (notifications handles `OrderStatusChanged`), returns with refund request (payments refund + credit note via sales), delivery slots and service-area check (marketplace storefront delivery settings), cart validation against current prices (catalog snapshots), order number series `ORD`.

## Depends on

Foundation, sales, inventory, customers (customer by user), catalog, marketplace (delivery settings read), payments (events: `PaymentCaptured` for pay_online confirmation). Consumed by: web/mobile, reporting, notifications.

## Public API (minimum)

- Domain: `Order` aggregate with explicit state machine (allowed transitions table incl. cancel rules: cancellable until packed by customer, until shipped by business; returned only after delivered within return window from org settings), `OrderLine` (snapshot, qty, unit price, discount, tax), `Fulfilment` (method pickup|own_delivery|courier, assignee, courier name, tracking), `ProofOfDelivery`, `DeliverySlot`, `ReturnRequest`.
- Ports: `OrderRepository`, `CourierPort`, `DeliveryOtpSender` (mock), `ServiceAreaChecker` (pincode list / radius from storefront settings).
- Use cases: `PlaceOrder` (customer; validates products/prices/stock availability, mode from storefront, address in service area; emits `OrderPlaced`; pay_online orders wait for `PaymentCaptured`), `ConfirmOrder` (reserve stock), `PackOrder`, `ShipOrder`/`StartDelivery` (assign staff or courier), `CaptureProofOfDelivery` (photo file id or OTP verify; emits `DeliveryProofCaptured`), `MarkDelivered` (issue stock via inventory if not already by invoice; create invoice if not exists → sales), `CancelOrder` (release reservations; refund if paid → payments), `RequestReturn`/`ApproveReturn`/`CompleteReturn` (credit note + stock return + refund), `AddOrderNote`, `ListOrders` (business, filters, branch), `GetOrder`, customer-side `ListMyOrders`, `TrackOrder`, `GetOrderTimeline`.
- Event handlers: `PaymentCaptured` (referenceType order → confirm), `PaymentFailed` (order → payment_failed note), `InvoiceIssued` with source order → link invoice id.
- Contracts: `PlaceOrderInput`, `OrderDto`, `OrderTimelineDto`, status update inputs.

## Tables

`orders` (id, organization_id, branch_id, number, customer_id, user_id, status, payment_mode, payment_status unpaid|paid|refunded|partially_refunded, fulfilment_method, delivery_address jsonb, delivery_slot jsonb, subtotal/discount/tax/delivery_fee/total minor + currency, invoice_id, payment_id, notes, placed_at, confirmed_at, packed_at, shipped_at, delivered_at, cancelled_at, cancel_reason, return_window_days, version, audit), `order_lines`, `order_status_history` (order_id, from, to, at, by, note), `order_fulfilments` (order_id pk, method, assignee_user_id, courier_name, tracking_number, tracking_url, dispatched_at, proof_type, proof_file_id, proof_otp_hash, proof_verified_at), `order_returns` (id, order_id, status, reason, lines jsonb, refund_minor, credit_note_id, refund_id, requested_at, decided_at). Realtime: `alter publication supabase_realtime add table public.orders` guarded by `to_regclass('pg_catalog.pg_publication')`/exists check on publication.

## RLS

Business: `order.view`/`order.manage` branch-scoped. Customer: rows where `user_id = auth.uid()` (select) and insert via function. Status history/fulfilment follow the order.

## SQL functions

`orders_place(p_payload)`, `orders_transition(p_order_id, p_to, p_note, p_meta)` (validates transition table in SQL too, writes history, appends `OrderStatusChanged`, calls `inventory_reserve/release/issue` as appropriate), `orders_capture_proof(...)`, `orders_request_return(...)`.

## Tests

State machine exhaustive table (every from/to pair), cancel rules, OTP proof verify, pricing validation vs snapshots, return window, handlers. pgTAP: isolation (business branch scope + customer own rows), illegal transition rejected in SQL, place order reserves nothing until confirm, confirm reserves stock, cancel releases.
