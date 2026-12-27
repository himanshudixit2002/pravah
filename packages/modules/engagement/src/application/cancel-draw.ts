import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { CancelDrawInputSchema, type CancelDrawInput, type DrawDto } from '../contracts/draws';
import { checkVersion, loadDraw, memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { toDrawDto } from './dto';
import { publishFrom } from './events';
import { parseInput } from './validate';

/**
 * Calls off a draw that has not started (`draw.manage`). Its entries go back to the campaign pool for
 * the next draw; the record and its commitments stay for audit. Emits `DrawCancelled`.
 */
export class CancelDrawUseCase {
  constructor(private readonly deps: Pick<EngagementDeps, 'draws' | 'publisher' | 'ids'>) {}

  async execute(input: CancelDrawInput, ctx: ActorContext): AsyncResult<DrawDto> {
    const orgId = memberOrganization(ctx, PERMISSIONS.drawManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CancelDrawInputSchema, input);
    if (!parsed.ok) return parsed;
    const draw = await loadDraw(this.deps, orgId.value, asId(parsed.value.drawId));
    if (!draw.ok) return draw;
    const version = checkVersion(draw.value.version, parsed.value.expectedVersion, 'draw');
    if (!version.ok) return version;
    const expected = draw.value.version;
    const cancelled = draw.value.cancel(parsed.value.reason, ctx.clock.now());
    if (!cancelled.ok) return cancelled;
    const saved = await this.deps.draws.cancel(draw.value, expected);
    if (!saved.ok) return saved;
    await publishFrom(this.deps, ctx, [draw.value]);
    return ok(toDrawDto(saved.value));
  }
}
