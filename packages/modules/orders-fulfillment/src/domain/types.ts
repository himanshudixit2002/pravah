import { type Id } from '@pravah/kernel';

export type OrderId = Id<'OrderId'>;
export type OrderLineId = Id<'OrderLineId'>;
export type ReturnRequestId = Id<'OrderReturnId'>;
export type HistoryEntryId = Id<'OrderHistoryId'>;
/** Catalog ids carry the catalog's brands, so values flow between the modules without casts. */
export type ProductId = Id<'ProductId'>;
export type VariantId = Id<'VariantId'>;
export type CategoryId = Id<'CategoryId'>;
export type FileId = Id<'FileId'>;
export type InvoiceId = Id<'InvoiceId'>;
export type CreditNoteId = Id<'CreditNoteId'>;
export type PaymentId = Id<'PaymentId'>;
export type RefundId = Id<'RefundId'>;

/** The lifecycle SPEC "Orders and deliveries" names, in lifecycle order (same list as the event). */
export const ORDER_STATUSES = [
  'placed',
  'confirmed',
  'packed',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'returned',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** What moves an order from one status to the next (the transition table is keyed by these). */
export const ORDER_ACTIONS = [
  'confirm',
  'pack',
  'ship',
  'start_delivery',
  'deliver',
  'cancel',
  'return',
] as const;
export type OrderAction = (typeof ORDER_ACTIONS)[number];

/** How the customer pays, derived from the storefront's ordering mode (SPEC: storefront ordering). */
export const PAYMENT_MODES = ['enquiry', 'pay_at_store', 'pay_on_delivery', 'pay_online'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const PAYMENT_STATUSES = ['unpaid', 'paid', 'refunded', 'partially_refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Pickup at a branch, delivery by the business's own staff, or by a courier. */
export const FULFILMENT_METHODS = ['pickup', 'own_delivery', 'courier'] as const;
export type FulfilmentMethod = (typeof FULFILMENT_METHODS)[number];

export const DELIVERY_METHODS = ['own_delivery', 'courier'] as const;
export type DeliveryMethod = (typeof DELIVERY_METHODS)[number];

/** What the customer picks at checkout; the business's default delivery method fills in the rest. */
export const FULFILMENT_CHOICES = ['pickup', 'delivery'] as const;
export type FulfilmentChoice = (typeof FULFILMENT_CHOICES)[number];

export const PROOF_TYPES = ['photo', 'otp'] as const;
export type ProofType = (typeof PROOF_TYPES)[number];

export const RETURN_STATUSES = ['requested', 'approved', 'rejected', 'completed'] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

/** Who acted: the ordering customer, a member of the business, or the event worker. */
export const ACTOR_KINDS = ['customer', 'business', 'system'] as const;
export type ActorKind = (typeof ACTOR_KINDS)[number];

/** Timeline entry kinds: status changes and everything else that happened to an order. */
export const HISTORY_KINDS = [
  'status',
  'note',
  'payment',
  'proof',
  'return',
  'invoice',
  'refund',
] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number];

export const NOTE_VISIBILITIES = ['internal', 'customer'] as const;
export type NoteVisibility = (typeof NOTE_VISIBILITIES)[number];

/** Who issued the stock of a delivered order: the order itself, or the invoice raised for it. */
export const STOCK_ISSUERS = ['order', 'invoice'] as const;
export type StockIssuer = (typeof STOCK_ISSUERS)[number];

/** How a completed return is refunded: through the gateway that took the payment, or by hand. */
export const REFUND_ROUTES = ['gateway', 'offline', 'none'] as const;
export type RefundRoute = (typeof REFUND_ROUTES)[number];

/** Order number series (`app.next_document_number(org, 'order', fy, 'ORD')`): `ORD/2026-27/0001`. */
export const ORDER_SERIES = { key: 'order', prefix: 'ORD', padding: 4 } as const;

/** Sizes the domain, the contracts and the SQL checks agree on. */
export const ORDER_LIMITS = {
  maxLines: 100,
  /** 10^9 scaled = one million units per line. */
  maxQuantityScaled: 1_000_000_000n,
  maxNoteLength: 1000,
  maxReasonLength: 500,
  maxNameLength: 120,
  maxAddressLineLength: 200,
  maxCityLength: 100,
  maxLandmarkLength: 200,
  maxCourierNameLength: 80,
  maxTrackingNumberLength: 64,
  maxUrlLength: 500,
  maxIdempotencyKeyLength: 100,
  maxReturnWindowDays: 90,
  maxSlotDaysAhead: 30,
  maxSlotWindowsPerDay: 6,
  maxSlotCapacity: 1000,
  maxLeadMinutes: 10_080,
  maxRadiusKm: 100,
  maxUnpaidMinutes: 10_080,
  otpLength: 6,
  otpMaxAttempts: 5,
  defaultOtpTtlMinutes: 1440,
  /** Amounts stay exact as JSON numbers (2^53 - 1), like the catalog's prices. */
  maxAmountMinor: 9_007_199_254_740_991n,
} as const;
