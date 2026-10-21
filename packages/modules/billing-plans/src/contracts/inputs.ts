import { z } from 'zod';
import { DEFAULT_GRACE_DAYS } from '../domain/billing-cycle';
import { PLAN_CODE_PATTERN } from '../domain/plan';
import {
  BillingCycleSchema,
  EntitlementTargetSchema,
  FeatureKeySchema,
  LimitKeySchema,
  MoneyDtoSchema,
  PlanLimitsDtoSchema,
} from './schemas';

export const PlanCodeSchema = z.string().regex(PLAN_CODE_PATTERN, 'plan code');

export const StartSubscriptionInputSchema = z.object({
  /** Defaults to the organization in the actor context. */
  organizationId: z.uuid().optional(),
  planCode: PlanCodeSchema,
  trialPlanCode: PlanCodeSchema.nullable().optional(),
  billingCycle: BillingCycleSchema.default('month'),
});
export type StartSubscriptionInput = z.input<typeof StartSubscriptionInputSchema>;

export const ChangePlanInputSchema = z.object({
  planCode: PlanCodeSchema,
  immediate: z.boolean().default(false),
  expectedVersion: z.number().int().min(1).optional(),
});
export type ChangePlanInput = z.input<typeof ChangePlanInputSchema>;

export const PreviewPlanChangeInputSchema = z.object({
  planCode: PlanCodeSchema,
  immediate: z.boolean().default(false),
});
export type PreviewPlanChangeInput = z.input<typeof PreviewPlanChangeInputSchema>;

export const CancelSubscriptionInputSchema = z.object({
  expectedVersion: z.number().int().min(1).optional(),
});
export type CancelSubscriptionInput = z.input<typeof CancelSubscriptionInputSchema>;

export const RenewSubscriptionInputSchema = z.object({ subscriptionId: z.uuid() });
export type RenewSubscriptionInput = z.input<typeof RenewSubscriptionInputSchema>;

export const RunDueRenewalsInputSchema = z.object({
  limit: z.number().int().min(1).max(1000).default(100),
});
export type RunDueRenewalsInput = z.input<typeof RunDueRenewalsInputSchema>;

export const MarkPastDueInputSchema = z.object({
  organizationId: z.uuid(),
  graceDays: z.number().int().min(0).max(90).default(DEFAULT_GRACE_DAYS),
  reason: z.string().max(500).optional(),
});
export type MarkPastDueInput = z.input<typeof MarkPastDueInputSchema>;

export const RecoverFromDunningInputSchema = z.object({ organizationId: z.uuid() });
export type RecoverFromDunningInput = z.input<typeof RecoverFromDunningInputSchema>;

export const RecordPlatformPaymentInputSchema = z.object({
  organizationId: z.uuid(),
  paymentId: z.uuid(),
  /** `invoice` settles that invoice; `subscription` settles its oldest due invoice. */
  referenceType: z.enum(['invoice', 'subscription']),
  referenceId: z.uuid(),
  amount: MoneyDtoSchema,
  paidAt: z.iso.datetime({ offset: true }),
});
export type RecordPlatformPaymentInput = z.input<typeof RecordPlatformPaymentInputSchema>;

export const ListBillingInvoicesInputSchema = z.object({
  limit: z.number().int().min(1).max(100).default(25),
});
export type ListBillingInvoicesInput = z.input<typeof ListBillingInvoicesInputSchema>;

export const GetUpgradePromptInputSchema = EntitlementTargetSchema;
export type GetUpgradePromptInput = z.input<typeof GetUpgradePromptInputSchema>;

export const AdminUpdatePlanInputSchema = z.object({
  code: PlanCodeSchema,
  name: z.string().min(2).max(80),
  description: z.string().max(500).nullable().default(null),
  priceMonth: MoneyDtoSchema,
  priceYear: MoneyDtoSchema,
  trialDays: z.number().int().min(0).max(365).default(0),
  features: z.array(FeatureKeySchema),
  limits: PlanLimitsDtoSchema,
  isPublic: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
  /** Null creates the plan; a number updates it with an optimistic concurrency check. */
  expectedVersion: z.number().int().min(1).nullable().default(null),
});
export type AdminUpdatePlanInput = z.input<typeof AdminUpdatePlanInputSchema>;

export const AdminOverrideSubscriptionInputSchema = z.object({
  organizationId: z.uuid(),
  planCode: PlanCodeSchema,
  reason: z.string().min(3).max(500),
  billingCycle: BillingCycleSchema.nullable().default(null),
});
export type AdminOverrideSubscriptionInput = z.input<typeof AdminOverrideSubscriptionInputSchema>;

export const ReportLimitReachedInputSchema = z.object({
  limitKey: LimitKeySchema,
  limit: z.number().int().min(0),
  used: z.number().int().min(0),
});
export type ReportLimitReachedInput = z.input<typeof ReportLimitReachedInputSchema>;
