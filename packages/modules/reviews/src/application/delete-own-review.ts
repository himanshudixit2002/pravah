import { err, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { ReviewRefInputSchema, type ReviewRefInput } from '../contracts/inputs';
import { ReviewErrors } from '../domain/errors';
import { type ReviewId } from '../domain/types';
import { type ReviewsDeps } from './deps';
import { parseInput } from './validate';

/**
 * The author deletes their review at any time: it leaves listings and the rating, and the slot
 * frees up for a new review later. Deleting an already removed review is a no-op.
 */
export class DeleteOwnReviewUseCase {
  constructor(private readonly deps: Pick<ReviewsDeps, 'reviews'>) {}

  async execute(input: ReviewRefInput, ctx: ActorContext): AsyncResult<void> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(ReviewRefInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.reviews.findById(parsed.value.reviewId as ReviewId);
    if (!found.ok) return found;
    const review = found.value;
    if (review === null)
      return err(ReviewErrors.ReviewNotFound({ reviewId: parsed.value.reviewId }));
    const removed = review.removeByAuthor(actor.value, ctx.clock.now());
    if (!removed.ok) return removed;
    if (!removed.value.changed) return ok();
    const saved = await this.deps.reviews.saveAuthorRemoval(review);
    return saved.ok ? ok() : saved;
  }
}
