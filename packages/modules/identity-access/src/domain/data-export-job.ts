import { CommonErrors, err, ok, type Result, type UserId } from '@pravah/kernel';
import { type DataExportJobId, type FileId } from './types';

export type DataExportStatus = 'queued' | 'running' | 'done' | 'failed';
export type DataExportEvent = 'start' | 'complete' | 'fail';

export const DATA_EXPORT_TRANSITIONS: Readonly<
  Record<DataExportStatus, Readonly<Partial<Record<DataExportEvent, DataExportStatus>>>>
> = {
  queued: { start: 'running', fail: 'failed' },
  running: { complete: 'done', fail: 'failed' },
  done: {},
  failed: {},
};

export const PENDING_EXPORT_STATUSES: readonly DataExportStatus[] = ['queued', 'running'];

export function canTransitionExport(from: DataExportStatus, event: DataExportEvent): boolean {
  return DATA_EXPORT_TRANSITIONS[from][event] !== undefined;
}

export function transitionExport(
  from: DataExportStatus,
  event: DataExportEvent,
): Result<DataExportStatus> {
  const next = DATA_EXPORT_TRANSITIONS[from][event];
  return next === undefined
    ? err(CommonErrors.InvalidStateTransition({ from, event, entity: 'DataExportJob' }))
    : ok(next);
}

export interface DataExportJobProps {
  readonly id: DataExportJobId;
  readonly userId: UserId;
  readonly status: DataExportStatus;
  /** Set when done; the file lives in the files module's private bucket. */
  readonly fileId: FileId | null;
  readonly requestedAt: Date;
  readonly startedAt: Date | null;
  readonly completedAt: Date | null;
  readonly error: string | null;
}

export const EXPORT_ERROR_MAX_LENGTH = 500;

/** "Export my data" request. One pending job per user at a time; the worker drives the transitions. */
export class DataExportJob {
  private constructor(readonly props: DataExportJobProps) {}

  static request(input: { id: DataExportJobId; userId: UserId; now: Date }): DataExportJob {
    return new DataExportJob({
      id: input.id,
      userId: input.userId,
      status: 'queued',
      fileId: null,
      requestedAt: input.now,
      startedAt: null,
      completedAt: null,
      error: null,
    });
  }

  static rehydrate(props: DataExportJobProps): DataExportJob {
    return new DataExportJob(props);
  }

  get id(): DataExportJobId {
    return this.props.id;
  }

  get isPending(): boolean {
    return PENDING_EXPORT_STATUSES.includes(this.props.status);
  }

  private move(event: DataExportEvent, patch: Partial<DataExportJobProps>): Result<DataExportJob> {
    const next = transitionExport(this.props.status, event);
    if (!next.ok) return next;
    return ok(new DataExportJob({ ...this.props, ...patch, status: next.value }));
  }

  start(now: Date): Result<DataExportJob> {
    return this.move('start', { startedAt: now, error: null });
  }

  complete(fileId: FileId, now: Date): Result<DataExportJob> {
    return this.move('complete', { fileId, completedAt: now, error: null });
  }

  fail(error: string, now: Date): Result<DataExportJob> {
    return this.move('fail', { completedAt: now, error: error.slice(0, EXPORT_ERROR_MAX_LENGTH) });
  }
}
