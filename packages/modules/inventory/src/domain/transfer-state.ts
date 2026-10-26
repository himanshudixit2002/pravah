import { CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { type TransferStatus } from './types';

/**
 * `receive` keeps a partly received transfer dispatched; `complete` is the receipt that brings the
 * last unit in. Cancelling a dispatched transfer calls the units still in transit back.
 */
export type TransferAction = 'dispatch' | 'receive' | 'complete' | 'cancel';

export const TRANSFER_TRANSITIONS: Readonly<
  Record<TransferStatus, Readonly<Partial<Record<TransferAction, TransferStatus>>>>
> = {
  draft: { dispatch: 'dispatched', cancel: 'cancelled' },
  dispatched: { receive: 'dispatched', complete: 'received', cancel: 'cancelled' },
  received: {},
  cancelled: {},
};

export function canTransition(from: TransferStatus, action: TransferAction): boolean {
  return TRANSFER_TRANSITIONS[from][action] !== undefined;
}

export function transition(from: TransferStatus, action: TransferAction): Result<TransferStatus> {
  const to = TRANSFER_TRANSITIONS[from][action];
  return to === undefined
    ? err(CommonErrors.InvalidStateTransition({ entity: 'transfer', from, action }))
    : ok(to);
}
