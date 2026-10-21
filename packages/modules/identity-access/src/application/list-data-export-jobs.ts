import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListDataExportJobsInputSchema,
  type DataExportJobDto,
  type ListDataExportJobsInput,
} from '../contracts/data-export';
import { toDataExportJobDto } from '../contracts/mappers';
import { validateInput } from '../contracts/validate';
import { type DataExportJobRepository } from '../domain/ports';

/** Export history for the privacy screen, newest first. */
export class ListDataExportJobsQuery {
  constructor(private readonly exportJobs: DataExportJobRepository) {}

  async execute(
    input: ListDataExportJobsInput,
    ctx: ActorContext,
  ): AsyncResult<readonly DataExportJobDto[]> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = validateInput(ListDataExportJobsInputSchema, input);
    if (!parsed.ok) return parsed;
    const jobs = await this.exportJobs.listForUser(actor.value, parsed.value.limit);
    if (!jobs.ok) return jobs;
    return ok(jobs.value.map(toDataExportJobDto));
  }
}
