import {
  CommonErrors,
  err,
  hasPermission,
  ok,
  type ActorContext,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';

/** The foundation's review permission: "Reply to and report reviews". */
export const PERMISSION_REVIEW_REPLY = 'review.reply';

export interface ReviewManager {
  readonly organizationId: OrganizationId;
  readonly actorId: UserId;
}

/**
 * Business-side access: a signed-in member holding `review.reply` in the organization in context.
 * Callers then compare the review's organization with it (a member of A never acts on B's reviews).
 */
export function requireReviewManager(ctx: ActorContext): Result<ReviewManager, DomainError> {
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  if (!hasPermission(ctx, PERMISSION_REVIEW_REPLY)) {
    return err(CommonErrors.Forbidden({ permission: PERMISSION_REVIEW_REPLY }));
  }
  if (ctx.organizationId === null) {
    return err(CommonErrors.Forbidden({ reason: 'no organization in context' }));
  }
  return ok({ organizationId: ctx.organizationId, actorId: ctx.actorId });
}

export function checkVersion(
  actual: number,
  expected: number,
  record: string,
): Result<void, DomainError> {
  return actual === expected ? ok() : err(CommonErrors.Conflict({ record, actual, expected }));
}
