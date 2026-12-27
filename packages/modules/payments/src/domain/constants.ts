import { type EventPayload } from '@pravah/events';

/**
 * The vocabulary of the payments context. Flow, reference type and method are typed from the event
 * catalog so a published `PaymentCaptured` can never carry a value its consumers do not know.
 */
export type PaymentFlow = EventPayload<'PaymentCaptured'>['flow'];
export type PaymentReferenceType = EventPayload<'PaymentCaptured'>['referenceType'];
export type PaymentMethod = EventPayload<'PaymentCaptured'>['method'];

export const PAYMENT_FLOWS: readonly PaymentFlow[] = ['platform_billing', 'business_collection'];

export const PAYMENT_REFERENCE_TYPES: readonly PaymentReferenceType[] = [
  'invoice',
  'order',
  'subscription',
  'storefront_checkout',
];

export const PAYMENT_METHODS: readonly PaymentMethod[] = [
  'cash',
  'upi',
  'card',
  'netbanking',
  'wallet',
  'bank_transfer',
  'cheque',
  'credit',
  'other',
];

/** Which references each flow may pay (platform subscriptions are charged by the gateway itself). */
export const REFERENCES_BY_FLOW: Readonly<Record<PaymentFlow, readonly PaymentReferenceType[]>> = {
  platform_billing: ['invoice', 'subscription'],
  business_collection: ['invoice', 'order', 'storefront_checkout'],
};

export const GATEWAY_PROVIDERS = ['mock', 'razorpay', 'stripe'] as const;
export type GatewayProvider = (typeof GATEWAY_PROVIDERS)[number];

export function isGatewayProvider(value: unknown): value is GatewayProvider {
  return typeof value === 'string' && (GATEWAY_PROVIDERS as readonly string[]).includes(value);
}

/** ADR-0009: Route (platform account with linked accounts) by default; Pro may connect its own. */
export const COLLECTION_MODES = ['route', 'connected'] as const;
export type CollectionMode = (typeof COLLECTION_MODES)[number];
export const DEFAULT_COLLECTION_MODE: CollectionMode = 'route';

export const PAYMENT_STATUSES = [
  'created',
  'authorized',
  'captured',
  'failed',
  'refunded',
  'cancelled',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const REFUND_STATUSES = ['pending', 'processed', 'failed'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export const GATEWAY_ACCOUNT_STATUSES = ['pending', 'active', 'rejected'] as const;
export type GatewayAccountStatus = (typeof GATEWAY_ACCOUNT_STATUSES)[number];

export const PAYMENT_LINK_STATUSES = ['created', 'paid', 'cancelled', 'expired'] as const;
export type PaymentLinkStatus = (typeof PAYMENT_LINK_STATUSES)[number];

export const TRANSFER_STATUSES = ['pending', 'processed', 'failed', 'reversed'] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export const GATEWAY_SUBSCRIPTION_STATUSES = [
  'created',
  'authenticated',
  'active',
  'pending',
  'halted',
  'paused',
  'cancelled',
  'completed',
] as const;
export type GatewaySubscriptionStatus = (typeof GATEWAY_SUBSCRIPTION_STATUSES)[number];

/** What happened to one stored webhook event. `duplicate` is an outcome only, never stored. */
export const WEBHOOK_EVENT_STATUSES = ['processed', 'parked', 'ignored', 'rejected'] as const;
export type WebhookEventStatus = (typeof WEBHOOK_EVENT_STATUSES)[number];

export const MISMATCH_KINDS = [
  'missing_in_ledger',
  'missing_in_gateway',
  'amount_mismatch',
] as const;
export type MismatchKind = (typeof MISMATCH_KINDS)[number];

export const RECONCILIATION_RUN_STATUSES = ['running', 'completed', 'failed'] as const;
export type ReconciliationRunStatus = (typeof RECONCILIATION_RUN_STATUSES)[number];

/** Permissions seeded by the foundation that this context checks. */
export const PERMISSIONS = {
  record: 'payment.record',
  viewInvoices: 'invoice.view',
  manageBilling: 'billing.manage',
} as const;

/** Razorpay accepts at most 15 notes; five carry Pravah ids, the caller may add ten. */
export const MAX_GATEWAY_NOTES = 15;
export const MAX_CALLER_NOTES = 10;
export const MAX_NOTE_LENGTH = 256;
export const NOTE_KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

/** Client-chosen keys: printable, no spaces, long enough to be unguessable per tenant. */
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;

export const MAX_DESCRIPTION_LENGTH = 255;
export const MAX_REASON_LENGTH = 500;

/** Payment links expire after this many days unless the caller asks for less. */
export const DEFAULT_LINK_EXPIRY_DAYS = 30;
export const MAX_LINK_EXPIRY_DAYS = 180;

/** Parked webhook events are retried this many times by the retry job before they wait for an admin. */
export const MAX_WEBHOOK_ATTEMPTS = 10;

/** A captured invoice payment gets this long to show up in the sales ledger before reconciliation flags it. */
export const SALES_RECORDING_GRACE_MS = 60 * 60 * 1000;
