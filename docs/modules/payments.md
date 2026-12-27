# payments

Wave 2 · `@pravah/payments` · migration `20261021020700_payments.sql` · pgTAP `supabase/tests/payments.sql` · ADRs [0009](../adr/0009-payments-default-collection-mode.md) (Route by default), [0090](../adr/0090-payments-connected-mode-and-server-held-onboarding.md) (connected mode gate, server-held onboarding)

## Responsibilities

One `PaymentGateway` abstraction for two money flows:

- **Platform billing**: a business pays Pravah for platform invoices (one-off checkout orders) and through autopay (gateway subscriptions). Failed charges and halted mandates are dunning signals (`PaymentFailed`, `flow = platform_billing`) that billing-plans turns into `past_due`.
- **Business collections**: customers pay businesses through checkout orders (invoices, storefront orders, in-store online), hosted payment links for invoices, and a static UPI intent for the business's own VPA.

Around both: server-side order creation with idempotency keys, checkout descriptors for Razorpay Checkout (web) and the native SDK (mobile) carrying only the public key id, webhooks as the single source of status (HMAC-verified, stored in `payment_events` before processing, applied once, parked when early), full and partial refunds (`PaymentRefunded`), Route transfers to linked accounts after capture, collection setup (Route linked accounts through an onboarding port; connected keys in the vault), settlement records, and a daily reconciliation job.

Not here: recording receipts against invoices (sales consumes `PaymentCaptured`), ledger postings (accounting consumes the events), reward clawbacks (rewards consumes `PaymentRefunded`), plan state (billing-plans consumes `PaymentCaptured`/`PaymentFailed`).

## Entities and invariants

| Entity | Key rules |
| --- | --- |
| `PaymentIntent` | Flow and reference must match (`platform_billing`: invoice, subscription; `business_collection`: invoice, order, storefront_checkout); positive amount; idempotency key `^[A-Za-z0-9_.:-]{8,128}$`; at most 10 caller notes (Razorpay allows 15; five carry Pravah ids), keys snake_case and never `pravah_*`, values ≤ 256 chars. Built server-side only, after the amount was read from the owning module. |
| `Payment` (aggregate) | One gateway order and the attempt that settled it. Status machine below; `amount` fixed at creation; a capture must report exactly that amount (`PAYMENTS_AMOUNT_MISMATCH`) and a second captured attempt on a captured order is `PAYMENTS_DOUBLE_CAPTURE` (both park for review). `collectionMode` is null exactly for platform billing. Captured implies `capturedAt` and the gateway payment id; refunded implies fully refunded. |
| `Refund` | `pending → processed | failed`. Non-failed refunds never add up to more than the payment (domain, `payments_record_refund` under the row lock, and a constraint trigger on every write path). A repeated idempotency key returns the first refund; the same key for another amount is refused. Failed refunds stay for the audit trail and release their reservation. `isPartial` in `PaymentRefunded` means something is still left to refund after this refund (rewards claw back on a full refund). |
| `WebhookEvent` | Every body is stored before processing. Only verified events claim `(provider, provider_event_id)` (partial unique index), so a forged body can never shadow the real delivery. Outcomes: `processed`, `duplicate` (already processed or ignored: no-op), `parked` (refused or early; retried), `ignored` (not acted on), `rejected` (bad signature). |
| `PaymentLink` | `created → paid | cancelled | expired`, backed by a `created` payment of the same idempotency key; a capture of that payment marks the link paid. |
| `GatewayAccount` | One per organization: mode `route` (default) or `connected`; status `pending → active | rejected`; only IFSC, last four digits and beneficiary are stored (a check refuses any `accountNumber` key); `credentials_ref` names a vault secret, never holds it. Business collections need an active account. |
| `Transfer` | One per Route payment; `amount + platformFee = captured − processed refunds`, fee rounded half up in paise (property-tested). |
| `GatewaySubscription` | Autopay mandate for a billing subscription of the same organization; charges become platform payments, `pending`/`halted` become failed platform payments (one per status change). |
| `ReconciliationMismatch` | `missing_in_ledger`, `missing_in_gateway`, `amount_mismatch` (see Reconciliation). |

## State machines

