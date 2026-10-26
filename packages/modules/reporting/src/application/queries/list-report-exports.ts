import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListReportExportsInputSchema,
  type ListReportExportsInput,
  type ReportExportDto,
} from '../../contracts/reports';
import { PERMISSIONS, requireReportAccess } from '../access';
import { type ReportingDeps } from '../deps';
import { toExportDto } from '../dto';
import { parseInput } from '../validate';

/** Recent export jobs of the organization, newest first (`report.export`). */
export class ListReportExportsQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'exports'>) {}

  async execute(
    input: ListReportExportsInput,
    ctx: ActorContext,
  ): AsyncResult<readonly ReportExportDto[]> {
    const org = requireReportAccess(ctx, PERMISSIONS.export);
    if (!org.ok) return org;
    const parsed = parseInput(ListReportExportsInputSchema, input);
    if (!parsed.ok) return parsed;
    const jobs = await this.deps.exports.list(org.value, parsed.value.limit);
    return jobs.ok ? ok(jobs.value.map(toExportDto)) : jobs;
  }
}
