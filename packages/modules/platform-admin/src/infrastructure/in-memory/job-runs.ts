import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type DomainError,
  type Page,
  type PageRequest,
  type Result,
} from '@pravah/kernel';
import { PlatformAdminErrors } from '../../domain/errors';
import {
  finishJobRun,
  validateJobName,
  type JobRun,
  type JobRunCommand,
  type JobRunFilter,
  type JobRunOutcome,
} from '../../domain/job-run';
import { type JobRunRepository } from '../../domain/ports';
import { type InMemoryPlatformAdminDatabase } from './database';
import { keysetPage } from './keyset';

/**
 * `admin_jobs` with `admin_record_job` semantics. Idempotent per run id: a repeated start returns
 * the open run, a repeated finish with the same outcome returns the finished run; finishing a
 * finished run differently is `ADMIN_JOB_RUN_FINISHED`; `complete` on an open run finishes it.
 */
export class InMemoryJobRunRepository implements JobRunRepository {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  record(command: JobRunCommand): AsyncResult<JobRun> {
    return Promise.resolve(this.apply(command));
  }

  private finish(
    existing: JobRun,
    outcome: JobRunOutcome,
    error: string | null,
    meta: Readonly<Record<string, unknown>>,
  ): Result<JobRun, DomainError> {
    if (existing.status === outcome && existing.error === error) return ok(existing);
    const finished = finishJobRun(existing, outcome, error, meta, this.db.now);
    return finished.ok ? ok(this.store(finished.value)) : finished;
  }

  private apply(command: JobRunCommand): Result<JobRun, DomainError> {
    const name = validateJobName(command.name);
    if (!name.ok) return name;
    const now = this.db.now;
    const existing = this.db.jobRuns.get(command.id);
    if (existing !== undefined && existing.name !== command.name) {
      return err(
        CommonErrors.ValidationFailed({ field: 'name', reason: 'run id belongs to another job' }),
      );
    }
    switch (command.phase) {
      case 'start':
        return ok(
          existing ??
            this.store({
              id: command.id,
              name: command.name,
              status: 'running',
              startedAt: now,
              finishedAt: null,
              error: null,
              meta: { ...command.meta },
            }),
        );
      case 'finish':
        if (existing === undefined)
          return err(PlatformAdminErrors.JobRunNotFound({ runId: command.id }));
        return this.finish(existing, command.outcome, command.error, command.meta);
      case 'complete': {
        if (existing !== undefined)
          return this.finish(existing, command.outcome, command.error, command.meta);
        const startedAt = command.startedAt.getTime() > now.getTime() ? now : command.startedAt;
        return ok(
          this.store({
            id: command.id,
            name: command.name,
            status: command.outcome,
            startedAt,
            finishedAt: now,
            error: command.error,
            meta: { ...command.meta },
          }),
        );
      }
    }
  }

  private store(run: JobRun): JobRun {
    this.db.jobRuns.set(run.id, run);
    return run;
  }

  list(filter: JobRunFilter, page: PageRequest): AsyncResult<Page<JobRun>> {
    const rows = [...this.db.jobRuns.values()].filter(
      (r) =>
        (filter.name === undefined || r.name === filter.name) &&
        (filter.status === undefined || r.status === filter.status),
    );
    return Promise.resolve(keysetPage(rows, (r) => ({ at: r.startedAt, id: r.id }), 'desc', page));
  }
}
