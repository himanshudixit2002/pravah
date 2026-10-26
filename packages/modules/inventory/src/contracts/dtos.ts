import { z } from 'zod';
import {
  ISSUE_REFERENCE_TYPES,
  MOVEMENT_TYPES,
  RECEIPT_REFERENCE_TYPES,
  RESERVATION_REFERENCE_TYPES,
  RESERVATION_STATUSES,
  RETURN_REFERENCE_TYPES,
  SERIAL_STATUSES,
  VALUATION_METHODS,
} from '../domain/types';
import { IsoDateSchema, IsoDateTimeSchema, MoneyDtoSchema, UuidSchema } from './common';

/** Quantities in outputs are decimal strings in `unit` ("12.5"); negative stock shows a minus. */
const Decimal = z.string().regex(/^-?\d+(?:\.\d{1,3})?$/);
const Reference = z.object({ type: z.string(), id: UuidSchema });

export const StockLevelDtoSchema = z.object({
  variantId: UuidSchema,
  productId: UuidSchema,
  locationId: UuidSchema,
  productName: z.string(),
  variantName: z.string().nullable(),
  sku: z.string().nullable(),
  barcode: z.string().nullable(),
  unit: z.string(),
  onHand: Decimal,
  reserved: Decimal,
  available: Decimal,
  incoming: Decimal,
  value: MoneyDtoSchema,
  averageCost: MoneyDtoSchema,
  reorderLevel: Decimal.nullable(),
  reorderLevelOverride: Decimal.nullable(),
  isLow: z.boolean(),
  updatedAt: IsoDateTimeSchema,
});
export type StockLevelDto = z.infer<typeof StockLevelDtoSchema>;

export const MovementDtoSchema = z.object({
  id: UuidSchema,
  locationId: UuidSchema,
  variantId: UuidSchema,
  productId: UuidSchema,
  type: z.enum(MOVEMENT_TYPES),
  quantity: Decimal,
  unit: z.string(),
  unitCost: MoneyDtoSchema,
  totalCost: MoneyDtoSchema,
  reason: z.string().nullable(),
  reference: Reference.nullable(),
  related: Reference.nullable(),
  batchId: UuidSchema.nullable(),
  serialNumbers: z.array(z.string()),
  occurredAt: IsoDateTimeSchema,
  createdBy: UuidSchema.nullable(),
});
export type MovementDto = z.infer<typeof MovementDtoSchema>;

const AllocationDto = z.object({
  batchId: UuidSchema.nullable(),
  quantity: Decimal,
  totalCost: MoneyDtoSchema,
  movementId: UuidSchema,
});

export const IssueResultDtoSchema = z.object({
  reference: z.object({ type: z.enum(ISSUE_REFERENCE_TYPES), id: UuidSchema }),
  locationId: UuidSchema,
  replayed: z.boolean(),
  lines: z.array(
    z.object({
      variantId: UuidSchema,
      productId: UuidSchema,
      unit: z.string(),
      quantity: Decimal,
      tracked: z.boolean(),
      unitCost: MoneyDtoSchema,
      totalCost: MoneyDtoSchema,
      allocations: z.array(AllocationDto),
    }),
  ),
  totalCost: MoneyDtoSchema,
});
export type IssueResultDto = z.infer<typeof IssueResultDtoSchema>;

export const ReceiveResultDtoSchema = z.object({
  reference: z.object({ type: z.enum(RECEIPT_REFERENCE_TYPES), id: UuidSchema }),
  locationId: UuidSchema,
  replayed: z.boolean(),
  lines: z.array(
    z.object({
      variantId: UuidSchema,
      productId: UuidSchema,
      unit: z.string(),
      quantity: Decimal,
      tracked: z.boolean(),
      unitCost: MoneyDtoSchema,
      totalCost: MoneyDtoSchema,
      batchId: UuidSchema.nullable(),
      movementId: UuidSchema.nullable(),
    }),
  ),
  totalCost: MoneyDtoSchema,
});
export type ReceiveResultDto = z.infer<typeof ReceiveResultDtoSchema>;

export const AdjustResultDtoSchema = z.object({
  adjustmentId: UuidSchema,
  locationId: UuidSchema,
  replayed: z.boolean(),
  reason: z.string(),
  movements: z.array(MovementDtoSchema),
});
export type AdjustResultDto = z.infer<typeof AdjustResultDtoSchema>;

