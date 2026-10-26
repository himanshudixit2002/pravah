import { asId, isUnitCode, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import { type LowStockAlert } from '../../domain/low-stock';
import { type StockMovement } from '../../domain/movement';
import { type MovedAllocation } from '../../domain/operations';
import { type LowStockAlertView, type StockLevelView } from '../../domain/read-models';
import { type TransferLine, type TransferProps } from '../../domain/transfer';
import {
  ISSUE_REFERENCE_TYPES,
  MOVEMENT_TYPES,
  REFERENCE_TYPES,
  RESERVATION_STATUSES,
  TRANSFER_STATUSES,
  type BatchId,
  type LocationId,
  type MovementId,
  type ProductId,
  type VariantId,
} from '../../domain/types';

/**
 * Zod schemas for the jsonb the SQL functions return (camelCase; integers that may exceed 2^53
 * travel as strings). Parsing them is the only way RPC data reaches domain types.
 */
export const Big = z
  .union([z.string().regex(/^-?\d+$/), z.number().int()])
  .transform((v) => BigInt(v));
export const Uuid = z.uuid();
export const Timestamp = z
  .string()
  .transform((s) => new Date(s))
  .refine((d) => !Number.isNaN(d.getTime()), 'invalid timestamp');
export const Unit = z
  .string()
  .refine(isUnitCode, 'unknown unit')
  .transform((u) => u);
export const Currency = z
  .string()
  .length(3)
  .transform((c) => c);

export const ids = {
  org: (v: string) => asId<'OrganizationId'>(v) as OrganizationId,
  variant: (v: string) => asId<'VariantId'>(v) as VariantId,
  product: (v: string) => asId<'ProductId'>(v) as ProductId,
  location: (v: string) => asId<'BranchId'>(v) as LocationId,
  batch: (v: string | null) => (v === null ? null : (asId<'BatchId'>(v) as BatchId)),
  movement: (v: string) => asId<'StockMovementId'>(v) as MovementId,
};

export const AllocationJson = z.object({
  batchId: Uuid.nullable(),
  quantityScaled: Big,
  totalCostMinor: Big,
  movementId: Uuid,
});

export function toAllocation(a: z.output<typeof AllocationJson>): MovedAllocation {
  return {
    batchId: ids.batch(a.batchId),
    quantity: a.quantityScaled,
    totalCost: a.totalCostMinor,
    movementId: asId<'StockMovementId'>(a.movementId),
  };
}

export const AlertJson = z.object({
  id: Uuid,
  organizationId: Uuid,
  variantId: Uuid,
  productId: Uuid,
  locationId: Uuid,
  unit: Unit,
  onHandScaled: Big,
  reorderLevelScaled: Big,
  alertedAt: Timestamp,
  clearedAt: Timestamp.nullable(),
});

export function toAlert(a: z.output<typeof AlertJson>): LowStockAlert {
  return {
    id: asId<'LowStockAlertId'>(a.id),
    organizationId: ids.org(a.organizationId),
    variantId: ids.variant(a.variantId),
    productId: ids.product(a.productId),
    locationId: ids.location(a.locationId),
    unit: a.unit,
    onHandAtAlert: a.onHandScaled,
    reorderLevelAtAlert: a.reorderLevelScaled,
    alertedAt: a.alertedAt,
    clearedAt: a.clearedAt,
  };
}

export const AlertViewJson = AlertJson.extend({
  productName: z.string(),
  variantName: z.string().nullable(),
  sku: z.string().nullable(),
  currentOnHandScaled: Big,
  currentReorderLevelScaled: Big.nullable(),
});

export function toAlertView(a: z.output<typeof AlertViewJson>): LowStockAlertView {
  return {
    ...toAlert(a),
    productName: a.productName,
    variantName: a.variantName,
    sku: a.sku,
    onHand: a.currentOnHandScaled,
    reorderLevel: a.currentReorderLevelScaled,
  };
}

export const MovementJson = z.object({
  id: Uuid,
  organizationId: Uuid,
  locationId: Uuid,
  variantId: Uuid,
  productId: Uuid,
  type: z.enum(MOVEMENT_TYPES),
  quantityScaled: Big,
  unit: Unit,
  unitCostMinor: Big,
  totalCostMinor: Big,
  currency: Currency,
  reason: z.string().nullable(),
  referenceType: z.enum(REFERENCE_TYPES).nullable(),
  referenceId: Uuid.nullable(),
  relatedType: z.enum(REFERENCE_TYPES).nullable(),
  relatedId: Uuid.nullable(),
  batchId: Uuid.nullable(),
  serialNumbers: z.array(z.string()),
  occurredAt: Timestamp,
  createdBy: Uuid.nullable(),
});

export function toMovement(m: z.output<typeof MovementJson>): StockMovement {
  return {
    id: asId<'StockMovementId'>(m.id),
    organizationId: ids.org(m.organizationId),
    locationId: ids.location(m.locationId),
    variantId: ids.variant(m.variantId),
    productId: ids.product(m.productId),
    type: m.type,
    quantity: m.quantityScaled,
    unit: m.unit,
    unitCost: m.unitCostMinor,
    totalCost: m.totalCostMinor,
    currency: m.currency,
    reason: m.reason,
    reference:
      m.referenceType === null || m.referenceId === null
        ? null
        : { type: m.referenceType, id: m.referenceId },
    related:
      m.relatedType === null || m.relatedId === null
        ? null
        : { type: m.relatedType, id: m.relatedId },
    batchId: ids.batch(m.batchId),
    serialNumbers: m.serialNumbers,
    occurredAt: m.occurredAt,
    createdBy: m.createdBy === null ? null : asId<'UserId'>(m.createdBy),
  };
}

export const StockLevelJson = z.object({
  organizationId: Uuid,
  variantId: Uuid,
  productId: Uuid,
  locationId: Uuid,
  productName: z.string(),
  variantName: z.string().nullable(),
  sku: z.string().nullable(),
  barcode: z.string().nullable(),
  unit: Unit,
  currency: Currency,
  onHandScaled: Big,
  reservedScaled: Big,
  availableScaled: Big,
  incomingScaled: Big,
  valueMinor: Big,
  averageCostMinor: Big,
  reorderLevelScaled: Big.nullable(),
  reorderLevelOverrideScaled: Big.nullable(),
  isLow: z.boolean(),
  updatedAt: Timestamp,
});

export function toStockLevel(s: z.output<typeof StockLevelJson>): StockLevelView {
  return {
    organizationId: ids.org(s.organizationId),
    variantId: ids.variant(s.variantId),
    productId: ids.product(s.productId),
    locationId: ids.location(s.locationId),
    productName: s.productName,
    variantName: s.variantName,
    sku: s.sku,
    barcode: s.barcode,
    unit: s.unit,
    currency: s.currency,
    onHand: s.onHandScaled,
    reserved: s.reservedScaled,
    available: s.availableScaled,
    incoming: s.incomingScaled,
    value: s.valueMinor,
    averageCost: s.averageCostMinor,
    reorderLevel: s.reorderLevelScaled,
    reorderLevelOverride: s.reorderLevelOverrideScaled,
    isLow: s.isLow,
    updatedAt: s.updatedAt,
  };
}

export const IssueJson = z.object({
  organizationId: Uuid,
  referenceType: z.enum(ISSUE_REFERENCE_TYPES),
  referenceId: Uuid,
  locationId: Uuid,
  replayed: z.boolean(),
  currency: Currency,
  totalCostMinor: Big,
  lines: z.array(
    z.object({
      variantId: Uuid,
      productId: Uuid,
      unit: Unit,
      quantityScaled: Big,
      tracked: z.boolean(),
      unitCostMinor: Big,
      totalCostMinor: Big,
      allocations: z.array(AllocationJson),
    }),
  ),
  alerts: z.array(AlertJson),
});

export const ReceiveJson = z.object({
  organizationId: Uuid,
  referenceType: z.enum(['goods_receipt', 'opening']),
  referenceId: Uuid,
  locationId: Uuid,
  replayed: z.boolean(),
  currency: Currency,
  totalCostMinor: Big,
  lines: z.array(
    z.object({
      variantId: Uuid,
      productId: Uuid,
      unit: Unit,
      quantityScaled: Big,
      tracked: z.boolean(),
      unitCostMinor: Big,
      totalCostMinor: Big,
      batchId: Uuid.nullable(),
      movementId: Uuid.nullable(),
    }),
  ),
});

export const AdjustJson = z.object({
  organizationId: Uuid,
  adjustmentId: Uuid,
  locationId: Uuid,
  replayed: z.boolean(),
  reason: z.string(),
  movements: z.array(MovementJson),
  alerts: z.array(AlertJson),
});

export const ReservationJson = z.object({
  organizationId: Uuid,
  referenceType: z.enum(['order', 'sales_order']),
  referenceId: Uuid,
  replayed: z.boolean(),
  lines: z.array(
    z.object({
      variantId: Uuid,
      productId: Uuid,
      locationId: Uuid,
      unit: Unit,
      quantityScaled: Big,
      status: z.enum(RESERVATION_STATUSES),
    }),
  ),
});

export const ReturnJson = z.object({
  organizationId: Uuid,
  referenceType: z.enum(['credit_note', 'invoice_void', 'order_return']),
  referenceId: Uuid,
  originalType: z.enum(ISSUE_REFERENCE_TYPES),
  originalId: Uuid,
  replayed: z.boolean(),
  currency: Currency,
  totalCostMinor: Big,
  lines: z.array(
    z.object({
      variantId: Uuid,
      productId: Uuid,
      unit: Unit,
      locationId: Uuid,
      quantityScaled: Big,
      unitCostMinor: Big,
      totalCostMinor: Big,
      allocations: z.array(AllocationJson),
    }),
  ),
});

export const TransferJson = z.object({
  id: Uuid,
  organizationId: Uuid,
  number: z.string(),
  fromLocationId: Uuid,
  toLocationId: Uuid,
  status: z.enum(TRANSFER_STATUSES),
  notes: z.string().nullable(),
  currency: Currency,
  dispatchedAt: Timestamp.nullable(),
  dispatchedBy: Uuid.nullable(),
  receivedAt: Timestamp.nullable(),
  cancelledAt: Timestamp.nullable(),
  cancelReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  createdBy: Uuid.nullable(),
  lines: z.array(
    z.object({
      id: Uuid,
      lineNo: z.number().int().positive(),
      variantId: Uuid,
      productId: Uuid,
      unit: Unit,
      quantityScaled: Big,
      receivedScaled: Big,
      batchId: Uuid.nullable(),
      serialNumbers: z.array(z.string()),
      receivedSerials: z.array(z.string()),
      unitCostMinor: Big.nullable(),
      valueMinor: Big,
      valueReceivedMinor: Big,
    }),
  ),
});

export function toTransferProps(t: z.output<typeof TransferJson>): TransferProps {
  return {
    id: asId<'StockTransferId'>(t.id),
    organizationId: ids.org(t.organizationId),
    number: t.number,
    fromLocationId: ids.location(t.fromLocationId),
    toLocationId: ids.location(t.toLocationId),
    status: t.status,
    notes: t.notes,
    currency: t.currency,
    lines: t.lines.map((l): TransferLine => ({
      id: asId<'StockTransferLineId'>(l.id),
      lineNo: l.lineNo,
      variantId: ids.variant(l.variantId),
      productId: ids.product(l.productId),
      unit: l.unit,
      quantity: l.quantityScaled,
      received: l.receivedScaled,
      batchId: ids.batch(l.batchId),
      serialNumbers: l.serialNumbers,
      receivedSerials: l.receivedSerials,
      unitCost: l.unitCostMinor,
      value: l.valueMinor,
      valueReceived: l.valueReceivedMinor,
    })),
    dispatchedAt: t.dispatchedAt,
    dispatchedBy: t.dispatchedBy === null ? null : asId<'UserId'>(t.dispatchedBy),
    receivedAt: t.receivedAt,
    cancelledAt: t.cancelledAt,
    cancelReason: t.cancelReason,
    version: t.version,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    createdBy: t.createdBy === null ? null : asId<'UserId'>(t.createdBy),
  };
}

export const TransferOutcomeJson = z.object({
  transfer: TransferJson,
  replayed: z.boolean(),
  alerts: z.array(AlertJson),
});

/** Keyset pages: the SQL function hands back the next cursor (exact timestamps, as text). */
export function pageJson<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    nextCursor: z.record(z.string(), z.unknown()).nullable(),
  });
}
