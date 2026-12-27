import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  AdjustPrizeStockInputSchema,
  type AdjustPrizeStockInput,
  type PrizeDto,
} from '../contracts/prizes';
import { loadPrize, memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { toPrizeDto } from './dto';
import { parseInput } from './validate';

/**
 * Corrects prize stock (received more, damaged, counted). The domain check gives a friendly error; the
 * repository applies the delta atomically under a row lock, so concurrent awards cannot oversell.
 */
export class AdjustPrizeStockUseCase {
  constructor(private readonly deps: Pick<EngagementDeps, 'prizes'>) {}

  async execute(input: AdjustPrizeStockInput, ctx: ActorContext): AsyncResult<PrizeDto> {
    const orgId = memberOrganization(ctx, PERMISSIONS.giftManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(AdjustPrizeStockInputSchema, input);
    if (!parsed.ok) return parsed;
    const prize = await loadPrize(this.deps, orgId.value, asId(parsed.value.prizeId));
    if (!prize.ok) return prize;
    const check = prize.value.adjustStock(parsed.value.delta, ctx.clock.now());
    if (!check.ok) return check;
    const adjusted = await this.deps.prizes.adjustStock(
      orgId.value,
      prize.value.id,
      parsed.value.delta,
      parsed.value.reason.trim(),
    );
    if (!adjusted.ok) return adjusted;
    return ok(toPrizeDto(adjusted.value));
  }
}
