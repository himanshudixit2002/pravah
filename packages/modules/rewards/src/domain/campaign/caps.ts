import { Money, type DomainError } from '@pravah/kernel';
import { RewardsErrors } from '../errors';
import { type RewardItem } from '../rules/types';
import { type CampaignProps } from './campaign';

/** Counters an award is checked against (one row lock in SQL; plain values in memory and simulation). */
export interface CapState {
  readonly spent: Money;
  readonly issuedCount: number;
  readonly customerIssued: number;
  readonly dayIssued: number;
}

/**
 * The monetary cost of rewards against the campaign budget: voucher values and discounts. Draw entries,
 * points, multipliers, plays and tier upgrades cost nothing here (their value lives in engagement).
 */
export function rewardCost(items: readonly RewardItem[], currency: string): Money {
  let cost = Money.zero(currency);
  for (const item of items) {
    if (item.kind === 'voucher' && item.value !== null) cost = cost.add(item.value);
    if (item.kind === 'discount') cost = cost.add(item.amount);
  }
  return cost;
}

/**
 * The same checks, in the same order, as `rewards_grant`: budget, issuance cap, per-customer limit,
 * per-day limit. Returns the first breached limit, or null when the award fits.
 */
export function checkCaps(campaign: CampaignProps, state: CapState, cost: Money): DomainError | null {
  if (campaign.budget !== null && state.spent.add(cost).greaterThan(campaign.budget)) {
    return RewardsErrors.CampaignBudgetExhausted({
      campaignId: campaign.id,
      budget: campaign.budget.amount.toString(),
      spent: state.spent.amount.toString(),
      cost: cost.amount.toString(),
    });
  }
  if (campaign.issuanceCap !== null && state.issuedCount + 1 > campaign.issuanceCap) {
    return RewardsErrors.IssuanceCapReached({ campaignId: campaign.id, cap: campaign.issuanceCap });
  }
  if (campaign.perCustomerLimit !== null && state.customerIssued + 1 > campaign.perCustomerLimit) {
    return RewardsErrors.PerCustomerLimit({ campaignId: campaign.id, limit: campaign.perCustomerLimit });
  }
  if (campaign.perDayLimit !== null && state.dayIssued + 1 > campaign.perDayLimit) {
    return RewardsErrors.PerDayLimit({ campaignId: campaign.id, limit: campaign.perDayLimit });
  }
  return null;
}

/** Codes of the cap errors a grant attempt may legitimately end with (expected, not retried). */
export const CAP_ERROR_CODES: readonly string[] = [
  'CAMPAIGN_BUDGET_EXHAUSTED',
  'ISSUANCE_CAP_REACHED',
  'PER_CUSTOMER_LIMIT',
  'PER_DAY_LIMIT',
  'CAMPAIGN_INACTIVE',
];

export function isCapError(error: DomainError): boolean {
  return CAP_ERROR_CODES.includes(error.code);
}
