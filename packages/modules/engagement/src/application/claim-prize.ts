import { asId, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { ClaimPrizeInputSchema, type ClaimPrizeInput, type WinnerDto } from '../contracts/winners';
import { type PrizeClaimDetails } from '../domain/winner';
import { loadPrize } from './access';
import { type EngagementDeps } from './deps';
import { toWinnerDto } from './dto';
import { publishFrom } from './events';
import { parseInput } from './validate';
import { ownWinner } from './winner-support';

/** The winner claims a verified prize before the deadline: delivery address or pickup slot. */
export class ClaimPrizeUseCase {
  constructor(
    private readonly deps: Pick<
      EngagementDeps,
      'winners' | 'prizes' | 'customers' | 'publisher' | 'ids'
    >,
  ) {}

  async execute(input: ClaimPrizeInput, ctx: ActorContext): AsyncResult<WinnerDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(ClaimPrizeInputSchema, input);
    if (!parsed.ok) return parsed;
    const winner = await ownWinner(this.deps, ctx, asId(parsed.value.winnerId));
    if (!winner.ok) return winner;
    const w = winner.value.snapshot();
    const prize = await loadPrize(this.deps, w.organizationId, w.prizeId);
    if (!prize.ok) return prize;
    const c = parsed.value.claim;
    const details: PrizeClaimDetails =
      c.method === 'delivery'
        ? { method: 'delivery', address: c.address }
        : { method: 'pickup', pickupAt: c.pickupAt, branchId: c.branchId };
    const expected = winner.value.version;
    const claimed = winner.value.claimPrize(details, prize.value, ctx.clock.now());
    if (!claimed.ok) return claimed;
    const saved = await this.deps.winners.claim(winner.value, expected);
    if (!saved.ok) return saved;
    await publishFrom(this.deps, ctx, [winner.value]);
    return ok(toWinnerDto(saved.value));
  }
}
