import 'server-only';
import { type ActorContext, type AsyncResult, type MoneyJson } from '@pravah/kernel';
import { notConnected, type Gateway } from '../../sales/common/pending';

/**
 * The customer 360's loyalty and rewards sections. They mirror engagement's `LoyaltySummaryDto` and
 * rewards' `RewardGrantDto`; both modules are still being built, so their gateways answer
 * `MODULE_NOT_CONNECTED` until the composition root wires them (only these functions change then).
 */
export interface LoyaltySummaryView {
  readonly balance: number;
  readonly balanceValue: MoneyJson;
  readonly lifetimePoints: number;
  readonly tierName: string | null;
  readonly nextTierName: string | null;
  readonly pointsToNextTier: number;
  /** Progress to the next tier in basis points (0..10000). */
  readonly progressBp: number;
  readonly programActive: boolean;
}

/** Rewards' `REWARD_TYPES`. */
export const REWARD_TYPES = [
  'coupon',
  'voucher',
  'draw_entries',
  'points',
  'points_multiplier',
  'instant_win_play',
  'tier_upgrade',
  'discount',
  'free_item',
  'free_delivery',
] as const;
export type RewardTypeView = (typeof REWARD_TYPES)[number];

export interface RewardGrantView {
  readonly id: string;
  readonly campaignId: string;
  readonly campaignName: string | null;
  readonly rewardType: RewardTypeView;
  readonly sourceType: string;
  readonly grantedAt: string;
}

export interface LoyaltyGateway extends Gateway {
  readonly module: 'engagement';
  readonly loyaltySummary: (
    input: { readonly customerId: string },
    ctx: ActorContext,
  ) => AsyncResult<LoyaltySummaryView>;
}

export interface RewardsHistoryGateway extends Gateway {
  readonly module: 'rewards';
  readonly rewardHistory: (
    input: { readonly customerId: string; readonly limit: number },
    ctx: ActorContext,
  ) => AsyncResult<readonly RewardGrantView[]>;
}

const notConnectedLoyalty: LoyaltyGateway = {
  module: 'engagement',
  connected: false,
  loyaltySummary: notConnected('engagement'),
};

const notConnectedRewardsHistory: RewardsHistoryGateway = {
  module: 'rewards',
  connected: false,
  rewardHistory: notConnected('rewards'),
};

/** Engagement is not wired yet (README "Wiring status"); return its adapter here once it is. */
export function getLoyaltyGateway(): Promise<LoyaltyGateway> {
  return Promise.resolve(notConnectedLoyalty);
}

/** Rewards is not wired yet (README "Wiring status"); return its adapter here once it is. */
export function getRewardsHistoryGateway(): Promise<RewardsHistoryGateway> {
  return Promise.resolve(notConnectedRewardsHistory);
}
