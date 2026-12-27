import { type ActorContext, type AsyncResult } from '@pravah/kernel';

/**
 * Reviews and ratings as the customer screens use them (reviews module). Photos are URLs here; the
 * adapter resolves the module's file ids through the files module's public references.
 */

export const REVIEW_SUBJECT_TYPES = ['business', 'product'] as const;
export type ReviewSubjectType = (typeof REVIEW_SUBJECT_TYPES)[number];

export const REVIEW_SORTS = ['recent', 'highest', 'lowest', 'helpful'] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number];

/** Up to five photos per review (reviews' `MAX_PHOTOS`). */
export const MAX_REVIEW_PHOTOS = 5;
export const REVIEW_TITLE_MAX = 120;
export const REVIEW_BODY_MAX = 2000;

export interface ReviewSubject {
  readonly type: ReviewSubjectType;
  readonly id: string;
  readonly organizationId: string;
  /** Business or product name, for headings. */
  readonly name: string;
}

export interface ReviewReply {
  readonly body: string;
  readonly repliedAt: string;
}

export interface Review {
  readonly id: string;
  readonly rating: number;
  readonly title: string | null;
  readonly body: string | null;
  readonly photos: readonly string[];
  readonly verifiedPurchase: boolean;
  /** Masked ("Priya M."); null for an unknown or deleted account. */
  readonly authorName: string | null;
  readonly postedAt: string;
  readonly editedAt: string | null;
  readonly helpfulCount: number;
  readonly reply: ReviewReply | null;
  readonly viewerIsAuthor: boolean;
  readonly viewerHasVoted: boolean;
}

export interface RatingAggregate {
  readonly count: number;
  readonly average: number | null;
  /** Count per star, index 0 = one star. */
  readonly histogram: readonly [number, number, number, number, number];
}

export interface ReviewPage {
  readonly items: readonly Review[];
  readonly nextCursor: string | null;
}

export interface OwnReview extends Review {
  readonly subject: ReviewSubject;
  readonly status: 'visible' | 'hidden' | 'removed';
  readonly editableUntil: string;
  readonly canEdit: boolean;
}

/** A photo picked on the device; the adapter uploads it before posting. */
export interface LocalPhoto {
  readonly uri: string;
  readonly mimeType: string;
  readonly fileName: string | null;
}

export interface PostReviewInput {
  readonly subjectType: ReviewSubjectType;
  readonly subjectId: string;
  readonly organizationId: string;
  readonly rating: number;
  readonly title: string | null;
  readonly body: string | null;
  readonly photos: readonly LocalPhoto[];
  /** Links the review to one of the customer's invoices for the verified-purchase badge. */
  readonly invoiceId: string | null;
}

export interface ReviewsSource {
  listForSubject(
    input: {
      readonly subjectType: ReviewSubjectType;
      readonly subjectId: string;
      readonly sort: ReviewSort;
      readonly cursor: string | null;
    },
    ctx: ActorContext,
  ): AsyncResult<ReviewPage>;
  getAggregate(
    input: { readonly subjectType: ReviewSubjectType; readonly subjectId: string },
    ctx: ActorContext,
  ): AsyncResult<RatingAggregate>;
  listMine(input: Record<string, never>, ctx: ActorContext): AsyncResult<readonly OwnReview[]>;
  post(input: PostReviewInput, ctx: ActorContext): AsyncResult<OwnReview>;
  voteHelpful(
    input: { readonly reviewId: string; readonly helpful: boolean },
    ctx: ActorContext,
  ): AsyncResult<{ readonly helpfulCount: number; readonly voted: boolean }>;
}
