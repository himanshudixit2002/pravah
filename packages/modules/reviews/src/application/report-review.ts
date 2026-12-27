import {
  err,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { type ReportResultDto } from '../contracts/dtos';
import { ReportReviewInputSchema, type ReportReviewInput } from '../contracts/inputs';
import { checkReport } from '../domain/engagement-rules';
import { ReviewErrors } from '../domain/errors';
import { type ReviewId } from '../domain/types';
import { requireReviewManager } from './access';
import { type ReviewsDeps } from './deps';
import { parseInput } from './validate';

/**
 * Reports a published review to the platform moderators: it opens a moderation case through
 * platform-admin's `ReportContent` (which rate-limits reporters and keeps one open report per
 * reporter and subject). Customers report as themselves; a member reporting a review of their own
 * business, from the dashboard, needs `review.reply` ("Reply to and report reviews").
 */
export class ReportReviewUseCase {
  constructor(private readonly deps: Pick<ReviewsDeps, 'readModel' | 'reporter'>) {}

  async execute(input: ReportReviewInput, ctx: ActorContext): AsyncResult<ReportResultDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(ReportReviewInputSchema, input);
    if (!parsed.ok) return parsed;
    const { reviewId, reason, details } = parsed.value;
    const found = await this.deps.readModel.getForViewer(reviewId as ReviewId, actor.value);
    if (!found.ok) return found;
    const view = found.value;
    if (view === null) return err(ReviewErrors.ReviewNotFound({ reviewId }));
    const allowed = checkReport(view);
    if (!allowed.ok) return allowed;
    if (ctx.organizationId !== null && ctx.organizationId === view.organizationId) {
      const manager = requireReviewManager(ctx);
      if (!manager.ok) return manager;
    }
    const filed = await this.deps.reporter.report(
      {
        reviewId: view.id as ReviewId,
        organizationId: view.organizationId as OrganizationId,
        reason,
        details: details === undefined || details === null || details === '' ? null : details,
      },
      ctx,
    );
    if (!filed.ok) return filed;
    return ok({ reviewId: view.id, caseId: filed.value.caseId });
  }
}
