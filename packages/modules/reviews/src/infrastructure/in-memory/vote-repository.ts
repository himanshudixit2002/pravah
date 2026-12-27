import { err, ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { checkVote } from '../../domain/engagement-rules';
import { ReviewErrors } from '../../domain/errors';
import { type HelpfulVoteRepository } from '../../domain/ports';
import { type VoteOutcome } from '../../domain/review-view';
import { type ReviewId } from '../../domain/types';
import { type InMemoryReviewsStore } from './store';

/** Mirrors `reviews_vote`: one mark per user and review, the count always equals the marks. */
export class InMemoryHelpfulVoteRepository implements HelpfulVoteRepository {
  constructor(private readonly store: InMemoryReviewsStore) {}

  cast(reviewId: ReviewId, voterId: UserId, helpful: boolean): AsyncResult<VoteOutcome> {
    const review = this.store.reviews.get(reviewId);
    if (review === undefined)
      return Promise.resolve(err(ReviewErrors.ReviewNotFound({ reviewId })));
    const key = this.store.voteKey(reviewId, voterId);
    if (helpful) {
      const allowed = checkVote({
        id: reviewId,
        status: review.status,
        viewerIsAuthor: review.userId === voterId,
      });
      if (!allowed.ok) return Promise.resolve(allowed);
      if (!this.store.votes.has(key)) {
        this.store.votes.set(key, { reviewId, userId: voterId, votedAt: this.store.clock.now() });
      }
    } else {
      this.store.votes.delete(key);
    }
    const helpfulCount = [...this.store.votes.values()].filter(
      (v) => v.reviewId === reviewId,
    ).length;
    // Not a content change: the review's version stays as it is.
    this.store.reviews.set(reviewId, { ...review, helpfulCount });
    return Promise.resolve(ok({ reviewId, helpfulCount, voted: helpful }));
  }
}
