import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { ReviewErrors } from '../../domain/errors';
import { type ReviewRepository } from '../../domain/ports';
import { Review, type ReviewProps } from '../../domain/review';
import { subjectKey, type ReviewId, type SubjectRef } from '../../domain/types';
import { type InMemoryReviewsStore } from './store';

/** Copies arrays so callers can never mutate stored state through a returned aggregate. */
function snapshot(props: ReviewProps): ReviewProps {
  return {
    ...props,
    photoFileIds: [...props.photoFileIds],
    editHistory: props.editHistory.map((e) => ({ ...e, photoFileIds: [...e.photoFileIds] })),
  };
}

export class InMemoryReviewRepository implements ReviewRepository {
  constructor(private readonly store: InMemoryReviewsStore) {}

  findById(id: ReviewId): AsyncResult<Review | null> {
    const props = this.store.reviews.get(id);
    return Promise.resolve(ok(props === undefined ? null : Review.rehydrate(snapshot(props))));
  }

  findLiveByAuthor(userId: UserId, subject: SubjectRef): AsyncResult<Review | null> {
    const live = this.live(userId, subject);
    return Promise.resolve(ok(live === undefined ? null : Review.rehydrate(snapshot(live))));
  }

  /** Mirrors the partial unique index `reviews_one_live_per_subject_idx`. */
  async create(review: Review): AsyncResult<Review> {
    const props = review.props;
    const live = this.live(props.userId, props);
    if (live !== undefined) return err(ReviewErrors.AlreadyReviewed({ reviewId: live.id }));
    if (this.store.reviews.has(props.id)) return err(CommonErrors.Conflict({ record: 'review' }));
    this.store.reviews.set(props.id, snapshot(props));
    await this.store.refreshAggregate(props, props.organizationId);
    return ok(Review.rehydrate(snapshot(props)));
  }

  async saveEdit(review: Review, expectedVersion: number): AsyncResult<Review> {
    return this.replace(review, (current) =>
      current.version === expectedVersion
        ? ok()
        : err(
            CommonErrors.Conflict({
              record: 'review',
              actual: current.version,
              expected: expectedVersion,
            }),
          ),
    );
  }

  saveAuthorRemoval(review: Review): AsyncResult<Review> {
    return this.replace(review, (current) =>
      current.userId === review.props.userId
        ? ok()
        : err(CommonErrors.Forbidden({ reason: 'only the author can delete a review' })),
    );
  }

  saveModeration(review: Review): AsyncResult<Review> {
    return this.replace(review, () => ok());
  }

  reassignCustomers(
    organizationId: OrganizationId,
    survivor: CustomerId,
    losers: readonly CustomerId[],
  ): AsyncResult<number> {
    const moving = new Set<string>(losers);
    let moved = 0;
    for (const [id, props] of this.store.reviews) {
      if (
        props.organizationId === organizationId &&
        props.customerId !== null &&
        moving.has(props.customerId)
      ) {
        this.store.reviews.set(id, { ...props, customerId: survivor });
        moved += 1;
      }
    }
    return Promise.resolve(ok(moved));
  }

  private live(userId: string, subject: SubjectRef): ReviewProps | undefined {
    const key = subjectKey(subject);
    return [...this.store.reviews.values()].find(
      (r) => r.userId === userId && subjectKey(r) === key && r.status !== 'removed',
    );
  }

  private async replace(
    review: Review,
    guard: (current: ReviewProps) => Result<void, DomainError>,
  ): AsyncResult<Review> {
    const props = review.props;
    const current = this.store.reviews.get(props.id);
    if (current === undefined) return err(ReviewErrors.ReviewNotFound({ reviewId: props.id }));
    const allowed = guard(current);
    if (!allowed.ok) return allowed;
    // Helpful votes are counted by the vote repository; an aggregate loaded earlier must not reset it.
    const next = snapshot({ ...props, helpfulCount: current.helpfulCount });
    this.store.reviews.set(props.id, next);
    await this.store.refreshAggregate(props, props.organizationId);
    return ok(Review.rehydrate(snapshot(next)));
  }
}
