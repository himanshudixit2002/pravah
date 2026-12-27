import { asId, ensureFeature, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { CreateDrawInputSchema, type CreateDrawInput, type DrawDto } from '../contracts/draws';
import { Draw } from '../domain/draw/draw';
import { memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { checkTierPrizes, toTiers } from './draw-support';
import { toDrawDto } from './dto';
import { parseInput } from './validate';

/** Creates a draft draw for a campaign: tiers and prizes, schedule, entropy, compliance (`draw.manage`). */
export class CreateDrawUseCase {
  constructor(
    private readonly deps: Pick<EngagementDeps, 'draws' | 'prizes' | 'entitlements' | 'ids'>,
  ) {}

  async execute(input: CreateDrawInput, ctx: ActorContext): AsyncResult<DrawDto> {
    const orgId = memberOrganization(ctx, PERMISSIONS.drawManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateDrawInputSchema, input);
    if (!parsed.ok) return parsed;
    const feature = await ensureFeature(this.deps.entitlements, orgId.value, 'lucky_draws');
    if (!feature.ok) return feature;
    const p = parsed.value;
    const tiers = toTiers(p.tiers, [], this.deps.ids);
    const prizes = await checkTierPrizes(this.deps, orgId.value, tiers, false);
    if (!prizes.ok) return prizes;
    const draw = Draw.create({
      id: this.deps.ids.next<'DrawId'>(),
      organizationId: orgId.value,
      campaignId: asId(p.campaignId),
      name: p.name,
      description: p.description,
      mode: p.mode,
      scheduledAt: new Date(p.scheduledAt),
      entriesCloseAt: p.entriesCloseAt === undefined ? undefined : new Date(p.entriesCloseAt),
      timezone: p.timezone,
      entropyValue: p.entropyValue,
      onePrizePerCustomer: p.onePrizePerCustomer,
      compliance: p.compliance,
      tiers,
      now: ctx.clock.now(),
    });
    if (!draw.ok) return draw;
    const saved = await this.deps.draws.insert(draw.value);
    if (!saved.ok) return saved;
    return ok(toDrawDto(draw.value));
  }
}
