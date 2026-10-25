import { z } from 'zod';
import { ACCOUNT_TYPES, NORMAL_BALANCES } from '../domain/account';
import { TAX_TYPES } from '../domain/account-mapping';
import { parseIsoDate } from '../domain/dates';
import { PARTY_TYPES } from '../domain/journal-line';
import { JOURNAL_STATUSES } from '../domain/journal-status';

export const UuidSchema = z.uuid();
/** A real calendar date `YYYY-MM-DD` (2026-02-30 is refused here, not deep in a use case). */
export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD')
  .refine((value) => parseIsoDate(value) !== null, 'not a calendar date');
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const CurrencySchema = z
  .string()
  .length(3)
  .transform((c) => c.toUpperCase());

/** Money on the wire: integer minor units as a string plus the ISO code (CONVENTIONS section 5). */
export const MoneyDtoSchema = z.object({
  amount: z.string().regex(/^-?\d+$/, 'minor units as an integer string'),
  currency: CurrencySchema,
});
export type MoneyDto = z.infer<typeof MoneyDtoSchema>;

export const AccountTypeSchema = z.enum(ACCOUNT_TYPES);
export const NormalBalanceSchema = z.enum(NORMAL_BALANCES);
export const TaxTypeSchema = z.enum(TAX_TYPES);
export const PartyTypeSchema = z.enum(PARTY_TYPES);
export const JournalStatusSchema = z.enum(JOURNAL_STATUSES);
export const BasisPointsSchema = z.string().regex(/^-?\d+$/);

/** Use cases without parameters still take an input so every `execute` has the same shape. */
export const EmptyInputSchema = z.object({}).strict();
export type EmptyInput = z.infer<typeof EmptyInputSchema>;
