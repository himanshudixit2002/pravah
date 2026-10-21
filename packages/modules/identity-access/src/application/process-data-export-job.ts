import { asId, err, ok, type ActorContext, type AsyncResult, type Result } from '@pravah/kernel';
import {
  ProcessDataExportJobInputSchema,
  type DataExportJobDto,
  type ProcessDataExportJobInput,
} from '../contracts/data-export';
import { toDataExportJobDto } from '../contracts/mappers';
import { validateInput } from '../contracts/validate';
import { type DataExportJob } from '../domain/data-export-job';
import { IdentityErrors } from '../domain/errors';
import {
  type DataExportJobRepository,
  type ExportFileStore,
  type UserDataExporter,
} from '../domain/ports';
import { type DataExportJobId, type FileId } from '../domain/types';
import { requireServiceRole } from './access';

/**
 * Worker side of "export my data": queued → running → done (file stored) or failed (reason kept
 * on the row). Runs with the service role; a failed job is a successful run of this use case.
 */
export class ProcessDataExportJobUseCase {
  constructor(
    private readonly exportJobs: DataExportJobRepository,
    private readonly exporter: UserDataExporter,
    private readonly files: ExportFileStore,
  ) {}

  async execute(
    input: ProcessDataExportJobInput,
    ctx: ActorContext,
  ): AsyncResult<DataExportJobDto> {
    const service = requireServiceRole(ctx);
    if (!service.ok) return service;
    const parsed = validateInput(ProcessDataExportJobInputSchema, input);
    if (!parsed.ok) return parsed;
    const jobId = asId<'DataExportJobId'>(parsed.value.jobId) as DataExportJobId;
    const found = await this.exportJobs.findById(jobId);
    if (!found.ok) return found;
    if (found.value === null) return err(IdentityErrors.DataExportJobNotFound({ jobId }));

    const started = found.value.start(ctx.clock.now());
    if (!started.ok) return started;
    const running = await this.exportJobs.update(started.value);
    if (!running.ok) return running;

    const outcome = await this.fulfil(running.value, ctx);
    const final = outcome.ok
      ? running.value.complete(outcome.value, ctx.clock.now())
      : running.value.fail(`${outcome.error.code}: ${outcome.error.message}`, ctx.clock.now());
    if (!final.ok) return final;
    const saved = await this.exportJobs.update(final.value);
    if (!saved.ok) return saved;
    ctx.logger.info('data export job processed', {
      jobId,
      userId: running.value.props.userId,
      status: saved.value.props.status,
    });
    return ok(toDataExportJobDto(saved.value));
  }

  private async fulfil(job: DataExportJob, ctx: ActorContext): Promise<Result<FileId>> {
    const built = await this.exporter.build(job.props.userId);
    if (!built.ok) {
      ctx.logger.warn('data export build failed', { jobId: job.id, code: built.error.code });
      return built;
    }
    return this.files.store({
      userId: job.props.userId,
      jobId: job.id,
      content: JSON.stringify(built.value, null, 2),
      contentType: 'application/json',
    });
  }
}
