import { asId, err, ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GetDataExportJobInputSchema,
  type DataExportJobDto,
  type GetDataExportJobInput,
} from '../contracts/data-export';
import { toDataExportJobDto } from '../contracts/mappers';
import { validateInput } from '../contracts/validate';
import { IdentityErrors } from '../domain/errors';
import { type DataExportJobRepository } from '../domain/ports';
import { type DataExportJobId } from '../domain/types';

/** Poll one export request. Someone else's job is reported as not found, never as forbidden. */
export class GetDataExportJobQuery {
  constructor(private readonly exportJobs: DataExportJobRepository) {}

  async execute(input: GetDataExportJobInput, ctx: ActorContext): AsyncResult<DataExportJobDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = validateInput(GetDataExportJobInputSchema, input);
    if (!parsed.ok) return parsed;
    const jobId = asId<'DataExportJobId'>(parsed.value.jobId) as DataExportJobId;
    const job = await this.exportJobs.findById(jobId);
    if (!job.ok) return job;
    if (job.value === null || (job.value.props.userId !== actor.value && !ctx.isPlatformAdmin)) {
      return err(IdentityErrors.DataExportJobNotFound({ jobId }));
    }
    return ok(toDataExportJobDto(job.value));
  }
}
