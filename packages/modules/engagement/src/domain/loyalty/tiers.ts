import { type LoyaltyTierDefinition } from './program';

/** The highest tier whose threshold the points reach, or `null` below the first threshold. */
export function tierForPoints(
  tiers: readonly LoyaltyTierDefinition[],
  lifetimePoints: number,
): LoyaltyTierDefinition | null {
  let best: LoyaltyTierDefinition | null = null;
  for (const t of tiers)
    if (t.threshold <= lifetimePoints && (best === null || t.threshold > best.threshold)) best = t;
  return best;
}

function rank(tiers: readonly LoyaltyTierDefinition[], key: string | null): number {
  if (key === null) return -1;
  const sorted = [...tiers].sort((a, b) => a.threshold - b.threshold);
  return sorted.findIndex((t) => t.key === key);
}

export function findTier(
  tiers: readonly LoyaltyTierDefinition[],
  key: string | null,
): LoyaltyTierDefinition | null {
  return key === null ? null : (tiers.find((t) => t.key === key) ?? null);
}

/**
 * The tier a customer holds: the one their lifetime points reach, but never below a floor a reward
 * granted (`tier_upgrade`). A floor that names a tier the program no longer has is ignored.
 */
export function evaluateTier(
  tiers: readonly LoyaltyTierDefinition[],
  lifetimePoints: number,
  floorKey: string | null,
): string | null {
  const byPoints = tierForPoints(tiers, lifetimePoints);
  const floorRank = rank(tiers, floorKey);
  const pointsRank = rank(tiers, byPoints?.key ?? null);
  if (floorRank > pointsRank && floorKey !== null) return floorKey;
  return byPoints?.key ?? null;
}

export interface TierProgress {
  readonly current: LoyaltyTierDefinition | null;
  readonly next: LoyaltyTierDefinition | null;
  readonly pointsToNext: number;
  /** Progress from the current threshold to the next one, 0-10 000 basis points. */
  readonly progressBp: number;
}

/** "120 points to Gold": what the customer summary shows. */
export function tierProgress(
  tiers: readonly LoyaltyTierDefinition[],
  lifetimePoints: number,
  currentKey: string | null,
): TierProgress {
  const current = findTier(tiers, currentKey);
  const sorted = [...tiers].sort((a, b) => a.threshold - b.threshold);
  const currentRank = rank(tiers, currentKey);
  const next = sorted.slice(currentRank + 1).find((t) => t.threshold > lifetimePoints) ?? null;
  if (next === null) return { current, next: null, pointsToNext: 0, progressBp: 10_000 };
  const from = current?.threshold ?? 0;
  const span = Math.max(next.threshold - from, 1);
  const done = Math.min(Math.max(lifetimePoints - from, 0), span);
  return {
    current,
    next,
    pointsToNext: next.threshold - lifetimePoints,
    progressBp: Math.floor((done * 10_000) / span),
  };
}
