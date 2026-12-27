import { z } from 'zod';
import {
  ActorKindSchema,
  AddressDtoSchema,
  DeliverySlotSchema,
  FulfilmentMethodSchema,
  HistoryKindSchema,
  IsoDateTimeSchema,
  MoneyDtoSchema,
  NoteVisibilitySchema,
  OrderStatusSchema,
  PaymentModeSchema,
  PaymentStatusSchema,
  ProofTypeSchema,
  ReturnStatusSchema,
} from './common';

export const OrderLineDtoSchema = z.object({
  id: z.uuid(),
  lineNo: z.number().int().positive(),
  productId: z.uuid(),
  variantId: z.uuid(),
  name: z.string(),
  variantName: z.string().nullable(),
  sku: z.string().nullable(),
  hsnSac: z.string().nullable(),
  unit: z.string(),
  /** Decimal quantity for display ("1.5"); `quantityScaled` is the exact value × 1000. */
  quantity: z.string(),
  quantityScaled: z.string(),
  unitPrice: MoneyDtoSchema,
  discount: MoneyDtoSchema,
  taxableAmount: MoneyDtoSchema,
  taxAmount: MoneyDtoSchema,
  total: MoneyDtoSchema,
  taxRateBasisPoints: z.number().int(),
  cessBasisPoints: z.number().int(),
  isTaxInclusive: z.boolean(),
});
export type OrderLineDto = z.infer<typeof OrderLineDtoSchema>;

export const ProofDtoSchema = z.object({
  type: ProofTypeSchema,
  fileId: z.uuid().nullable(),
  capturedAt: IsoDateTimeSchema,
});

export const FulfilmentDtoSchema = z.object({
  method: FulfilmentMethodSchema,
  /** The team member delivering (business views only; `null` in customer views). */
  assigneeUserId: z.uuid().nullable(),
  courierName: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  trackingUrl: z.string().nullable(),
  dispatchedAt: IsoDateTimeSchema.nullable(),
  proof: ProofDtoSchema.nullable(),
  /** A delivery OTP is waiting: when it expires and how many tries are left (never the code). */
  otp: z.object({ expiresAt: IsoDateTimeSchema, attemptsLeft: z.number().int() }).nullable(),
});
export type FulfilmentDto = z.infer<typeof FulfilmentDtoSchema>;

export const OrderTimestampsDtoSchema = z.object({
  placedAt: IsoDateTimeSchema,
  confirmedAt: IsoDateTimeSchema.nullable(),
  packedAt: IsoDateTimeSchema.nullable(),
  shippedAt: IsoDateTimeSchema.nullable(),
  outForDeliveryAt: IsoDateTimeSchema.nullable(),
  deliveredAt: IsoDateTimeSchema.nullable(),
  cancelledAt: IsoDateTimeSchema.nullable(),
  returnedAt: IsoDateTimeSchema.nullable(),
});

export const OrderDtoSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  branchId: z.uuid().nullable(),
  number: z.string(),
  customerId: z.uuid(),
  status: OrderStatusSchema,
  paymentMode: PaymentModeSchema,
  paymentStatus: PaymentStatusSchema,
  fulfilment: FulfilmentDtoSchema,
  deliveryAddress: AddressDtoSchema.nullable(),
  deliverySlot: DeliverySlotSchema.nullable(),
  lines: z.array(OrderLineDtoSchema),
  subtotal: MoneyDtoSchema,
  discount: MoneyDtoSchema,
  tax: MoneyDtoSchema,
  deliveryFee: MoneyDtoSchema,
  total: MoneyDtoSchema,
  refunded: MoneyDtoSchema,
  invoiceId: z.uuid().nullable(),
  paymentId: z.uuid().nullable(),
  notes: z.string().nullable(),
  cancelReason: z.string().nullable(),
  cancelledBy: ActorKindSchema.nullable(),
  returnWindowDays: z.number().int(),
  /** Last moment to ask for a return, once delivered (`null` when returns do not apply). */
  returnDeadline: IsoDateTimeSchema.nullable(),
  timestamps: OrderTimestampsDtoSchema,
  version: z.number().int(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type OrderDto = z.infer<typeof OrderDtoSchema>;

/** The customer's purchases hub row: the order plus which business it is with. */
export const CustomerOrderDtoSchema = OrderDtoSchema.extend({
  businessName: z.string(),
  businessSlug: z.string(),
});
export type CustomerOrderDto = z.infer<typeof CustomerOrderDtoSchema>;

export const OrderPageDtoSchema = z.object({
  items: z.array(OrderDtoSchema),
  nextCursor: z.string().nullable(),
});
export type OrderPageDto = z.infer<typeof OrderPageDtoSchema>;

export const CustomerOrderPageDtoSchema = z.object({
  items: z.array(CustomerOrderDtoSchema),
  nextCursor: z.string().nullable(),
});
export type CustomerOrderPageDto = z.infer<typeof CustomerOrderPageDtoSchema>;

export const TimelineEntryDtoSchema = z.object({
  id: z.uuid(),
  kind: HistoryKindSchema,
  fromStatus: OrderStatusSchema.nullable(),
  toStatus: OrderStatusSchema.nullable(),
  note: z.string().nullable(),
  visibility: NoteVisibilitySchema,
  actorKind: ActorKindSchema,
  at: IsoDateTimeSchema,
  meta: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
});
export type TimelineEntryDto = z.infer<typeof TimelineEntryDtoSchema>;

export const OrderTimelineDtoSchema = z.object({
  orderId: z.uuid(),
  status: OrderStatusSchema,
  entries: z.array(TimelineEntryDtoSchema),
});
export type OrderTimelineDto = z.infer<typeof OrderTimelineDtoSchema>;

export const ReturnLineDtoSchema = z.object({
  orderLineId: z.uuid(),
  quantity: z.string(),
  quantityScaled: z.string(),
  amount: MoneyDtoSchema,
});

export const ReturnRequestDtoSchema = z.object({
  id: z.uuid(),
  orderId: z.uuid(),
  organizationId: z.uuid(),
  status: ReturnStatusSchema,
  reason: z.string(),
  lines: z.array(ReturnLineDtoSchema),
  refundAmount: MoneyDtoSchema,
  refundRoute: z.enum(['gateway', 'offline', 'none']).nullable(),
  creditNoteId: z.uuid().nullable(),
  refundId: z.uuid().nullable(),
  decisionNote: z.string().nullable(),
  requestedAt: IsoDateTimeSchema,
  decidedAt: IsoDateTimeSchema.nullable(),
  completedAt: IsoDateTimeSchema.nullable(),
  version: z.number().int(),
});
export type ReturnRequestDto = z.infer<typeof ReturnRequestDtoSchema>;

export const ReturnPageDtoSchema = z.object({
  items: z.array(ReturnRequestDtoSchema),
  nextCursor: z.string().nullable(),
});
export type ReturnPageDto = z.infer<typeof ReturnPageDtoSchema>;

/** What `TrackOrder` shows the customer: the order, live tracking and the visible timeline. */
export const OrderTrackingDtoSchema = z.object({
  order: CustomerOrderDtoSchema.omit({ businessName: true, businessSlug: true }),
  timeline: z.array(TimelineEntryDtoSchema),
  returns: z.array(ReturnRequestDtoSchema),
});
export type OrderTrackingDto = z.infer<typeof OrderTrackingDtoSchema>;
