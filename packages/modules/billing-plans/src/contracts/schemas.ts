import { FEATURE_KEYS, LIMIT_KEYS } from '@pravah/kernel';
import { z } from 'zod';
import { BILLING_CYCLES } from '../domain/billing-cycle';
import { BILLING_INVOICE_STATUSES } from '../domain/billing-invoice';
import { SUBSCRIPTION_STATUSES } from '../domain/subscription-status';

/** Money crosses process boundaries as minor units in a string plus an ISO code (CONVENTIONS 5). */
export const MoneyDtoSchema = z.object({
  amount: z.string().regex(/^-?\d+$/, 'minor units as an integer string'),
  currency: z.string().length(3),
});
export type MoneyDto = z.infer<typeof MoneyDtoSchema>;

export const FeatureKeySchema = z.enum(FEATURE_KEYS);
export const LimitKeySchema = z.enum(LIMIT_KEYS);
export const BillingCycleSchema = z.enum(BILLING_CYCLES);
export const SubscriptionStatusSchema = z.enum(SUBSCRIPTION_STATUSES);
export const BillingInvoiceStatusSchema = z.enum(BILLING_INVOICE_STATUSES);
export const PlanLimitsDtoSchema = z.partialRecord(
  LimitKeySchema,
  z.number().int().min(0).nullable(),
);

export const PlanDtoSchema = z.object({
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  priceMonth: MoneyDtoSchema,
  priceYear: MoneyDtoSchema,
  trialDays: z.number().int().min(0),
  features: z.array(FeatureKeySchema),
  limits: PlanLimitsDtoSchema,
  isPublic: z.boolean(),
  sortOrder: z.number().int(),
  version: z.number().int().min(1),
});
export type PlanDto = z.infer<typeof PlanDtoSchema>;

export const SubscriptionDtoSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  planCode: z.string(),
  status: SubscriptionStatusSchema,
  billingCycle: BillingCycleSchema,
  currentPeriodStart: z.iso.datetime(),
  currentPeriodEnd: z.iso.datetime(),
  trialEndsAt: z.iso.datetime().nullable(),
  scheduledPlanCode: z.string().nullable(),
  scheduledAt: z.iso.datetime().nullable(),
  cancelAtPeriodEnd: z.boolean(),
  graceUntil: z.iso.datetime().nullable(),
  overrideReason: z.string().nullable(),
  version: z.number().int().min(1),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type SubscriptionDto = z.infer<typeof SubscriptionDtoSchema>;

export const BillingInvoiceDtoSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  subscriptionId: z.uuid(),
  number: z.string(),
  kind: z.enum(['subscription', 'proration']),
  periodStart: z.iso.datetime(),
  periodEnd: z.iso.datetime(),
  amount: MoneyDtoSchema,
  tax: MoneyDtoSchema,
  total: MoneyDtoSchema,
  status: BillingInvoiceStatusSchema,
  dueAt: z.iso.datetime(),
  paidAt: z.iso.datetime().nullable(),
  paymentId: z.uuid().nullable(),
  pdfFileId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  version: z.number().int().min(1),
});
export type BillingInvoiceDto = z.infer<typeof BillingInvoiceDtoSchema>;

export const ProrationDtoSchema = z.object({
  totalDays: z.number().int().min(1),
  remainingDays: z.number().int().min(0),
  credit: MoneyDtoSchema,
  charge: MoneyDtoSchema,
  net: MoneyDtoSchema,
});
export type ProrationDto = z.infer<typeof ProrationDtoSchema>;

/** The billing page: the subscription, its plan, what it converts or downgrades to, and what applies now. */
export const SubscriptionViewDtoSchema = z.object({
  subscription: SubscriptionDtoSchema,
  plan: PlanDtoSchema,
  scheduledPlan: PlanDtoSchema.nullable(),
  effectivePlanCode: z.string(),
});
export type SubscriptionViewDto = z.infer<typeof SubscriptionViewDtoSchema>;

export const PlanChangeKindSchema = z.enum([
  'upgrade',
  'downgrade_scheduled',
  'downgrade_immediate',
  'schedule_cleared',
  'trial_plan_scheduled',
  'trial_converted',
]);

export const PlanChangeResultDtoSchema = z.object({
  kind: PlanChangeKindSchema,
  subscription: SubscriptionDtoSchema,
  proration: ProrationDtoSchema.nullable(),
  invoice: BillingInvoiceDtoSchema.nullable(),
});
export type PlanChangeResultDto = z.infer<typeof PlanChangeResultDtoSchema>;

export const PlanChangePreviewDtoSchema = z.object({
  kind: PlanChangeKindSchema,
  effectiveAt: z.iso.datetime(),
  proration: ProrationDtoSchema.nullable(),
  /** What will be invoiced now (total incl. tax), or null when nothing is due. */
  dueNow: MoneyDtoSchema.nullable(),
});
export type PlanChangePreviewDto = z.infer<typeof PlanChangePreviewDtoSchema>;

export const RenewalKindSchema = z.enum([
  'none',
  'renewed',
  'trial_ended',
  'downgraded',
  'cancelled',
  'expired',
]);

export const RenewalResultDtoSchema = z.object({
  kind: RenewalKindSchema,
  subscription: SubscriptionDtoSchema,
  invoice: BillingInvoiceDtoSchema.nullable(),
});
export type RenewalResultDto = z.infer<typeof RenewalResultDtoSchema>;

export const UsageMeterDtoSchema = z.object({
  key: LimitKeySchema,
  limit: z.number().int().nullable(),
  used: z.number().int().min(0),
  remaining: z.number().int().min(0).nullable(),
  percentUsed: z.number().min(0).max(100).nullable(),
  exhausted: z.boolean(),
});
export type UsageMeterDto = z.infer<typeof UsageMeterDtoSchema>;

export const UsageSummaryDtoSchema = z.object({
  planCode: z.string(),
  effectivePlanCode: z.string(),
  status: SubscriptionStatusSchema.nullable(),
  meters: z.array(UsageMeterDtoSchema),
  asOf: z.iso.datetime(),
});
export type UsageSummaryDto = z.infer<typeof UsageSummaryDtoSchema>;

export const EntitlementTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('feature'), feature: FeatureKeySchema }),
  z.object({ kind: z.literal('limit'), limit: LimitKeySchema, needed: z.number().int().min(1) }),
]);
export type EntitlementTargetDto = z.infer<typeof EntitlementTargetSchema>;

export const UpgradePromptDtoSchema = z.object({
  target: EntitlementTargetSchema,
  currentPlanCode: z.string(),
  recommendedPlan: PlanDtoSchema,
  billingCycle: BillingCycleSchema,
  proration: ProrationDtoSchema.nullable(),
  unlockedFeatures: z.array(FeatureKeySchema),
  raisedLimits: PlanLimitsDtoSchema,
});
export type UpgradePromptDto = z.infer<typeof UpgradePromptDtoSchema>;

export const RecordPlatformPaymentResultDtoSchema = z.object({
  invoice: BillingInvoiceDtoSchema,
  changed: z.boolean(),
  subscriptionRecovered: z.boolean(),
});
export type RecordPlatformPaymentResultDto = z.infer<typeof RecordPlatformPaymentResultDtoSchema>;
