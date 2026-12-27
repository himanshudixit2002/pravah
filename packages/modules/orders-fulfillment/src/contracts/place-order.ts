import { z } from 'zod';
import { ORDER_LIMITS } from '../domain/types';
import {
  AddressInputSchema,
  AmountInputSchema,
  DeliverySlotSchema,
  FulfilmentChoiceSchema,
  IdempotencyKeySchema,
  MoneyDtoSchema,
  PaymentModeSchema,
  QuantityInputSchema,
} from './common';

export const CartLineInputSchema = z.object({
  variantId: z.uuid(),
  quantity: QuantityInputSchema,
  /** The listed price the cart showed; the order is refused when it moved (ORDER_PRICE_CHANGED). */
  expectedUnitPrice: AmountInputSchema.nullable().default(null),
});

const cartShape = {
  organizationId: z.uuid(),
  /** Pickup branch / fulfilling branch; the default branch when omitted. */
  branchId: z.uuid().nullable().default(null),
  fulfilment: FulfilmentChoiceSchema,
  paymentMode: PaymentModeSchema,
  lines: z.array(CartLineInputSchema).min(1).max(ORDER_LIMITS.maxLines),
  deliveryAddress: AddressInputSchema.nullable().default(null),
  deliverySlot: DeliverySlotSchema.nullable().default(null),
};

/** A customer's checkout (`PlaceOrder`). */
export const PlaceOrderInputSchema = z.object({
  ...cartShape,
  notes: z.string().trim().max(ORDER_LIMITS.maxNoteLength).nullable().default(null),
  /** The name the business sees on a first order (contacts come from the verified account). */
  customerName: z.string().trim().min(1).max(ORDER_LIMITS.maxNameLength),
  idempotencyKey: IdempotencyKeySchema,
});
export type PlaceOrderInput = z.input<typeof PlaceOrderInputSchema>;

/** The same cart, priced and checked without placing anything (`QuoteCart`). */
export const QuoteCartInputSchema = z.object(cartShape);
export type QuoteCartInput = z.input<typeof QuoteCartInputSchema>;

export const QuotedLineDtoSchema = z.object({
  variantId: z.uuid(),
  productId: z.uuid(),
  name: z.string(),
  variantName: z.string().nullable(),
  unit: z.string(),
  quantity: z.string(),
  unitPrice: MoneyDtoSchema,
  discount: MoneyDtoSchema,
  taxAmount: MoneyDtoSchema,
  total: MoneyDtoSchema,
});

export const CartIssueSchema = z.object({
  code: z.string(),
  message: z.string(),
  details: z.record(z.string(), z.unknown()),
});

/** Priced lines and totals when the cart can be ordered as is; otherwise the first blocking issue. */
export const CartQuoteDtoSchema = z.object({
  orderable: z.boolean(),
  lines: z.array(QuotedLineDtoSchema),
  subtotal: MoneyDtoSchema,
  discount: MoneyDtoSchema,
  tax: MoneyDtoSchema,
  deliveryFee: MoneyDtoSchema,
  total: MoneyDtoSchema,
  issue: CartIssueSchema.nullable(),
});
export type CartQuoteDto = z.infer<typeof CartQuoteDtoSchema>;
