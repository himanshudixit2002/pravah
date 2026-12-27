import { ok, type AsyncResult } from '@pravah/kernel';
import { type ReplyRepository } from '../../domain/ports';
import { Reply } from '../../domain/reply';
import { type ReviewId } from '../../domain/types';
import { FUNCTIONS, TABLES, type SupabaseLike } from './client';
import { one, required } from './errors';
import { ReplyRowSchema, toReplyProps } from './rows';

export class SupabaseReplyRepository implements ReplyRepository {
  constructor(private readonly client: SupabaseLike) {}

  async findByReview(reviewId: ReviewId): AsyncResult<Reply | null> {
    const row = await one(
      this.client.from(TABLES.replies).select('*').eq('review_id', reviewId).maybeSingle(),
      ReplyRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Reply.rehydrate(toReplyProps(row.value)));
  }

  /** `reviews_reply` checks `review.reply`, the review's state and the version under a row lock. */
  async save(reply: Reply, expectedVersion: number | null): AsyncResult<Reply> {
    const p = reply.props;
    const row = await required(
      this.client.rpc(FUNCTIONS.reply, {
        p_review_id: p.reviewId,
        p_body: p.body,
        p_expected_version: expectedVersion,
      }),
      ReplyRowSchema,
      FUNCTIONS.reply,
    );
    return row.ok ? ok(Reply.rehydrate(toReplyProps(row.value))) : row;
  }
}
