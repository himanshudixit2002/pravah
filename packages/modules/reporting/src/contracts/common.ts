import { z } from 'zod';
import { parseLocalDate, unsafeLocalDate } from '../domain/local-date';
import { PERIODS } from '../domain/period';

/** Shared building blocks. Money is minor units as an integer string plus an ISO code. */
export const UuidSchema = z.uuid();

/** A `YYYY-MM-DD` calendar date; parses to the domain's branded `LocalDate`. */
export const LocalDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD')
  .refine((value) => parseLocalDate(value) !== null, 'not a calendar date')
  .transform((value) => unsafeLocalDate(value));

export const IntegerStringSchema = z.string().regex(/^-?\d+$/, 'an integer as a string');

export const MoneyDtoSchema = z.object({
  amount: IntegerStringSchema,
  currency: z.string().length(3),
});
export type MoneyDto = z.infer<typeof MoneyDtoSchema>;

export const QuantityDtoSchema = z.object({ scaled: IntegerStringSchema, unit: z.string().min(1) });
export type QuantityDto = z.infer<typeof QuantityDtoSchema>;

/** Basis points as an integer string (1% = "100"); `null` where a ratio is undefined. */
export const BasisPointsDtoSchema = IntegerStringSchema.nullable();

export const PeriodSchema = z.enum(PERIODS);

export const DayRangeDtoSchema = z.object({ from: LocalDateSchema, to: LocalDateSchema });
export type DayRangeDto = z.infer<typeof DayRangeDtoSchema>;

/** `null` or absent: every branch the member may see. */
export const BranchFilterSchema = UuidSchema.nullish();

/** A period, or an explicit range that wins when both ends are given. */
export const RangeInputShape = {
  period: PeriodSchema.optional(),
  from: LocalDateSchema.optional(),
  to: LocalDateSchema.optional(),
};

export const IsoInstantSchema = z.iso.datetime({ offset: true });
