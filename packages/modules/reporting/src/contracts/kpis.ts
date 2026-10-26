import { z } from 'zod';
import { KPI_KEYS, KPI_UNAVAILABLE_REASONS } from '../domain/kpi';
import {
  BasisPointsDtoSchema,
  BranchFilterSchema,
  DayRangeDtoSchema,
  IntegerStringSchema,
  IsoInstantSchema,
  LocalDateSchema,
  PeriodSchema,
} from './common';

export const GetDashboardKpisInputSchema = z.object({
  period: PeriodSchema,
  branchId: BranchFilterSchema,
  /** Defaults to today in the reporting timezone. */
  asOf: LocalDateSchema.optional(),
});
export type GetDashboardKpisInput = z.input<typeof GetDashboardKpisInputSchema>;

/**
 * One KPI card. `value`, `previous` and the sparkline are minor units for money cards (in
 * `currency`) and plain counts for count cards, always as integer strings.
 */
export const KpiCardDtoSchema = z.object({
  key: z.enum(KPI_KEYS),
  unit: z.enum(['money', 'count']),
  currency: z.string().length(3).nullable(),
  value: IntegerStringSchema.nullable(),
  previous: IntegerStringSchema.nullable(),
  deltaBasisPoints: BasisPointsDtoSchema,
  direction: z.enum(['up', 'down', 'flat', 'new']).nullable(),
  sparkline: z.array(IntegerStringSchema),
  unavailableReason: z.enum(KPI_UNAVAILABLE_REASONS).nullable(),
});
export type KpiCardDto = z.infer<typeof KpiCardDtoSchema>;

export const DashboardKpisDtoSchema = z.object({
  period: PeriodSchema,
  branchId: z.uuid().nullable(),
  currency: z.string().length(3),
  current: DayRangeDtoSchema,
  previous: DayRangeDtoSchema,
  cards: z.array(KpiCardDtoSchema),
  generatedAt: IsoInstantSchema,
});
export type DashboardKpisDto = z.infer<typeof DashboardKpisDtoSchema>;
