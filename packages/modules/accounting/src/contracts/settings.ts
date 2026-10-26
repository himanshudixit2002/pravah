import { z } from 'zod';
import { CurrencySchema, MoneyDtoSchema, UuidSchema } from './common';

export const AccountingSettingsDtoSchema = z.object({
  organizationId: UuidSchema,
  organizationName: z.string(),
  fiscalYearStartMonth: z.number().int().min(1).max(12),
  currency: CurrencySchema,
  timeZone: z.string(),
  businessType: z.string(),
  requireJournalApproval: z.boolean(),
  loyaltyPointValue: MoneyDtoSchema,
  /** 0 while the organisation runs on the defaults. */
  policyVersion: z.number().int().nonnegative(),
});
export type AccountingSettingsDto = z.infer<typeof AccountingSettingsDtoSchema>;

export const UpdateAccountingPolicyInputSchema = z.object({
  expectedVersion: z.number().int().nonnegative(),
  requireJournalApproval: z.boolean(),
  loyaltyPointValue: MoneyDtoSchema,
});
export type UpdateAccountingPolicyInput = z.input<typeof UpdateAccountingPolicyInputSchema>;
