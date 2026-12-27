import {
  CommonErrors,
  err,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
  type UserId,
} from '@pravah/kernel';
import { type OwnReviewDto } from '../contracts/dtos';
import { EditReviewInputSchema, type EditReviewInput } from '../contracts/inputs';
import { ReviewErrors } from '../domain/errors';
import { type Review } from '../domain/review';
import { addedPhotos } from '../domain/review-content';
import { type ReviewId } from '../domain/types';
import { checkVersion } from './access';
import { type ReviewsDeps } from './deps';
import { toOwnReviewDto } from './dto';
import { checkPhotos } from './photos';
import { parseInput } from './validate';

type Deps = Pick<ReviewsDeps, 'reviews' | 'readModel' | 'photos'>;

/**
 * The author edits their published review within 30 days of posting (at most ten times); the
 * previous version goes onto the edit history. Optimistic concurrency on the content version.
 */
export class EditReviewUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: EditReviewInput, ctx: ActorContext): AsyncResult<OwnReviewDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(EditReviewInputSchema, input);
    if (!parsed.ok) return parsed;
    const { reviewId, expectedVersion, ...patch } = parsed.value;
    const found = await this.deps.reviews.findById(reviewId as ReviewId);
    if (!found.ok) return found;
    const review = found.value;
    if (review === null) return err(ReviewErrors.ReviewNotFound({ reviewId }));
    if (!review.isAuthor(actor.value)) {
      return err(CommonErrors.Forbidden({ reason: 'only the author can edit a review' }));
    }
    const version = checkVersion(review.props.version, expectedVersion, 'review');
    if (!version.ok) return version;

    const now = ctx.clock.now();
    const before = review.content;
    const edited = review.edit(patch, now);
    if (!edited.ok) return edited;
    if (!edited.value.changed) return this.respond(review, actor.value, now);
    const photos = await checkPhotos(
      this.deps.photos,
      actor.value,
      addedPhotos(before, review.content),
    );
    if (!photos.ok) return photos;
    const saved = await this.deps.reviews.saveEdit(review, expectedVersion);
    if (!saved.ok) return saved;
    return this.respond(saved.value, actor.value, now);
  }

  private async respond(review: Review, author: UserId, now: Date): AsyncResult<OwnReviewDto> {
    const record = await this.deps.readModel.findByAuthorAndSubject(author, review.props);
    const authorName = record.ok && record.value !== null ? record.value.authorName : null;
    const reply = record.ok && record.value !== null ? record.value.reply : null;
    return ok(toOwnReviewDto({ review: review.props, reply, authorName }, now));
  }
}
