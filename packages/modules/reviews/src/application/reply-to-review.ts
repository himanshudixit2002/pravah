import {
  CommonErrors,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { type ReplyResultDto } from '../contracts/dtos';
import { ReplyToReviewInputSchema, type ReplyToReviewInput } from '../contracts/inputs';
import { ReviewErrors } from '../domain/errors';
import { Reply } from '../domain/reply';
import { type ReviewId } from '../domain/types';
import { checkVersion, requireReviewManager, type ReviewManager } from './access';
import { type ReviewsDeps } from './deps';
import { toReplyResultDto } from './dto';
import { parseInput } from './validate';

interface ReplyChange {
  readonly reply: Reply;
  readonly changed: boolean;
}

/**
 * The business answers a review once (`review.reply`) and may edit its answer: `expectedVersion`
 * null creates the reply, the current version edits it. Removed reviews take no replies.
 */
export class ReplyToReviewUseCase {
  constructor(private readonly deps: Pick<ReviewsDeps, 'reviews' | 'replies'>) {}

  async execute(input: ReplyToReviewInput, ctx: ActorContext): AsyncResult<ReplyResultDto> {
    const manager = requireReviewManager(ctx);
    if (!manager.ok) return manager;
    const parsed = parseInput(ReplyToReviewInputSchema, input);
    if (!parsed.ok) return parsed;
    const { reviewId, body, expectedVersion } = parsed.value;
    const found = await this.deps.reviews.findById(reviewId as ReviewId);
    if (!found.ok) return found;
    const review = found.value;
    // Another business's review reads as missing, as Row Level Security makes it on Supabase.
    if (review?.props.organizationId !== manager.value.organizationId) {
      return err(ReviewErrors.ReviewNotFound({ reviewId }));
    }
    const accepts = review.acceptsReply();
    if (!accepts.ok) return accepts;
    const existing = await this.deps.replies.findByReview(review.id);
    if (!existing.ok) return existing;
    const now = ctx.clock.now();
    const reply =
      expectedVersion === null
        ? this.create(review.id, existing.value, body, manager.value, now)
        : this.edit(existing.value, expectedVersion, body, manager.value, now);
    if (!reply.ok) return reply;
    if (!reply.value.changed) return ok(toReplyResultDto(reply.value.reply.props));
    const saved = await this.deps.replies.save(reply.value.reply, expectedVersion);
    if (!saved.ok) return saved;
    return ok(toReplyResultDto(saved.value.props));
  }

  private create(
    reviewId: ReviewId,
    existing: Reply | null,
    body: string,
    by: ReviewManager,
    at: Date,
  ): Result<ReplyChange, DomainError> {
    if (existing !== null) {
      return err(
        CommonErrors.Conflict({ record: 'reply', actual: existing.props.version, expected: null }),
      );
    }
    const created = Reply.create({
      reviewId,
      organizationId: by.organizationId,
      body,
      by: by.actorId,
      at,
    });
    return created.ok ? ok({ reply: created.value, changed: true }) : created;
  }

  private edit(
    existing: Reply | null,
    expected: number,
    body: string,
    by: ReviewManager,
    at: Date,
  ): Result<ReplyChange, DomainError> {
    if (existing === null) {
      return err(CommonErrors.Conflict({ record: 'reply', actual: null, expected }));
    }
    const version = checkVersion(existing.props.version, expected, 'reply');
    if (!version.ok) return version;
    const edited = existing.edit(body, by.actorId, at);
    return edited.ok ? ok({ reply: existing, changed: edited.value }) : edited;
  }
}
