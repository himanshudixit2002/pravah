import { CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { type FileStatus } from './types';

export type FileTransitionEvent = 'finalize' | 'delete';

/**
 * pending --finalize--> ready
 * pending --delete----> deleted
 * ready   --delete----> deleted
 * deleted is terminal: the purge job removes the bytes and then the row.
 */
const TRANSITIONS: Readonly<Record<FileStatus, Partial<Record<FileTransitionEvent, FileStatus>>>> =
  {
    pending: { finalize: 'ready', delete: 'deleted' },
    ready: { delete: 'deleted' },
    deleted: {},
  };

export function canTransition(from: FileStatus, event: FileTransitionEvent): boolean {
  return TRANSITIONS[from][event] !== undefined;
}

export function transition(from: FileStatus, event: FileTransitionEvent): Result<FileStatus> {
  const next = TRANSITIONS[from][event];
  return next === undefined ? err(CommonErrors.InvalidStateTransition({ from, event })) : ok(next);
}
