import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { UpdateDrawInputSchema, type DrawDto, type UpdateDrawInput } from '../contracts/draws';
import { type DrawSettings } from '../domain/draw/draw';
import { checkVersion, loadDraw, memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { checkTierPrizes, toTiers } from './draw-support';
import { toDrawDto } from './dto';
import { parseInput } from './validate';

/** Edits a draft draw; once scheduled the seed is committed and nothing that affects fairness may change. */
export class UpdateDrawUseCase {
  constructor(private readonly deps: Pick<EngagementDeps, 'draws' | 'prizes' | 'ids'>) {}

  async execute(input: UpdateDrawInput, ctx: ActorContext): AsyncResult<DrawDto> {
    const orgId = memberOrganization(ctx, PERMISSIONS.drawManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdateDrawInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const draw = await loadDraw(this.deps, orgId.value, asId(p.drawId));
    if (!draw.ok) return draw;
    const version = checkVersion(draw.value.version, p.expectedVersion, 'draw');
    if (!version.ok) return version;
    const tiers =
      p.tiers === undefined ? undefined : toTiers(p.tiers, draw.value.tiers, this.deps.ids);
    if (tiers) {
      const prizes = await checkTierPrizes(this.deps, orgId.value, tiers, false);
      if (!prizes.ok) return prizes;
    }
    const patch: Partial<DrawSettings> = {
      ...(p.name === undefined ? {} : { name: p.name }),
      ...(p.description === undefined ? {} : { description: p.description }),
      ...(p.mode === undefined ? {} : { mode: p.mode }),
      ...(p.scheduledAt === undefined ? {} : { scheduledAt: new Date(p.scheduledAt) }),
      ...(p.entriesCloseAt === undefined ? {} : { entriesCloseAt: new Date(p.entriesCloseAt) }),
      ...(p.timezone === undefined ? {} : { timezone: p.timezone }),
      ...(p.entropyValue === undefined ? {} : { entropyValue: p.entropyValue }),
      ...(p.onePrizePerCustomer === undefined
        ? {}
        : { onePrizePerCustomer: p.onePrizePerCustomer }),
      ...(p.compliance === undefined ? {} : { compliance: p.compliance }),
      ...(tiers === undefined ? {} : { tiers }),
    };
    const updated = draw.value.update(patch, ctx.clock.now());
    if (!updated.ok) return updated;
    const saved = await this.deps.draws.save(draw.value, p.expectedVersion);
    if (!saved.ok) return saved;
    return ok(toDrawDto(saved.value));
  }
}
