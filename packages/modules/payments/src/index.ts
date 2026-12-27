/**
 * @pravah/payments public API. Other modules import only from this file.
 *
 * One `PaymentGateway` abstraction for platform billing (platform invoices, autopay, dunning signals)
 * and business collections (checkout orders, invoice payment links, static UPI QR). Orders are
 * created server-side with idempotency keys; webhooks are the only source of payment status (HMAC
 * verified, stored in `payment_events`, applied once); full and partial refunds emit
 * `PaymentRefunded`; Route collections are transferred to linked accounts; a daily job reconciles the
 * gateway with our records. Adapters: `MockPaymentGateway` (default), `RazorpayGateway`, and the
 * `StripeGateway` stub. The Vitest contract suites ship separately as `@pravah/payments/testing`.
 */
export const MODULE_NAME = 'payments' as const;

// Domain: entities, value objects, the state machine, errors and ports.
export * from './domain';

// Contracts: Zod schemas and DTOs that cross process boundaries.
export * from './contracts';

// Application: use cases, queries, event handlers and the wiring of all three.
export * from './application';

// Infrastructure: gateways, verifier, env schema, in-memory and Supabase adapters, composition.
export * from './infrastructure';
