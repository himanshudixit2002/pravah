import { UNIT_CODES } from '@pravah/kernel';
import { z } from 'zod';
import {
  ACTOR_KINDS,
  DELIVERY_METHODS,
  FULFILMENT_METHODS,
  HISTORY_KINDS,
  NOTE_VISIBILITIES,
  ORDER_STATUSES,
  PAYMENT_MODES,
  PAYMENT_STATUSES,
  PROOF_TYPES,
  REFUND_ROUTES,
  RETURN_STATUSES,
  STOCK_ISSUERS,
} from '../../domain/types';

/**
 * Zod schemas of the jsonb the SQL functions return (`app.orders_json`, `app.orders_return_json`,
 * ...). Minor units and scaled quantities travel as strings (numbers are accepted for the catalog's
 * snapshot fields) and become bigint here.
 */
export const BigSchema = z
  .union([z.string().regex(/^-?\d+$/), z.number().int()])
  .transform((v) => BigInt(v));
export const Uuid = z.uuid();
export const Iso = z.iso.datetime({ offset: true });
export const UnitSchema = z.enum(UNIT_CODES);

export const SnapshotRow = z.object({
  productId: Uuid,
  variantId: Uuid,
  name: z.string(),
  variantName: z.string().nullable(),
  sku: z.string().nullable(),
  hsnSac: z.string().nullable(),
  unit: UnitSchema,
  taxRateBasisPoints: z.number().int(),
  cessBasisPoints: z.number().int(),
  isTaxInclusive: z.boolean(),
  currency: z.string().length(3),
  sellingMinor: BigSchema,
  mrpMinor: BigSchema.nullable(),
  wholesaleTiers: z
    .array(
      z.object({
        minQty: z.union([z.number(), z.string()]).transform(Number),
        priceMinor: BigSchema,
      }),
    )
    .default([]),
  categoryId: Uuid.nullable(),
  categoryPath: z.string().nullable(),
});

export const LineRow = z.object({
  id: Uuid,
  lineNo: z.number().int(),
  snapshot: SnapshotRow,
  quantityScaled: BigSchema,
  unit: UnitSchema,
  unitPriceMinor: BigSchema,
  discountMinor: BigSchema,
  taxableMinor: BigSchema,
  taxMinor: BigSchema,
  totalMinor: BigSchema,
});

export const FulfilmentRow = z.object({
  method: z.enum(FULFILMENT_METHODS),
  assigneeUserId: Uuid.nullable(),
  courierName: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  trackingUrl: z.string().nullable(),
  dispatchedAt: Iso.nullable(),
  proof: z
    .object({
      type: z.enum(PROOF_TYPES),
      fileId: Uuid.nullable(),
      capturedAt: Iso,
      capturedBy: Uuid.nullable(),
    })
    .nullable(),
  otp: z
    .object({
      issuedAt: Iso.nullable(),
      expiresAt: Iso,
      attempts: z.number().int(),
      maxAttempts: z.number().int(),
    })
    .nullable(),
});

export const AddressRow = z.object({
  name: z.string(),
  phone: z.string(),
  line1: z.string(),
  line2: z.string().nullable().default(null),
  landmark: z.string().nullable().default(null),
  city: z.string(),
  stateCode: z.string().nullable().default(null),
  pincode: z.string(),
  latitude: z.number().nullable().default(null),
  longitude: z.number().nullable().default(null),
});

export const SlotRow = z.object({ date: z.string(), start: z.string(), end: z.string() });

export const OrderRow = z.object({
  id: Uuid,
  organizationId: Uuid,
  branchId: Uuid.nullable(),
  number: z.string(),
  customerId: Uuid,
  userId: Uuid,
  status: z.enum(ORDER_STATUSES),
  paymentMode: z.enum(PAYMENT_MODES),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  deliveryAddress: AddressRow.nullable(),
  deliverySlot: SlotRow.nullable(),
  currency: z.string().length(3),
  subtotalMinor: BigSchema,
  discountMinor: BigSchema,
  taxMinor: BigSchema,
  deliveryFeeMinor: BigSchema,
  totalMinor: BigSchema,
  refundedMinor: BigSchema,
  invoiceId: Uuid.nullable(),
  paymentId: Uuid.nullable(),
  stockIssuedBy: z.enum(STOCK_ISSUERS).nullable(),
  notes: z.string().nullable(),
  cancelReason: z.string().nullable(),
  cancelledBy: z.enum(ACTOR_KINDS).nullable(),
  returnWindowDays: z.number().int(),
  placedAt: Iso,
  confirmedAt: Iso.nullable(),
  packedAt: Iso.nullable(),
  shippedAt: Iso.nullable(),
  outForDeliveryAt: Iso.nullable(),
  deliveredAt: Iso.nullable(),
  cancelledAt: Iso.nullable(),
  returnedAt: Iso.nullable(),
  version: z.number().int(),
  createdAt: Iso,
  updatedAt: Iso,
  fulfilment: FulfilmentRow,
  lines: z.array(LineRow),
});
export type OrderRowType = z.output<typeof OrderRow>;

