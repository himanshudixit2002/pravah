import {
  CommonErrors,
  FEATURE_KEYS,
  LIMIT_KEYS,
  Money,
  asId,
  err,
  ok,
  type FeatureKey,
  type LimitKey,
  type Result,
} from '@pravah/kernel';
import { z } from 'zod';
import { PlanChangeKindSchema, RenewalKindSchema } from '../../contracts/schemas';
import { BILLING_CYCLES } from '../../domain/billing-cycle';
import { BILLING_INVOICE_STATUSES, type BillingInvoice } from '../../domain/billing-invoice';
import { createPlan, type Plan } from '../../domain/plan';
import { type Proration } from '../../domain/proration';
import { type SubscriptionProps } from '../../domain/subscription-props';
import { SUBSCRIPTION_STATUSES } from '../../domain/subscription-status';

/** Timestamps arrive as ISO strings with an offset (PostgREST) or from `to_jsonb` (microseconds). */
export const TimestampSchema = z.string().transform((value, ctx) => {
  // Postgres renders microseconds; JavaScript engines agree only on milliseconds, so trim the rest.
  const date = new Date(value.replace(/(\.\d{3})\d+/, '$1'));
  if (Number.isNaN(date.getTime())) {
    ctx.addIssue({ code: 'custom', message: `invalid timestamp ${value}` });
    return z.NEVER;
  }
  return date;
});

/** bigint columns arrive as JSON numbers (PostgREST) or strings (jsonb built in SQL). */
export const MinorUnitsSchema = z
  .union([z.number().int(), z.string().regex(/^-?\d+$/), z.bigint()])
  .transform((value) => BigInt(value));

export const PlanRowSchema = z.object({
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  price_month_minor: MinorUnitsSchema,
  price_year_minor: MinorUnitsSchema,
  currency: z.string().length(3),
  trial_days: z.number().int(),
  is_public: z.boolean(),
  sort_order: z.number().int(),
  version: z.number().int(),
  plan_features: z.array(z.object({ feature_key: z.string(), enabled: z.boolean() })).default([]),
  plan_limits: z
    .array(z.object({ limit_key: z.string(), max_value: z.number().int().nullable() }))
    .default([]),
});
export type PlanRow = z.output<typeof PlanRowSchema>;

export const SubscriptionRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  plan_code: z.string(),
  status: z.enum(SUBSCRIPTION_STATUSES),
  billing_cycle: z.enum(BILLING_CYCLES),
  current_period_start: TimestampSchema,
  current_period_end: TimestampSchema,
  trial_ends_at: TimestampSchema.nullable(),
  scheduled_plan_code: z.string().nullable(),
  scheduled_at: TimestampSchema.nullable(),
  cancel_at_period_end: z.boolean(),
  grace_until: TimestampSchema.nullable(),
  override_reason: z.string().nullable(),
  version: z.number().int(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
});
export type SubscriptionRow = z.output<typeof SubscriptionRowSchema>;

export const BillingInvoiceRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  subscription_id: z.uuid(),
  number: z.string(),
  kind: z.enum(['subscription', 'proration']),
  period_start: TimestampSchema,
  period_end: TimestampSchema,
  amount_minor: MinorUnitsSchema,
  tax_minor: MinorUnitsSchema,
  total_minor: MinorUnitsSchema,
  currency: z.string().length(3),
  status: z.enum(BILLING_INVOICE_STATUSES),
  due_at: TimestampSchema,
  paid_at: TimestampSchema.nullable(),
  payment_id: z.uuid().nullable(),
  pdf_file_id: z.uuid().nullable(),
  created_at: TimestampSchema,
  version: z.number().int(),
});
export type BillingInvoiceRow = z.output<typeof BillingInvoiceRowSchema>;

export const ProrationJsonSchema = z.object({
  totalDays: z.number().int(),
  remainingDays: z.number().int(),
  creditMinor: MinorUnitsSchema,
  chargeMinor: MinorUnitsSchema,
  netMinor: MinorUnitsSchema,
  currency: z.string().length(3),
});

