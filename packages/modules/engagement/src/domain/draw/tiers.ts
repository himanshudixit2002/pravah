import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { EngagementErrors } from '../errors';
import { type DrawTierId, type PrizeId } from '../ids';
import { tierSpecProblem, type DrawTierSpec } from './run-draw';

export const TIER_NAME_MAX = 80;
export const MAX_TIERS = 20;

/** One prize level of a draw: how many win it, how many alternates stand by. */
export interface DrawTier extends DrawTierSpec {
  readonly id: DrawTierId;
  readonly name: string;
  readonly prizeId: PrizeId;
}

/** Tiers sorted by tier number, names trimmed; every rule of `tierSpecProblem` plus names and size. */
export function validateTiers(tiers: readonly DrawTier[]): Result<DrawTier[], DomainError> {
  if (tiers.length > MAX_TIERS) {
    return err(EngagementErrors.DrawTiersInvalid({ reason: `at most ${MAX_TIERS} tiers` }));
  }
  const problem = tierSpecProblem(tiers);
  if (problem) return err(EngagementErrors.DrawTiersInvalid({ reason: problem }));
  const named = tiers.map((t) => ({ ...t, name: t.name.trim() }));
  const blank = named.find((t) => t.name.length === 0 || t.name.length > TIER_NAME_MAX);
  if (blank) {
    return err(
      EngagementErrors.DrawTiersInvalid({
        reason: `tier ${blank.tierNo} needs a name of 1-80 characters`,
      }),
    );
  }
  return ok(named.sort((a, b) => a.tierNo - b.tierNo));
}

/** Winners needed per prize: a prize used by several tiers needs the sum. */
export function stockNeededByPrize(tiers: readonly DrawTier[]): Map<PrizeId, number> {
  const needed = new Map<PrizeId, number>();
  for (const t of tiers) needed.set(t.prizeId, (needed.get(t.prizeId) ?? 0) + t.winnerCount);
  return needed;
}

export function tierByNo(tiers: readonly DrawTier[], tierNo: number): DrawTier | undefined {
  return tiers.find((t) => t.tierNo === tierNo);
}