```mermaid
stateDiagram-v2
  [*] --> created: payments_create_order / payments_create_link
  created --> authorized: payment.authorized
  created --> captured: payment.captured
  created --> failed: payment.failed (PaymentFailed)
  created --> cancelled: link cancelled or expired
  authorized --> captured: payment.captured
  authorized --> failed: payment.failed (same attempt)
  failed --> authorized: a new attempt
  failed --> captured: a new attempt succeeded
  failed --> failed: another failed attempt (PaymentFailed again)
  failed --> cancelled
  cancelled --> captured: money moved after all (a capture is never refused for status)
  captured --> captured: partial refund processed (PaymentRefunded)
  captured --> refunded: refunds reach the amount (PaymentRefunded)
```

Stale facts are no-ops: an authorization or failure after a capture, a failure of another attempt while one is authorized, a repeated capture of the same attempt. `paymentStateMachine` (TypeScript) and `app.payments_next_status` (SQL) hold the same table; `payment.test.ts` and pgTAP assert it edge by edge.

```mermaid
stateDiagram-v2
  [*] --> pending: payments_record_refund (cap checked under the row lock)
  pending --> processed: gateway answer or refund.processed (PaymentRefunded)
  pending --> failed: gateway refusal or refund.failed (reservation released)
  failed --> processed: refund.processed after all (must still fit)
  [*] --> processed: refund made on the provider dashboard (refund.processed)
```

## Ports (`src/domain/ports.ts`, `src/domain/gateway.ts`)

