import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type ReportContent } from '@pravah/platform-admin';
import { type FiledReport, type ReviewReport, type ReviewReporter } from '../../domain/ports';

/** The part of platform-admin's `ReportContent` port (its `ReportContentUseCase`) this gateway calls. */
export type ReportContentPort = Pick<ReportContent, 'execute'>;

/**
 * Files review reports as platform-admin moderation cases through its public `ReportContent` port.
 * platform-admin owns the rules a report meets there (the reporter's hourly rate limit, one open
 * report per reporter and subject) and its decisions come back as `ReviewModerated`, which
 * `reviews.applyModeration` applies. Wire it with `module.ports.reportContent` (in memory) or
 * `createSupabaseReportContent(client)` (the caller's session client).
 */
export class PlatformAdminReviewReporter implements ReviewReporter {
  constructor(private readonly reportContent: ReportContentPort) {}

  async report(report: ReviewReport, ctx: ActorContext): AsyncResult<FiledReport> {
    const filed = await this.reportContent.execute(
      {
        subjectType: 'review',
        subjectId: report.reviewId,
        organizationId: report.organizationId,
        reason: report.reason,
        details: report.details,
      },
      ctx,
    );
    return filed.ok ? ok({ caseId: filed.value.id }) : filed;
  }
}
