import { type Id } from '@pravah/kernel';

export type PaymentId = Id<'PaymentId'>;
export type RefundId = Id<'RefundId'>;
export type PaymentLinkId = Id<'PaymentLinkId'>;
export type WebhookEventId = Id<'WebhookEventId'>;
export type TransferId = Id<'TransferId'>;
export type GatewaySubscriptionId = Id<'GatewaySubscriptionId'>;
export type ReconciliationRunId = Id<'ReconciliationRunId'>;
export type ReconciliationMismatchId = Id<'ReconciliationMismatchId'>;
export type SettlementId = Id<'SettlementId'>;

/** A sales invoice (owned by the sales module). Same brand as `@pravah/customers`' `InvoiceId`. */
export type InvoiceId = Id<'InvoiceId'>;
/** A platform invoice and subscription (owned by billing-plans). Same brands as that module uses. */
export type BillingInvoiceId = Id<'BillingInvoiceId'>;
export type BillingSubscriptionId = Id<'SubscriptionId'>;
