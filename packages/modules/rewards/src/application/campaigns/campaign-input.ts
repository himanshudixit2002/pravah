import { CommonErrors, DEFAULT_TIMEZONE, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { NO_RESTRICTIONS, type CampaignSettings } from '../../domain/campaign/settings';
import { type CampaignTemplate } from '../../domain/campaign/templates';
import { RewardsErrors } from '../../domain/errors';
import { type RuleRegistries } from '../../domain/rules/registry';
import { type RuleSet } from '../../domain/rules/types';
import { checkRuleSet } from '../../domain/rules/validate';
import { type CampaignSettingsInput } from '../../contracts/campaigns';
import { moneyFrom } from '../validate';

/** Parsed settings input (contracts already validated shapes; the domain validates meaning). */
type SettingsInput = CampaignSettingsInput;

function date(value: string, field: string): Result<Date, DomainError> {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? err(CommonErrors.ValidationFailed({ field, reason: 'invalid date' }))
    : ok(d);
}

/**
 * Builds full campaign settings from the builder input: on create the base is the template (if any)
 * and the defaults; on update it is the campaign's current settings, so omitted fields keep their value.
 * New rules go through the rule validator here (issues under `rules.`); the aggregate re-validates all.
 */
export function toSettings(
  input: SettingsInput,
  base: CampaignSettings,
  currency: string,
  registries: RuleRegistries,
): Result<CampaignSettings, DomainError> {
  let rules = base.rules;
  if (input.rules !== undefined) {
    const checked = checkRuleSet(input.rules, registries);
    if (checked.ruleSet === null) {
      return err(
        RewardsErrors.CampaignInvalid({
          issues: checked.issues.map((i) => ({ path: `rules${i.path ? `.${i.path}` : ''}`, message: i.message })),
        }),
      );
    }
    rules = checked.ruleSet;
  }
  let schedule = base.schedule;
  if (input.schedule !== undefined) {
    const startsAt = date(input.schedule.startsAt, 'schedule.startsAt');
    if (!startsAt.ok) return startsAt;
    let endsAt = base.schedule.endsAt;
    if (input.schedule.endsAt !== undefined) {
      if (input.schedule.endsAt === null) endsAt = null;
      else {
        const parsed = date(input.schedule.endsAt, 'schedule.endsAt');
        if (!parsed.ok) return parsed;
        endsAt = parsed.value;
      }
    }
    schedule = {
      startsAt: startsAt.value,
      endsAt,
      timezone: input.schedule.timezone ?? base.schedule.timezone,
      activeDays: input.schedule.activeDays ?? base.schedule.activeDays,
      activeHours: input.schedule.activeHours === undefined ? base.schedule.activeHours : input.schedule.activeHours,
    };
  }
  let budget = base.budget;
  if (input.budget !== undefined) {
    if (input.budget === null) budget = null;
    else {
      const money = moneyFrom(input.budget, currency, 'budget');
      if (!money.ok) return money;
      budget = money.value;
    }
  }
  const e = input.eligibility;
  return ok({
    name: input.name ?? base.name,
    description: input.description === undefined ? base.description : input.description,
    terms: input.terms === undefined ? base.terms : input.terms,
    jurisdiction: input.jurisdiction ?? base.jurisdiction,
    templateKey: base.templateKey,
    schedule,
    budget,
    issuanceCap: input.issuanceCap === undefined ? base.issuanceCap : input.issuanceCap,
    perCustomerLimit: input.perCustomerLimit === undefined ? base.perCustomerLimit : input.perCustomerLimit,
    perDayLimit: input.perDayLimit === undefined ? base.perDayLimit : input.perDayLimit,
    eligibility: {
      branchIds: e?.branchIds ?? base.eligibility.branchIds,
      productIds: e?.productIds ?? base.eligibility.productIds,
      categoryIds: e?.categoryIds ?? base.eligibility.categoryIds,
      segmentIds: e?.segmentIds ?? base.eligibility.segmentIds,
    },
    stacking: input.stacking ?? base.stacking,
    priority: input.priority ?? base.priority,
    rules,
    accountingTreatment: input.accountingTreatment ?? base.accountingTreatment,
    onRefund: input.onRefund ?? base.onRefund,
    noPurchaseRoute: input.noPurchaseRoute ?? base.noPurchaseRoute,
  });
}

const EMPTY_RULES: RuleSet = { v: 1, rules: [] };

/** The starting point of a new campaign: template defaults, else the platform defaults. */
export function baseSettings(template: CampaignTemplate | null, now: Date): CampaignSettings {
  return {
    name: template?.name ?? 'Untitled campaign',
    description: template?.description ?? null,
    terms: null,
    jurisdiction: 'IN',
    templateKey: template?.key ?? null,
    schedule: { startsAt: now, endsAt: null, timezone: DEFAULT_TIMEZONE, activeDays: [], activeHours: null },
    budget: null,
    issuanceCap: null,
    perCustomerLimit: template?.defaults.perCustomerLimit ?? null,
    perDayLimit: null,
    eligibility: NO_RESTRICTIONS,
    stacking: template?.defaults.stacking ?? 'allow',
    priority: template?.defaults.priority ?? 0,
    rules: template?.rules ?? EMPTY_RULES,
    accountingTreatment: 'discount_allowed',
    onRefund: 'ignore',
    noPurchaseRoute: false,
  };
}
