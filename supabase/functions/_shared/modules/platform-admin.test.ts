import { describe, expect, it } from 'vitest';
import { testPlatform } from '../__tests__/support';
import { createServiceClient } from '../container';
import { LogJobRunRecorder, type JobRun } from '../jobs';
import { createMessagingAdapters } from '../messaging';
import { AdminJobsRunRecorder } from './platform-admin';
import { type WorkerServices } from './types';

const SERVICE_KEY = 'service-role-key-for-tests';
const RUN_ID = '12121212-1212-4212-8212-121212121212';

interface SeenRequest {
  readonly path: string;
  readonly authorization: string | null;
  readonly body: Record<string, unknown>;
}

function setup(answer: () => Response) {
  const platform = testPlatform();
  const requests: SeenRequest[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const body: unknown = request.body === null ? {} : await request.json();
    requests.push({
      path: new URL(request.url).pathname,
      authorization: request.headers.get('authorization'),
      body: typeof body === 'object' && body !== null ? { ...body } : {},
    });
    return answer();
  };
  const servicesFor = (correlationId: string): WorkerServices => ({
    supabase: createServiceClient(
      { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY },
      correlationId,
      fetchImpl,
    ),
    platform,
    messaging: createMessagingAdapters(
      {
        PUSH_PROVIDER: 'mock',
        EXPO_ACCESS_TOKEN: undefined,
        EMAIL_PROVIDER: 'mock',
        SMS_PROVIDER: 'mock',
        WHATSAPP_PROVIDER: 'mock',
      },
      platform.logger,
    ),
  });
  const recorder = new AdminJobsRunRecorder(servicesFor, new LogJobRunRecorder(platform.logger));
  return { recorder, requests, platform };
}

function respond(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const succeeded: JobRun = {
  job: 'push_receipts',
  module: 'notifications',
  correlationId: 'corr-admin-jobs',
  startedAt: new Date('2026-10-26T06:30:00.000Z'),
  finishedAt: new Date('2026-10-26T06:30:01.250Z'),
  status: 'succeeded',
  summary: { checked: 2 },
  error: null,
};

describe('AdminJobsRunRecorder', () => {
  it('records each run in admin_jobs with the service role, after the log line', async () => {
    const { recorder, requests, platform } = setup(() =>
      respond(200, {
        id: RUN_ID,
        name: 'push_receipts',
        status: 'ok',
        started_at: '2026-10-26T06:30:00.000Z',
        finished_at: '2026-10-26T06:30:01.250Z',
        error: null,
        meta: {},
      }),
    );
    await recorder.record(succeeded);
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request?.path).toBe('/rest/v1/rpc/admin_record_job');
    expect(request?.authorization).toBe(`Bearer ${SERVICE_KEY}`);
    const { p_id: id, ...rest } = request?.body ?? {};
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(rest).toEqual({
      p_name: 'push_receipts',
      p_status: 'ok',
      p_started_at: '2026-10-26T06:30:00.000Z',
      p_error: null,
      p_meta: {
        module: 'notifications',
        correlationId: 'corr-admin-jobs',
        durationMs: 1250,
        summary: { checked: 2 },
      },
    });
    expect(platform.logger.records.map((r) => `${r.level}:${r.message}`)).toEqual(['info:job run']);
  });

  it('logs a warning instead of failing when admin_jobs cannot record the run', async () => {
    const { recorder, requests, platform } = setup(() =>
      respond(404, { code: 'PGRST202', message: 'Could not find the function admin_record_job' }),
    );
    await expect(
      recorder.record({
        ...succeeded,
        status: 'failed',
        summary: null,
        error: { code: 'FORBIDDEN', message: 'service role only' },
      }),
    ).resolves.toBeUndefined();
    expect(requests[0]?.body).toMatchObject({
      p_status: 'failed',
      p_error: 'FORBIDDEN: service role only',
    });
    expect(platform.logger.records.map((r) => `${r.level}:${r.message}`)).toEqual([
      'error:job run',
      'warn:job run was not recorded in admin_jobs',
    ]);
  });
});
