import { type ActorContext, type AsyncResult, type MoneyJson } from '@pravah/kernel';
import {
  type DeliveryAddress,
  type DeliverySlot,
  type OrderSummary,
  type PaymentMode,
} from './purchases';

/**
 * Storefront checkout: orders-fulfillment prices the cart (`QuoteCart`), offers delivery slots,
 * checks the service area and places the order (`PlaceOrder`); payments creates the gateway order
 * for pay-online checkouts. Field names follow those modules' contracts.
 */

export const FULFILMENT_CHOICES = ['pickup', 'delivery'] as const;
export type FulfilmentChoice = (typeof FULFILMENT_CHOICES)[number];

export interface CheckoutLineInput {
  readonly variantId: string;
  /** Decimal text with at most three decimals ("2", "1.5"). */
  readonly quantity: string;
  /** The price the cart showed; the order is refused when it moved. */
  readonly expectedUnitPrice: MoneyJson | null;
}

export interface AddressInput extends DeliveryAddress {
  readonly latitude: number | null;
  readonly longitude: number | null;
}

export interface CartQuoteInput {
  readonly organizationId: string;
  readonly fulfilment: FulfilmentChoice;
  readonly paymentMode: PaymentMode;
  readonly lines: readonly CheckoutLineInput[];
  readonly deliveryAddress: AddressInput | null;
  readonly deliverySlot: DeliverySlot | null;
}

export interface QuotedLine {
  readonly variantId: string;
  readonly name: string;
  readonly variantName: string | null;
  readonly quantity: string;
  readonly unitPrice: MoneyJson;
  readonly total: MoneyJson;
}

/** The first problem that blocks ordering (price changed, out of stock, outside service area). */
export interface CartIssue {
  readonly code: string;
  readonly message: string;
}

export interface CartQuote {
  readonly orderable: boolean;
  readonly lines: readonly QuotedLine[];
  readonly subtotal: MoneyJson;
  readonly discount: MoneyJson;
  readonly tax: MoneyJson;
  readonly deliveryFee: MoneyJson;
  readonly total: MoneyJson;
  readonly issue: CartIssue | null;
}

export interface OfferedSlot extends DeliverySlot {
  /** Places left in the window; null when the business does not cap it. */
  readonly remaining: number | null;
}

export interface DeliverySlotOptions {
  readonly enabled: boolean;
  readonly required: boolean;
  readonly timezone: string;
  readonly slots: readonly OfferedSlot[];
}

export interface PlaceOrderInput extends CartQuoteInput {
  readonly notes: string | null;
  /** The name the business sees on a first order (contacts come from the verified account). */
  readonly customerName: string;
  readonly idempotencyKey: string;
}

export const PAYMENT_PROVIDERS = ['razorpay', 'mock'] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

/** What the payment sheet opens for a pay-online order; public data only (no secrets). */
export interface PaymentCheckout {
  readonly paymentId: string;
  readonly provider: PaymentProvider;
  readonly keyId: string;
  readonly gatewayOrderId: string;
  readonly amount: MoneyJson;
  readonly description: string;
}

export interface PlacedOrder {
  readonly order: OrderSummary;
  /** Present for pay-online orders: the order is confirmed once this payment is captured. */
  readonly payment: PaymentCheckout | null;
}

export const PAYMENT_OUTCOMES = ['captured', 'failed'] as const;
export type PaymentOutcome = (typeof PAYMENT_OUTCOMES)[number];

/** Checkout use cases for the signed-in customer. */
export interface CheckoutSource {
  quoteCart(input: CartQuoteInput, ctx: ActorContext): AsyncResult<CartQuote>;
  listDeliverySlots(
    input: { readonly organizationId: string },
    ctx: ActorContext,
  ): AsyncResult<DeliverySlotOptions>;
  placeOrder(input: PlaceOrderInput, ctx: ActorContext): AsyncResult<PlacedOrder>;
  /**
   * The mock gateway's checkout (no Razorpay key): reports what the customer chose on the test
   * payment sheet, which the payments module turns into the same webhook a real gateway sends.
   */
  completeMockPayment(
    input: { readonly paymentId: string; readonly outcome: PaymentOutcome },
    ctx: ActorContext,
  ): AsyncResult<{ readonly outcome: PaymentOutcome }>;
}
