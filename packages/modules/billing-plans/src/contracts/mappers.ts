import { type Money } from '@pravah/kernel';
import { type BillingInvoice } from '../domain/billing-invoice';
import { type UpgradePrompt } from '../domain/entitlements';
import { type Plan } from '../domain/plan';
import { type Proration } from '../domain/proration';
import { type SubscriptionProps } from '../domain/subscription-props';
import { type UsageMeter } from '../domain/usage-meter';
import {
  type BillingInvoiceDto,
  type MoneyDto,
  type PlanDto,
  type ProrationDto,
  type SubscriptionDto,
  type UpgradePromptDto,
  type UsageMeterDto,
} from './schemas';

export function toMoneyDto(money: Money): MoneyDto {
  return money.toJSON();
}

export function toPlanDto(plan: Plan): PlanDto {
  return {
    code: plan.code,
    name: plan.name,
    description: plan.description,
    priceMonth: toMoneyDto(plan.priceMonth),
    priceYear: toMoneyDto(plan.priceYear),
    trialDays: plan.trialDays,
    features: [...plan.features],
    limits: { ...plan.limits },
    isPublic: plan.isPublic,
    sortOrder: plan.sortOrder,
    version: plan.version,
  };
}

const iso = (date: Date | null): string | null => (date === null ? null : date.toISOString());

export function toSubscriptionDto(props: SubscriptionProps): SubscriptionDto {
  return {
    id: props.id,
    organizationId: props.organizationId,
    planCode: props.planCode,
    status: props.status,
    billingCycle: props.billingCycle,
    currentPeriodStart: props.currentPeriodStart.toISOString(),
    currentPeriodEnd: props.currentPeriodEnd.toISOString(),
    trialEndsAt: iso(props.trialEndsAt),
    scheduledPlanCode: props.scheduledPlanCode,
    scheduledAt: iso(props.scheduledAt),
    cancelAtPeriodEnd: props.cancelAtPeriodEnd,
    graceUntil: iso(props.graceUntil),
    overrideReason: props.overrideReason,
    version: props.version,
    createdAt: props.createdAt.toISOString(),
    updatedAt: props.updatedAt.toISOString(),
  };
}

export function toBillingInvoiceDto(invoice: BillingInvoice): BillingInvoiceDto {
  return {
    id: invoice.id,
    organizationId: invoice.organizationId,
    subscriptionId: invoice.subscriptionId,
    number: invoice.number,
    kind: invoice.kind,
    periodStart: invoice.periodStart.toISOString(),
    periodEnd: invoice.periodEnd.toISOString(),
    amount: toMoneyDto(invoice.amount),
    tax: toMoneyDto(invoice.tax),
    total: toMoneyDto(invoice.total),
    status: invoice.status,
    dueAt: invoice.dueAt.toISOString(),
    paidAt: iso(invoice.paidAt),
    paymentId: invoice.paymentId,
    pdfFileId: invoice.pdfFileId,
    createdAt: invoice.createdAt.toISOString(),
    version: invoice.version,
  };
}

export function toProrationDto(proration: Proration): ProrationDto {
  return {
    totalDays: proration.totalDays,
    remainingDays: proration.remainingDays,
    credit: toMoneyDto(proration.credit),
    charge: toMoneyDto(proration.charge),
    net: toMoneyDto(proration.net),
  };
}

export function toUsageMeterDto(meter: UsageMeter): UsageMeterDto {
  return {
    key: meter.key,
    limit: meter.limit,
    used: meter.used,
    remaining: meter.remaining,
    percentUsed: meter.percentUsed,
    exhausted: meter.exhausted,
  };
}

export function toUpgradePromptDto(prompt: UpgradePrompt): UpgradePromptDto {
  return {
    target: prompt.target,
    currentPlanCode: prompt.currentPlanCode,
    recommendedPlan: toPlanDto(prompt.recommendedPlan),
    billingCycle: prompt.billingCycle,
    proration: prompt.proration === null ? null : toProrationDto(prompt.proration),
    unlockedFeatures: [...prompt.unlockedFeatures],
    raisedLimits: { ...prompt.raisedLimits },
  };
}
