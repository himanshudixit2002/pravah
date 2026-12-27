import { Params } from '../rules/params';
import { type RuleRegistries } from '../rules/registry';
import { compareRules } from '../rules/evaluate';
import {
  describe,
  isAllCondition,
  isAnyCondition,
  isNotCondition,
  type Condition,
  type Description,
} from '../rules/types';
import { type CampaignStatus } from '../types';
import { type CampaignProps } from './campaign';

export interface RulePreview {
  readonly ruleId: string;
  readonly name: string;
  /** "Bill total at least ₹500 and below ₹2,000" (nested groups read "any of (…)"). */
  readonly condition: Description;
  readonly rewards: readonly Description[];
}

/** What a customer sees on the offer page and in the builder's live preview. */
export interface CampaignPreview {
  readonly campaignId: string;
  readonly name: string;
  readonly description: string | null;
  readonly terms: string | null;
  readonly jurisdiction: string;
  readonly status: CampaignStatus;
  readonly startsAt: string;
  readonly endsAt: string | null;
  readonly timezone: string;
  readonly activeDays: readonly number[];
  readonly activeHours: { readonly from: string; readonly to: string } | null;
  readonly restrictedToBranches: boolean;
  readonly restrictedToItems: boolean;
  readonly restrictedToSegments: boolean;
  readonly perCustomerLimit: number | null;
  readonly noPurchaseRoute: boolean;
  readonly rules: readonly RulePreview[];
}

function describeCondition(condition: Condition, registries: RuleRegistries): Description {
  if (isAllCondition(condition) || isAnyCondition(condition)) {
    const all = isAllCondition(condition);
    const parts = (all ? condition.all : condition.any).map((c) => describeCondition(c, registries));
    const joined = parts.map((p) => p.text).join(all ? ' and ' : ' or ');
    return describe(all ? 'group.all' : 'group.any', parts.length > 1 ? `(${joined})` : joined, {
      parts: parts.map((p) => p.text),
    });
  }
  if (isNotCondition(condition)) {
    const inner = describeCondition(condition.not, registries);
    return describe('group.not', `not ${inner.text}`, { inner: inner.text });
  }
  const strategy = registries.conditions.get(condition.type);
  return strategy
    ? strategy.describe(new Params(condition))
    : describe('condition.unknown', condition.type, { type: condition.type });
}

function stripOuterParens(d: Description): Description {
  return d.text.startsWith('(') && d.text.endsWith(')') ? { ...d, text: d.text.slice(1, -1) } : d;
}

/** A pure projection of the campaign for customers: no counters, budgets or internal settings. */
export function buildPreview(campaign: CampaignProps, registries: RuleRegistries): CampaignPreview {
  return {
    campaignId: campaign.id,
    name: campaign.name,
    description: campaign.description,
    terms: campaign.terms,
    jurisdiction: campaign.jurisdiction,
    status: campaign.status,
    startsAt: campaign.schedule.startsAt.toISOString(),
    endsAt: campaign.schedule.endsAt?.toISOString() ?? null,
    timezone: campaign.schedule.timezone,
    activeDays: campaign.schedule.activeDays,
    activeHours: campaign.schedule.activeHours,
    restrictedToBranches: campaign.eligibility.branchIds.length > 0,
    restrictedToItems: campaign.eligibility.productIds.length + campaign.eligibility.categoryIds.length > 0,
    restrictedToSegments: campaign.eligibility.segmentIds.length > 0,
    perCustomerLimit: campaign.perCustomerLimit,
    noPurchaseRoute: campaign.noPurchaseRoute,
    rules: [...campaign.rules.rules].sort(compareRules).map((rule) => ({
      ruleId: rule.id,
      name: rule.name,
      condition: stripOuterParens(describeCondition(rule.when, registries)),
      rewards: rule.then.map((action) => {
        const strategy = registries.actions.get(action.type);
        return strategy
          ? strategy.describe(new Params(action))
          : describe('action.unknown', action.type, { type: action.type });
      }),
    })),
  };
}
