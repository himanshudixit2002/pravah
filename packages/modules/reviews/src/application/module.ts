import { type AnyEventHandler } from '@pravah/events';
import { DeleteOwnReviewUseCase } from './delete-own-review';
import { type ReviewsDeps } from './deps';
import { EditReviewUseCase } from './edit-review';
import { applyModerationHandler } from './handlers/apply-moderation';
import { foldMergedCustomersHandler } from './handlers/fold-merged-customers';
import { PostReviewUseCase } from './post-review';
import { GetAggregateQuery } from './queries/get-aggregate';
import { GetAggregatesQuery } from './queries/get-aggregates';
import { GetMyReviewForSubjectQuery } from './queries/get-my-review-for-subject';
import { ListMyReviewsQuery } from './queries/list-my-reviews';
import { ListOrganizationReviewsQuery } from './queries/list-organization-reviews';
import { ListReviewsForSubjectQuery } from './queries/list-reviews-for-subject';
import { ReplyToReviewUseCase } from './reply-to-review';
import { ReportReviewUseCase } from './report-review';
import { VoteHelpfulUseCase } from './vote-helpful';

/** Every use case, query and handler of the context, wired to one set of dependencies. */
export interface ReviewsModule {
  readonly useCases: {
    readonly postReview: PostReviewUseCase;
    readonly editReview: EditReviewUseCase;
    readonly deleteOwnReview: DeleteOwnReviewUseCase;
    readonly replyToReview: ReplyToReviewUseCase;
    readonly reportReview: ReportReviewUseCase;
    readonly voteHelpful: VoteHelpfulUseCase;
  };
  readonly queries: {
    readonly listReviewsForSubject: ListReviewsForSubjectQuery;
    readonly getAggregate: GetAggregateQuery;
    readonly getAggregates: GetAggregatesQuery;
    readonly listMyReviews: ListMyReviewsQuery;
    readonly getMyReviewForSubject: GetMyReviewForSubjectQuery;
    readonly listOrganizationReviews: ListOrganizationReviewsQuery;
  };
  /** Subscribers to register with the event dispatcher (`ReviewModerated`, `CustomerMerged`). */
  readonly handlers: readonly AnyEventHandler[];
}

/** Wires the use cases, queries and event handlers of the reviews context to `deps`. */
export function createReviewsModule(deps: ReviewsDeps): ReviewsModule {
  return {
    useCases: {
      postReview: new PostReviewUseCase(deps),
      editReview: new EditReviewUseCase(deps),
      deleteOwnReview: new DeleteOwnReviewUseCase(deps),
      replyToReview: new ReplyToReviewUseCase(deps),
      reportReview: new ReportReviewUseCase(deps),
      voteHelpful: new VoteHelpfulUseCase(deps),
    },
    queries: {
      listReviewsForSubject: new ListReviewsForSubjectQuery(deps),
      getAggregate: new GetAggregateQuery(deps),
      getAggregates: new GetAggregatesQuery(deps),
      listMyReviews: new ListMyReviewsQuery(deps),
      getMyReviewForSubject: new GetMyReviewForSubjectQuery(deps),
      listOrganizationReviews: new ListOrganizationReviewsQuery(deps),
    },
    handlers: [applyModerationHandler(deps), foldMergedCustomersHandler(deps)],
  };
}
