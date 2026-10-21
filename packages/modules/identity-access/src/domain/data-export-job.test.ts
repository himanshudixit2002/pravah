import { CommonErrors, type UserId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import {
  DATA_EXPORT_TRANSITIONS,
  DataExportJob,
  EXPORT_ERROR_MAX_LENGTH,
  PENDING_EXPORT_STATUSES,
  canTransitionExport,
  transitionExport,
} from './data-export-job';
import { type DataExportJobId, type FileId } from './types';

const USER = 'aaaaaaaa-0000-4000-8000-000000000001' as UserId;
const JOB = '00000000-0000-4000-8000-0000000000e1' as DataExportJobId;
const FILE = '00000000-0000-4000-8000-0000000000f1' as FileId;
const NOW = new Date('2026-04-01T09:00:00.000Z');

describe('DataExportJob', () => {
  it('is queued and pending when requested', () => {
    const job = DataExportJob.request({ id: JOB, userId: USER, now: NOW });
    expect(job.props.status).toBe('queued');
    expect(job.isPending).toBe(true);
    expect(job.props.requestedAt).toEqual(NOW);
  });

  it('runs to done', () => {
    const started = DataExportJob.request({ id: JOB, userId: USER, now: NOW }).start(NOW);
    if (!started.ok) throw new Error('unexpected');
    expect(started.value.props.status).toBe('running');
    expect(started.value.isPending).toBe(true);
    const done = started.value.complete(FILE, NOW);
    if (!done.ok) throw new Error('unexpected');
    expect(done.value.props).toMatchObject({ status: 'done', fileId: FILE, completedAt: NOW });
    expect(done.value.isPending).toBe(false);
    expect(done.value.fail('late', NOW).ok).toBe(false);
  });

  it('fails from queued or running and truncates the reason', () => {
    const queued = DataExportJob.request({ id: JOB, userId: USER, now: NOW });
    const failed = queued.fail('x'.repeat(1000), NOW);
    if (!failed.ok) throw new Error('unexpected');
    expect(failed.value.props.status).toBe('failed');
    expect(failed.value.props.error).toHaveLength(EXPORT_ERROR_MAX_LENGTH);
    const completed = queued.complete(FILE, NOW);
    expect(completed.ok).toBe(false);
    if (!completed.ok) expect(completed.error.code).toBe(CommonErrors.InvalidStateTransition.code);
  });

  it('exposes the transition table', () => {
    expect(DATA_EXPORT_TRANSITIONS).toEqual({
      queued: { start: 'running', fail: 'failed' },
      running: { complete: 'done', fail: 'failed' },
      done: {},
      failed: {},
    });
    expect(PENDING_EXPORT_STATUSES).toEqual(['queued', 'running']);
    expect(canTransitionExport('queued', 'complete')).toBe(false);
    expect(transitionExport('running', 'complete')).toEqual({ ok: true, value: 'done' });
    expect(transitionExport('done', 'start').ok).toBe(false);
  });
});
