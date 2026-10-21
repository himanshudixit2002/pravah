import { CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { type ProductStatus } from './types';

export type ProductTransitionEvent = 'activate' | 'deactivate' | 'archive' | 'restore';

/**
 * draft    --activate---> active
 * active   --deactivate-> draft
 * draft    --archive----> archived
 * active   --archive----> archived   (an archived product is unpublished first)
 * archived --restore----> draft
 */
const TRANSITIONS: Readonly<
  Record<ProductStatus, Partial<Record<ProductTransitionEvent, ProductStatus>>>
> = {
  draft: { activate: 'active', archive: 'archived' },
  active: { deactivate: 'draft', archive: 'archived' },
  archived: { restore: 'draft' },
};

export function canTransition(from: ProductStatus, event: ProductTransitionEvent): boolean {
  return TRANSITIONS[from][event] !== undefined;
}

export function transition(
  from: ProductStatus,
  event: ProductTransitionEvent,
): Result<ProductStatus> {
  const next = TRANSITIONS[from][event];
  return next === undefined ? err(CommonErrors.InvalidStateTransition({ from, event })) : ok(next);
}

/** The event that takes a product from one editable status to another, or null when nothing changes. */
export function eventForStatus(
  from: ProductStatus,
  to: 'draft' | 'active',
): ProductTransitionEvent | null {
  if (from === to) return null;
  if (to === 'active') return 'activate';
  return from === 'archived' ? 'restore' : 'deactivate';
}
