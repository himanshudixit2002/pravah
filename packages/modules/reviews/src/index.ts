/**
 * @pravah/reviews public API. Other modules import only from this file.
 *
 * Customers review businesses and their products (1-5 stars, title, body, up to five photos); an
 * invoice of theirs from that business, issued within 90 days, earns the verified-purchase badge.
 * One live review per reviewer and subject, editable by its author for 30 days with every edit
 * kept; the business replies once (editable); anyone reports a review to platform-admin's
 * moderators, whose decisions arrive as `ReviewModerated`; helpful votes; cached rating aggregates
 * per business and product, kept current by a trigger that also emits `RatingAggregateChanged`.
 * Public reads never expose who wrote a review: author names are masked ("Priya M.").
 */
export const MODULE_NAME = 'reviews' as const;

// Domain: vocabulary and constants
export {
  BODY_MAX_LENGTH,
  DAY_MS,
  EDIT_WINDOW_DAYS,
  MAX_EDITS,
  MAX_PHOTOS,
  RATING_MAX,
  RATING_MIN,
  RATING_VALUES,
  REMOVED_REASONS,
  REPLY_MAX_LENGTH,
  REVIEW_SORTS,
  REVIEW_STATUSES,
  SUBJECT_TYPES,
  TITLE_MAX_LENGTH,
  VERIFIED_PURCHASE_WINDOW_DAYS,
  isRating,
  isSubjectType,
  subjectKey,
  type FileId,
  type InvoiceId,
  type Rating,
  type RemovedReason,
  type ReviewId,
  type ReviewSort,
  type ReviewStatus,
  type SubjectRef,
  type SubjectType,
} from './domain/types';
export {
  INVOICE_REJECTION_REASONS,
  ReviewErrors,
  type InvoiceRejectionReason,
  type ReviewErrorCode,
} from './domain/errors';

// Domain: aggregates, value objects and pure rules
export {
  Review,
  type Change,
  type NewReview,
  type ReviewEdit,
  type ReviewProps,
} from './domain/review';
export { Reply, type NewReply, type ReplyProps } from './domain/reply';
export {
  addedPhotos,
  applyContentPatch,
  sameContent,
  validateContent,
  validateRating,
  type ReviewContent,
  type ReviewContentInput,
  type ReviewContentPatch,
} from './domain/review-content';
export {
  MODERATION_ACTIONS,
  REVIEW_STATUS_EVENTS,
  moderationEvent,
  moderationTarget,
  reviewStatusMachine,
  type ModerationAction,
  type ReviewStatusEvent,
} from './domain/review-status';
export {
  defineStateMachine,
  type StateMachine,
  type TransitionTable,
} from './domain/state-machine';
export {
  EMPTY_HISTOGRAM,
  averageOf,
  emptySummary,
  histogramFrom,
  hundredthsFrom,
  recompute,
  type Histogram,
  type RatingAggregate,
  type RatingSummary,
} from './domain/rating-aggregate';
export { maskAuthorName } from './domain/author-name';
export {
  PURCHASE_INVOICE_STATUSES,
  checkPurchase,
  purchaseWindowEnd,
  type PurchaseCheck,
  type ReviewerInvoice,
  type VerifiedPurchase,
} from './domain/verified-purchase';
export {
  compareForSort,
  cursorAfter,
  decodeReviewCursor,
  encodeReviewCursor,
  isAfterCursor,
  type ReviewCursor,
  type SortKeys,
} from './domain/review-cursor';
export {
  REPORT_DETAILS_MAX_LENGTH,
  REVIEW_REPORT_REASONS,
  checkReport,
  checkVote,
  type ReviewForViewer,
  type ReviewReportReason,
} from './domain/engagement-rules';
export { checkReviewable, type ReviewSubject } from './domain/review-subject';
export {
  toReplyView,
  type HelpfulVote,
  type PublicReviewView,
  type ReplyView,
  type ReviewRecord,
  type VoteOutcome,
} from './domain/review-view';
export { pendingEvent, type PendingEvent } from './domain/pending-event';

