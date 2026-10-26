import {
  createActorContext,
  err,
  isDomainError,
  ok,
  CommonErrors,
  type ActorContext,
  type AsyncResult,
  type Clock,
  type DomainError,
  type Logger,
  type Result,
} from '@pravah/kernel';
import { z } from 'zod';
import { FunctionErrors } from './errors';

/** Job names are snake_case; they appear in `?job=`, in `cron.sql` and in the run log. */
export const JOB_NAME_PATTERN = /^[a-z][a-z0-9_]{1,62}$/;

/** Optional body of a manual run; scheduled runs send `{}` and get each use case's defaults. */
export const JobInputSchema = z
  .object({ limit: z.number().int().min(1).max(500).optional() })
  .strict();
export type JobInput = z.infer<typeof JobInputSchema>;

/** A job's report: the use case's JSON-serialisable result, returned and recorded with the run. */
export type JobSummary = object;

/** One scheduled job: a module's use case run in the service context on a pg_cron schedule. */
export interface JobDefinition {
  readonly name: string;
  readonly module: string;
  /** The pg_cron schedule `supabase/seed/cron.sql` registers (a test keeps the two in step). */
  readonly schedule: string;
  readonly description: string;
  run(input: JobInput, ctx: ActorContext): AsyncResult<JobSummary>;
}

/** `{ limit }` when the caller chose one, else `{}`, so each use case applies its own default. */
export function withLimit(input: JobInput): { readonly limit?: number } {
  return input.limit === undefined ? {} : { limit: input.limit };
}

/** Name → job, refusing duplicates and malformed names when the registry is built. */
export class JobRegistry {
  private readonly byName = new Map<string, JobDefinition>();

  constructor(jobs: readonly JobDefinition[]) {
    for (const job of jobs) {
      if (!JOB_NAME_PATTERN.test(job.name)) throw new Error(`Invalid job name: ${job.name}`);
      if (this.byName.has(job.name)) throw new Error(`Duplicate job name: ${job.name}`);
      this.byName.set(job.name, job);
    }
  }

  names(): readonly string[] {
    return [...this.byName.keys()].sort();
  }

  find(name: string): Result<JobDefinition> {
    const job = this.byName.get(name);
    return job ? ok(job) : err(FunctionErrors.JobNotFound({ job: name, known: this.names() }));
  }

  all(): readonly JobDefinition[] {
    return [...this.byName.values()];
  }
}

/** What one run did; the shape platform-admin's `admin_jobs` will store. */
export interface JobRun {
  readonly job: string;
  readonly module: string;
  readonly correlationId: string;
  readonly startedAt: Date;
  readonly finishedAt: Date;
  readonly status: 'succeeded' | 'failed';
  readonly summary: JobSummary | null;
  readonly error: { readonly code: string; readonly message: string } | null;
}

/** Port: where job runs are recorded. */
export interface JobRunRecorder {
  record(run: JobRun): Promise<void>;
}

/**
 * Records every run as one structured log line (`job run`), filterable by `job` and `status` in the
 * function logs. Platform-admin's `RecordJobRun` (the `admin_jobs` table) replaces it when that module
 * is wired (supabase/functions/README.md, "Wiring status").
 */
export class LogJobRunRecorder implements JobRunRecorder {
  constructor(private readonly logger: Logger) {}

  record(run: JobRun): Promise<void> {
    const fields = {
      job: run.job,
      module: run.module,
      correlationId: run.correlationId,
      status: run.status,
      startedAt: run.startedAt.toISOString(),
      durationMs: run.finishedAt.getTime() - run.startedAt.getTime(),
      ...(run.summary ? { summary: run.summary } : {}),
      ...(run.error ? { error: run.error } : {}),
    };
    if (run.status === 'failed') this.logger.error('job run', fields);
    else this.logger.info('job run', fields);
    return Promise.resolve();
  }
}

/** Jobs act as the service role: every permission, no actor, no organization (CONVENTIONS §4). */
export function serviceContext(correlationId: string, clock: Clock, logger: Logger): ActorContext {
  return createActorContext({ permissions: '*', correlationId, clock, logger });
}

/**
 * For jobs whose use case takes no `ActorContext` (a worker-only sweep): refuse anything but the
 * service role, as every other job's use case does itself.
 */
export function requireServiceContext(ctx: ActorContext): Result<void> {
  return ctx.actorId === null && ctx.permissions === '*'
    ? ok()
    : err(CommonErrors.Forbidden({ reason: 'scheduled jobs run as the service role' }));
}

export interface JobRunnerDeps {
  readonly clock: Clock;
  readonly logger: Logger;
  readonly recorder: JobRunRecorder;
}

function toFailure(cause: unknown): DomainError {
  if (isDomainError(cause)) return cause;
  const message = cause instanceof Error ? cause.message : String(cause);
  return CommonErrors.Unexpected({ cause: message });
}

/**
 * Runs one job in the service context and records the run whatever happens. A job that throws is a
 * failed run like one that returns an error; the recorder sees both.
 */
export async function runJob(
  job: JobDefinition,
  input: JobInput,
  correlationId: string,
  deps: JobRunnerDeps,
): Promise<{ readonly run: JobRun; readonly outcome: Result<JobSummary> }> {
  const logger = deps.logger.child({ job: job.name, module: job.module, correlationId });
  const ctx = serviceContext(correlationId, deps.clock, logger);
  const startedAt = deps.clock.now();
  let outcome: Result<JobSummary>;
  try {
    outcome = await job.run(input, ctx);
  } catch (cause) {
    outcome = err(toFailure(cause));
  }
  const run: JobRun = {
    job: job.name,
    module: job.module,
    correlationId,
    startedAt,
    finishedAt: deps.clock.now(),
    status: outcome.ok ? 'succeeded' : 'failed',
    summary: outcome.ok ? outcome.value : null,
    error: outcome.ok ? null : { code: outcome.error.code, message: outcome.error.message },
  };
  await deps.recorder.record(run);
  return { run, outcome };
}
