import {
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type ReviewReportReason } from './engagement-rules';
import { type RatingAggregate } from './rating-aggregate';
import { type Reply } from './reply';
import { type Review } from './review';
import { type ReviewCursor } from './review-cursor';
import { type ReviewSubject } from './review-subject';
import { type PublicReviewView, type ReviewRecord, type VoteOutcome } from './review-view';
import {
  type ReviewId,
  type ReviewSort,
  type ReviewStatus,
  type SubjectRef,
  type SubjectType,
} from './types';
import { type ReviewerInvoice } from './verified-purchase';

/**
 * Review rows. Supabase: plain reads go through RLS (the author, members holding `review.reply`, or
 * the service role); every write is one SQL function that re-checks the rules and keeps the rating
 * aggregate current through the `reviews_refresh_aggregate` trigger.
 */
export interface ReviewRepository {
  findById(id: ReviewId): AsyncResult<Review | null>;
  /** The reviewer's live (not removed) review of the subject, if any. */
  findLiveByAuthor(userId: UserId, subject: SubjectRef): AsyncResult<Review | null>;
  /**
   * Stores a newly posted review; `REVIEW_ALREADY_EXISTS` when the reviewer already has a live one.
   * Supabase: `reviews_post` re-checks subject, membership, invoice and photos, decides the customer
   * link and the verified badge itself, appends `ReviewPosted`, and the returned review is what it
   * stored.
   */
  create(review: Review): AsyncResult<Review>;
  /** Stores an edit; `CONFLICT` unless the stored version is `expectedVersion` (`reviews_edit`). */
  saveEdit(review: Review, expectedVersion: number): AsyncResult<Review>;
  /** Stores the author's deletion (`reviews_delete_own`). */
  saveAuthorRemoval(review: Review): AsyncResult<Review>;
  /**
   * Worker side: stores a moderation outcome. Supabase sends the action that leads to the review's
   * new status and `reviews_apply_moderation` re-applies it under a row lock, so a concurrent author
   * deletion is never undone.
   */
  saveModeration(review: Review): AsyncResult<Review>;
  /**
   * Worker side (`CustomerMerged`): points the losers' reviews at the survivor. Idempotent; returns
   * how many reviews moved (`reviews_fold_merged_customers`).
   */
  reassignCustomers(
    organizationId: OrganizationId,
    survivor: CustomerId,
    losers: readonly CustomerId[],
  ): AsyncResult<number>;
}

export interface ReplyRepository {
  findByReview(reviewId: ReviewId): AsyncResult<Reply | null>;
  /**
   * Creates (`expectedVersion` null) or edits the reply; `CONFLICT` when a reply already exists on
   * create, or its version moved on edit (`reviews_reply`, which also checks `review.reply`).
   */
  save(reply: Reply, expectedVersion: number | null): AsyncResult<Reply>;
}

export interface HelpfulVoteRepository {
  /**
   * Adds (`helpful` true) or withdraws the caller's vote, idempotently, and returns the review's new
   * count. Supabase: `reviews_vote` locks the review, re-checks it is published and not the voter's,
   * and keeps `helpful_count` equal to the number of vote rows.
   */
  cast(reviewId: ReviewId, voterId: UserId, helpful: boolean): AsyncResult<VoteOutcome>;
}

export interface RatingAggregateRepository {
  get(subject: SubjectRef): AsyncResult<RatingAggregate | null>;
  /** Aggregates of many subjects of one type (product grids); missing subjects are left out. */
  list(subjectType: SubjectType, subjectIds: readonly string[]): AsyncResult<RatingAggregate[]>;
}

export interface SubjectListQuery {
  readonly subject: SubjectRef;
  readonly sort: ReviewSort;
  readonly cursor: ReviewCursor | null;
  /** Rows to return; queries ask for one more than the page size to know whether more exist. */
  readonly limit: number;
}

export interface OrganizationListQuery {
  readonly status: ReviewStatus | null;
  readonly subjectType: SubjectType | null;
  readonly subjectId: string | null;
  readonly cursor: ReviewCursor | null;
  readonly limit: number;
}

export interface AuthorListQuery {
  readonly cursor: ReviewCursor | null;
  readonly limit: number;
}

/**
 * Read side with masked author names. Supabase: security definer functions, the only path by which
 * anonymous callers read reviews (`reviews_list_public`, `reviews_get_public`), plus the author's
 * and the business's listings.
 */
export interface ReviewReadModel {
  /** A published review for anyone; a hidden or removed one only for its author. */
  getForViewer(reviewId: ReviewId, viewerId: UserId | null): AsyncResult<PublicReviewView | null>;
  /** Published reviews of a public subject in the query's order, after the cursor. */
  listForSubject(query: SubjectListQuery, viewerId: UserId | null): AsyncResult<PublicReviewView[]>;
  /** The author's reviews, newest first; their own deletions are left out, moderation removals kept. */
  listByAuthor(userId: UserId, query: AuthorListQuery): AsyncResult<ReviewRecord[]>;
  /** The author's live review of one subject ("edit your review" instead of "write a review"). */
  findByAuthorAndSubject(userId: UserId, subject: SubjectRef): AsyncResult<ReviewRecord | null>;
  /** Every review about the business and its products, newest first, for members with `review.reply`. */
  listForOrganization(
    organizationId: OrganizationId,
    query: OrganizationListQuery,
  ): AsyncResult<ReviewRecord[]>;
}

/** Answers whether a subject can be reviewed now and whether the reviewer is a member there. */
export interface ReviewSubjectDirectory {
  resolve(subject: SubjectRef, reviewerId: UserId): AsyncResult<ReviewSubject | null>;
}

/**
 * The reviewer's invoice at a business, through the sales module: `null` unless the invoice is the
 * business's and belongs to a customer record linked to the reviewer.
 */
export interface ReviewerInvoiceLookup {
  find(
    query: {
      readonly organizationId: OrganizationId;
      readonly invoiceId: string;
      readonly reviewerId: UserId;
    },
    ctx: ActorContext,
  ): AsyncResult<ReviewerInvoice | null>;
}

/** The reviewer's customer record at a business (customers module), if their account is linked. */
export interface CustomerLinkLookup {
  linkedCustomerId(
    organizationId: OrganizationId,
    reviewerId: UserId,
    ctx: ActorContext,
  ): AsyncResult<CustomerId | null>;
}

/**
 * Photos must be public images the reviewer uploaded (files module) and finished uploading.
 * Returns the ids that do not qualify (empty when all do).
 */
export interface ReviewPhotoVerifier {
  unusable(ownerId: UserId, fileIds: readonly string[]): AsyncResult<string[]>;
}

export interface ReviewReport {
  readonly reviewId: ReviewId;
  readonly organizationId: OrganizationId;
  readonly reason: ReviewReportReason;
  readonly details: string | null;
}

export interface FiledReport {
  /** The platform-admin moderation case the report opened. */
  readonly caseId: string;
}

/** Files a report as a moderation case with platform-admin (`ReportContent`). */
export interface ReviewReporter {
  report(report: ReviewReport, ctx: ActorContext): AsyncResult<FiledReport>;
}
