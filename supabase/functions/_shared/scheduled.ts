import { CommonErrors, err, ok, type AsyncResult } from '@pravah/kernel';
import { FunctionErrors } from './errors';
import { correlationIdFor, errorResponse, json, requireJobSecret, statusFor } from './http';
import {
  JobInputSchema,
  runJob,
  type JobInput,
  type JobRegistry,
  type JobRunRecorder,
} from './jobs';
import { type Platform } from './platform';

export interface ScheduledDeps {
  readonly jobSecret: string;
  readonly platform: Platform;
  /** The registry of one request: every job, its module built on the service role. */
  jobsFor(correlationId: string): JobRegistry;
  readonly recorder: JobRunRecorder;
}

/** An empty body (pg_cron sends `{}`) means defaults; anything else must match `JobInputSchema`. */
async function readJobInput(request: Request): AsyncResult<JobInput> {
  const text = await request.text();
  if (text.trim() === '') return ok({});
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return err(CommonErrors.ValidationFailed({ issues: ['body: not valid JSON'] }));
  }
  const parsed = JobInputSchema.safeParse(raw);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.ValidationFailed({
      issues: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    }),
  );
}

/**
 * `POST /functions/v1/scheduled?job=<name>` with `X-Job-Secret`: runs one registered job in the
 * service context, records the run, and answers with its report. A job that returns an error answers
 * with the error's status, so pg_net's response log shows failed runs.
 */
export function createScheduledHandler(
  deps: ScheduledDeps,
): (request: Request) => Promise<Response> {
  return async (request) => {
    const correlationId = correlationIdFor(request, deps.platform.ids);
    if (request.method !== 'POST') {
      return errorResponse(FunctionErrors.MethodNotAllowed({ allowed: ['POST'] }), correlationId);
    }
    const authorized = requireJobSecret(request, deps.jobSecret);
    if (!authorized.ok) return errorResponse(authorized.error, correlationId);

    const registry = deps.jobsFor(correlationId);
    const name = new URL(request.url).searchParams.get('job');
    if (name === null || name === '') {
      return errorResponse(FunctionErrors.JobRequired({ known: registry.names() }), correlationId);
    }
    const job = registry.find(name);
    if (!job.ok) return errorResponse(job.error, correlationId);
    const input = await readJobInput(request);
    if (!input.ok) return errorResponse(input.error, correlationId);

    const { run, outcome } = await runJob(job.value, input.value, correlationId, {
      clock: deps.platform.clock,
      logger: deps.platform.logger,
      recorder: deps.recorder,
    });
    const durationMs = run.finishedAt.getTime() - run.startedAt.getTime();
    if (!outcome.ok) {
      return json(
        {
          ok: false,
          correlationId,
          job: run.job,
          status: run.status,
          durationMs,
          error: { code: outcome.error.code, message: outcome.error.message },
        },
        Math.max(statusFor(outcome.error.code), 400),
      );
    }
    return json({
      ok: true,
      correlationId,
      job: run.job,
      module: run.module,
      status: run.status,
      durationMs,
      result: outcome.value,
    });
  };
}
