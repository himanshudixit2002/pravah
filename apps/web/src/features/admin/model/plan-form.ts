import {
  AdminUpdatePlanInputSchema,
  PLAN_CODE_PATTERN,
  type AdminUpdatePlanInput,
  type PlanDto,
} from '@pravah/billing-plans';
import { FEATURE_KEYS, LIMIT_KEYS, type FeatureKey, type LimitKey } from '@pravah/kernel';
import { z } from 'zod';

/**
 * The plan editor's form: billing-plans' `AdminUpdatePlanInputSchema`, the contract the use case
 * validates again. Only the fields whose contract messages are English are re-declared, so every
 * message the form shows is a translation key: the code, the prices (minor units, never negative)
 * and the description, which the form keeps as a string and sends as `null` when empty.
 */
const MAX_PRICE_DIGITS = 13;
const DESCRIPTION_MAX = 500;

const PriceFieldSchema = z.object({
  amount: z.string().regex(new RegExp(`^\\d{1,${MAX_PRICE_DIGITS}}$`), 'PRICE_INVALID'),
  currency: z.literal('INR'),
});

export const PlanFormSchema = AdminUpdatePlanInputSchema.extend({
  code: z.string().regex(PLAN_CODE_PATTERN, 'PLAN_CODE_INVALID'),
  description: z.string().max(DESCRIPTION_MAX),
  priceMonth: PriceFieldSchema,
  priceYear: PriceFieldSchema,
});

export type PlanFormValues = z.input<typeof PlanFormSchema>;
export type PlanFormOutput = z.output<typeof PlanFormSchema>;

export type PlanLimitValues = Record<LimitKey, number | null>;

/** Every limit key with its value; a limit the plan never set is unlimited (`null`). */
export function fullLimits(limits: Partial<Record<LimitKey, number | null>>): PlanLimitValues {
  return Object.fromEntries(LIMIT_KEYS.map((key) => [key, limits[key] ?? null])) as PlanLimitValues;
}

/** Features in the kernel's order, so the form and the diff never depend on stored order. */
export function orderedFeatures(features: readonly FeatureKey[]): FeatureKey[] {
  const chosen = new Set(features);
  return FEATURE_KEYS.filter((feature) => chosen.has(feature));
}

export const EMPTY_PLAN_FORM: PlanFormValues = {
  code: '',
  name: '',
  description: '',
  priceMonth: { amount: '0', currency: 'INR' },
  priceYear: { amount: '0', currency: 'INR' },
  trialDays: 0,
  features: [],
  limits: fullLimits({}),
  isPublic: false,
  sortOrder: 0,
  expectedVersion: null,
};

export function planToFormValues(plan: PlanDto): PlanFormValues {
  return {
    code: plan.code,
    name: plan.name,
    description: plan.description ?? '',
    priceMonth: { amount: plan.priceMonth.amount, currency: 'INR' },
    priceYear: { amount: plan.priceYear.amount, currency: 'INR' },
    trialDays: plan.trialDays,
    features: orderedFeatures(plan.features),
    limits: fullLimits(plan.limits),
    isPublic: plan.isPublic,
    sortOrder: plan.sortOrder,
    expectedVersion: plan.version,
  };
}

/** The use case's input from validated form values. */
export function formToPlanInput(values: PlanFormOutput): AdminUpdatePlanInput {
  const description = values.description.trim();
  return {
    code: values.code,
    name: values.name,
    description: description.length === 0 ? null : description,
    priceMonth: values.priceMonth,
    priceYear: values.priceYear,
    trialDays: values.trialDays,
    features: orderedFeatures(values.features),
    limits: fullLimits(values.limits),
    isPublic: values.isPublic,
    sortOrder: values.sortOrder,
    expectedVersion: values.expectedVersion,
  };
}
