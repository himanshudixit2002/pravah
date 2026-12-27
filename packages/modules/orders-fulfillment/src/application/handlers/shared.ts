import { asId, type OrganizationId } from '@pravah/kernel';
import { type EventEnvelope } from '@pravah/events';
import { type WriteMeta } from '../../domain/ports';
import { SYSTEM_ACTOR } from '../../domain/timeline';
import { type OrderId } from '../../domain/types';
import { type OrdersFulfillmentDeps } from '../deps';

export function orgOf(id: string): OrganizationId {
  return asId<'OrganizationId'>(id);
}

export function orderOf(id: string): OrderId {
  return asId<'OrderId'>(id);
}

/** Worker writes: the system actor, the event's correlation id, the handler's clock. */
export function workerMeta(
  deps: Pick<OrdersFulfillmentDeps, 'clock'>,
  event: EventEnvelope,
): WriteMeta {
  return { actor: SYSTEM_ACTOR, correlationId: event.correlationId, now: deps.clock.now() };
}
