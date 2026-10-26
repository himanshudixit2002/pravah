import { z } from 'zod';
import { PAYMENT_METHODS, PURCHASING_LIMITS, RECURRENCE_FREQUENCIES } from '../domain/types';
import {
  ExpectedVersionSchema,
  IdempotencyKeySchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  MoneyDtoSchema,
  MoneyInputSchema,
  RateBasisPointsSchema,
  ReferenceSchema,
  StateCodeSchema,
  TaxBreakupDtoSchema,
  TextSchema,
  TotalsDtoSchema,
  UuidSchema,
  pageInputShape,
  pageSchema,
} from './common';

export const CategoryKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,39}$/, 'lowercase letters, digits and _');

/** The money facts an expense and a recurring template share. */
const spendFields = {
  categoryKey: CategoryKeySchema,
  description: TextSchema,
  vendorId: UuidSchema.nullable().optional(),
  branchId: UuidSchema.nullable().optional(),
  amount: MoneyInputSchema,
  /** The amount already contains the GST (a shop receipt); otherwise GST is added on top. */
  amountIncludesTax: z.boolean().optional(),
  taxRateBasisPoints: RateBasisPointsSchema.optional(),
  /** The supplier's GST state when it differs from the business (IGST); defaults to the vendor's. */
  supplierStateCode: StateCodeSchema.optional(),
  method: z.enum(PAYMENT_METHODS),
  /** Accounting bank or ledger account it was paid from; omitted or null means cash. */
  paidFromAccountId: UuidSchema.nullable().optional(),
};

export const RecordExpenseInputSchema = z.object({
  ...spendFields,
  payeeName: z.string().trim().max(PURCHASING_LIMITS.maxNameLength).nullable().optional(),
  at: IsoDateTimeSchema.optional(),
  reference: ReferenceSchema.nullable().optional(),
  /** The receipt photo uploaded through the files module. */
  receiptFileId: UuidSchema.nullable().optional(),
  idempotencyKey: IdempotencyKeySchema.optional(),
});
export type RecordExpenseInput = z.input<typeof RecordExpenseInputSchema>;

export const CreateExpenseCategoryInputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  key: CategoryKeySchema.optional(),
});
export type CreateExpenseCategoryInput = z.input<typeof CreateExpenseCategoryInputSchema>;

export const CreateRecurringExpenseInputSchema = z.object({
  name: z.string().trim().min(2).max(PURCHASING_LIMITS.maxNameLength),
  ...spendFields,
  frequency: z.enum(RECURRENCE_FREQUENCIES),
  startOn: IsoDateSchema,
  endOn: IsoDateSchema.nullable().optional(),
});
export type CreateRecurringExpenseInput = z.input<typeof CreateRecurringExpenseInputSchema>;

export const SetRecurringExpenseActiveInputSchema = z.object({
  recurringExpenseId: UuidSchema,
  expectedVersion: ExpectedVersionSchema,
  isActive: z.boolean(),
});
export type SetRecurringExpenseActiveInput = z.input<typeof SetRecurringExpenseActiveInputSchema>;

export const RunRecurringExpensesInputSchema = z.object({
  /** Defaults to each organization's local today. */
  asOf: IsoDateSchema.optional(),
  limit: z.number().int().min(1).max(PURCHASING_LIMITS.maxBatchSize).optional(),
});
export type RunRecurringExpensesInput = z.input<typeof RunRecurringExpensesInputSchema>;

export const ListExpensesInputSchema = z.object({
  categoryKey: CategoryKeySchema.nullable().optional(),
  vendorId: UuidSchema.nullable().optional(),
  from: IsoDateTimeSchema.nullable().optional(),
  to: IsoDateTimeSchema.nullable().optional(),
  ...pageInputShape,
});
export type ListExpensesInput = z.input<typeof ListExpensesInputSchema>;

export const GetExpenseSummaryInputSchema = z.object({
  from: IsoDateTimeSchema,
  to: IsoDateTimeSchema,
});
export type GetExpenseSummaryInput = z.input<typeof GetExpenseSummaryInputSchema>;

export const ExpenseDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  number: z.string().nullable(),
  categoryKey: z.string(),
  description: z.string(),
  vendorId: UuidSchema.nullable(),
  payeeName: z.string().nullable(),
  branchId: UuidSchema.nullable(),
  at: IsoDateTimeSchema,
  currency: z.string(),
  taxRateBasisPoints: z.number().int(),
  totals: TotalsDtoSchema,
  taxBreakup: z.array(TaxBreakupDtoSchema),
  method: z.enum(PAYMENT_METHODS),
  paidFromAccountId: UuidSchema.nullable(),
  reference: z.string().nullable(),
  receiptFileId: UuidSchema.nullable(),
  recurringExpenseId: UuidSchema.nullable(),
  occurrenceOn: IsoDateSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type ExpenseDto = z.infer<typeof ExpenseDtoSchema>;
export const ExpensePageDtoSchema = pageSchema(ExpenseDtoSchema);
export type ExpensePageDto = z.infer<typeof ExpensePageDtoSchema>;

export const ExpenseCategoryDtoSchema = z.object({
  id: UuidSchema,
  key: z.string(),
  name: z.string(),
  isSystem: z.boolean(),
  isActive: z.boolean(),
});
export type ExpenseCategoryDto = z.infer<typeof ExpenseCategoryDtoSchema>;

export const ExpenseSummaryDtoSchema = z.object({
  from: IsoDateTimeSchema,
  to: IsoDateTimeSchema,
  categories: z.array(
    z.object({
      categoryKey: z.string(),
      count: z.number().int(),
      amount: MoneyDtoSchema,
      taxAmount: MoneyDtoSchema,
      total: MoneyDtoSchema,
    }),
  ),
});
export type ExpenseSummaryDto = z.infer<typeof ExpenseSummaryDtoSchema>;

export const RecurringExpenseDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  name: z.string(),
  categoryKey: z.string(),
  description: z.string(),
  vendorId: UuidSchema.nullable(),
  branchId: UuidSchema.nullable(),
  currency: z.string(),
  taxRateBasisPoints: z.number().int(),
  totals: TotalsDtoSchema,
  method: z.enum(PAYMENT_METHODS),
  paidFromAccountId: UuidSchema.nullable(),
  frequency: z.enum(RECURRENCE_FREQUENCIES),
  startOn: IsoDateSchema,
  endOn: IsoDateSchema.nullable(),
  occurrencesRun: z.number().int(),
  nextRunOn: IsoDateSchema.nullable(),
  lastRunOn: IsoDateSchema.nullable(),
  isActive: z.boolean(),
  version: z.number().int(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type RecurringExpenseDto = z.infer<typeof RecurringExpenseDtoSchema>;

export const RecurringRunDtoSchema = z.object({
  recurringExpenseId: UuidSchema,
  occurrenceOn: IsoDateSchema,
  expense: ExpenseDtoSchema,
});
export type RecurringRunDto = z.infer<typeof RecurringRunDtoSchema>;
