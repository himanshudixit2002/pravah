import {
  err,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type DomainError,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type OwnReviewDto } from '../contracts/dtos';
import { PostReviewInputSchema, type PostReviewInput } from '../contracts/inputs';
import { ReviewErrors } from '../domain/errors';
import { Review } from '../domain/review';
import { validateContent } from '../domain/review-content';
import { checkReviewable, type ReviewSubject } from '../domain/review-subject';
import { checkPurchase, type VerifiedPurchase } from '../domain/verified-purchase';
import { type ReviewsDeps } from './deps';
import { toOwnReviewDto } from './dto';
import { publishPending } from './events';
import { checkPhotos } from './photos';
import { parseInput } from './validate';

type Deps = Pick<
  ReviewsDeps,
  | 'reviews'
  | 'readModel'
  | 'subjects'
  | 'invoices'
  | 'customerLinks'
  | 'photos'
  | 'publisher'
  | 'ids'
>;

/**
 * A signed-in customer reviews a business or one of its products: 1-5 stars, optional title, body
 * and up to five of their own photos. One live review per subject; members of the business cannot
 * review it. A linked invoice (theirs, from that business, issued within 90 days, with the product
 * for a product review) earns the verified-purchase badge; an invoice that does not qualify is
 * refused with the reason rather than silently dropped. Emits `ReviewPosted`.
 */
export class PostReviewUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: PostReviewInput, ctx: ActorContext): AsyncResult<OwnReviewDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(PostReviewInputSchema, input);
    if (!parsed.ok) return parsed;
    const { subjectType, subjectId, invoiceId, ...fields } = parsed.value;
    const content = validateContent(fields);
    if (!content.ok) return content;
    const requested = { subjectType, subjectId: subjectId.toLowerCase() };

    const resolved = await this.deps.subjects.resolve(requested, actor.value);
    if (!resolved.ok) return resolved;
    const subject = checkReviewable(resolved.value, requested);
    if (!subject.ok) return subject;

    const existing = await this.deps.reviews.findLiveByAuthor(actor.value, requested);
    if (!existing.ok) return existing;
    if (existing.value !== null) {
      return err(ReviewErrors.AlreadyReviewed({ reviewId: existing.value.id }));
    }
    const photos = await checkPhotos(this.deps.photos, actor.value, content.value.photoFileIds);
    if (!photos.ok) return photos;

    const now = ctx.clock.now();
    const purchase = await this.verifyPurchase(subject.value, invoiceId ?? null, actor.value, ctx);
    if (!purchase.ok) return purchase;
    const customerId = await this.customerFor(subject.value, purchase.value, actor.value, ctx);
    if (!customerId.ok) return customerId;

    const review = Review.post({
      id: this.deps.ids.next<'ReviewId'>(),
      organizationId: subject.value.organizationId,
      subjectType,
      subjectId: requested.subjectId,
      userId: actor.value,
      customerId: customerId.value,
      content: content.value,
      purchase: purchase.value,
      at: now,
    });
    const saved = await this.deps.reviews.create(review);
    if (!saved.ok) return saved;
    await publishPending(
      this.deps.publisher,
      this.deps.ids,
      ctx,
      review.pullEvents(),
      subject.value.organizationId,
    );
    // The masked name comes from the read side; a failed read-back must not turn a stored review
    // into an error the client would retry (and then hit REVIEW_ALREADY_EXISTS).
    const record = await this.deps.readModel.findByAuthorAndSubject(actor.value, requested);
    const authorName = record.ok && record.value !== null ? record.value.authorName : null;
    return ok(toOwnReviewDto({ review: saved.value.props, reply: null, authorName }, now));
  }

  private async verifyPurchase(
    subject: ReviewSubject,
    invoiceId: string | null,
    reviewerId: UserId,
    ctx: ActorContext,
  ): Promise<Result<VerifiedPurchase | null, DomainError>> {
    if (invoiceId === null) return ok(null);
    const found = await this.deps.invoices.find(
      { organizationId: subject.organizationId, invoiceId: invoiceId.toLowerCase(), reviewerId },
      ctx,
    );
    if (!found.ok) return found;
    const check = checkPurchase(found.value, subject, ctx.clock.now());
    return check.eligible
      ? ok(check.purchase)
      : err(ReviewErrors.InvoiceNotEligible({ invoiceId, reason: check.reason }));
  }

  private async customerFor(
    subject: ReviewSubject,
    purchase: VerifiedPurchase | null,
    reviewerId: UserId,
    ctx: ActorContext,
  ): Promise<Result<CustomerId | null, DomainError>> {
    if (purchase !== null) return ok(purchase.customerId);
    return this.deps.customerLinks.linkedCustomerId(subject.organizationId, reviewerId, ctx);
  }
}
