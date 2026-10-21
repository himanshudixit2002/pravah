import { z } from 'zod';

/** Days are validated against the floors by the domain (`createRetentionPolicy`), not here. */
export const RetentionPolicyInputSchema = z.object({
  defaultDays: z.number().int().positive().optional(),
  financialDays: z.number().int().positive().optional(),
});
export type RetentionPolicyInput = z.infer<typeof RetentionPolicyInputSchema>;

export const PurgeExpiredAuditEntriesOutputSchema = z.object({
  deleted: z.number().int().nonnegative(),
  policy: z.object({ defaultDays: z.number().int(), financialDays: z.number().int() }),
});
export type PurgeExpiredAuditEntriesOutput = z.infer<typeof PurgeExpiredAuditEntriesOutputSchema>;
