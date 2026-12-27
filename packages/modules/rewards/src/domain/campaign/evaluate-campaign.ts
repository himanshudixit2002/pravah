import { Money } from '@pravah/kernel';
import { evaluate } from '../rules/evaluate';
import { type RuleRegistries } from '../rules/registry';
import {
  describe,
  type Description,
  type EvaluationResult,
  type EvaluationStage,
  type Facts,
  type LineFact,
  type RewardGrant,
} from '../rules/types';
import { type CampaignId, type StackingMode } from '../types';
import { type CampaignProps } from './campaign';
import { checkMoment } from './schedule';

export interface EligibilityOutcome {
  readonly eligible: boolean;
  readonly reasons: readonly Description[];
  /** The facts the rules see: restricted to eligible lines when the campaign limits products. */
  readonly facts: Facts;
}

function lineEligible(line: LineFact, products: ReadonlySet<string>, categories: ReadonlySet<string>): boolean {
  return (
    (line.productId !== null && products.has(line.productId)) ||
    (line.categoryId !== null && categories.has(line.categoryId))
  );
}

/**
 * Campaign-level eligibility: branches, products/categories and customer segments. A product or category
 * restriction narrows the purchase to its eligible lines (their total becomes the purchase total), so
 * "spend ₹500 on bakery items" needs no extra condition.
 */
export function checkEligibility(campaign: CampaignProps, facts: Facts): EligibilityOutcome {
  const e = campaign.eligibility;
  const reasons: Description[] = [];
  if (e.branchIds.length > 0) {
    const branch = facts.purchase.branchId;
    if (branch === null || !e.branchIds.includes(branch)) {
      reasons.push(describe('eligibility.branch', 'Not bought at a participating branch'));
    }
  }
  if (e.segmentIds.length > 0) {
    const segments = facts.customer?.segmentIds ?? [];
    if (!e.segmentIds.some((id) => segments.includes(id))) {
      reasons.push(describe('eligibility.segment', 'The customer is not in a participating segment'));
    }
  }
  let restricted = facts;
  if (e.productIds.length > 0 || e.categoryIds.length > 0) {
    const products = new Set(e.productIds);
    const categories = new Set(e.categoryIds);
    const lines = facts.purchase.lines.filter((l) => lineEligible(l, products, categories));
    if (lines.length === 0) {
      reasons.push(describe('eligibility.items', 'No participating items on the bill'));
    }
    const total = lines.reduce((acc, l) => acc.add(l.total), Money.zero(campaign.currency));
    restricted = { ...facts, purchase: { ...facts.purchase, lines, total } };
  }
  return { eligible: reasons.length === 0, reasons, facts: restricted };
}

export interface CampaignEvaluation {
  readonly campaignId: CampaignId;
  readonly campaignName: string;
  readonly stacking: StackingMode;
  readonly priority: number;
  readonly rulesVersion: number;
  readonly eligible: boolean;
  readonly reasons: readonly Description[];
  readonly result: EvaluationResult | null;
  readonly rewards: readonly RewardGrant[];
}

/**
 * Evaluates one campaign for a purchase: it must be active, the purchase must fall inside its schedule
 * (window, days, hours) and pass eligibility; then its rules run in the campaign's timezone.
 */
export function evaluateCampaign(
  campaign: CampaignProps,
  facts: Facts,
  now: Date,
  stage: EvaluationStage,
  registries: RuleRegistries,
): CampaignEvaluation {
  const base = {
    campaignId: campaign.id,
    campaignName: campaign.name,
    stacking: campaign.stacking,
    priority: campaign.priority,
    rulesVersion: campaign.rulesVersion,
  };
  const reasons: Description[] = [];
  if (campaign.status !== 'active') {
    reasons.push(describe('campaign.inactive', 'The campaign is not running', { status: campaign.status }));
  }
  if (facts.purchase.total.currency.code !== campaign.currency) {
    reasons.push(describe('campaign.currency', 'The purchase currency differs from the campaign'));
  }
  const moment = checkMoment(campaign.schedule, facts.purchase.occurredAt);
  if (!moment.active) reasons.push(moment.reason);
  const eligibility = checkEligibility(campaign, facts);
  reasons.push(...eligibility.reasons);
  if (reasons.length > 0) {
    return { ...base, eligible: false, reasons, result: null, rewards: [] };
  }
  const result = evaluate(
    campaign.rules,
    eligibility.facts,
    { now, timezone: campaign.schedule.timezone, currency: campaign.currency, stage },
    registries,
  );
  return { ...base, eligible: true, reasons: [], result, rewards: result.rewards };
}
