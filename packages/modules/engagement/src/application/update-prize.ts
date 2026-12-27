import { asId, ok, type ActorContext, type AsyncResult, type Money } from '@pravah/kernel';
import { UpdatePrizeInputSchema, type PrizeDto, type UpdatePrizeInput } from '../contracts/prizes';
import { type PrizePatch } from '../domain/prize';
import { checkVersion, loadPrize, memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { toPrizeDto } from './dto';
import { moneyOf, parseInput } from './validate';

/** Edits a prize's catalog fields under optimistic concurrency; stock changes go through `AdjustPrizeStock`. */
export class UpdatePrizeUseCase {
  constructor(private readonly deps: Pick<EngagementDeps, 'prizes'>) {}

  async execute(input: UpdatePrizeInput, ctx: ActorContext): AsyncResult<PrizeDto> {
    const orgId = memberOrganization(ctx, PERMISSIONS.giftManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdatePrizeInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const prize = await loadPrize(this.deps, orgId.value, asId(p.prizeId));
    if (!prize.ok) return prize;
    const version = checkVersion(prize.value.version, p.expectedVersion, 'prize');
    if (!version.ok) return version;
    let value: Money | undefined;
    if (p.value !== undefined) {
      const parsedValue = moneyOf(p.value, 'value');
      if (!parsedValue.ok) return parsedValue;
      value = parsedValue.value;
    }
    const patch: PrizePatch = {
      name: p.name,
      description: p.description,
      imageFileIds: p.imageFileIds?.map((id) => asId<'FileId'>(id)),
      value,
      costSource: p.costSource,
      productId: p.productId,
      fulfilmentMethods: p.fulfilmentMethods,
      claimWindowDays: p.claimWindowDays,
      isActive: p.isActive,
    };
    const updated = prize.value.update(patch, ctx.clock.now());
    if (!updated.ok) return updated;
    const saved = await this.deps.prizes.save(prize.value, p.expectedVersion);
    if (!saved.ok) return saved;
    return ok(toPrizeDto(saved.value));
  }
}
