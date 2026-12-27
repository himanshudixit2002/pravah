import { Money, Percentage } from '@pravah/kernel';
import { type RuleRegistries } from '../rules/registry';
import { type Facts } from '../rules/types';
import { localDate } from '../time';
import { type CampaignProps } from './campaign';
import { checkCaps, rewardCost } from './caps';
import { evaluateCampaign } from './evaluate-campaign';

/** One historical purchase with the facts it had at the time. */
export interface SimulatedPurchase {
  readonly invoiceId: string;
  readonly customerId: string | null;
  readonly facts: Facts;
}

export interface SimulationInput {
  readonly campaign: CampaignProps;
  readonly purchases: readonly SimulatedPurchase[];
  /** Expected share of issued vouchers that get redeemed, in basis points (4000 = 40%). */
  readonly redemptionRateBasisPoints: number;
  readonly now: Date;
}

export interface SimulationResult {
  readonly purchasesEvaluated: number;
  readonly purchasesMatched: number;
  readonly awards: number;
  readonly vouchers: number;
  readonly voucherValue: Money;
  readonly drawEntries: number;
  readonly points: number;
  readonly instantWinPlays: number;
  /** Worst case: every issued voucher redeemed. */
  readonly projectedCost: Money;
  readonly expectedRedemptions: number;
  readonly expectedCost: Money;
  readonly cappedBy: {
    readonly budget: number;
    readonly issuanceCap: number;
    readonly perCustomer: number;
    readonly perDay: number;
  };
  readonly byRule: Readonly<Record<string, number>>;
  readonly withoutCustomer: number;
}

/**
 * Replays history against a draft campaign as if it had been active (schedule window ignored; active
 * days and hours kept), applying budget and caps exactly as `rewards_grant` would, in purchase order.
 * Purchases without a customer could only be rewarded through a claim: they are counted separately.
 */
export function simulateCampaign(input: SimulationInput, registries: RuleRegistries): SimulationResult {
  const c = input.campaign;
  const campaign: CampaignProps = {
    ...c,
    status: 'active',
    spent: Money.zero(c.currency),
    issuedCount: 0,
    schedule: { ...c.schedule, startsAt: new Date(0), endsAt: null },
  };
  let spent = Money.zero(c.currency);
  let issued = 0;
  const perCustomer = new Map<string, number>();
  const perDay = new Map<string, number>();
  const capped = { budget: 0, issuanceCap: 0, perCustomer: 0, perDay: 0 };
  const byRule: Record<string, number> = {};
  let matched = 0;
  let vouchers = 0;
  let voucherValue = Money.zero(c.currency);
  let drawEntries = 0;
  let points = 0;
  let plays = 0;
  let withoutCustomer = 0;
  for (const purchase of input.purchases) {
    const evaluation = evaluateCampaign(campaign, purchase.facts, input.now, 'post_purchase', registries);
    if (evaluation.rewards.length === 0) continue;
    matched += 1;
    if (purchase.customerId === null) {
      withoutCustomer += 1;
      continue;
    }
    const cost = rewardCost(evaluation.rewards.map((r) => r.reward), c.currency);
    const day = localDate(purchase.facts.purchase.occurredAt, c.schedule.timezone);
    const breach = checkCaps(
      { ...campaign, spent, issuedCount: issued },
      { spent, issuedCount: issued, customerIssued: perCustomer.get(purchase.customerId) ?? 0, dayIssued: perDay.get(day) ?? 0 },
      cost,
    );
    if (breach !== null) {
      if (breach.code === 'CAMPAIGN_BUDGET_EXHAUSTED') capped.budget += 1;
      else if (breach.code === 'ISSUANCE_CAP_REACHED') capped.issuanceCap += 1;
      else if (breach.code === 'PER_CUSTOMER_LIMIT') capped.perCustomer += 1;
      else capped.perDay += 1;
      continue;
    }
    spent = spent.add(cost);
    issued += 1;
    perCustomer.set(purchase.customerId, (perCustomer.get(purchase.customerId) ?? 0) + 1);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
    for (const grant of evaluation.rewards) {
      byRule[grant.ruleId] = (byRule[grant.ruleId] ?? 0) + 1;
      const r = grant.reward;
      if (r.kind === 'voucher') {
        vouchers += 1;
        if (r.value !== null) voucherValue = voucherValue.add(r.value);
      } else if (r.kind === 'draw_entries') drawEntries += r.entries;
      else if (r.kind === 'points') points += r.points;
      else if (r.kind === 'instant_win_play') plays += r.plays;
    }
  }
  const rate = Percentage.fromBasisPoints(input.redemptionRateBasisPoints);
  return {
    purchasesEvaluated: input.purchases.length,
    purchasesMatched: matched,
    awards: issued,
    vouchers,
    voucherValue,
    drawEntries,
    points,
    instantWinPlays: plays,
    projectedCost: spent,
    expectedRedemptions: Number(rate.applyTo(BigInt(vouchers))),
    expectedCost: spent.percentage(rate),
    cappedBy: capped,
    byRule,
    withoutCustomer,
  };
}
