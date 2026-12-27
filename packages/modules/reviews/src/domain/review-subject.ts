import { err, ok, type DomainError, type OrganizationId, type Result } from '@pravah/kernel';
import { ReviewErrors } from './errors';
import { type SubjectRef } from './types';

/**
 * A subject that can take reviews right now: an active business, or a live (active, not archived)
 * product of an active business. `reviewerIsMember` says whether the reviewer works there.
 */
export interface ReviewSubject extends SubjectRef {
  readonly organizationId: OrganizationId;
  readonly reviewerIsMember: boolean;
}

/**
 * Unknown or non-public subjects cannot be reviewed, and members of a business may not review it
 * or its products (`reviews_post` enforces both again in SQL).
 */
export function checkReviewable(
  subject: ReviewSubject | null,
  requested: SubjectRef,
): Result<ReviewSubject, DomainError> {
  if (subject === null) {
    return err(ReviewErrors.SubjectNotFound({ ...requested }));
  }
  if (subject.reviewerIsMember) {
    return err(ReviewErrors.SelfReview({ organizationId: subject.organizationId }));
  }
  return ok(subject);
}
