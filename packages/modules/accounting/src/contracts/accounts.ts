import { z } from 'zod';
import { CHART_TEMPLATE_KEYS } from '../domain/chart-templates';
import { AccountTypeSchema, CurrencySchema, NormalBalanceSchema, UuidSchema } from './common';

export const AccountDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  code: z.string(),
  name: z.string(),
  type: AccountTypeSchema,
  groupKey: z.string(),
  parentId: UuidSchema.nullable(),
  isSystem: z.boolean(),
  systemKey: z.string().nullable(),
  normalBalance: NormalBalanceSchema,
  isBank: z.boolean(),
  isCash: z.boolean(),
  currency: z.string(),
  isActive: z.boolean(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AccountDto = z.infer<typeof AccountDtoSchema>;

export const InitializeChartInputSchema = z.object({
  templateKey: z.enum(CHART_TEMPLATE_KEYS).optional(),
});
export type InitializeChartInput = z.infer<typeof InitializeChartInputSchema>;

export const InitializeChartOutputSchema = z.object({
  templateKey: z.enum(CHART_TEMPLATE_KEYS),
  created: z.number().int(),
  accounts: z.array(AccountDtoSchema),
});
export type InitializeChartOutput = z.infer<typeof InitializeChartOutputSchema>;

export const CreateAccountInputSchema = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(2).max(120),
  type: AccountTypeSchema,
  groupKey: z.string().min(2).max(64),
  parentId: UuidSchema.nullable().default(null),
  normalBalance: NormalBalanceSchema.optional(),
  isBank: z.boolean().default(false),
  isCash: z.boolean().default(false),
  currency: CurrencySchema.default('INR'),
  /** Maps a purchasing expense category to this account: `expense_<category key>`. */
  systemKey: z
    .string()
    .regex(/^expense_[a-z0-9][a-z0-9_]{0,55}$/)
    .nullable()
    .default(null),
});
export type CreateAccountInput = z.input<typeof CreateAccountInputSchema>;

export const UpdateAccountInputSchema = z.object({
  accountId: UuidSchema,
  expectedVersion: z.number().int().positive(),
  name: z.string().min(2).max(120).optional(),
  groupKey: z.string().min(2).max(64).optional(),
  parentId: UuidSchema.nullable().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateAccountInput = z.input<typeof UpdateAccountInputSchema>;

export const ListAccountsInputSchema = z.object({
  includeInactive: z.boolean().default(false),
  type: AccountTypeSchema.optional(),
});
export type ListAccountsInput = z.input<typeof ListAccountsInputSchema>;
