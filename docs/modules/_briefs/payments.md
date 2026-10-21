# payments brief

Wave 2 · `@pravah/payments` · migration `20261021020700_payments.sql` · pgTAP `supabase/tests/payments.sql` · LLD `docs/modules/payments.md` · ADR range 0090-0094

## Scope (SPEC: Payments; ADR-0009)

One `PaymentGateway` abstraction for two flows: platform billing (subscriptions, billing invoices, failed-payment retries and dunning signals) and business collections (invoice payment links, storefront orders, UPI QR, in-store online). Server-side order creation with idempotency keys; secret keys only server-side; checkout descriptors for Razorpay Checkout (web) and the native SDK (mobile); webhooks as the single source of truth (signature verification, idempotent processing, every event stored in `payment_events`); daily reconciliation job comparing gateway records with ledger/payment records and flagging mismatches; full and partial refunds that emit `PaymentRefunded` (rewards and accounting react); Route split settlements (linked accounts per organization, transfers after capture) and connected-account mode; gateway onboarding port (linked account creation; mock auto-approves; `TODO(later-kyc)`); payouts/settlement records; adapters `RazorpayGateway` (real HTTP with injected fetch; Basic auth; endpoints orders, payments, refunds, payment links, subscriptions, transfers), `MockGateway` (deterministic ids, instant capture via `simulateWebhook`), `StripeGateway` stub implementing the port shape with `TODO(later-stripe)` methods that return `err(GatewayNotConfigured)` **but** passing the contract suite in "not configured" mode (contract suite has a `supportsLive` flag).

## Depends on

Foundation, sales (invoice outstanding for payment links: use `@pravah/sales` query port), billing-plans (billing invoices), customers. Consumed by: web/mobile checkout, sales (events), billing-plans (events), accounting (events), rewards (refund clawback), orders.

## Public API (minimum)

- Ports: `PaymentGateway` (createOrder(intent) → `{ gatewayOrderId, amount, currency, checkout: CheckoutDescriptor }`, capture (if manual), fetchPayment, createPaymentLink, createRefund, createSubscription/cancelSubscription (platform billing), createTransfer (Route), listSettlements), `WebhookVerifier` (verify(rawBody, signature, secret) → boolean; HMAC-SHA256 hex via Web Crypto), `GatewayOnboarding` (createLinkedAccount, status), `PaymentRepository`, `PaymentEventStore`, `ReconciliationReportRepository`, `GatewayCredentials` (per org for connected mode; platform creds from env).
- Domain: `PaymentIntent` (flow, referenceType/Id, amount, customer, metadata, idempotencyKey), `Payment` aggregate (created → authorized → captured | failed; refunds list; status machine), `Refund`, `WebhookEvent` (provider event id unique), `ReconciliationMismatch`, `CollectionMode` (route|connected).
- Use cases: `CreatePaymentOrder` (idempotent by key; stores payment row `created`), `GetCheckoutDescriptor`, `CreateInvoicePaymentLink` (sales outstanding), `BuildUpiQr` (static UPI intent for org VPA, also used by sales), `HandleWebhook` (verify → store event (unique provider event id → duplicate = ok no-op) → map `payment.captured`, `payment.failed`, `refund.processed`, `subscription.*`, `transfer.*` → update aggregate → emit events; never trusts client), `RefundPayment` (full/partial; permission `payment.record`; emits), `RunReconciliation` (job: for yesterday, fetch gateway payments via port, compare with `payments` rows and `payment_records` count/amount; write mismatches; `RecordJobRun`), `SetupCollections` (org chooses mode; Route linked account via onboarding port), `ListPayments`, `GetPayment`, `ListMismatches`, `SimulateMockPayment` (dev only: guarded by env flag; triggers `HandleWebhook` with a signed mock payload).
- Composition: `createPaymentsModule({ provider: 'razorpay'|'mock'|'stripe', credentials })` chooses the adapter from env (Zod-validated env schema exported: `paymentsEnvSchema`).
- Contracts: `CreatePaymentOrderInput`, `CheckoutDescriptorDto` (keyId, orderId, amount, currency, name, description, prefill, notes, theme color), `WebhookInput`, `PaymentDto`, `RefundInput`.

## Tables

- `payments` (id, organization_id, flow, reference_type, reference_id, customer_id, provider, gateway_order_id, gateway_payment_id unique, status, amount_minor, currency, fee_minor, tax_minor, method, idempotency_key, metadata jsonb, captured_at, failed_at, failure_reason, collection_mode, version, audit; unique (organization_id, idempotency_key)).
- `payment_refunds` (id, payment_id, organization_id, gateway_refund_id, amount_minor, status, reason, created_by, processed_at).
- `payment_events` (id, provider, provider_event_id unique, event_type, payload jsonb, signature_valid bool, received_at, processed_at, processing_error).
- `payment_links` (id, organization_id, invoice_id, gateway_link_id, short_url, amount_minor, status, expires_at).
- `gateway_accounts` (organization_id pk, mode route|connected, linked_account_id, status pending|active|rejected, credentials_ref (vault key name, never the secret), bank_details_masked jsonb, updated_at).
- `settlements` (id, organization_id, provider_settlement_id, amount_minor, fees_minor, settled_at, payment_ids uuid[]).
- `reconciliation_runs` (id, run_date, provider, gateway_count, ledger_count, gateway_total_minor, ledger_total_minor, mismatches int, status) + `reconciliation_mismatches` (id, run_id, organization_id, kind missing_in_ledger|missing_in_gateway|amount_mismatch, gateway_payment_id, payment_id, details).

## RLS

Org members with `payment.record`/`invoice.view` read own org payments; customers read their own payments (`customer_id` linked to user via customers table); `payment_events`, reconciliation: service role / platform admin only; `gateway_accounts`: `billing.manage`.

## SQL functions

`payments_create_order(...)` (idempotent insert returning existing), `payments_apply_webhook(p_provider, p_provider_event_id, p_type, p_payload)` (unique event, status transition, appends `PaymentCaptured`/`PaymentFailed`/`PaymentRefunded`, idempotent), `payments_record_refund(...)`.

## Tests (near-100% on webhook handling and state machine)

Signature verification vectors (known HMAC), duplicate webhook no-op, out-of-order events (refund before capture → parked/err), partial refunds sum ≤ amount (property), mapping of Razorpay payloads (fixtures for payment.captured, payment.failed, refund.processed, subscription.charged, transfer.processed), mock gateway end-to-end (order → simulated webhook → events), reconciliation mismatch detection, env schema (missing keys → mock). Contract suite over Mock, Razorpay (with fake fetch), Stripe stub. pgTAP: isolation, provider event uniqueness, idempotent create order, customer reads only own payments.
