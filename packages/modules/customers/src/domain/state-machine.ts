import { CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { type CustomerStatus } from './types';

export type CustomerTransitionEvent = 'merge' | 'delete';

/** `active` is the only live state; `merged` and `deleted` are terminal and keep the row for history. */
const TRANSITIONS: Readonly<
  Record<CustomerStatus, Partial<Record<CustomerTransitionEvent, CustomerStatus>>>
> = {
  active: { merge: 'merged', delete: 'deleted' },
  merged: {},
  deleted: {},
};

export function canTransition(from: CustomerStatus, event: CustomerTransitionEvent): boolean {
  return TRANSITIONS[from][event] !== undefined;
}

export function transition(
  from: CustomerStatus,
  event: CustomerTransitionEvent,
): Result<CustomerStatus> {
  const to = TRANSITIONS[from][event];
  return to === undefined ? err(CommonErrors.InvalidStateTransition({ from, event })) : ok(to);
}
