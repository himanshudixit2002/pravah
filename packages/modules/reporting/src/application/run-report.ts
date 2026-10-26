import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RunReportInputSchema,
  type ReportResultDto,
  type RunReportInput,
} from '../contracts/reports';
import { requireReportAccess } from './access';
import { toRowDto } from './dto';
import { type ReportRegistry } from './report-registry';
import { runReport } from './report-runner';
import { parseInput } from './validate';

/** Runs any registered report with validated parameters and returns its table for the UI. */
export class RunReportUseCase {
  constructor(private readonly registry: ReportRegistry) {}

  async execute(input: RunReportInput, ctx: ActorContext): AsyncResult<ReportResultDto> {
    const org = requireReportAccess(ctx);
    if (!org.ok) return org;
    const parsed = parseInput(RunReportInputSchema, input);
    if (!parsed.ok) return parsed;
    const run = await runReport(this.registry, parsed.value.reportId, parsed.value.params, ctx);
    if (!run.ok) return run;
    const { definition, table } = run.value;
    return ok({
      reportId: definition.id,
      title: definition.title,
      columns: table.columns.map((column) => ({ ...column })),
      rows: table.rows.map(toRowDto),
      totals: table.totals === null ? null : toRowDto(table.totals),
      generatedAt: ctx.clock.now().toISOString(),
    });
  }
}
