import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { WinnerIdInputSchema, type WinnerDto, type WinnerIdInput } from '../contracts/winners';
import { loadPrize, memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { toWinnerDto } from './dto';
import { publishFrom } from './events';
import { parseInput } from './validate';
import { memberWinner } from './winner-support';

/**
 * The prize reached the winner (`gift.manage`). Emits `PrizeFulfilled` with the prize value and cost
 * source: accounting posts the promotional expense, and inventory issues one unit of the product for
 * inventory-backed prizes (ADR-0064, keyed by the winner).
 */
export class MarkPrizeDeliveredUseCase {
  constructor(
    private readonly deps: Pick<EngagementDeps, 'winners' | 'prizes' | 'publisher' | 'ids'>,
  ) {}

  async execute(input: WinnerIdInput, ctx: ActorContext): AsyncResult<WinnerDto> {
    const orgId = memberOrganization(ctx, PERMISSIONS.giftManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(WinnerIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const winner = await memberWinner(this.deps, orgId.value, asId(parsed.value.winnerId));
    if (!winner.ok) return winner;
    const prize = await loadPrize(this.deps, orgId.value, winner.value.snapshot().prizeId);
    if (!prize.ok) return prize;
    const expected = winner.value.version;
    const delivered = winner.value.markDelivered(prize.value, ctx.clock.now());
    if (!delivered.ok) return delivered;
    const saved = await this.deps.winners.markDelivered(winner.value, expected);
    if (!saved.ok) return saved;
    await publishFrom(this.deps, ctx, [winner.value]);
    return ok(toWinnerDto(saved.value));
  }
}