| Port | Methods | Adapters |
| --- | --- | --- |
| `PaymentGateway` | `describeCheckout`, `createOrder`, `capturePayment`, `fetchPayment`, `listPayments`, `createPaymentLink`, `cancelPaymentLink`, `createRefund`, `createSubscription`, `cancelSubscription`, `createTransfer`, `listSettlements`; `supportsLive` | `MockPaymentGateway` (deterministic ids `order_mock_000001`…, refunds and transfers processed at once), `RazorpayGateway` (REST over injected fetch, Basic auth, 4xx → `PAYMENTS_GATEWAY_REJECTED`, 5xx/network → `PAYMENTS_GATEWAY_UNAVAILABLE`), `StripeGateway` (not configured, `TODO(later-stripe)`) |
| `WebhookVerifier` | `verify(rawBody, signature, secret)`, `sign` | `HmacSha256WebhookVerifier` (Web Crypto, hex, constant-time compare; RFC 4231 vectors) |
| `WebhookParser` | `parse(rawBody, hints)`, `normalize(payload, hints)` | `RazorpayWebhookParser` (also the mock's format), `StripeWebhookParser` (not configured) |
| `GatewayOnboarding` | `createLinkedAccount`, `status` | `MockGatewayOnboarding` (approves at once), `RazorpayOnboarding` (v2 Accounts; KYC steps `TODO(later-kyc)`), `StripeOnboarding` |
| `GatewayCredentials` | `platform()`, `forOrganization`, `saveForOrganization` | `InMemoryGatewayCredentials`, `SupabaseGatewayCredentials` (env keys + Supabase Vault through service-role functions) |
| `GatewayResolver` | `platform()`, `forAccount(account)`, `webhookSecret(org)`, `parser()` | `DefaultGatewayResolver` (Route/platform billing → platform account; connected → a gateway built from the organization's keys, cached) |
| `PaymentSimulator` | `simulate(order, outcome, method)` | `MockWebhookSimulator` (signed Razorpay-shaped webhooks; also `payLink`, `chargeSubscription`, `subscriptionStatus`, `refund`, `transfer` for tests) |
| `PaymentRepository` | find by id / key, keyset `list`, `listForCustomer`, idempotent `create`, `reserveRefund`, `settleRefund`, `reassignCustomers` | in-memory, Supabase |
| `PaymentEventStore` | `apply(envelope)`, `findById`, `list`, `listParked` | in-memory (`processGatewayEvent`), Supabase (`payments_apply_webhook`) |
| `PaymentLinkRepository`, `GatewayAccountRepository` (`save` server-held, `updateProfile` member), `TransferRepository`, `GatewaySubscriptionRepository`, `ReconciliationReportRepository`, `ReconciliationLedgerSource`, `SettlementRepository` | see the files | in-memory, Supabase |
| `InvoiceOutstandingReader` | `findForOrganization`, `findForCustomer(user, org, invoice)` (finding it proves the customer owns it) | in-memory, `SalesInvoiceOutstandingReader` over sales' `InvoiceOutstandingLookup` + `InvoiceOwnershipLookup` (tested against sales' in-memory lookups) |
| `BillingInvoiceReader` | `find(org, id)` | in-memory, `BillingPlansInvoiceReader` over billing-plans' `BillingInvoiceRepository` |
| `JobRunRecorder` | `start`, `finish` | in-memory; the edge-functions composition root wires platform-admin's `RecordJobRun` |
| `EntitlementService` (kernel) | gate for connected mode | billing-plans |

Contract suites (`@pravah/payments/testing`, ADR-0085): `paymentGatewayContract({ supportsLive })` runs over the mock, Razorpay against `FakeRazorpayApi` (a stateful REST stand-in driven through the injected fetch) and the Stripe stub in "not configured" mode; `paymentRepositoryContract`, `paymentEventStoreContract`, `gatewayAccountRepositoryContract` run over the in-memory adapters. The Supabase adapters are tested over `ScriptedPaymentsDb` (argument mapping, row parsing, `CODE:` error mapping) plus one real `createClient(...)`; their SQL is covered by pgTAP.

## Use cases and queries

| Use case | Who | What |
| --- | --- | --- |
| `CreatePaymentOrder` | `payment.record` (collections), `billing.manage` (platform invoices), the linked customer for their own invoice (`payer: 'customer'`; the account read and the write go through the service client after ownership was proven), service role (orders module) | reads what is due (sales outstanding, billing invoice total; orders state their amount), validates the intent, returns the stored order for a repeated key (`IDEMPOTENCY_KEY_REUSED` if the request differs), creates the gateway order, stores `created` (`payments_create_order`), returns `PaymentOrderDto` with the checkout descriptor |
| `GetCheckoutDescriptor` | viewers of the organization, the paying customer | re-opens checkout while the order is `created`/`failed` |
| `CreateInvoicePaymentLink` / `CancelPaymentLink` | `payment.record` | link + payment together (`payments_create_link`), expiry default 30 days; cancel at the gateway first |
| `BuildUpiQr` | viewers | `upi://pay?pa=…&pn=…&am=…&cu=INR&tn=…&tr=…` for the organization's VPA (NPCI percent-encoding) |
| `HandleWebhook` | service role (webhook endpoint) | verify → parse → `PaymentEventStore.apply` in one transaction; answers `httpStatus` 401 for rejected bodies, 200 otherwise (parked events are retried by us) |
| `RetryParkedWebhooks` (job) / `ReplayWebhookEvent` (admin) | service role / platform admin | re-apply parked verified events (≤ 10 attempts for the job) |
| `RefundPayment` | `payment.record`; platform billing refunds by operators | reserve → gateway → settle; a refusal releases the reservation, an unreachable gateway keeps it pending (`REFUND_IN_PROGRESS` on retry; the webhook settles it) |
| `RunReconciliation` (job) | service role / platform admin | one IST day (yesterday by default): gateway payments vs ledger, mismatches stored (re-run replaces), settlements synced, job run recorded |
| `SetupCollections` / `UpdateCollectionProfile` / `GetCollectionsStatus` | `billing.manage` (status: viewers) | Route onboarding or connected keys (Pro), UPI profile with optimistic version, refresh of a pending linked account |
| `CreateRouteTransfer` | service role (handler) | one transfer per captured Route payment, less the platform fee (`PAYMENTS_PLATFORM_FEE_BP`) |
| `StartBillingAutopay` / `CancelBillingAutopay` / `GetBillingAutopay` | `billing.manage` | gateway subscription on the platform account |
| `SimulateMockPayment` | viewers or the payer, only with the mock and simulation on | signs a mock webhook and feeds it to `HandleWebhook` |
| `ListPayments`, `ListMyPayments`, `GetPayment`, `ListPaymentLinks`, `ListSettlements`, `ListMismatches`, `ListReconciliationRuns`, `ListWebhookEvents` | per RLS rules below | keyset on `(timestamp, id)` |

### Event handlers

| Handler | Event | Behaviour |
| --- | --- | --- |
| `payments.route-transfer` | `PaymentCaptured` (business collections) | `CreateRouteTransfer`; skipped when not applicable; a pending linked account fails the handler so the worker retries |
| `payments.fold-merged-customers` | `CustomerMerged` | ADR-0075: `payments` is not on `customers_merge`'s repoint list, so this handler moves the losers' payments to the survivor (`payments_fold_customers`), idempotently |
| `payments.cancel-links-on-invoice-paid` / `-voided` | `InvoicePaid`, `InvoiceVoided` | cancels the invoice's open links at the gateway so nobody pays twice |

## Main flow: checkout to captured

```mermaid
sequenceDiagram
  participant App as Web / mobile checkout
  participant UC as CreatePaymentOrder (server)
  participant S as sales query (InvoiceOutstandingReader)
  participant G as PaymentGateway
  participant DB as Postgres
  participant RZ as Razorpay
  participant WH as HandleWebhook (edge function, service role)
  App->>UC: { invoice, idempotencyKey }
  UC->>S: outstanding of the invoice
  UC->>G: createOrder(amount, receipt = payment id, notes = pravah ids)
  UC->>DB: payments_create_order (idempotent, status created)
  UC-->>App: checkout descriptor (key id, order id, amount, prefill)
  App->>RZ: pays in Razorpay Checkout / native SDK
  RZ->>WH: payment.captured + X-Razorpay-Signature
  WH->>WH: HMAC-SHA256 verify, parse to a normalized event
  WH->>DB: payments_apply_webhook (store event, capture, link paid, append PaymentCaptured)
  DB-->>WH: processed | duplicate | parked
  Note over DB: outbox → sales records the receipt, accounting posts the fee, billing-plans settles platform invoices, payments transfers Route collections
```

## Tables and RLS

| Table | Select (authenticated) | Writes |
| --- | --- | --- |
| `payments` | collections: `payment.record` or `invoice.view`; platform billing: `billing.manage`; platform admins; the customer whose linked record the payment names | functions only |
| `payment_refunds`, `payment_links` | exactly when their payment is visible | functions only |
| `payment_events`, `reconciliation_runs`, `reconciliation_mismatches` | platform admins | functions only (service role) |
| `gateway_accounts` | `billing.manage`, platform admins (others read the safe profile through `payments_gateway_account`) | onboarding: service role only (`payments_save_gateway_account`); UPI profile: `billing.manage` (`payments_update_collection_profile`) |
| `payment_transfers` | `payment.record`, `billing.manage`, admins | service role |
| `gateway_subscriptions` | `billing.manage`, admins | `payments_save_gateway_subscription` (billing.manage; the billing subscription must belong to the organization) |
| `settlements` | own organization's for `payment.record`/`billing.manage`; the platform account's for admins | operators |

`anon` holds no privilege on any table or function; `authenticated` holds `select` only. Same-organization keys: `(customer_id, organization_id)` references `customers`, refunds/links/transfers reference `(payment_id, organization_id)`. `payment_links.invoice_id` has no foreign key: the sales migration was not available when this module was built, and the invoice is validated through the sales port (both at link creation and, for customers, ownership); add a composite key to `invoices (id, organization_id)` once sales exposes one. Keyset indexes on `(organization_id, created_at desc, id desc)`; partial unique indexes on gateway ids per provider; `(provider, captured_at)` for reconciliation; parked events by `received_at`. Timestamps used by cursors are stored at millisecond precision.

### SQL functions

| Function | Callers | Notes |
| --- | --- | --- |
| `payments_create_order(...)` | authenticated (checked: `payment.record` / `billing.manage`), service role | idempotent per `(organization, key)`; active collection account required; platform invoices must be `due` for exactly their total |
| `payments_record_refund`, `payments_settle_refund` | authenticated (`payment.record`; platform billing: operators), service role | row lock, cap, idempotency key; processed → `PaymentRefunded` |
| `payments_apply_webhook(p_provider, p_provider_event_id, p_type, p_payload, p_event, p_signature_valid, p_received_at, p_correlation_id)` | service role | stores, claims the id, applies `p_event` in a subtransaction; any refusal parks with its code and leaves no partial change |
| `payments_create_link`, `payments_cancel_link` | authenticated (`payment.record`), service role | link + payment together; cancel abandons the open payment |
| `payments_gateway_account` | authenticated viewers, service role | `credentials_ref` only for billing managers |
| `payments_save_gateway_account` | service role | server-held onboarding results, optimistic version (ADR-0090) |
| `payments_update_collection_profile` | authenticated (`billing.manage`), service role | UPI VPA and payee name |
| `payments_reserve_transfer`, `payments_complete_transfer` | service role | one per payment; never more than was kept |
| `payments_save_gateway_subscription` | authenticated (`billing.manage`), service role | |
| `payments_save_reconciliation`, `payments_reconciliation_ledger`, `payments_upsert_settlements`, `payments_parked_events` | operators (service role, platform admins) | the ledger reads sales' `payment_records` only when it exists (`to_regclass` + column check) |
| `payments_fold_customers` | service role | CustomerMerged |
| `payments_store_gateway_secret`, `payments_gateway_secret` | service role | Supabase Vault; `PAYMENTS_VAULT_UNAVAILABLE` where it is not installed |
| `payments_get`, `payments_get_by_key`, `payments_list`, `payments_my_payments`, `payments_list_events`, `payments_list_runs`, `payments_list_mismatches`, `payments_list_settlements` | authenticated (`payments_my_payments`: customers only) | security invoker: RLS decides the rows |

pgTAP (154 assertions) proves isolation for every table (reads and refused writes, even for the member's own organization), anonymous denial, customer/role/admin visibility, idempotent orders, platform-invoice re-checks, provider event uniqueness, rejected/duplicate/parked/out-of-order webhooks, refund caps (function and trigger), links, accounts, transfers, autopay, reconciliation replacement, settlement mapping, the CustomerMerged fold, the state-machine twin and the full grant matrix.

## Events

Published (catalog unchanged): `PaymentCaptured` (capture, link paid, autopay charge), `PaymentFailed` (failed attempt, autopay `pending`/`halted`), `PaymentRefunded` (processed refund). SQL builds the payloads field for field like `payment-events.ts`; both are parsed with the catalog schemas in tests.

Consumed: `PaymentCaptured` (own, Route transfers), `CustomerMerged`, `InvoicePaid`, `InvoiceVoided`.

## Reconciliation

For one day in IST (`dayWindow`), gateway payments in `captured`/`refunded` are matched by gateway payment id with our captured payments on the platform account (platform billing and Route; connected accounts settle with the business directly and are not reconciled here). Gateway-only → `missing_in_ledger` (`ledger = payments`); ours-only → `missing_in_gateway`; different amounts → `amount_mismatch`; a captured invoice collection that sales has not recorded as a receipt more than an hour after capture → `missing_in_ledger` (`ledger = payment_records`; skipped while the sales ledger does not exist). Counts and totals go to `reconciliation_runs`; a failed run is stored as `failed` with the error. Property tests: agreement in any order reports nothing; every payment is accounted for exactly once.

## Composition and environment

`paymentsEnvSchema` / `resolvePaymentsConfig(env)`: `PAYMENTS_PROVIDER` (`mock` | `razorpay` | `stripe`), `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `PAYMENTS_MOCK_WEBHOOK_SECRET`, `PAYMENTS_SIMULATION`, `PAYMENTS_CHECKOUT_NAME`, `PAYMENTS_THEME_COLOR`, `PAYMENTS_PLATFORM_FEE_BP`, `PAYMENTS_LINK_EXPIRY_DAYS`. Without an explicit provider, Razorpay is used when all three keys are set, else the mock; an explicit `razorpay` without keys is a startup error. Simulation is on by default only with the mock.

- `createPaymentsModule({ provider, credentials, ...repositories })` picks the gateway setup and wires use cases, queries and handlers.
- `createInMemoryPayments(...)`: everything on fakes with the mock gateway and simulator (`module.mock`), for tests and demos.
- `createSupabasePayments({ client, serviceClient, env | runtime, fetch, invoices, billingInvoices, entitlements, jobs })`: production wiring over `asPaymentsDb(createClient(...))`. The request client serves member and customer reads and writes; the service client serves webhooks, onboarding results, transfers, the vault and customer self-checkout writes. Nothing publishes events in TypeScript: the SQL functions append to the outbox (ADR-0051).

## Extension points

- New provider: implement `PaymentGateway` (pass `paymentGatewayContract`), a `WebhookParser` to the normalized `GatewayEvent` kinds, optionally `GatewayOnboarding`; register it in `createGatewaySetup`. No use case or SQL changes.
- Connected-account reconciliation and settlements: iterate active connected accounts with `GatewayResolver.forAccount` and the same `reconcile` function.
- Platform fee rules beyond a flat basis-point fee: `splitForRoute` is the one place.

## Open items

- `TODO(later-kyc)`: Razorpay linked-account KYC (stakeholders, route product configuration with the bank account); the mock approves at once.
- `TODO(later-stripe)`: the Stripe adapter, webhook parser and Connect onboarding.
- Composition roots pass `new SalesInvoiceOutstandingReader({ outstanding, ownership })` built from sales' request-scoped lookups to `createSupabasePayments({ invoices })` once sales ships its Supabase lookups (sales was still in progress when this module was finished; its in-memory lookups are what the adapter test uses).
- billing-plans' `TODO(later-overdue-sweep)` (dunning for invoices never attempted) is not taken over here: dunning starts from failed payments and halted mandates.
- `docs/events.md` needs no regeneration: the catalog is unchanged.
