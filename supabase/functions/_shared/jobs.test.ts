import { CommonErrors, asId, createActorContext, err, ok, type ActorContext } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { testPlatform } from './__tests__/support';
import {
  JobInputSchema,
  JobRegistry,
  LogJobRunRecorder,
  requireServiceContext,
  runJob,
  serviceContext,
  withLimit,
  type JobDefinition,
  type JobRun,
  type JobRunRecorder,
} from './jobs';

function job(
  name: string,
  run: JobDefinition['run'] = () => Promise.resolve(ok({})),
): JobDefinition {
  return { name, module: 'test', schedule: '0 * * * *', description: 'A test job', run };
}

class RecordingRecorder implements JobRunRecorder {
  readonly runs: JobRun[] = [];

  record(run: JobRun): Promise<void> {
    this.runs.push(run);
    return Promise.resolve();
  }
}

describe('JobRegistry', () => {
  it('finds jobs by name and lists the names sorted', () => {
    const registry = new JobRegistry([job('b_job'), job('a_job')]);
    expect(registry.names()).toEqual(['a_job', 'b_job']);
    const found = registry.find('b_job');
    expect(found.ok && found.value.name).toBe('b_job');
    expect(registry.all()).toHaveLength(2);
  });

  it('answers JOB_NOT_FOUND with the known jobs', () => {
    const missing = new JobRegistry([job('a_job')]).find('nope');
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.error.code).toBe('JOB_NOT_FOUND');
      expect(missing.error.details).toEqual({ job: 'nope', known: ['a_job'] });
    }
  });

  it('refuses duplicate and malformed names when it is built', () => {
    expect(() => new JobRegistry([job('a_job'), job('a_job')])).toThrow('Duplicate job name');
    expect(() => new JobRegistry([job('Bad-Name')])).toThrow('Invalid job name');
  });
});

describe('JobInputSchema and withLimit', () => {
  it('accepts an optional bounded limit and nothing else', () => {
    expect(JobInputSchema.safeParse({}).success).toBe(true);
    expect(JobInputSchema.safeParse({ limit: 50 }).success).toBe(true);
    expect(JobInputSchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(JobInputSchema.safeParse({ limit: 501 }).success).toBe(false);
    expect(JobInputSchema.safeParse({ other: 1 }).success).toBe(false);
  });

  it('passes a chosen limit through and leaves defaults to the use case otherwise', () => {
    expect(withLimit({ limit: 10 })).toEqual({ limit: 10 });
    expect(withLimit({})).toEqual({});
  });
});

describe('runJob', () => {
  it('runs in the service context and records a succeeded run with the summary', async () => {
    const platform = testPlatform();
    const recorder = new RecordingRecorder();
    let seen: ActorContext | null = null;
    const report = { processed: 2 };
    const { run, outcome } = await runJob(
      job('a_job', (input, ctx) => {
        seen = ctx;
        platform.clock.advance(250);
        return Promise.resolve(ok({ ...report, limit: input.limit }));
      }),
      { limit: 5 },
      'corr-0001',
      { clock: platform.clock, logger: platform.logger, recorder },
    );
    expect(outcome).toEqual(ok({ processed: 2, limit: 5 }));
    expect(seen).toMatchObject({ permissions: '*', actorId: null, organizationId: null });
    expect(seen).toMatchObject({ correlationId: 'corr-0001' });
    expect(recorder.runs).toEqual([run]);
    expect(run).toMatchObject({ job: 'a_job', module: 'test', status: 'succeeded', error: null });
    expect(run.finishedAt.getTime() - run.startedAt.getTime()).toBe(250);
  });

  it('records a failed run when the job returns an error', async () => {
    const platform = testPlatform();
    const recorder = new RecordingRecorder();
    const { run, outcome } = await runJob(
      job('a_job', () => Promise.resolve(err(CommonErrors.Forbidden({}, 'service role only')))),
      {},
      'corr-0002',
      { clock: platform.clock, logger: platform.logger, recorder },
    );
    expect(outcome.ok).toBe(false);
    expect(run).toMatchObject({
      status: 'failed',
      summary: null,
      error: { code: 'FORBIDDEN', message: 'service role only' },
    });
  });

  it('records a job that throws as a failed run instead of crashing the function', async () => {
    const platform = testPlatform();
    const recorder = new RecordingRecorder();
    const { run } = await runJob(
      job('a_job', () => Promise.reject(new Error('socket hang up'))),
      {},
      'corr-0003',
      { clock: platform.clock, logger: platform.logger, recorder },
    );
    expect(run.status).toBe('failed');
    expect(run.error?.code).toBe('UNEXPECTED');
    expect(recorder.runs).toHaveLength(1);
  });
});

describe('LogJobRunRecorder', () => {
  it('logs a succeeded run as info and a failed one as an error, with the job fields', async () => {
    const platform = testPlatform();
    const recorder = new LogJobRunRecorder(platform.logger);
    const startedAt = new Date('2026-10-26T00:00:00.000Z');
    const finishedAt = new Date('2026-10-26T00:00:01.500Z');
    const base = { module: 'm', correlationId: 'c-000001', startedAt, finishedAt };
    await recorder.record({
      ...base,
      job: 'good',
      status: 'succeeded',
      summary: { n: 1 },
      error: null,
    });
    await recorder.record({
      ...base,
      job: 'bad',
      status: 'failed',
      summary: null,
      error: { code: 'X', message: 'y' },
    });
    expect(platform.logger.records.map((r) => [r.level, r.message, r.fields])).toEqual([
      [
        'info',
        'job run',
        {
          job: 'good',
          module: 'm',
          correlationId: 'c-000001',
          status: 'succeeded',
          startedAt: startedAt.toISOString(),
          durationMs: 1500,
          summary: { n: 1 },
        },
      ],
      [
        'error',
        'job run',
        {
          job: 'bad',
          module: 'm',
          correlationId: 'c-000001',
          status: 'failed',
          startedAt: startedAt.toISOString(),
          durationMs: 1500,
          error: { code: 'X', message: 'y' },
        },
      ],
    ]);
  });
});

describe('serviceContext', () => {
  it('is the service role every module recognises: all permissions, no actor', () => {
    const platform = testPlatform();
    const ctx = serviceContext('c-123456', platform.clock, platform.logger);
    expect(ctx.permissions).toBe('*');
    expect(ctx.actorId).toBeNull();
    expect(ctx.isPlatformAdmin).toBe(false);
  });

  it('is the only context requireServiceContext lets through', () => {
    const platform = testPlatform();
    expect(
      requireServiceContext(serviceContext('c-123456', platform.clock, platform.logger)).ok,
    ).toBe(true);
    const owner = createActorContext({
      actorId: asId<'UserId'>('13131313-1313-4313-8313-131313131313'),
      permissions: '*',
      clock: platform.clock,
      logger: platform.logger,
    });
    const refused = requireServiceContext(owner);
    expect(!refused.ok && refused.error.code).toBe('FORBIDDEN');
  });
});
