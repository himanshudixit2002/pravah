// Runtime adapters and composition. Test helpers (fakes, fixtures, scripted clients, the test kit) and
// the Vitest contract suites stay out of this barrel; suites ship through `@pravah/payments/testing`.
export { BillingPlansInvoiceReader } from './adapters/billing-invoice-reader';
export { SalesInvoiceOutstandingReader } from './adapters/sales-invoice-reader';
export {
  MOCK_PUBLIC_KEY_ID,
  paymentsEnvSchema,
  resolvePaymentsConfig,
  type PaymentsEnv,
  type PaymentsRuntimeConfig,
} from './config/env';
export { HmacSha256WebhookVerifier } from './crypto/hmac-webhook-verifier';
export {
  createInMemoryPayments,
  createPaymentsModule,
  IN_MEMORY_WEBHOOK_SECRET,
  type InMemoryPayments,
  type InMemoryPaymentsOptions,
  type PaymentsModule,
  type PaymentsModuleDeps,
} from './factories';
export { MOCK_KEY_ID, MockPaymentGateway, mockFee } from './gateways/mock-gateway';
export { MockGatewayOnboarding } from './gateways/mock-onboarding';
export { MockGatewayState } from './gateways/mock-state';
export { MockWebhookSimulator } from './gateways/mock-webhooks';
export { createGatewaySetup, DefaultGatewayResolver, type GatewaySetup } from './gateways/resolver';
export { StripeGateway, StripeOnboarding, StripeWebhookParser } from './gateways/stripe-gateway';
export * from './in-memory';
export { RazorpayGateway, type RazorpayGatewayOptions } from './razorpay/gateway';
export { RAZORPAY_API, type FetchInit, type FetchLike } from './razorpay/http';
export { linkedAccountStatus, RazorpayOnboarding } from './razorpay/onboarding';
export { RazorpayWebhookParser } from './razorpay/webhook-parser';
export { stampEvents } from './stamp-events';
export {
  asPaymentsDb,
  createSupabasePayments,
  mapDbError,
  SupabaseGatewayAccountRepository,
  SupabaseGatewayCredentials,
  SupabaseGatewaySubscriptionRepository,
  SupabasePaymentEventStore,
  SupabasePaymentLinkRepository,
  SupabasePaymentRepository,
  SupabaseReconciliationLedgerSource,
  SupabaseReconciliationReportRepository,
  SupabaseSettlementRepository,
  SupabaseTransferRepository,
  type PaymentsDb,
  type PaymentsDbInput,
  type SupabasePaymentsOptions,
} from './supabase';
