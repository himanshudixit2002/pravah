import { createActorContext, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RunScheduledReportsInputSchema,
  type RunScheduledReportsInput,
  type RunScheduledReportsOutput,
} from '../contracts/reports';
import { REPORT_READY_TEMPLATE } from '../domain/ports';
import { type ReportSchedule } from '../domain/schedule';
import { requireServiceContext } from './access';
import { type ReportingDeps } from './deps';
import { type ReportRegistry } from './report-registry';
import { exportFileName, rendererFor, runReport } from './report-runner';
import { parseInput } from './validate';

type Deps = Pick<ReportingDeps, 'schedules' | 'renderers' | 'files' | 'delivery'>;

/**
 * Job (pg_cron → `scheduled_reports`): leases the due schedules, runs each report, stores the file
 * and hands it to notifications for email delivery. Every schedule records its own outcome and
 * moves to its next slot, so one failing report never blocks the others or loops.
 */
export class RunScheduledReportsUseCase {
  constructor(
    private readonly deps: Deps,
    private readonly registry: ReportRegistry,
  ) {}

  async execute(
    input: RunScheduledReportsInput,
    ctx: ActorContext,
  ): AsyncResult<RunScheduledReportsOutput> {
    const service = requireServiceContext(ctx, 'RunScheduledReports');
    if (!service.ok) return service;
    const parsed = parseInput(RunScheduledReportsInputSchema, input);
    if (!parsed.ok) return parsed;
    const now = ctx.clock.now();
    const due = await this.deps.schedules.claimDue(now, parsed.value.limit);
    if (!due.ok) return due;
    let delivered = 0;
    const failed: { scheduleId: string; code: string }[] = [];
    for (const schedule of due.value) {
      const outcome = await this.deliver(schedule, now, ctx);
      const status = outcome === null ? 'succeeded' : 'failed';
      const recorded = await this.deps.schedules.recordRun(
        schedule.recordRun(now, status, outcome),
      );
      if (outcome === null && recorded.ok) {
        delivered += 1;
        continue;
      }
      const code = outcome ?? (recorded.ok ? 'UNEXPECTED' : recorded.error.code);
      ctx.logger.warn('scheduled report failed', { scheduleId: schedule.props.id, code });
      failed.push({ scheduleId: schedule.props.id, code });
    }
    return ok({ claimed: due.value.length, delivered, failed });
  }

  /**
   * Runs as the organization: the creator's right to run this report was checked when the
   * schedule was created, and only `report.export` members can see and delete schedules.
   * Returns `null` on success or the error code of the step that failed.
   */
  private async deliver(
    schedule: ReportSchedule,
    now: Date,
    ctx: ActorContext,
  ): Promise<string | null> {
    const p = schedule.props;
    const runCtx = createActorContext({
      organizationId: p.organizationId,
      actorId: p.createdBy,
      permissions: '*',
      branchIds: null,
      correlationId: `scheduled-report:${p.id}`,
      clock: ctx.clock,
      logger: ctx.logger,
    });
    const run = await runReport(this.registry, p.reportId, p.params, runCtx);
    if (!run.ok) return run.error.code;
    const renderer = rendererFor(this.deps.renderers, p.format);
    if (!renderer.ok) return renderer.error.code;
    const rendered = renderer.value.render(run.value.table, {
      title: run.value.definition.title,
      generatedAt: now,
    });
    if (!rendered.ok) return rendered.error.code;
    const fileName = exportFileName(p.reportId, now, rendered.value.extension);
    const file = await this.deps.files.save({
      organizationId: p.organizationId,
      reportId: p.reportId,
      fileName,
      contentType: rendered.value.contentType,
      content: rendered.value.content,
    });
    if (!file.ok) return file.error.code;
    const sent = await this.deps.delivery.deliver({
      templateKey: REPORT_READY_TEMPLATE,
      organizationId: p.organizationId,
      scheduleId: p.id,
      reportId: p.reportId,
      reportTitle: run.value.definition.title,
      recipients: p.recipients,
      fileId: file.value,
      fileName,
      format: p.format,
      rowCount: run.value.table.rows.length,
      generatedAt: now,
    });
    return sent.ok ? null : sent.error.code;
  }
}
