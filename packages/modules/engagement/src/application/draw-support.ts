import {
  asId,
  err,
  ok,
  type AsyncResult,
  type IdGenerator,
  type OrganizationId,
} from '@pravah/kernel';
import { type TierInput } from '../contracts/draws';
import { type DrawTier, stockNeededByPrize } from '../domain/draw/tiers';
import { EngagementErrors } from '../domain/errors';
import { type DrawTierId } from '../domain/ids';
import { type EngagementDeps } from './deps';

/** Tier input to domain tiers; a tier number that already existed keeps its id. */
export function toTiers(
  input: readonly TierInput[],
  existing: readonly DrawTier[],
  ids: IdGenerator,
): DrawTier[] {
  return input.map((t) => ({
    id: existing.find((e) => e.tierNo === t.tierNo)?.id ?? ids.next<'DrawTierId'>(),
    tierNo: t.tierNo,
    name: t.name,
    prizeId: asId<'PrizeId'>(t.prizeId),
    winnerCount: t.winnerCount,
    alternateCount: t.alternateCount,
  }));
}

/**
 * Every tier's prize exists, is offered, and (when `checkStock`) has stock for its winners. The final
 * word is the SQL run function, which takes the stock under a row lock.
 */
export async function checkTierPrizes(
  deps: Pick<EngagementDeps, 'prizes'>,
  organizationId: OrganizationId,
  tiers: readonly DrawTier[],
  checkStock: boolean,
): AsyncResult<void> {
  const needed = stockNeededByPrize(tiers);
  const prizes = await deps.prizes.findByIds(organizationId, [...needed.keys()]);
  if (!prizes.ok) return prizes;
  for (const [prizeId, count] of needed) {
    const prize = prizes.value.find((p) => p.id === prizeId);
    if (!prize) return err(EngagementErrors.PrizeNotFound({ prizeId }));
    if (!prize.isAvailable()) return err(EngagementErrors.PrizeInactive({ prizeId }));
    if (checkStock && prize.stock < count) {
      return err(
        EngagementErrors.PrizeStockInsufficient({ prizeId, stock: prize.stock, needed: count }),
      );
    }
  }
  return ok();
}

export function tierIdOf(tiers: readonly DrawTier[], tierNo: number): DrawTierId | null {
  return tiers.find((t) => t.tierNo === tierNo)?.id ?? null;
}
