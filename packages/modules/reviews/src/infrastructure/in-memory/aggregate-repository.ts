import { ok, type AsyncResult } from '@pravah/kernel';
import { type RatingAggregateRepository } from '../../domain/ports';
import { type RatingAggregate } from '../../domain/rating-aggregate';
import { subjectKey, type SubjectRef, type SubjectType } from '../../domain/types';
import { type InMemoryReviewsStore } from './store';

export class InMemoryRatingAggregateRepository implements RatingAggregateRepository {
  constructor(private readonly store: InMemoryReviewsStore) {}

  get(subject: SubjectRef): AsyncResult<RatingAggregate | null> {
    return Promise.resolve(ok(this.store.aggregates.get(subjectKey(subject)) ?? null));
  }

  list(subjectType: SubjectType, subjectIds: readonly string[]): AsyncResult<RatingAggregate[]> {
    const found: RatingAggregate[] = [];
    for (const subjectId of subjectIds) {
      const aggregate = this.store.aggregates.get(subjectKey({ subjectType, subjectId }));
      if (aggregate !== undefined) found.push(aggregate);
    }
    return Promise.resolve(ok(found));
  }
}