export const ReservationResultDtoSchema = z.object({
  reference: z.object({ type: z.enum(RESERVATION_REFERENCE_TYPES), id: UuidSchema }),
  replayed: z.boolean(),
  lines: z.array(
    z.object({
      variantId: UuidSchema,
      productId: UuidSchema,
      locationId: UuidSchema,
      unit: z.string(),
      quantity: Decimal,
      status: z.enum(RESERVATION_STATUSES),
    }),
  ),
});
export type ReservationResultDto = z.infer<typeof ReservationResultDtoSchema>;

export const ReturnResultDtoSchema = z.object({
  reference: z.object({ type: z.enum(RETURN_REFERENCE_TYPES), id: UuidSchema }),
  original: z.object({ type: z.enum(ISSUE_REFERENCE_TYPES), id: UuidSchema }),
  replayed: z.boolean(),
  lines: z.array(
    z.object({
      variantId: UuidSchema,
      productId: UuidSchema,
      locationId: UuidSchema,
      unit: z.string(),
      quantity: Decimal,
      unitCost: MoneyDtoSchema,
      totalCost: MoneyDtoSchema,
      allocations: z.array(AllocationDto),
    }),
  ),
  totalCost: MoneyDtoSchema,
});
export type ReturnResultDto = z.infer<typeof ReturnResultDtoSchema>;

export const ValuationReportDtoSchema = z.object({
  method: z.enum(VALUATION_METHODS),
  locationId: UuidSchema.nullable(),
  rows: z.array(
    z.object({
      variantId: UuidSchema,
      productId: UuidSchema,
      locationId: UuidSchema,
      productName: z.string(),
      variantName: z.string().nullable(),
      sku: z.string().nullable(),
      unit: z.string(),
      onHand: Decimal,
      value: MoneyDtoSchema,
      averageCost: MoneyDtoSchema,
    }),
  ),
  totalValue: MoneyDtoSchema,
});
export type ValuationReportDto = z.infer<typeof ValuationReportDtoSchema>;

export const ExpiringBatchDtoSchema = z.object({
  batchId: UuidSchema,
  batchNumber: z.string(),
  variantId: UuidSchema,
  productId: UuidSchema,
  productName: z.string(),
  variantName: z.string().nullable(),
  locationId: UuidSchema,
  unit: z.string(),
  quantity: Decimal,
  expiryDate: IsoDateSchema,
  daysToExpiry: z.number().int(),
  isExpired: z.boolean(),
});
export type ExpiringBatchDto = z.infer<typeof ExpiringBatchDtoSchema>;

export const SerialDtoSchema = z.object({
  id: UuidSchema,
  serial: z.string(),
  variantId: UuidSchema,
  productId: UuidSchema,
  productName: z.string(),
  variantName: z.string().nullable(),
  status: z.enum(SERIAL_STATUSES),
  locationId: UuidSchema.nullable(),
  batchId: UuidSchema.nullable(),
  movementId: UuidSchema.nullable(),
  updatedAt: IsoDateTimeSchema,
});
export type SerialDto = z.infer<typeof SerialDtoSchema>;

export const LowStockAlertDtoSchema = z.object({
  id: UuidSchema,
  variantId: UuidSchema,
  productId: UuidSchema,
  locationId: UuidSchema,
  productName: z.string(),
  variantName: z.string().nullable(),
  sku: z.string().nullable(),
  unit: z.string(),
  onHand: Decimal,
  reorderLevel: Decimal.nullable(),
  onHandAtAlert: Decimal,
  reorderLevelAtAlert: Decimal,
  alertedAt: IsoDateTimeSchema,
});
export type LowStockAlertDto = z.infer<typeof LowStockAlertDtoSchema>;

export const InventorySettingsDtoSchema = z.object({
  valuationMethod: z.enum(VALUATION_METHODS),
  allowNegativeStock: z.boolean(),
  expiryAlertDays: z.number().int(),
  version: z.number().int().min(0),
});
export type InventorySettingsDto = z.infer<typeof InventorySettingsDtoSchema>;

export const AvailabilityDtoSchema = z.object({ variantId: UuidSchema, inStock: z.boolean() });
export type AvailabilityDto = z.infer<typeof AvailabilityDtoSchema>;

export const LowStockCheckResultDtoSchema = z.object({
  opened: z.number().int().min(0),
  cleared: z.number().int().min(0),
});
export type LowStockCheckResultDto = z.infer<typeof LowStockCheckResultDtoSchema>;
