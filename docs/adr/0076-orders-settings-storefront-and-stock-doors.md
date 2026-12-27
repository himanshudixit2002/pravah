# ADR-0076: Orders own their fulfilment settings, read the storefront, and move stock through one door

Status: Accepted · Date: 2026-10-26 · Area: orders-fulfillment (affects marketplace, inventory, sales, payments, customers)

## Context

A storefront order touches five modules. Marketplace owns the storefront (ordering mode, pickup and
home delivery, fee, minimum order, free-delivery bar, service areas). Nothing owns the return window,
delivery slots, proof-of-delivery policy or the delivery radius. Inventory reserves, issues and returns
stock (ADR-0064); sales raises invoices and credit notes; payments captures and refunds. Each of them
can move stock or money for the same order, so without one rule an order could be issued twice (once by
its delivery, once by its invoice) or never.

## Decision

1. **`order_settings`** (one row per organization, versioned, defaults when absent) holds the return
   window (copied onto each order at placement), the default delivery method, proof and OTP policy,
   OTP lifetime, delivery radius, unpaid-order auto-cancel and delivery slots (windows per weekday,
   slot length, lead time, horizon, capacity). `orders_save_settings` (`organization.manage`) is the
   only write path; any signed-in user reads them through `orders_get_settings` (checkout needs them).
2. **Checkout reads the marketplace storefront** through `app.orders_storefront_json` (guarded with
   `to_regclass`), tolerant of money written as minor units or `{amount, currency}`. No storefront row,
   or an unpublished one, means the business takes no orders. The service-area rule is the storefront's
   PIN code / city list plus the radius from `order_settings` around the default branch.
3. **One door for stock.** Placing reserves nothing. Confirming reserves the lines
   (`inventory_reserve`). Cancelling releases (`inventory_release`). Delivering issues against the
   order (`inventory_issue(..., 'order', ...)`) unless an invoice already issued the stock, recorded in
   `orders.stock_issued_by` (`order` | `invoice`). Linking an invoice that issued stock releases the
   reservation. A completed return brings goods back against the order's own issue
   (`inventory_return('order_return')`) unless the credit note returned them; stock an invoice issued
   comes back only through that invoice's credit note. Customers cannot call inventory (it checks
   `order.manage`), so a customer cancellation leaves the release to inventory's idempotent
   `OrderStatusChanged` handler.
4. **Sales and payments are ports.** `OrderInvoicing` raises one invoice per order (on delivery, or on
   confirmation of a paid online order) and credit notes per return or cancellation, all idempotent;
   it tells sales when the delivery already issued the stock. `PaymentRefunds` refunds through the
   gateway with idempotency keys (`order-cancel:<id>`, `order-return:<id>`, `order-late-payment:<id>`).
   Use cases try the invoice synchronously; the `orders.followUpStatusChange` handler retries invoices,
   refunds and cancellation credit notes until they exist. `PaymentRefunded` is recorded once per
   refund id.
5. **A first order creates the user's own customer row** (`source = storefront`, `user_id` = the
   orderer, contacts from the verified account and only when no live customer of the business holds
   them). It never attaches to a row the business recorded, so no business data is exposed on an
   unverified match; joining the two is the business's merge decision (ADR-0075 `CustomerMerged`).

## Alternatives

- Settings inside organizations' `delivery` section: that section predates the storefront and has no
  slots or return policy; a second writer of another module's settings was rejected.
- Issuing stock only from invoices: orders delivered while sales is down would never leave stock.
- Event-only stock handling: stock would lag the order and could not refuse an oversold confirmation.

## Consequences

- Sales' `sales_issue_invoice` must skip stock for an order-sourced invoice whose order has
  `stock_issued_by = 'order'` (the port's `stockAlreadyIssued`), or the delivery and the invoice both
  issue it. Its own "delivered without invoice" handler and `OrderInvoicing` converge on one invoice
  because both are idempotent per order.
- The composition roots wire `OrderInvoicing` / `PaymentRefunds` adapters over sales and payments;
  the mocks stay for tests and demos.
