import { z } from 'zod';
import { type HsnEntry } from '../domain/hsn';
import { type RateScheduleEntry } from '../domain/rate-schedule';
import { BasisPointsSchema, HsnCodeSchema, IsoDateSchema } from './common';

export const ListTaxRatesInputSchema = z.object({
  /** Exact code or prefix; omitted lists every entry. */
  hsnSac: HsnCodeSchema.optional(),
  /** Only rates effective on this date (ISO date-time, interpreted in the business time zone). */
  onDate: z.iso.datetime({ offset: true }).optional(),
  includeExpired: z.boolean().default(false),
});
export type ListTaxRatesInput = z.input<typeof ListTaxRatesInputSchema>;

export const TaxRateDtoSchema = z.object({
  id: z.string(),
  hsnSac: z.string(),
  rateBasisPoints: z.number().int(),
  cessBasisPoints: z.number().int(),
  effectiveFrom: IsoDateSchema,
  effectiveTo: IsoDateSchema.nullable(),
  description: z.string().nullable(),
  isService: z.boolean(),
});
export type TaxRateDto = z.infer<typeof TaxRateDtoSchema>;

export const ListTaxRatesOutputSchema = z.object({
  rates: z.array(TaxRateDtoSchema),
  /** The combined slabs the regime knows, for pickers. */
  standardSlabsBasisPoints: z.array(z.number().int()),
});
export type ListTaxRatesOutput = z.infer<typeof ListTaxRatesOutputSchema>;

export const SuggestHsnInputSchema = z.object({
  query: z.string().max(100),
  limit: z.number().int().min(1).max(50).default(10),
});
export type SuggestHsnInput = z.input<typeof SuggestHsnInputSchema>;

export const HsnEntryDtoSchema = z.object({
  code: z.string(),
  description: z.string(),
  defaultRateBasisPoints: z.number().int(),
  defaultCessBasisPoints: z.number().int(),
  isService: z.boolean(),
  chapter: z.string(),
});
export type HsnEntryDto = z.infer<typeof HsnEntryDtoSchema>;

export const RateScheduleEntryInputSchema = z.object({
  /** Omitted for new entries; present to replace one. */
  id: z.uuid().optional(),
  hsnSac: HsnCodeSchema,
  rateBasisPoints: BasisPointsSchema,
  cessBasisPoints: BasisPointsSchema.default(0),
  effectiveFrom: IsoDateSchema,
  effectiveTo: IsoDateSchema.nullable().default(null),
  description: z.string().max(200).nullable().default(null),
});

export const AdminUpdateRateScheduleInputSchema = z.object({
  entries: z.array(RateScheduleEntryInputSchema).min(1).max(200),
  /** Close the currently open entry of each code the day before the new one starts. */
  closePrevious: z.boolean().default(true),
});
export type AdminUpdateRateScheduleInput = z.input<typeof AdminUpdateRateScheduleInputSchema>;

export function toTaxRateDto(entry: RateScheduleEntry): TaxRateDto {
  return {
    id: entry.id,
    hsnSac: entry.hsnSac,
    rateBasisPoints: Number(entry.rateBasisPoints),
    cessBasisPoints: Number(entry.cessBasisPoints),
    effectiveFrom: entry.effectiveFrom,
    effectiveTo: entry.effectiveTo,
    description: entry.description,
    isService: entry.isService,
  };
}

export function toHsnEntryDto(entry: HsnEntry): HsnEntryDto {
  return {
    code: entry.code,
    description: entry.description,
    defaultRateBasisPoints: Number(entry.defaultRateBasisPoints),
    defaultCessBasisPoints: Number(entry.defaultCessBasisPoints),
    isService: entry.isService,
    chapter: entry.chapter,
  };
}
