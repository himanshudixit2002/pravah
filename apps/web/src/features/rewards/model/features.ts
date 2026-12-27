import { type FeatureKey } from '@pravah/kernel';

/** Plan features the growth screens gate on (SPEC "Plans and entitlements", coupons and rewards). */
export const GROWTH_FEATURES = [
  'coupons',
  'vouchers',
  'gifts',
  'loyalty',
  'lucky_draws',
  'instant_win',
  'referrals',
  'campaign_simulation',
] as const satisfies readonly FeatureKey[];
export type GrowthFeature = (typeof GROWTH_FEATURES)[number];

/** Which growth features the organization's plan includes. */
export type GrowthFeatureMap = Readonly<Record<GrowthFeature, boolean>>;

export function isGrowthFeature(feature: string): feature is GrowthFeature {
  return (GROWTH_FEATURES as readonly string[]).includes(feature);
}
