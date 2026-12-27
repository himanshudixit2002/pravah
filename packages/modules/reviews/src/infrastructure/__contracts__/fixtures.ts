import {
  type CustomerId,
  type IdGenerator,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import {
  type HelpfulVoteRepository,
  type RatingAggregateRepository,
  type ReplyRepository,
  type ReviewReadModel,
  type ReviewRepository,
} from '../../domain/ports';
import { Review } from '../../domain/review';
import { type Rating, type SubjectRef } from '../../domain/types';

/**
 * What every contract suite gets from an adapter bundle: the ports under test plus a reviewable
 * subject of one organization, two reviewers (named "Priya Mehta" and "Rahul Sharma" in the
 * adapter's profile source) and two customer records of that organization.
 */
export interface ReviewsAdapterBundle {
  readonly reviews: ReviewRepository;
  readonly replies: ReplyRepository;
  readonly votes: HelpfulVoteRepository;
  readonly aggregates: RatingAggregateRepository;
  readonly readModel: ReviewReadModel;
  readonly ids: IdGenerator;
  readonly organizationId: OrganizationId;
  readonly subject: SubjectRef;
  /** A second reviewable subject of the same organization. */
  readonly otherSubject: SubjectRef;
  readonly author: UserId;
  readonly otherAuthor: UserId;
  /** A member of the organization holding `review.reply` (replies are written as them). */
  readonly manager: UserId;
  readonly survivor: CustomerId;
  readonly loser: CustomerId;
  readonly now: Date;
}

export type BundleFactory = () => ReviewsAdapterBundle | Promise<ReviewsAdapterBundle>;

/** A posted review (events already pulled) by `author` about `subject`. */
export function postedBy(
  bundle: ReviewsAdapterBundle,
  author: UserId,
  rating: Rating,
  subject: SubjectRef = bundle.subject,
  customerId: CustomerId | null = null,
  at: Date = bundle.now,
): Review {
  const review = Review.post({
    id: bundle.ids.next<'ReviewId'>(),
    organizationId: bundle.organizationId,
    subjectType: subject.subjectType,
    subjectId: subject.subjectId,
    userId: author,
    customerId,
    content: { rating, title: `Rated ${rating}`, body: null, photoFileIds: [] },
    purchase: null,
    at,
  });
  review.pullEvents();
  return review;
}

export async function stored(bundle: ReviewsAdapterBundle, review: Review): Promise<Review> {
  const created = await bundle.reviews.create(review);
  if (!created.ok) throw new Error(`create failed: ${created.error.toString()}`);
  return created.value;
}
