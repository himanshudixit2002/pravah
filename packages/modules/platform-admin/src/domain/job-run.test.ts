import { describe, expect, it } from 'vitest';
import {
  JOB_ERROR_MAX,
  finishJobRun,
  jobRunDurationMs,
  jobRunMachine,
  normalizeJobError,
  validateJobName,
  type JobRun,
} from './job-run';

const STARTED = new Date('2026-06-05T01:00:00.000Z');

function running(overrides: Partial<JobRun> = {}): JobRun {
  return {
    id: '7a7a7a7a-0000-4000-8000-000000000001',
    name: 'voucher_expiry',
    status: 'running',
    startedAt: STARTED,
    finishedAt: null,
    error: null,
    meta: { batch: 1 },
    ...overrides,
  };
}

describe('job runs', () => {
  it('accepts registry-style job names only', () => {
    for (const name of ['voucher_expiry', 'report.refresh', 'scheduled:points_expiry']) {
      expect(validateJobName(name).ok).toBe(true);
    }
    for (const name of ['Voucher', 'x', '1job', 'has space']) {
      expect(validateJobName(name).ok).toBe(false);
    }
  });

  it('requires an error for failed runs and drops it for ok runs', () => {
    expect(normalizeJobError('ok', 'ignored')).toEqual({ ok: true, value: null });
    expect(normalizeJobError('failed', '  ').ok).toBe(false);
    const long = normalizeJobError('failed', 'e'.repeat(JOB_ERROR_MAX + 10));
    expect(long.ok && long.value?.length).toBe(JOB_ERROR_MAX);
  });

  it('finishes a running run once, merging meta', () => {
    const at = new Date('2026-06-05T01:00:05.250Z');
    const done = finishJobRun(running(), 'ok', null, { processed: 42 }, at);
    expect(done).toEqual({
      ok: true,
      value: running({ status: 'ok', finishedAt: at, meta: { batch: 1, processed: 42 } }),
    });
    if (!done.ok) return;
    expect(jobRunDurationMs(done.value)).toBe(5250);
    expect(jobRunDurationMs(running())).toBeNull();
    const again = finishJobRun(done.value, 'failed', 'boom', {}, at);
    expect(again.ok || again.error.code).toBe('ADMIN_JOB_RUN_FINISHED');
  });

  it('never finishes before it started', () => {
    const early = finishJobRun(
      running(),
      'failed',
      'clock skew',
      {},
      new Date(STARTED.getTime() - 1000),
    );
    expect(early.ok && early.value.finishedAt).toEqual(STARTED);
    expect(jobRunMachine.isTerminal('failed')).toBe(true);
  });
});
