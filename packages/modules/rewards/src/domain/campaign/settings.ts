import { isUuid, type Money } from '@pravah/kernel';
import { type RuleRegistries } from '../rules/registry';
import { type RuleSet } from '../rules/types';
import { checkRuleSet, type RuleIssue } from '../rules/validate';
import {
  ACCOUNTING_TREATMENTS,
  ON_REFUND_POLICIES,
  STACKING_MODES,
  isOneOf,
  type AccountingTreatment,
  type OnRefundPolicy,
  type StackingMode,
} from '../types';
import { validateSchedule, type CampaignSchedule } from './schedule';

export const CAMPAIGN_LIMITS = {
  nameMin: 2,
  nameMax: 120,
  descriptionMax: 2000,
  termsMax: 10_000,
  eligibilityMax: 200,
  capMax: 1_000_000_000,
  minPriority: -1000,
  maxPriority: 1000,
} as const;

/** `IN`, `IN-MH`: the country (and optional state) whose promotion rules the terms follow. */
export const JURISDICTION_PATTERN = /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/;

export interface CampaignEligibility {
  readonly branchIds: readonly string[];
  readonly productIds: readonly string[];
  readonly categoryIds: readonly string[];
  readonly segmentIds: readonly string[];
}

export const NO_RESTRICTIONS: CampaignEligibility = {
  branchIds: [],
  productIds: [],
  categoryIds: [],
  segmentIds: [],
};

/** Everything a business edits on a campaign (the builder's form). */
export interface CampaignSettings {
  readonly name: string;
  readonly description: string | null;
  readonly terms: string | null;
  readonly jurisdiction: string;
  readonly templateKey: string | null;
  readonly schedule: CampaignSchedule;
  readonly budget: Money | null;
  readonly issuanceCap: number | null;
  readonly perCustomerLimit: number | null;
  readonly perDayLimit: number | null;
  readonly eligibility: CampaignEligibility;
  readonly stacking: StackingMode;
  readonly priority: number;
  readonly rules: RuleSet;
  readonly accountingTreatment: AccountingTreatment;
  readonly onRefund: OnRefundPolicy;
  readonly noPurchaseRoute: boolean;
}

function checkIds(name: string, ids: readonly string[], issues: RuleIssue[]): void {
  if (
    ids.length > CAMPAIGN_LIMITS.eligibilityMax ||
    ids.some((id) => !isUuid(id)) ||
    new Set(ids).size !== ids.length
  ) {
    issues.push({ path: `eligibility.${name}`, message: `must be at most ${CAMPAIGN_LIMITS.eligibilityMax} distinct UUIDs` });
  }
}

function checkCap(name: string, value: number | null, issues: RuleIssue[]): void {
  if (value !== null && (!Number.isInteger(value) || value < 1 || value > CAMPAIGN_LIMITS.capMax)) {
    issues.push({ path: name, message: `must be a whole number from 1 to ${CAMPAIGN_LIMITS.capMax}` });
  }
}

/**
 * Validates campaign settings. Returns the issues (with paths for the builder) and, when the rules
 * are valid, the normalised rule set. The rules themselves go through the rule validator.
 */
export function validateSettings(
  settings: CampaignSettings,
  currency: string,
  registries: RuleRegistries,
): { readonly issues: readonly RuleIssue[]; readonly rules: RuleSet | null } {
  const issues: RuleIssue[] = [];
  const name = settings.name.trim();
  if (name.length < CAMPAIGN_LIMITS.nameMin || name.length > CAMPAIGN_LIMITS.nameMax) {
    issues.push({ path: 'name', message: `must be ${CAMPAIGN_LIMITS.nameMin}-${CAMPAIGN_LIMITS.nameMax} characters` });
  }
  if (settings.description !== null && settings.description.length > CAMPAIGN_LIMITS.descriptionMax) {
    issues.push({ path: 'description', message: `must be at most ${CAMPAIGN_LIMITS.descriptionMax} characters` });
  }
  if (settings.terms !== null && settings.terms.length > CAMPAIGN_LIMITS.termsMax) {
    issues.push({ path: 'terms', message: `must be at most ${CAMPAIGN_LIMITS.termsMax} characters` });
  }
  if (!JURISDICTION_PATTERN.test(settings.jurisdiction)) {
    issues.push({ path: 'jurisdiction', message: 'must be a country code such as IN or IN-MH' });
  }
  validateSchedule(settings.schedule).forEach((m) => issues.push({ path: 'schedule', message: m }));
  if (settings.budget !== null) {
    if (settings.budget.currency.code !== currency) {
      issues.push({ path: 'budget', message: `must be in ${currency}` });
    } else if (!settings.budget.isPositive()) {
      issues.push({ path: 'budget', message: 'must be positive' });
    }
  }
  checkCap('issuanceCap', settings.issuanceCap, issues);
  checkCap('perCustomerLimit', settings.perCustomerLimit, issues);
  checkCap('perDayLimit', settings.perDayLimit, issues);
  checkIds('branchIds', settings.eligibility.branchIds, issues);
  checkIds('productIds', settings.eligibility.productIds, issues);
  checkIds('categoryIds', settings.eligibility.categoryIds, issues);
  checkIds('segmentIds', settings.eligibility.segmentIds, issues);
  if (!isOneOf(STACKING_MODES, settings.stacking)) issues.push({ path: 'stacking', message: 'is unknown' });
  if (
    !Number.isInteger(settings.priority) ||
    settings.priority < CAMPAIGN_LIMITS.minPriority ||
    settings.priority > CAMPAIGN_LIMITS.maxPriority
  ) {
    issues.push({ path: 'priority', message: `must be from ${CAMPAIGN_LIMITS.minPriority} to ${CAMPAIGN_LIMITS.maxPriority}` });
  }
  if (!isOneOf(ACCOUNTING_TREATMENTS, settings.accountingTreatment)) {
    issues.push({ path: 'accountingTreatment', message: 'is unknown' });
  }
  if (!isOneOf(ON_REFUND_POLICIES, settings.onRefund)) issues.push({ path: 'onRefund', message: 'is unknown' });
  const rules = checkRuleSet(settings.rules, registries);
  for (const issue of rules.issues) {
    issues.push({ path: `rules${issue.path ? `.${issue.path}` : ''}`, message: issue.message });
  }
  return { issues, rules: rules.ruleSet };
}
