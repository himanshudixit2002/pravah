import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  StartFulfilmentInputSchema,
  type StartFulfilmentInput,
  type WinnerDto,
} from '../contracts/winners';
import { memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { toWinnerDto } from './dto';
import { parseInput } from './validate';
import { memberWinner } from './winner-support';

function nonBlank(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

/** A claimed prize is on its way (`gift.manage`): carrier and tracking reference for the winner. */
export class StartFulfilmentUseCase {
  constructor(private readonly deps: Pick<EngagementDeps, 'winners'>) {}

  async execute(input: StartFulfilmentInput, ctx: ActorContext): AsyncResult<WinnerDto> {
    const orgId = memberOrganization(ctx, PERMISSIONS.giftManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(StartFulfilmentInputSchema, input);
    if (!parsed.ok) return parsed;
    const winner = await memberWinner(this.deps, orgId.value, asId(parsed.value.winnerId));
    if (!winner.ok) return winner;
    const expected = winner.value.version;
    const started = winner.value.startFulfilment(
      {
        carrier: nonBlank(parsed.value.carrier),
        trackingRef: nonBlank(parsed.value.trackingRef),
        note: nonBlank(parsed.value.note),
      },
      ctx.clock.now(),
    );
    if (!started.ok) return started;
    const saved = await this.deps.winners.startFulfilment(winner.value, expected);
    if (!saved.ok) return saved;
    return ok(toWinnerDto(saved.value));
  }
}
