import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  DrawIdInputSchema,
  VerifyDrawProofInputSchema,
  type DrawIdInput,
  type DrawPublicDto,
  type DrawVerificationDto,
  type GetDrawVerificationDto,
  type VerifyDrawProofInput,
} from '../../contracts/draws';
import { verifyDrawDetailed } from '../../domain/draw/proof';
import { EngagementErrors } from '../../domain/errors';
import { type EngagementDeps } from '../deps';
import { toDrawPublicDto, toProofDto } from '../dto';
import { parseInput } from '../validate';

/**
 * Countdown and live-reveal data for the public draw page (anyone, signed in or not). Built from
 * `engagement_draw_public`: commitments yes, seed never; winners are masked and appear only once the
 * draw completed.
 */
export class GetDrawPublicQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'readModel'>) {}

  async execute(input: DrawIdInput, ctx: ActorContext): AsyncResult<DrawPublicDto> {
    const parsed = parseInput(DrawIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const view = await this.deps.readModel.drawPublic(asId(parsed.value.drawId));
    if (!view.ok) return view;
    if (view.value === null)
      return err(EngagementErrors.DrawNotFound({ drawId: parsed.value.drawId }));
    return ok(toDrawPublicDto(view.value, ctx.clock.now()));
  }
}

/** The public verification page: the published proof and its recomputation, check by check. */
export class GetDrawVerificationQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'readModel'>) {}

  async execute(input: DrawIdInput): AsyncResult<GetDrawVerificationDto> {
    const parsed = parseInput(DrawIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.readModel.drawProof(asId(parsed.value.drawId));
    if (!found.ok) return found;
    if (found.value === null)
      return err(EngagementErrors.DrawNotFound({ drawId: parsed.value.drawId }));
    const verification = verifyDrawDetailed(found.value.proof, found.value.published);
    return ok({ proof: toProofDto(found.value.proof), verification });
  }
}

/** Anyone can paste a downloaded proof and check it; pure, no data access. */
export class VerifyDrawProofUseCase {
  execute(input: VerifyDrawProofInput): AsyncResult<DrawVerificationDto> {
    const parsed = parseInput(VerifyDrawProofInputSchema, input);
    if (!parsed.ok) return Promise.resolve(parsed);
    return Promise.resolve(
      ok(
        verifyDrawDetailed(parsed.value.proof, {
          seedCommitmentHash: parsed.value.seedCommitmentHash,
          committedEntryListHash: parsed.value.committedEntryListHash,
        }),
      ),
    );
  }
}
