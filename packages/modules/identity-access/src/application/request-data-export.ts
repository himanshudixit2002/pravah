import {
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
  type IdGenerator,
} from '@pravah/kernel';
import { type DataExportJobDto } from '../contracts/data-export';
import { toDataExportJobDto } from '../contracts/mappers';
import { DataExportJob } from '../domain/data-export-job';
import { type DataExportJobRepository } from '../domain/ports';

/**
 * "Export my data". Queues a job the worker (`ProcessDataExportJobUseCase`) fulfils; a second
 * request while one is pending returns the pending job instead of queueing another.
 */
export class RequestDataExportUseCase {
  constructor(
    private readonly exportJobs: DataExportJobRepository,
    private readonly ids: IdGenerator,
  ) {}

  async execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<DataExportJobDto> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const pending = await this.exportJobs.findPendingForUser(actor.value);
    if (!pending.ok) return pending;
    if (pending.value !== null) return ok(toDataExportJobDto(pending.value));
    const job = DataExportJob.request({
      id: this.ids.next<'DataExportJobId'>(),
      userId: actor.value,
      now: ctx.clock.now(),
    });
    const stored = await this.exportJobs.request(job);
    if (!stored.ok) return stored;
    ctx.logger.info('data export requested', { userId: actor.value, jobId: stored.value.id });
    return ok(toDataExportJobDto(stored.value));
  }
}