// Domain: ports
export {
  type AuthorListQuery,
  type CustomerLinkLookup,
  type FiledReport,
  type HelpfulVoteRepository,
  type OrganizationListQuery,
  type RatingAggregateRepository,
  type ReplyRepository,
  type ReviewPhotoVerifier,
  type ReviewReadModel,
  type ReviewReport,
  type ReviewReporter,
  type ReviewRepository,
  type ReviewSubjectDirectory,
  type ReviewerInvoiceLookup,
  type SubjectListQuery,
} from './domain/ports';

// Contracts
export * from './contracts';

// Application
export {
  PERMISSION_REVIEW_REPLY,
  requireReviewManager,
  type ReviewManager,
} from './application/access';
export { type ReviewsDeps } from './application/deps';
export {
  recordToView,
  toAggregateDto,
  toBusinessReviewDto,
  toOwnReviewDto,
  toReplyResultDto,
  toReviewDto,
} from './application/dto';
export { PostReviewUseCase } from './application/post-review';
export { EditReviewUseCase } from './application/edit-review';
export { DeleteOwnReviewUseCase } from './application/delete-own-review';
export { ReplyToReviewUseCase } from './application/reply-to-review';
export { ReportReviewUseCase } from './application/report-review';
export { VoteHelpfulUseCase } from './application/vote-helpful';
export { ListReviewsForSubjectQuery } from './application/queries/list-reviews-for-subject';
export { GetAggregateQuery } from './application/queries/get-aggregate';
export { GetAggregatesQuery } from './application/queries/get-aggregates';
export { ListMyReviewsQuery } from './application/queries/list-my-reviews';
export { GetMyReviewForSubjectQuery } from './application/queries/get-my-review-for-subject';
export { ListOrganizationReviewsQuery } from './application/queries/list-organization-reviews';
export { applyModerationHandler } from './application/handlers/apply-moderation';
export { foldMergedCustomersHandler } from './application/handlers/fold-merged-customers';
export { createReviewsModule, type ReviewsModule } from './application/module';

// Infrastructure. The Vitest contract suites in `infrastructure/__contracts__` are not exported here:
// importing this entry point must never load Vitest at runtime. Test code elsewhere gets them from
// the test-only entry `@pravah/reviews/testing` (the ADR-0085 pattern).
export {
  createInMemoryReviews,
  createSupabaseReviews,
  createSupabaseReviewsDeps,
  type InMemoryReviews,
  type InMemoryReviewsOptions,
  type SupabaseReviewsOptions,
} from './infrastructure/factories';
export {
  InMemoryCustomerLinkLookup,
  InMemoryHelpfulVoteRepository,
  InMemoryRatingAggregateRepository,
  InMemoryReplyRepository,
  InMemoryReviewPhotoVerifier,
  InMemoryReviewReadModel,
  InMemoryReviewReporter,
  InMemoryReviewRepository,
  InMemoryReviewSubjectDirectory,
  InMemoryReviewerInvoiceLookup,
  InMemoryReviewsStore,
  type BusinessRecord,
  type CustomerRecord,
  type FiledReportRecord,
  type InvoiceRecord,
  type PhotoRecord,
  type ProductRecord,
  type ReviewerProfile,
} from './infrastructure/in-memory';
export {
  FUNCTIONS as REVIEW_SQL_FUNCTIONS,
  TABLES as REVIEW_TABLES,
  RowShapeInvalid,
  SupabaseHelpfulVoteRepository,
  SupabaseRatingAggregateRepository,
  SupabaseReplyRepository,
  SupabaseReviewPhotoVerifier,
  SupabaseReviewReadModel,
  SupabaseReviewRepository,
  SupabaseReviewSubjectDirectory,
  asSupabaseLike,
  mapSupabaseError,
  outboxAppendedBySql,
  type SupabaseClientInput,
  type SupabaseLike,
  type SupabaseResponse,
} from './infrastructure/supabase';
export {
  CustomersLinkLookup,
  type LinkedBusinessesSource,
} from './infrastructure/gateways/customers-link-lookup';
export {
  PlatformAdminReviewReporter,
  type ReportContentPort,
} from './infrastructure/gateways/platform-admin-reporter';
export {
  SalesReviewerInvoiceLookup,
  type SalesPurchase,
  type VerifyPurchaseSource,
} from './infrastructure/gateways/sales-invoice-lookup';
export {
  createReviewsTestKit,
  type ReviewsTestKit,
  type SeedInvoiceInput,
  type SeededBusiness,
} from './infrastructure/test-kit';
