import { ok, type AsyncResult } from '@pravah/kernel';
import { type RatingAggregateRepository } from '../../domain/ports';
import { type RatingAggregate } from '../../domain/rating-aggregate';
import { type SubjectRef, type SubjectType } from '../../domain/types';
import { TABLES, type SupabaseLike } from './client';
import { many, one } from './errors';
import { AggregateRowSchema, toAggregate } from './rows';

/** `rating_aggregates` is a public read model: anyone may select it, only the trigger writes it. */
export class SupabaseRatingAggregateRepository implements RatingAggregateRepository {
  constructor(private readonly client: SupabaseLike) {}

  async get(subject: SubjectRef): AsyncResult<RatingAggregate | null> {
    const row = await one(
      this.client
        .from(TABLES.aggregates)
        .select('*')
        .eq('subject_type', subject.subjectType)
        .eq('subject_id', subject.subjectId.toLowerCase())
        .maybeSingle(),
      AggregateRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toAggregate(row.value));
  }

  async list(
    subjectType: SubjectType,
    subjectIds: readonly string[],
  ): AsyncResult<RatingAggregate[]> {
    if (subjectIds.length === 0) return ok([]);
    const rows = await many(
      this.client
        .from(TABLES.aggregates)
        .select('*')
        .eq('subject_type', subjectType)
        .in(
          'subject_id',
          subjectIds.map((id) => id.toLowerCase()),
        ),
      AggregateRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toAggregate)) : rows;
  }
}
