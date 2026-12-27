import { ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { type HelpfulVoteRepository } from '../../domain/ports';
import { type VoteOutcome } from '../../domain/review-view';
import { type ReviewId } from '../../domain/types';
import { FUNCTIONS, type SupabaseLike } from './client';
import { required } from './errors';
import { VoteOutcomeRowSchema, toVoteOutcome } from './rows';

export class SupabaseHelpfulVoteRepository implements HelpfulVoteRepository {
  constructor(private readonly client: SupabaseLike) {}

  /** `reviews_vote` takes the voter from the session (`auth.uid()`); `voterId` is the same user. */
  async cast(reviewId: ReviewId, _voterId: UserId, helpful: boolean): AsyncResult<VoteOutcome> {
    const row = await required(
      this.client.rpc(FUNCTIONS.vote, { p_review_id: reviewId, p_helpful: helpful }),
      VoteOutcomeRowSchema,
      FUNCTIONS.vote,
    );
    return row.ok ? ok(toVoteOutcome(row.value)) : row;
  }
}
