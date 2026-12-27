import { asId, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  VerifyWinnerInputSchema,
  type VerifyWinnerInput,
  type WinnerDto,
} from '../contracts/winners';
import { disqualificationReason } from '../domain/winner';
import { memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { toWinnerDto } from './dto';
import { parseInput } from './validate';
import { forfeitWinner, memberWinner } from './winner-support';

/**
 * The business checks a winner's identity and eligibility (`draw.run`): verify, or disqualify with a
 * reason, which forfeits the prize to the next alternate.
 */
export class VerifyWinnerUseCase {
  constructor(
    private readonly deps: Pick<EngagementDeps, 'winners' | 'prizes' | 'publisher' | 'ids'>,
  ) {}

  async execute(input: VerifyWinnerInput, ctx: ActorContext): AsyncResult<WinnerDto> {
    const orgId = memberOrganization(ctx, PERMISSIONS.drawRun);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(VerifyWinnerInputSchema, input);
    if (!parsed.ok) return parsed;
    const winner = await memberWinner(this.deps, orgId.value, asId(parsed.value.winnerId));
    if (!winner.ok) return winner;
    if (parsed.value.decision === 'disqualify') {
      const reason = disqualificationReason(parsed.value.reason);
      if (!reason.ok) return reason;
      const forfeited = await forfeitWinner(
        this.deps,
        winner.value,
        'disqualified',
        reason.value,
        ctx,
      );
      if (!forfeited.ok) return forfeited;
      return ok(toWinnerDto(forfeited.value.forfeited));
    }
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const expected = winner.value.version;
    const verified = winner.value.verify(actor.value, ctx.clock.now());
    if (!verified.ok) return verified;
    const saved = await this.deps.winners.verify(winner.value, expected);
    if (!saved.ok) return saved;
    return ok(toWinnerDto(saved.value));
  }
}
