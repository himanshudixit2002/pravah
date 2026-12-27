import { err, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type VoteResultDto } from '../contracts/dtos';
import { VoteHelpfulInputSchema, type VoteHelpfulInput } from '../contracts/inputs';
import { checkVote } from '../domain/engagement-rules';
import { ReviewErrors } from '../domain/errors';
import { type ReviewId } from '../domain/types';
import { type ReviewsDeps } from './deps';
import { parseInput } from './validate';

/**
 * Marks a published review by someone else as helpful (`helpful` true) or withdraws the mark.
 * Idempotent per user and review; the review's helpful count is the number of marks.
 */
export class VoteHelpfulUseCase {
  constructor(private readonly deps: Pick<ReviewsDeps, 'readModel' | 'votes'>) {}

  async execute(input: VoteHelpfulInput, ctx: ActorContext): AsyncResult<VoteResultDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(VoteHelpfulInputSchema, input);
    if (!parsed.ok) return parsed;
    const { reviewId, helpful } = parsed.value;
    const found = await this.deps.readModel.getForViewer(reviewId as ReviewId, actor.value);
    if (!found.ok) return found;
    const view = found.value;
    if (view === null) return err(ReviewErrors.ReviewNotFound({ reviewId }));
    // Withdrawing needs no check: it only ever removes the caller's own mark.
    if (helpful) {
      const allowed = checkVote(view);
      if (!allowed.ok) return allowed;
    }
    const outcome = await this.deps.votes.cast(view.id as ReviewId, actor.value, helpful);
    if (!outcome.ok) return outcome;
    return ok({
      reviewId: outcome.value.reviewId,
      helpfulCount: outcome.value.helpfulCount,
      voted: outcome.value.voted,
    });
  }
}
