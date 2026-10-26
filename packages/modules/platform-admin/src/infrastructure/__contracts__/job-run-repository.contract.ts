import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type JobRunRepository } from '../../domain/ports';

export interface JobRunRepositoryFixture {
  readonly repository: JobRunRepository;
  /** Moves the adapter's clock forward. */
  advance(ms: number): void | Promise<void>;
}

const RUN = '7a7a7a7a-0000-4000-8000-000000000001';
const OTHER = '7a7a7a7a-0000-4000-8000-000000000002';

/** Behaviour every `JobRunRepository` shares (`admin_record_job` semantics). */
export const jobRunRepositoryContract: ContractSuite<JobRunRepositoryFixture> = (factory) => {
  it('opens a run, keeps a repeated start idempotent and finishes it once', async () => {
    const f = await factory();
    const started = await f.repository.record({
      phase: 'start',
      id: RUN,
      name: 'voucher_expiry',
      meta: { batch: 1 },
    });
    expect(started.ok && started.value).toMatchObject({
      id: RUN,
      status: 'running',
      finishedAt: null,
    });
    const again = await f.repository.record({
      phase: 'start',
      id: RUN,
      name: 'voucher_expiry',
      meta: {},
    });
    expect(again.ok && again.value.status).toBe('running');
    await f.advance(2000);
    const done = await f.repository.record({
      phase: 'finish',
      id: RUN,
      name: 'voucher_expiry',
      outcome: 'ok',
      error: null,
      meta: { expired: 3 },
    });
    expect(done.ok && done.value).toMatchObject({
      status: 'ok',
      error: null,
      meta: { batch: 1, expired: 3 },
    });
    const repeat = await f.repository.record({
      phase: 'finish',
      id: RUN,
      name: 'voucher_expiry',
      outcome: 'ok',
      error: null,
      meta: {},
    });
    expect(repeat.ok).toBe(true);
    const flip = await f.repository.record({
      phase: 'finish',
      id: RUN,
      name: 'voucher_expiry',
      outcome: 'failed',
      error: 'late',
      meta: {},
    });
    expect(flip.ok || flip.error.code).toBe('ADMIN_JOB_RUN_FINISHED');
  });

  it('refuses finishing unknown runs and runs of another job', async () => {
    const f = await factory();
    const unknown = await f.repository.record({
      phase: 'finish',
      id: OTHER,
      name: 'voucher_expiry',
      outcome: 'ok',
      error: null,
      meta: {},
    });
    expect(unknown.ok || unknown.error.code).toBe('ADMIN_JOB_RUN_NOT_FOUND');
    await f.repository.record({ phase: 'start', id: RUN, name: 'voucher_expiry', meta: {} });
    const wrongJob = await f.repository.record({
      phase: 'finish',
      id: RUN,
      name: 'points_expiry',
      outcome: 'ok',
      error: null,
      meta: {},
    });
    expect(wrongJob.ok || wrongJob.error.code).toBe('VALIDATION_FAILED');
  });

  it('records one-shot runs and lists newest first by name and status', async () => {
    const f = await factory();
    await f.repository.record({
      phase: 'complete',
      id: RUN,
      name: 'points_expiry',
      outcome: 'failed',
      startedAt: new Date(0),
      error: 'timeout',
      meta: {},
    });
    await f.advance(1000);
    await f.repository.record({ phase: 'start', id: OTHER, name: 'report_refresh', meta: {} });
    const all = await f.repository.list({}, { limit: 10 });
    expect(all.ok && all.value.items.map((r) => r.id)).toEqual([OTHER, RUN]);
    const failed = await f.repository.list(
      { status: 'failed', name: 'points_expiry' },
      { limit: 10 },
    );
    expect(failed.ok && failed.value.items.map((r) => [r.id, r.error])).toEqual([[RUN, 'timeout']]);
  });
};