export const SubscriptionResultSchema = z.object({
  subscription: SubscriptionRowSchema,
  invoice: BillingInvoiceRowSchema.nullable().default(null),
  changed: z.boolean().default(true),
});
export const ChangePlanResultSchema = SubscriptionResultSchema.extend({
  kind: PlanChangeKindSchema,
  proration: ProrationJsonSchema.nullable(),
});
export const RenewResultSchema = SubscriptionResultSchema.extend({ kind: RenewalKindSchema });
export const RecordPaymentResultSchema = z.object({
  invoice: BillingInvoiceRowSchema,
  changed: z.boolean(),
  subscriptionRecovered: z.boolean(),
});
export const UsageJsonSchema = z.record(z.string(), z.number().int());
export const EntitlementsJsonSchema = z.object({
  subscriptionId: z.uuid().nullable(),
  planCode: z.string(),
  effectivePlanCode: z.string(),
  status: z.enum(SUBSCRIPTION_STATUSES).nullable(),
  features: z.array(z.string()),
  limits: z.record(z.string(), z.number().int().nullable()),
});

/** Validates untrusted rows; a mismatch is a bug in the migration or the adapter, reported as UNEXPECTED. */
export function parseRows<S extends z.ZodType>(
  schema: S,
  data: unknown,
  what: string,
): Result<z.output<S>> {
  const parsed = schema.safeParse(data);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.Unexpected({
      message: `invalid ${what} row`,
      issues: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    }),
  );
}

export function isFeatureKey(value: string): value is FeatureKey {
  return (FEATURE_KEYS as readonly string[]).includes(value);
}

export function isLimitKey(value: string): value is LimitKey {
  return (LIMIT_KEYS as readonly string[]).includes(value);
}

export function planFromRow(row: PlanRow): Result<Plan> {
  const features = row.plan_features
    .filter((feature) => feature.enabled)
    .map((feature) => feature.feature_key)
    .filter(isFeatureKey);
  const limits: Partial<Record<LimitKey, number | null>> = {};
  for (const limit of row.plan_limits) {
    if (isLimitKey(limit.limit_key)) limits[limit.limit_key] = limit.max_value;
  }
  return createPlan({
    code: row.code,
    name: row.name,
    description: row.description,
    priceMonthMinor: row.price_month_minor,
    priceYearMinor: row.price_year_minor,
    currency: row.currency,
    trialDays: row.trial_days,
    features,
    limits,
    isPublic: row.is_public,
    sortOrder: row.sort_order,
    version: row.version,
  });
}

export function subscriptionFromRow(row: SubscriptionRow): SubscriptionProps {
  return {
    id: asId<'SubscriptionId'>(row.id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    planCode: row.plan_code,
    status: row.status,
    billingCycle: row.billing_cycle,
    currentPeriodStart: row.current_period_start,
    currentPeriodEnd: row.current_period_end,
    trialEndsAt: row.trial_ends_at,
    scheduledPlanCode: row.scheduled_plan_code,
    scheduledAt: row.scheduled_at,
    cancelAtPeriodEnd: row.cancel_at_period_end,
    graceUntil: row.grace_until,
    overrideReason: row.override_reason,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function invoiceFromRow(row: BillingInvoiceRow): BillingInvoice {
  return {
    id: asId<'BillingInvoiceId'>(row.id),
    organizationId: asId<'OrganizationId'>(row.organization_id),
    subscriptionId: asId<'SubscriptionId'>(row.subscription_id),
    number: row.number,
    kind: row.kind,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    amount: Money.of(row.amount_minor, row.currency),
    tax: Money.of(row.tax_minor, row.currency),
    total: Money.of(row.total_minor, row.currency),
    status: row.status,
    dueAt: row.due_at,
    paidAt: row.paid_at,
    paymentId: row.payment_id === null ? null : asId<'PaymentId'>(row.payment_id),
    pdfFileId: row.pdf_file_id === null ? null : asId<'FileId'>(row.pdf_file_id),
    createdAt: row.created_at,
    version: row.version,
  };
}

export function prorationFromJson(json: z.output<typeof ProrationJsonSchema>): Proration {
  return {
    totalDays: json.totalDays,
    remainingDays: json.remainingDays,
    credit: Money.of(json.creditMinor, json.currency),
    charge: Money.of(json.chargeMinor, json.currency),
    net: Money.of(json.netMinor, json.currency),
  };
}
