import { asId, ensureFeature, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { DrawCommandInputSchema, type DrawCommandInput, type DrawDto } from '../contracts/draws';
import { SEED_BYTES, seedCommitment, seedFromBytes } from '../domain/draw/fairness';
import { checkVersion, loadDraw, memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { checkTierPrizes } from './draw-support';
import { toDrawDto } from './dto';
import { parseInput } from './validate';

/**
 * Publishes a draft draw. The server seed is generated here, from the `RandomnessSource` port, and goes
 * straight to the secret vault (`draw_secrets`, service role only); the public record gets only its
 * SHA-256 commitment, before a single entry is known to be final (ADR-0110). Server-side only.
 */
export class ScheduleDrawUseCase {
  constructor(
    private readonly deps: Pick<EngagementDeps, 'draws' | 'prizes' | 'entitlements' | 'random'>,
  ) {}

  async execute(input: DrawCommandInput, ctx: ActorContext): AsyncResult<DrawDto> {
    const orgId = memberOrganization(ctx, PERMISSIONS.drawManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(DrawCommandInputSchema, input);
    if (!parsed.ok) return parsed;
    const feature = await ensureFeature(this.deps.entitlements, orgId.value, 'lucky_draws');
    if (!feature.ok) return feature;
    const draw = await loadDraw(this.deps, orgId.value, asId(parsed.value.drawId));
    if (!draw.ok) return draw;
    const version = checkVersion(draw.value.version, parsed.value.expectedVersion, 'draw');
    if (!version.ok) return version;
    const prizes = await checkTierPrizes(this.deps, orgId.value, draw.value.tiers, true);
    if (!prizes.ok) return prizes;
    const expected = draw.value.version;
    const seed = seedFromBytes(this.deps.random.bytes(SEED_BYTES));
    const scheduled = draw.value.schedule(seedCommitment(seed), ctx.clock.now());
    if (!scheduled.ok) return scheduled;
    const saved = await this.deps.draws.schedule(draw.value, seed, expected);
    if (!saved.ok) return saved;
    return ok(toDrawDto(saved.value));
  }
}
