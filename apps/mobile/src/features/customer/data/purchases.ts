import { type ActorContext, type AsyncResult, type MoneyJson } from '@pravah/kernel';

/**
 * The purchases hub: invoices from sales (`ListMyInvoices`, linked customer rows) and storefront
 * orders from orders-fulfillment (`ListMyOrders`, `TrackOrder`). Statuses and fields follow those
 * modules' contracts so the adapters stay thin.
 */

export const INVOICE_STATUSES = ['issued', 'partially_paid', 'paid', 'overdue', 'void'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export interface InvoiceSummary {
  readonly id: string;
  readonly organizationId: string;
  readonly businessName: string;
  readonly businessSlug: string | null;
  readonly number: string;
  readonly status: InvoiceStatus;
  readonly issuedAt: string;
  readonly dueAt: string | null;
  readonly total: MoneyJson;
  readonly paid: MoneyJson;
  /** The storefront order this invoice was raised for, if any. */
  readonly orderId: string | null;
}

export interface InvoiceLine {
  readonly id: string;
  readonly description: string;
  readonly hsnSac: string | null;
  /** Decimal text as printed ("1.5"). */
  readonly quantity: string;
  readonly unit: string;
  readonly unitPrice: MoneyJson;
  readonly discount: MoneyJson;
  readonly tax: MoneyJson;
  readonly total: MoneyJson;
}

export interface TaxBreakupRow {
  /** "CGST 9%", "IGST 18%". */
  readonly label: string;
  readonly amount: MoneyJson;
}

export interface InvoiceDetail extends InvoiceSummary {
  readonly lines: readonly InvoiceLine[];
  readonly subtotal: MoneyJson;
  readonly discount: MoneyJson;
  readonly tax: MoneyJson;
  readonly roundOff: MoneyJson;
  readonly taxBreakup: readonly TaxBreakupRow[];
  readonly amountInWords: string | null;
  readonly sellerGstin: string | null;
  readonly placeOfSupply: string | null;
  readonly notes: string | null;
}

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

export const FULFILMENT_METHODS = ['pickup', 'own_delivery', 'courier'] as const;
export type FulfilmentMethod = (typeof FULFILMENT_METHODS)[number];

export const PAYMENT_MODES = ['enquiry', 'pay_at_store', 'pay_on_delivery', 'pay_online'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const PAYMENT_STATUSES = ['unpaid', 'paid', 'refunded', 'partially_refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface OrderSummary {
  readonly id: string;
  readonly organizationId: string;
  readonly businessName: string;
  readonly businessSlug: string;
  readonly number: string;
  readonly status: OrderStatus;
  readonly placedAt: string;
  readonly total: MoneyJson;
  readonly itemCount: number;
  readonly fulfilmentMethod: FulfilmentMethod;
  /** Who carries it when a courier does ("Delhivery"). */
  readonly courierName: string | null;
  readonly paymentMode: PaymentMode;
  readonly paymentStatus: PaymentStatus;
}

export interface OrderLine {
  readonly id: string;
  readonly name: string;
  readonly variantName: string | null;
  readonly quantity: string;
  readonly unit: string;
  readonly unitPrice: MoneyJson;
  readonly total: MoneyJson;
}

export interface DeliveryAddress {
  readonly name: string;
  readonly phone: string;
  readonly line1: string;
  readonly line2: string | null;
  readonly landmark: string | null;
  readonly city: string;
  readonly stateCode: string | null;
  readonly pincode: string;
}

export interface DeliverySlot {
  /** `YYYY-MM-DD` and local "HH:MM" times. */
  readonly date: string;
  readonly start: string;
  readonly end: string;
}

export interface OrderTimestamps {
  readonly placedAt: string;
  readonly confirmedAt: string | null;
  readonly packedAt: string | null;
  readonly shippedAt: string | null;
  readonly outForDeliveryAt: string | null;
  readonly deliveredAt: string | null;
  readonly cancelledAt: string | null;
  readonly returnedAt: string | null;
}

export const PROOF_TYPES = ['photo', 'otp'] as const;
export type ProofType = (typeof PROOF_TYPES)[number];

export interface ProofOfDelivery {
  readonly type: ProofType;
  readonly photoUrl: string | null;
  readonly capturedAt: string;
}

export interface OrderFulfilment {
  readonly method: FulfilmentMethod;
  readonly courierName: string | null;
  readonly trackingNumber: string | null;
  readonly trackingUrl: string | null;
  readonly dispatchedAt: string | null;
  readonly proof: ProofOfDelivery | null;
  /** A delivery code was sent to the customer and is still valid (never the code itself). */
  readonly otpExpiresAt: string | null;
}

export const ORDER_EVENT_KINDS = [
  'status',
  'note',
  'payment',
  'proof',
  'return',
  'invoice',
  'refund',
] as const;
export type OrderEventKind = (typeof ORDER_EVENT_KINDS)[number];

/** A customer-visible entry of the order history. */
export interface OrderEvent {
  readonly id: string;
  readonly kind: OrderEventKind;
  readonly fromStatus: OrderStatus | null;
  readonly toStatus: OrderStatus | null;
  readonly note: string | null;
  readonly at: string;
}

export const RETURN_STATUSES = ['requested', 'approved', 'rejected', 'completed'] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export interface ReturnRequest {
  readonly id: string;
  readonly status: ReturnStatus;
  readonly reason: string;
  readonly refundAmount: MoneyJson;
  readonly decisionNote: string | null;
  readonly requestedAt: string;
  readonly decidedAt: string | null;
}

export interface OrderDetail extends OrderSummary {
  readonly lines: readonly OrderLine[];
  readonly subtotal: MoneyJson;
  readonly discount: MoneyJson;
  readonly tax: MoneyJson;
  readonly deliveryFee: MoneyJson;
  readonly refunded: MoneyJson;
  readonly deliveryAddress: DeliveryAddress | null;
  readonly deliverySlot: DeliverySlot | null;
  readonly fulfilment: OrderFulfilment;
  readonly timestamps: OrderTimestamps;
  readonly events: readonly OrderEvent[];
  readonly returns: readonly ReturnRequest[];
  /** Last moment to ask for a return once delivered; null when returns do not apply. */
  readonly returnDeadline: string | null;
  readonly invoiceId: string | null;
  readonly cancelReason: string | null;
  readonly version: number;
}

export interface Paged<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
}

export interface ReturnLineInput {
  readonly orderLineId: string;
  readonly quantity: string;
}

/** Signed-in customer's invoices and orders across every linked business. */
export interface PurchasesSource {
  listMyInvoices(
    input: { readonly cursor: string | null },
    ctx: ActorContext,
  ): AsyncResult<Paged<InvoiceSummary>>;
  getInvoice(input: { readonly invoiceId: string }, ctx: ActorContext): AsyncResult<InvoiceDetail>;
  listMyOrders(
    input: { readonly cursor: string | null },
    ctx: ActorContext,
  ): AsyncResult<Paged<OrderSummary>>;
  trackOrder(input: { readonly orderId: string }, ctx: ActorContext): AsyncResult<OrderDetail>;
  cancelOrder(
    input: { readonly orderId: string; readonly reason: string; readonly expectedVersion: number },
    ctx: ActorContext,
  ): AsyncResult<OrderDetail>;
  requestReturn(
    input: {
      readonly orderId: string;
      readonly reason: string;
      readonly lines: readonly ReturnLineInput[];
    },
    ctx: ActorContext,
  ): AsyncResult<ReturnRequest>;
}
