import {
  CommonErrors,
  err,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type FiledReport, type ReviewReport, type ReviewReporter } from '../../domain/ports';
import { type InMemoryReviewsStore } from './store';

/**
 * Stands in for platform-admin's `ReportContent` in tests and demos: records the report as a
 * moderation case and keeps one report per reporter and review, as platform-admin does for open
 * cases.
 */
export class InMemoryReviewReporter implements ReviewReporter {
  constructor(private readonly store: InMemoryReviewsStore) {}

  report(report: ReviewReport, ctx: ActorContext): AsyncResult<FiledReport> {
    const actor = requireActor(ctx);
    if (!actor.ok) return Promise.resolve(actor);
    const duplicate = this.store.reports.some(
      (r) => r.reviewId === report.reviewId && r.reporterUserId === actor.value,
    );
    if (duplicate) {
      return Promise.resolve(
        err(
          CommonErrors.DuplicateRequest({ reviewId: report.reviewId, reason: 'already reported' }),
        ),
      );
    }
    const caseId = this.store.ids.next();
    this.store.reports.push({
      caseId,
      reviewId: report.reviewId,
      organizationId: report.organizationId,
      reporterUserId: actor.value,
      reason: report.reason,
      details: report.details,
      createdAt: ctx.clock.now(),
    });
    return Promise.resolve(ok({ caseId }));
  }
}