export const HistoryRow = z.object({
  id: Uuid,
  orderId: Uuid,
  organizationId: Uuid,
  kind: z.enum(HISTORY_KINDS),
  fromStatus: z.enum(ORDER_STATUSES).nullable(),
  toStatus: z.enum(ORDER_STATUSES).nullable(),
  note: z.string().nullable(),
  visibility: z.enum(NOTE_VISIBILITIES),
  actorKind: z.enum(ACTOR_KINDS),
  actorId: Uuid.nullable(),
  at: Iso,
  meta: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
});

export const ReturnRow = z.object({
  id: Uuid,
  orderId: Uuid,
  organizationId: Uuid,
  customerId: Uuid,
  status: z.enum(RETURN_STATUSES),
  reason: z.string(),
  lines: z.array(
    z.object({
      orderLineId: Uuid,
      quantityScaled: BigSchema,
      unit: UnitSchema,
      amountMinor: BigSchema,
    }),
  ),
  refundMinor: BigSchema,
  currency: z.string().length(3),
  refundRoute: z.enum(REFUND_ROUTES).nullable(),
  creditNoteId: Uuid.nullable(),
  refundId: Uuid.nullable(),
  decisionNote: z.string().nullable(),
  requestedBy: Uuid,
  decidedBy: Uuid.nullable(),
  requestedAt: Iso,
  decidedAt: Iso.nullable(),
  completedAt: Iso.nullable(),
  version: z.number().int(),
});

const WindowRow = z.object({ from: z.string(), to: z.string() });
export const SettingsRow = z.object({
  organizationId: Uuid,
  returnWindowDays: z.number().int(),
  defaultDeliveryMethod: z.enum(DELIVERY_METHODS),
  requireDeliveryProof: z.boolean(),
  deliveryOtp: z.boolean(),
  otpTtlMinutes: z.number().int(),
  deliveryRadiusKm: z.number().int().nullable(),
  autoCancelUnpaidMinutes: z.number().int().nullable(),
  slots: z.object({
    enabled: z.boolean(),
    required: z.boolean(),
    slotMinutes: z.number().int(),
    leadMinutes: z.number().int(),
    daysAhead: z.number().int(),
    capacity: z.number().int().nullable(),
    weekly: z.object({
      mon: z.array(WindowRow).default([]),
      tue: z.array(WindowRow).default([]),
      wed: z.array(WindowRow).default([]),
      thu: z.array(WindowRow).default([]),
      fri: z.array(WindowRow).default([]),
      sat: z.array(WindowRow).default([]),
      sun: z.array(WindowRow).default([]),
    }),
  }),
  version: z.number().int(),
});

export const StorefrontRow = z.object({
  organizationId: Uuid,
  organizationName: z.string(),
  acceptingOrders: z.boolean(),
  orderingMode: z.enum(['enquiry', 'pay_at_store_or_delivery', 'pay_online']),
  pickup: z.boolean(),
  homeDelivery: z.boolean(),
  deliveryFeeMinor: BigSchema,
  minimumOrderMinor: BigSchema,
  freeDeliveryAboveMinor: BigSchema.nullable(),
  serviceAreas: z.array(z.object({ kind: z.enum(['pincode', 'city']), value: z.string() })),
  location: z.object({ latitude: z.number(), longitude: z.number() }).nullable(),
  timezone: z.string(),
  currency: z.string().length(3),
});

export const CatalogItemRow = z.object({
  snapshot: SnapshotRow,
  available: z.boolean(),
  tracked: z.boolean(),
});

export const CursorRow = z.object({ at: z.string(), id: Uuid }).nullable();

export function pageRow<S extends z.ZodType>(item: S) {
  return z.object({ items: z.array(item), nextCursor: CursorRow });
}
