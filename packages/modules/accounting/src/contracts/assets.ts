import { z } from 'zod';
import {
  DEPRECIATION_METHODS,
  FIXED_ASSET_STATUSES,
  MAX_ASSET_LIFE_YEARS,
} from '../domain/fixed-asset';
import { BasisPointsSchema, IsoDateSchema, MoneyDtoSchema, UuidSchema } from './common';
import { JournalDtoSchema } from './journals';

export const FixedAssetDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  name: z.string(),
  assetAccountId: UuidSchema,
  depreciationAccountId: UuidSchema,
  accumulatedAccountId: UuidSchema,
  cost: MoneyDtoSchema,
  salvage: MoneyDtoSchema,
  purchaseDate: IsoDateSchema,
  method: z.enum(DEPRECIATION_METHODS),
  lifeYears: z.number().int(),
  rateBasisPoints: BasisPointsSchema.nullable(),
  status: z.enum(FIXED_ASSET_STATUSES),
  disposedAt: IsoDateSchema.nullable(),
  disposalValue: MoneyDtoSchema.nullable(),
  version: z.number().int(),
});
export type FixedAssetDto = z.infer<typeof FixedAssetDtoSchema>;

export const ScheduleEntryDtoSchema = z.object({
  periodStart: IsoDateSchema,
  periodEnd: IsoDateSchema,
  fiscalYearLabel: z.string(),
  openingBookValue: MoneyDtoSchema,
  depreciation: MoneyDtoSchema,
  closingBookValue: MoneyDtoSchema,
  /** Set once the month's depreciation has been posted. */
  journalId: UuidSchema.nullable(),
});
export type ScheduleEntryDto = z.infer<typeof ScheduleEntryDtoSchema>;

export const AddFixedAssetInputSchema = z.object({
  name: z.string().min(1).max(120),
  assetAccountId: UuidSchema.nullable().default(null),
  depreciationAccountId: UuidSchema.nullable().default(null),
  accumulatedAccountId: UuidSchema.nullable().default(null),
  cost: MoneyDtoSchema,
  salvage: MoneyDtoSchema.optional(),
  purchaseDate: IsoDateSchema,
  method: z.enum(DEPRECIATION_METHODS),
  lifeYears: z.number().int().min(1).max(MAX_ASSET_LIFE_YEARS),
  rateBasisPoints: BasisPointsSchema.nullable().default(null),
  /** Post the purchase from this bank account; omit when the vendor bill already did. */
  paidFromBankAccountId: UuidSchema.nullable().default(null),
});
export type AddFixedAssetInput = z.input<typeof AddFixedAssetInputSchema>;

export const RunDepreciationInputSchema = z.object({
  asOf: IsoDateSchema.optional(),
  assetId: UuidSchema.optional(),
});
export type RunDepreciationInput = z.input<typeof RunDepreciationInputSchema>;

export const RunDepreciationOutputSchema = z.object({
  posted: z.array(
    z.object({ assetId: UuidSchema, periodStart: IsoDateSchema, journal: JournalDtoSchema }),
  ),
  skipped: z.number().int(),
});
export type RunDepreciationOutput = z.infer<typeof RunDepreciationOutputSchema>;

export const FixedAssetIdInputSchema = z.object({ assetId: UuidSchema });
export type FixedAssetIdInput = z.input<typeof FixedAssetIdInputSchema>;

export const DepreciationScheduleDtoSchema = z.object({
  asset: FixedAssetDtoSchema,
  schedule: z.array(ScheduleEntryDtoSchema),
});
export type DepreciationScheduleDto = z.infer<typeof DepreciationScheduleDtoSchema>;

export const DisposeFixedAssetInputSchema = z.object({
  assetId: UuidSchema,
  expectedVersion: z.number().int().positive().optional(),
  disposedAt: IsoDateSchema,
  /** Sale or scrap value; null writes the asset off. */
  proceeds: MoneyDtoSchema.nullable().default(null),
  /** Where the proceeds went; required when they are positive. */
  proceedsBankAccountId: UuidSchema.nullable().default(null),
});
export type DisposeFixedAssetInput = z.input<typeof DisposeFixedAssetInputSchema>;

export const DisposeFixedAssetOutputSchema = z.object({
  asset: FixedAssetDtoSchema,
  journal: JournalDtoSchema,
});
export type DisposeFixedAssetOutput = z.infer<typeof DisposeFixedAssetOutputSchema>;
