import {
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
  type DomainError,
} from '@pravah/kernel';
import {
  ExportReportInputSchema,
  type ReportExportDto,
  type ExportReportInput,
} from '../contracts/reports';
import { ReportingErrors } from '../domain/errors';
import { type ReportRenderer } from '../domain/ports';
import { ReportExport } from '../domain/report-export';
import { PERMISSIONS, requireReportAccess } from './access';
import { type ReportingDeps } from './deps';
import { toExportDto } from './dto';
import { type ReportDefinition, type ReportRegistry } from './report-registry';
import { exportFileName, prepareReport, rendererFor, runPrepared } from './report-runner';
import { parseInput } from './validate';

/** Rows an export may hold; larger reports must be narrowed by their parameters. */
export const MAX_EXPORT_ROWS = 100_000;

type Deps = Pick<ReportingDeps, 'exports' | 'renderers' | 'files' | 'ids'>;

/**
 * Records an export job, runs the report, renders it (CSV built in; XLSX and PDF through their
 * renderers) and stores the file. Problems found before the job exists (permissions, parameters,
 * format) are errors; problems while producing the file end the job as `failed` with the reason.
 */
export class ExportReportUseCase {
  constructor(
    private readonly deps: Deps,
    private readonly registry: ReportRegistry,
  ) {}

  async execute(input: ExportReportInput, ctx: ActorContext): AsyncResult<ReportExportDto> {
    const org = requireReportAccess(ctx, PERMISSIONS.export);
    if (!org.ok) return org;
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(ExportReportInputSchema, input);
    if (!parsed.ok) return parsed;
    const prepared = prepareReport(this.registry, parsed.value.reportId, parsed.value.params, ctx);
    if (!prepared.ok) return prepared;
    const renderer = rendererFor(this.deps.renderers, parsed.value.format);
    if (!renderer.ok) return renderer;
    const requested = ReportExport.request({
      id: this.deps.ids.next<'ReportExportId'>(),
      organizationId: org.value,
      reportId: parsed.value.reportId,
      params: parsed.value.params,
      format: parsed.value.format,
      requestedBy: user.value,
      now: ctx.clock.now(),
    });
    const created = await this.deps.exports.create(requested);
    if (!created.ok) return created;
    const started = created.value.start();
    if (!started.ok) return started;
    const running = await this.deps.exports.save(started.value);
    if (!running.ok) return running;
    return this.produce(
      running.value,
      prepared.value.definition,
      prepared.value.params,
      renderer.value,
      ctx,
    );
  }

  private async produce(
    job: ReportExport,
    definition: ReportDefinition,
    params: unknown,
    renderer: ReportRenderer,
    ctx: ActorContext,
  ): AsyncResult<ReportExportDto> {
    const finish = async (
      outcome: ReturnType<ReportExport['complete']>,
    ): AsyncResult<ReportExportDto> => {
      if (!outcome.ok) return outcome;
      const saved = await this.deps.exports.save(outcome.value);
      return saved.ok ? ok(toExportDto(saved.value)) : saved;
    };
    const fail = (error: DomainError) => finish(job.fail(error.code, ctx.clock.now()));
    const run = await runPrepared(definition, params, ctx);
    if (!run.ok) return fail(run.error);
    const rows = run.value.table.rows.length;
    if (rows > MAX_EXPORT_ROWS) return fail(ReportingErrors.ExportTooLarge({ rows }));
    const now = ctx.clock.now();
    const rendered = renderer.render(run.value.table, {
      title: definition.title,
      generatedAt: now,
    });
    if (!rendered.ok) return fail(rendered.error);
    const file = await this.deps.files.save({
      organizationId: job.props.organizationId,
      reportId: definition.id,
      fileName: exportFileName(definition.id, now, rendered.value.extension),
      contentType: rendered.value.contentType,
      content: rendered.value.content,
    });
    if (!file.ok) return fail(file.error);
    return finish(job.complete(file.value, rows, ctx.clock.now()));
  }
}
