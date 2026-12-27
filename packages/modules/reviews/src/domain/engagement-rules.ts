import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { ReviewErrors } from './errors';
import { type ReviewStatus } from './types';

/** What the vote and report rules need to know about a review and the caller. */
export interface ReviewForViewer {
  readonly id: string;
  readonly status: ReviewStatus;
  readonly viewerIsAuthor: boolean;
}

/** Report reasons, the same list platform-admin's moderation queue uses. */
export const REVIEW_REPORT_REASONS = [
  'spam',
  'offensive',
  'fraud',
  'misleading',
  'prohibited',
  'privacy',
  'other',
] as const;
export type ReviewReportReason = (typeof REVIEW_REPORT_REASONS)[number];

export const REPORT_DETAILS_MAX_LENGTH = 2000;

/** Helpful votes go to published reviews by someone else. `reviews_vote` re-checks in SQL. */
export function checkVote(review: ReviewForViewer): Result<void, DomainError> {
  if (review.status !== 'visible') return err(ReviewErrors.NotVisible({ reviewId: review.id }));
  if (review.viewerIsAuthor) return err(ReviewErrors.OwnReviewVote({ reviewId: review.id }));
  return ok();
}

/**
 * Anyone may report a published review except its author (who can edit or delete it instead).
 * Hidden reviews are already with the moderators; removed ones are gone.
 */
export function checkReport(review: ReviewForViewer): Result<void, DomainError> {
  if (review.status !== 'visible') return err(ReviewErrors.NotVisible({ reviewId: review.id }));
  if (review.viewerIsAuthor) return err(ReviewErrors.OwnReviewReport({ reviewId: review.id }));
  return ok();
}
