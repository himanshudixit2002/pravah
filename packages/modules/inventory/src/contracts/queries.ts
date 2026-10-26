import { z } from 'zod';
import {
  INVENTORY_LIMITS,
  MOVEMENT_TYPES,
  REFERENCE_TYPES,
  VALUATION_METHODS,
} from '../domain/types';
import { CursorSchema, IsoDateTimeSchema, LimitSchema, UuidSchema } from './common';

export const GetStockLevelsInputSchema = z.object({
  locationId: UuidSchema.optional(),
  /** Matches product name, variant name, SKU or barcode. */
  search: z.string().trim().min(1).max(100).optional(),
  lowOnly: z.boolean().optional(),
  variantIds: z.array(UuidSchema).min(1).max(INVENTORY_LIMITS.maxLookupIds).optional(),
  limit: LimitSchema.optional(),
  cursor: CursorSchema.optional(),
});
export type GetStockLevelsInput = z.input<typeof GetStockLevelsInputSchema>;

export const GetMovementsInputSchema = z
  .object({
    locationId: UuidSchema.optional(),
    variantId: UuidSchema.optional(),
    type: z.enum(MOVEMENT_TYPES).optional(),
    referenceType: z.enum(REFERENCE_TYPES).optional(),
    referenceId: UuidSchema.optional(),
    batchId: UuidSchema.optional(),
    from: IsoDateTimeSchema.optional(),
    to: IsoDateTimeSchema.optional(),
    limit: LimitSchema.optional(),
    cursor: CursorSchema.optional(),
  })
  .refine(
    (q) => (q.referenceType === undefined) === (q.referenceId === undefined),
    'filter by referenceType and referenceId together',
  );
export type GetMovementsInput = z.input<typeof GetMovementsInputSchema>;

export const GetValuationReportInputSchema = z.object({ locationId: UuidSchema.optional() });
export type GetValuationReportInput = z.input<typeof GetValuationReportInputSchema>;

export const GetExpiringBatchesInputSchema = z.object({
  /** Days ahead; omitted uses the organization's `expiryAlertDays`. Expired lots always show. */
  days: z.number().int().min(0).max(INVENTORY_LIMITS.maxReportDays).optional(),
  locationId: UuidSchema.optional(),
});
export type GetExpiringBatchesInput = z.input<typeof GetExpiringBatchesInputSchema>;

export const LookupSerialInputSchema = z.object({
  serial: z.string().trim().min(1).max(INVENTORY_LIMITS.maxSerialLength),
});
export type LookupSerialInput = z.input<typeof LookupSerialInputSchema>;

export const ListLowStockInputSchema = z.object({ locationId: UuidSchema.optional() });
export type ListLowStockInput = z.input<typeof ListLowStockInputSchema>;

export const PublicAvailabilityInputSchema = z.object({
  organizationId: UuidSchema,
  variantIds: z.array(UuidSchema).min(1).max(INVENTORY_LIMITS.maxLookupIds),
});
export type PublicAvailabilityInput = z.input<typeof PublicAvailabilityInputSchema>;

export const UpdateInventorySettingsInputSchema = z.object({
  valuationMethod: z.enum(VALUATION_METHODS).optional(),
  allowNegativeStock: z.boolean().optional(),
  expiryAlertDays: z.number().int().min(1).max(INVENTORY_LIMITS.maxExpiryAlertDays).optional(),
  /** 0 when the organization has never saved inventory settings. */
  expectedVersion: z.number().int().min(0),
});
export type UpdateInventorySettingsInput = z.input<typeof UpdateInventorySettingsInputSchema>;
