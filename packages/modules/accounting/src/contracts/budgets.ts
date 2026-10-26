import { z } from 'zod';
import { MONTH_KEY_PATTERN } from '../domain/budget';
import { MoneyDtoSchema, UuidSchema } from './common';

export const MonthKeySchema = z.string().regex(MONTH_KEY_PATTERN, 'YYYY-MM');

export const BudgetDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  fiscalYearId: UuidSchema,
  accountId: UuidSchema,
  branchId: UuidSchema.nullable(),
  currency: z.string(),
  periodAmounts: z.array(z.object({ month: MonthKeySchema, amount: MoneyDtoSchema })),
  total: MoneyDtoSchema,
  version: z.number().int(),
});
export type BudgetDto = z.infer<typeof BudgetDtoSchema>;

export const SetBudgetInputSchema = z.object({
  fiscalYearId: UuidSchema,
  accountId: UuidSchema,
  branchId: UuidSchema.nullable().default(null),
  periodAmounts: z
    .array(z.object({ month: MonthKeySchema, amount: MoneyDtoSchema }))
    .min(1)
    .max(12),
});
export type SetBudgetInput = z.input<typeof SetBudgetInputSchema>;

export const ListBudgetsInputSchema = z.object({ fiscalYearId: UuidSchema });
export type ListBudgetsInput = z.input<typeof ListBudgetsInputSchema>;

export const BudgetVsActualInputSchema = z.object({
  fiscalYearId: UuidSchema,
  branchId: UuidSchema.nullable().default(null),
});
export type BudgetVsActualInput = z.input<typeof BudgetVsActualInputSchema>;

export const BudgetVsActualDtoSchema = z.object({
  fiscalYearId: UuidSchema,
  months: z.array(MonthKeySchema),
  rows: z.array(
    z.object({
      accountId: UuidSchema,
      code: z.string(),
      name: z.string(),
      months: z.array(
        z.object({
          month: MonthKeySchema,
          budget: MoneyDtoSchema,
          actual: MoneyDtoSchema,
          variance: MoneyDtoSchema,
        }),
      ),
      budget: MoneyDtoSchema,
      actual: MoneyDtoSchema,
      variance: MoneyDtoSchema,
    }),
  ),
});
export type BudgetVsActualDto = z.infer<typeof BudgetVsActualDtoSchema>;
