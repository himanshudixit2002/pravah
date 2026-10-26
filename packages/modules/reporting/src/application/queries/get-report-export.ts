import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GetReportExportInputSchema,
  type GetReportExportInput,
  type ReportExportDto,
} from '../../contracts/reports';
import { ReportingErrors } from '../../domain/errors';
import { PERMISSIONS, requireReportAccess } from '../access';
import { type ReportingDeps } from '../deps';
import { toExportDto } from '../dto';
import { parseInput } from '../validate';

/** One export job, for polling its status and getting the file id. */
export class GetReportExportQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'exports'>) {}

  async execute(input: GetReportExportInput, ctx: ActorContext): AsyncResult<ReportExportDto> {
    const org = requireReportAccess(ctx, PERMISSIONS.export);
    if (!org.ok) return org;
    const parsed = parseInput(GetReportExportInputSchema, input);
    if (!parsed.ok) return parsed;
    const job = await this.deps.exports.find(
      org.value,
      asId<'ReportExportId'>(parsed.value.exportId),
    );
    if (!job.ok) return job;
    if (job.value === null)
      return err(ReportingErrors.ExportNotFound({ exportId: parsed.value.exportId }));
    return ok(toExportDto(job.value));
  }
}
