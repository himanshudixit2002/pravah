import { CommonErrors, err, ok, type AsyncResult } from '@pravah/kernel';
import { ReviewErrors } from '../../domain/errors';
import { type ReplyRepository } from '../../domain/ports';
import { Reply } from '../../domain/reply';
import { type ReviewId } from '../../domain/types';
import { type InMemoryReviewsStore } from './store';

export class InMemoryReplyRepository implements ReplyRepository {
  constructor(private readonly store: InMemoryReviewsStore) {}

  findByReview(reviewId: ReviewId): AsyncResult<Reply | null> {
    const props = this.store.replies.get(reviewId);
    return Promise.resolve(ok(props === undefined ? null : Reply.rehydrate({ ...props })));
  }

  /** Mirrors `reviews_reply`: the review must exist and not be removed; versions guard both paths. */
  save(reply: Reply, expectedVersion: number | null): AsyncResult<Reply> {
    const props = reply.props;
    const review = this.store.reviews.get(props.reviewId);
    if (review?.organizationId !== props.organizationId) {
      return Promise.resolve(err(ReviewErrors.ReviewNotFound({ reviewId: props.reviewId })));
    }
    if (review.status === 'removed') {
      return Promise.resolve(err(ReviewErrors.ReviewRemoved({ reviewId: props.reviewId })));
    }
    const current = this.store.replies.get(props.reviewId);
    const actual = current?.version ?? null;
    if (actual !== expectedVersion) {
      return Promise.resolve(
        err(CommonErrors.Conflict({ record: 'reply', actual, expected: expectedVersion })),
      );
    }
    this.store.replies.set(props.reviewId, { ...props });
    return Promise.resolve(ok(Reply.rehydrate({ ...props })));
  }
}
