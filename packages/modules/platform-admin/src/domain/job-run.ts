import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { PlatformAdminErrors } from './errors';
import { defineStateMachine } from './state-machine';
import { invalid } from './validation';

export const JOB_RUN_STATUSES = ['running', 'ok', 'failed'] as const;
export type JobRunStatus = (typeof JOB_RUN_STATUSES)[number];
export const JOB_RUN_OUTCOMES = ['ok', 'failed'] as const;
export type JobRunOutcome = (typeof JOB_RUN_OUTCOMES)[number];

/** Job names as the scheduled-jobs registry spells them (`voucher_expiry`, `report.refresh`). */
export const JOB_NAME_PATTERN = /^[a-z][a-z0-9_.:-]{1,79}$/;
export const JOB_ERROR_MAX = 4000;

export const jobRunMachine = defineStateMachine<JobRunStatus, JobRunOutcome>({
  running: { ok: 'ok', failed: 'failed' },
  ok: {},
  failed: {},
});

/** One execution of a scheduled job (`admin_jobs` row): every job records its runs. */
export interface JobRun {
  readonly id: string;
  readonly name: string;
  readonly status: JobRunStatus;
  readonly startedAt: Date;
  readonly finishedAt: Date | null;
  readonly error: string | null;
  readonly meta: Readonly<Record<string, unknown>>;
}

export interface JobRunFilter {
  readonly name?: string | undefined;
  readonly status?: JobRunStatus | undefined;
}

/**
 * `start` opens a run; `finish` closes the run with that id; `complete` records a whole run in
 * one call (jobs that only report afterwards). A client-chosen id makes retries idempotent.
 */
export type JobRunCommand =
  | {
      readonly phase: 'start';
      readonly id: string;
      readonly name: string;
      readonly meta: Readonly<Record<string, unknown>>;
    }
  | {
      readonly phase: 'finish';
      readonly id: string;
      readonly name: string;
      readonly outcome: JobRunOutcome;
      readonly error: string | null;
      readonly meta: Readonly<Record<string, unknown>>;
    }
  | {
      readonly phase: 'complete';
      readonly id: string;
      readonly name: string;
      readonly outcome: JobRunOutcome;
      readonly startedAt: Date;
      readonly error: string | null;
      readonly meta: Readonly<Record<string, unknown>>;
    };

export function validateJobName(name: string): Result<string, DomainError> {
  return JOB_NAME_PATTERN.test(name) ? ok(name) : err(invalid('name', 'job name'));
}

/** A failed run must say why; an ok run has no error. Errors are truncated, never rejected. */
export function normalizeJobError(
  outcome: JobRunOutcome,
  raw: string | null | undefined,
): Result<string | null, DomainError> {
  const error = (raw ?? '').trim();
  if (outcome === 'ok') return ok(null);
  if (error.length === 0) return err(invalid('error', 'a failed run needs an error message'));
  return ok(error.slice(0, JOB_ERROR_MAX));
}

/** Closes a running run (the in-memory twin of `admin_record_job` for an existing id). */
export function finishJobRun(
  run: JobRun,
  outcome: JobRunOutcome,
  error: string | null,
  meta: Readonly<Record<string, unknown>>,
  at: Date,
): Result<JobRun, DomainError> {
  if (run.status !== 'running') return err(PlatformAdminErrors.JobRunFinished({ runId: run.id }));
  const next = jobRunMachine.transition(run.status, outcome);
  if (!next.ok) return next;
  return ok({
    ...run,
    status: next.value,
    finishedAt: at.getTime() < run.startedAt.getTime() ? run.startedAt : at,
    error,
    meta: { ...run.meta, ...meta },
  });
}

/** Wall-clock duration in milliseconds, or null while running. */
export function jobRunDurationMs(run: Pick<JobRun, 'startedAt' | 'finishedAt'>): number | null {
  return run.finishedAt === null ? null : run.finishedAt.getTime() - run.startedAt.getTime();
}
