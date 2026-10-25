import { z } from 'zod';
import { FISCAL_YEAR_STATUSES, PERIOD_STATUSES } from '../domain/period';
import { IsoDateSchema, UuidSchema } from './common';
import { JournalDtoSchema } from './journals';

export const FiscalYearDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  label: z.string(),
  startDate: IsoDateSchema,
  endDate: IsoDateSchema,
  status: z.enum(FISCAL_YEAR_STATUSES),
  closedAt: z.string().nullable(),
  closingJournalId: UuidSchema.nullable(),
  version: z.number().int(),
});
export type FiscalYearDto = z.infer<typeof FiscalYearDtoSchema>;

export const PeriodDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  fiscalYearId: UuidSchema,
  startDate: IsoDateSchema,
  endDate: IsoDateSchema,
  status: z.enum(PERIOD_STATUSES),
  lockedBy: UuidSchema.nullable(),
  lockedAt: z.string().nullable(),
  version: z.number().int(),
});
export type PeriodDto = z.infer<typeof PeriodDtoSchema>;

export const LockPeriodInputSchema = z.object({ periodId: UuidSchema });
export type LockPeriodInput = z.input<typeof LockPeriodInputSchema>;

export const CloseFiscalYearInputSchema = z.object({ fiscalYearId: UuidSchema });
export type CloseFiscalYearInput = z.input<typeof CloseFiscalYearInputSchema>;

export const CloseFiscalYearOutputSchema = z.object({
  fiscalYear: FiscalYearDtoSchema,
  closingJournal: JournalDtoSchema.nullable(),
  nextFiscalYear: FiscalYearDtoSchema,
});
export type CloseFiscalYearOutput = z.infer<typeof CloseFiscalYearOutputSchema>;

export const ListPeriodsInputSchema = z.object({ fiscalYearId: UuidSchema.optional() });
export type ListPeriodsInput = z.input<typeof ListPeriodsInputSchema>;

/** Ensures the fiscal year for a date exists (used by the UI before showing a period picker). */
export const EnsurePeriodInputSchema = z.object({ date: IsoDateSchema });
export type EnsurePeriodInput = z.input<typeof EnsurePeriodInputSchema>;
