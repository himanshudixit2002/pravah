import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { normalizeJobError, type JobRunCommand } from '../../domain/job-run';
import {
  RecordJobRunInputSchema,
  type JobRunDto,
  type RecordJobRunInput,
} from '../../contracts/operations';
import { requireServiceContext } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toJobRunDto } from '../dto';
import { parseInput } from '../validate';

/**
 * Used by every scheduled job (the `scheduled` edge function's registry, the draw runner, the
 * event worker): `start` before the work, `finish` after, or `complete` once afterwards. Service
 * role only. Pass your own run id to make a retried call harmless.
 */
export class RecordJobRunUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'jobs' | 'ids'>) {}

  async execute(input: RecordJobRunInput, ctx: ActorContext): AsyncResult<JobRunDto> {
    const service = requireServiceContext(ctx);
    if (!service.ok) return service;
    const parsed = parseInput(RecordJobRunInputSchema, input);
    if (!parsed.ok) return parsed;
    const v = parsed.value;
    let command: JobRunCommand;
    if (v.phase === 'start') {
      command = {
        phase: 'start',
        id: v.id ?? this.deps.ids.next(),
        name: v.name,
        meta: v.meta ?? {},
      };
    } else {
      const error = normalizeJobError(v.outcome, v.error);
      if (!error.ok) return error;
      command =
        v.phase === 'finish'
          ? {
              phase: 'finish',
              id: v.id,
              name: v.name,
              outcome: v.outcome,
              error: error.value,
              meta: v.meta ?? {},
            }
          : {
              phase: 'complete',
              id: v.id ?? this.deps.ids.next(),
              name: v.name,
              outcome: v.outcome,
              startedAt: new Date(v.startedAt),
              error: error.value,
              meta: v.meta ?? {},
            };
    }
    const recorded = await this.deps.jobs.record(command);
    if (!recorded.ok) return recorded;
    return ok(toJobRunDto(recorded.value));
  }
}
