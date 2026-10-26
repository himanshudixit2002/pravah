import { CommonErrors, err, ok } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { testPlatform } from './__tests__/support';
import { JobRegistry, type JobDefinition, type JobRun, type JobRunRecorder } from './jobs';
import { createScheduledHandler } from './scheduled';

const SECRET = 'scheduled-secret-0123456789';

class RecordingRecorder implements JobRunRecorder {
  readonly runs: JobRun[] = [];

  record(run: JobRun): Promise<void> {
    this.runs.push(run);
    return Promise.resolve();
  }
}

function setup(jobs: readonly JobDefinition[]) {
  const platform = testPlatform();
  const recorder = new RecordingRecorder();
  const registries: string[] = [];
  const handler = createScheduledHandler({
    jobSecret: SECRET,
    platform,
    recorder,
    jobsFor: (correlationId) => {
      registries.push(correlationId);
      return new JobRegistry(jobs);
    },
  });
  return { handler, recorder, registries };
}

function call(query: string, body?: string, headers: Record<string, string> = {}): Request {
  return new Request(`http://localhost/functions/v1/scheduled${query}`, {
    method: 'POST',
    headers: { 'X-Job-Secret': SECRET, ...headers },
    ...(body === undefined ? {} : { body }),
  });
}

const receivedLimits: (number | undefined)[] = [];
const receipts: JobDefinition = {
  name: 'push_receipts',
  module: 'notifications',
  schedule: '*/15 * * * *',
  description: 'test',
  run: (input) => {
    receivedLimits.push(input.limit);
    return Promise.resolve(ok({ checked: 3 }));
  },
};
const forbidden: JobDefinition = {
  ...receipts,
  name: 'forbidden_job',
  run: () => Promise.resolve(err(CommonErrors.Forbidden())),
};
const broken: JobDefinition = {
  ...receipts,
  name: 'broken_job',
  run: () => Promise.resolve(err(CommonErrors.Unexpected({ sql: 'detail' }))),
};

describe('scheduled handler', () => {
  it('runs the named job, records the run and answers with its report', async () => {
    const { handler, recorder } = setup([receipts]);
    const response = await handler(
      call('?job=push_receipts', '{}', { 'X-Correlation-Id': 'pravah-job-push_receipts:1' }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      correlationId: 'pravah-job-push_receipts:1',
      job: 'push_receipts',
      module: 'notifications',
      status: 'succeeded',
      durationMs: 0,
      result: { checked: 3 },
    });
    expect(recorder.runs.map((r) => [r.job, r.status, r.correlationId])).toEqual([
      ['push_receipts', 'succeeded', 'pravah-job-push_receipts:1'],
    ]);
  });

  it('passes a manual limit through and treats an empty body as defaults', async () => {
    const { handler } = setup([receipts]);
    receivedLimits.length = 0;
    expect((await handler(call('?job=push_receipts', '{"limit":20}'))).status).toBe(200);
    expect((await handler(call('?job=push_receipts'))).status).toBe(200);
    expect(receivedLimits).toEqual([20, undefined]);
  });

  it('refuses a request without the job secret before building any module', async () => {
    const { handler, registries } = setup([receipts]);
    const response = await handler(call('?job=push_receipts', '{}', { 'X-Job-Secret': 'nope' }));
    expect(response.status).toBe(401);
    expect(registries).toEqual([]);
  });

  it('asks for a job name, listing the known jobs', async () => {
    const { handler } = setup([receipts]);
    const response = await handler(call(''));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: 'JOB_REQUIRED', details: { known: ['push_receipts'] } },
    });
  });

  it('answers 404 for a job nobody registered', async () => {
    const { handler, recorder } = setup([receipts]);
    const response = await handler(call('?job=campaign_schedule_tick'));
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: { code: 'JOB_NOT_FOUND', details: { job: 'campaign_schedule_tick' } },
    });
    expect(recorder.runs).toEqual([]);
  });

  it('refuses a body that is not JSON or not a job input', async () => {
    const { handler } = setup([receipts]);
    expect((await handler(call('?job=push_receipts', 'not json'))).status).toBe(400);
    const invalid = await handler(call('?job=push_receipts', '{"limit":-1}'));
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
  });

  it('answers a failed run with the error status so pg_net logs it as a failure', async () => {
    const { handler, recorder } = setup([forbidden, broken]);
    const refused = await handler(call('?job=forbidden_job', '{}'));
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({
      ok: false,
      job: 'forbidden_job',
      status: 'failed',
      error: { code: 'FORBIDDEN' },
    });
    const crashed = await handler(call('?job=broken_job', '{}'));
    expect(crashed.status).toBe(500);
    expect(recorder.runs.map((r) => r.status)).toEqual(['failed', 'failed']);
  });

  it('accepts POST only', async () => {
    const { handler } = setup([receipts]);
    const response = await handler(
      new Request('http://localhost/functions/v1/scheduled?job=push_receipts', {
        headers: { 'X-Job-Secret': SECRET },
      }),
    );
    expect(response.status).toBe(405);
  });
});
