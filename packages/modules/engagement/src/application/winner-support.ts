import {
  CommonErrors,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { EngagementErrors } from '../domain/errors';
import { type WinnerId } from '../domain/ids';
import { type WinnerForfeit } from '../domain/ports';
import { Winner, type ForfeitReason } from '../domain/winner';
import { loadPrize, ownCustomer } from './access';
import { type EngagementDeps } from './deps';
import { publishFrom } from './events';

/** A winner of the member's organization (RLS already limits what `findById` returns). */
export async function memberWinner(
  deps: Pick<EngagementDeps, 'winners'>,
  organizationId: OrganizationId,
  id: WinnerId,
): AsyncResult<Winner> {
  const found = await deps.winners.findById(id);
  if (!found.ok) return found;
  if (found.value?.snapshot().organizationId !== organizationId) {
    return err(EngagementErrors.WinnerNotFound({ winnerId: id }));
  }
  return ok(found.value);
}

/** A winner row of the signed-in customer. */
export async function ownWinner(
  deps: Pick<EngagementDeps, 'winners' | 'customers'>,
  ctx: ActorContext,
  id: WinnerId,
): AsyncResult<Winner> {
  const found = await deps.winners.findById(id);
  if (!found.ok) return found;
  if (found.value === null) return err(EngagementErrors.WinnerNotFound({ winnerId: id }));
  const customer = await ownCustomer(deps, ctx, found.value.snapshot().organizationId);
  if (!customer.ok) return err(EngagementErrors.WinnerNotFound({ winnerId: id }));
  if (customer.value !== found.value.customerId) {
    return err(CommonErrors.Forbidden({ reason: 'not your prize' }));
  }
  return ok(found.value);
}

/**
 * Forfeits a winner and hands the prize to the next alternate of the same draw tier, who is announced
 * with a fresh claim window. Without an alternate (or for instant-win prizes) the unit goes back to
 * stock. Emits `PrizeForfeited` and, for a replacement, `WinnerAnnounced`.
 */
export async function forfeitWinner(
  deps: Pick<EngagementDeps, 'winners' | 'prizes' | 'publisher' | 'ids'>,
  winner: Winner,
  reason: ForfeitReason,
  detail: string | null,
  ctx: ActorContext,
): AsyncResult<WinnerForfeit> {
  const w = winner.snapshot();
  const now = ctx.clock.now();
  const expected = winner.version;
  const prize = await loadPrize(deps, w.organizationId, w.prizeId);
  if (!prize.ok) return prize;
  let replacement: Winner | null = null;
  if (w.drawId !== null) {
    const alternate = await deps.winners.nextAlternate(winner);
    if (!alternate.ok) return alternate;
    if (alternate.value !== null) {
      replacement = Winner.announce({
        id: alternate.value.winnerId,
        organizationId: w.organizationId,
        drawId: w.drawId,
        playId: null,
        customerId: alternate.value.customerId,
        prize: prize.value,
        tierNo: w.tierNo,
        announcedAt: now,
      });
    }
  }
  const forfeited = winner.forfeit(reason, detail, replacement?.id ?? null, now);
  if (!forfeited.ok) return forfeited;
  const saved = await deps.winners.forfeit({ forfeited: winner, replacement, reason }, expected);
  if (!saved.ok) return saved;
  await publishFrom(deps, ctx, [winner, replacement]);
  return ok(saved.value);
}
