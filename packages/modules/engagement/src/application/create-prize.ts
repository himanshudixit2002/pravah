import { asId, ensureFeature, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { CreatePrizeInputSchema, type CreatePrizeInput, type PrizeDto } from '../contracts/prizes';
import { Prize } from '../domain/prize';
import { memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { toPrizeDto } from './dto';
import { moneyOf, parseInput } from './validate';

/** Adds a prize to the catalog (`gift.manage`, feature `gifts`). */
export class CreatePrizeUseCase {
  constructor(private readonly deps: Pick<EngagementDeps, 'prizes' | 'entitlements' | 'ids'>) {}

  async execute(input: CreatePrizeInput, ctx: ActorContext): AsyncResult<PrizeDto> {
    const orgId = memberOrganization(ctx, PERMISSIONS.giftManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreatePrizeInputSchema, input);
    if (!parsed.ok) return parsed;
    const feature = await ensureFeature(this.deps.entitlements, orgId.value, 'gifts');
    if (!feature.ok) return feature;
    const value = moneyOf(parsed.value.value, 'value');
    if (!value.ok) return value;
    const prize = Prize.create({
      id: this.deps.ids.next<'PrizeId'>(),
      organizationId: orgId.value,
      name: parsed.value.name,
      description: parsed.value.description,
      imageFileIds: (parsed.value.imageFileIds ?? []).map((id) => asId<'FileId'>(id)),
      value: value.value,
      costSource: parsed.value.costSource,
      productId: parsed.value.productId,
      fulfilmentMethods: parsed.value.fulfilmentMethods,
      claimWindowDays: parsed.value.claimWindowDays,
      stock: parsed.value.stock,
      now: ctx.clock.now(),
    });
    if (!prize.ok) return prize;
    const saved = await this.deps.prizes.insert(prize.value);
    if (!saved.ok) return saved;
    return ok(toPrizeDto(prize.value));
  }
}
