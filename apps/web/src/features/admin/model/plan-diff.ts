import { type PlanDto } from '@pravah/billing-plans';
import { FEATURE_KEYS, LIMIT_KEYS, type FeatureKey, type LimitKey } from '@pravah/kernel';
import { fullLimits, type PlanFormValues } from './plan-form';

/**
 * What an edit changes in a plan, shown before saving: businesses on the plan get the change
 * within the entitlement cache's minutes, with no deploy, so the admin sees exactly which prices,
 * limits and features move. Changes that are worse for current subscribers (a higher price, a
 * shorter trial, a removed feature, a lower or newly capped limit) are flagged as adverse.
 */
export interface PlanSnapshot {
  readonly name: string;
  readonly description: string | null;
  /** Minor units as integer strings. */
  readonly priceMonth: string;
  readonly priceYear: string;
  readonly trialDays: number;
  readonly features: readonly FeatureKey[];
  readonly limits: Partial<Record<LimitKey, number | null>>;
  readonly isPublic: boolean;
  readonly sortOrder: number;
}

export type PlanTextField = 'name' | 'description';
export type PlanPriceField = 'priceMonth' | 'priceYear';
export type PlanNumberField = 'trialDays' | 'sortOrder';

export type PlanChange =
  | {
      readonly kind: 'text';
      readonly field: PlanTextField;
      readonly from: string | null;
      readonly to: string | null;
    }
  | {
      readonly kind: 'price';
      readonly field: PlanPriceField;
      readonly from: string;
      readonly to: string;
      readonly adverse: boolean;
    }
  | {
      readonly kind: 'number';
      readonly field: PlanNumberField;
      readonly from: number;
      readonly to: number;
      readonly adverse: boolean;
    }
  | { readonly kind: 'visibility'; readonly from: boolean; readonly to: boolean }
  | { readonly kind: 'featureAdded'; readonly feature: FeatureKey }
  | { readonly kind: 'featureRemoved'; readonly feature: FeatureKey; readonly adverse: true }
  | {
      readonly kind: 'limit';
      readonly limit: LimitKey;
      /** `null` = unlimited. */
      readonly from: number | null;
      readonly to: number | null;
      readonly adverse: boolean;
    };

function emptyToNull(value: string | null): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length === 0 ? null : trimmed;
}

/** A lower cap, or a cap where there was none, takes capacity away from current subscribers. */
export function isLimitAdverse(from: number | null, to: number | null): boolean {
  if (to === null) return false;
  return from === null || to < from;
}

/** Every difference between the saved plan and the edited one, in display order. */
export function diffPlan(before: PlanSnapshot, after: PlanSnapshot): PlanChange[] {
  const changes: PlanChange[] = [];
  for (const field of ['name', 'description'] as const) {
    const from = emptyToNull(before[field]);
    const to = emptyToNull(after[field]);
    if (from !== to) changes.push({ kind: 'text', field, from, to });
  }
  for (const field of ['priceMonth', 'priceYear'] as const) {
    const from = BigInt(before[field]);
    const to = BigInt(after[field]);
    if (from !== to) {
      changes.push({
        kind: 'price',
        field,
        from: before[field],
        to: after[field],
        adverse: to > from,
      });
    }
  }
  if (before.trialDays !== after.trialDays) {
    changes.push({
      kind: 'number',
      field: 'trialDays',
      from: before.trialDays,
      to: after.trialDays,
      adverse: after.trialDays < before.trialDays,
    });
  }
  const beforeLimits = fullLimits(before.limits);
  const afterLimits = fullLimits(after.limits);
  for (const limit of LIMIT_KEYS) {
    const from = beforeLimits[limit];
    const to = afterLimits[limit];
    if (from !== to) {
      changes.push({ kind: 'limit', limit, from, to, adverse: isLimitAdverse(from, to) });
    }
  }
  const had = new Set(before.features);
  const has = new Set(after.features);
  for (const feature of FEATURE_KEYS) {
    if (has.has(feature) && !had.has(feature)) changes.push({ kind: 'featureAdded', feature });
    if (had.has(feature) && !has.has(feature)) {
      changes.push({ kind: 'featureRemoved', feature, adverse: true });
    }
  }
  if (before.isPublic !== after.isPublic) {
    changes.push({ kind: 'visibility', from: before.isPublic, to: after.isPublic });
  }
  if (before.sortOrder !== after.sortOrder) {
    changes.push({
      kind: 'number',
      field: 'sortOrder',
      from: before.sortOrder,
      to: after.sortOrder,
      adverse: false,
    });
  }
  return changes;
}

export function isAdverse(change: PlanChange): boolean {
  return 'adverse' in change && change.adverse;
}

export function hasAdverseChange(changes: readonly PlanChange[]): boolean {
  return changes.some(isAdverse);
}

/** The saved plan as the diff compares it. */
export function snapshotOfPlan(plan: PlanDto): PlanSnapshot {
  return {
    name: plan.name,
    description: plan.description,
    priceMonth: plan.priceMonth.amount,
    priceYear: plan.priceYear.amount,
    trialDays: plan.trialDays,
    features: plan.features,
    limits: plan.limits,
    isPublic: plan.isPublic,
    sortOrder: plan.sortOrder,
  };
}

/**
 * The form's current values as the diff compares them. Fields a person is half-way through typing
 * (an empty price, a cleared number) compare as their last valid value would: zero.
 */
export function snapshotOfForm(values: PlanFormValues): PlanSnapshot {
  const minor = (amount: string | undefined) => (amount && /^\d+$/.test(amount) ? amount : '0');
  return {
    name: values.name,
    description: values.description,
    priceMonth: minor(values.priceMonth.amount),
    priceYear: minor(values.priceYear.amount),
    trialDays: values.trialDays ?? 0,
    features: values.features,
    limits: values.limits,
    isPublic: values.isPublic ?? true,
    sortOrder: values.sortOrder ?? 0,
  };
}
