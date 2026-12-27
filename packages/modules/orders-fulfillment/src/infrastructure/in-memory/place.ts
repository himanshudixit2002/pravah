import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type BranchId,
  type CustomerId,
} from '@pravah/kernel';
import { slotKey } from '../../domain/delivery-slot';
import { OrderErrors } from '../../domain/errors';
import { fiscalYearOf, orderNumber } from '../../domain/numbering';
import { Order } from '../../domain/order';
import { type OrderDraft } from '../../domain/order-draft';
import { type PlaceResult, type WriteMeta } from '../../domain/ports';
import { defaultOrderSettings } from '../../domain/settings';
import { historyDraft } from '../../domain/timeline';
import { type OrderId } from '../../domain/types';
import { publishPending } from './publish';
import { type InMemoryContext, type InMemoryOrdersStore, type OrganizationRef } from './store';
import { storeHistory } from './history';

function branchFor(org: OrganizationRef, draft: OrderDraft): BranchId | null | 'unknown' {
  if (draft.branchId === null) return org.defaultBranchId;
  return org.branchIds.has(draft.branchId) ? draft.branchId : 'unknown';
}

/** The user's own customer row in the organization, created on a first order (source storefront). */
function customerFor(
  store: InMemoryOrdersStore,
  context: InMemoryContext,
  draft: OrderDraft,
): CustomerId {
  const key = `${draft.organizationId}:${draft.userId}`;
  const existing = store.customers.get(key);
  if (existing !== undefined) return existing;
  const created = context.ids.next<'CustomerId'>();
  store.customers.set(key, created);
  return created;
}

function slotTaken(store: InMemoryOrdersStore, draft: OrderDraft): number {
  const slot = draft.deliverySlot;
  if (slot === null) return 0;
  return [...store.orders.values()].filter(
    (o) =>
      o.organizationId === draft.organizationId &&
      o.status !== 'cancelled' &&
      o.deliverySlot !== null &&
      slotKey(o.deliverySlot) === slotKey(slot),
  ).length;
}

/**
 * `orders_place` in memory: idempotency per (user, key), the organization and branch, slot
 * capacity, the customer-by-user row, the next `ORD` number, then the order, its first timeline
 * row and its events.
 */
export async function placeOrder(
  store: InMemoryOrdersStore,
  context: InMemoryContext,
  draft: OrderDraft,
  meta: WriteMeta,
): AsyncResult<PlaceResult> {
  const replayKey = `${draft.userId}:${draft.idempotencyKey}`;
  const previous = store.idempotency.get(replayKey);
  const stored = previous === undefined ? undefined : store.orders.get(previous);
  if (stored !== undefined) return ok({ order: Order.rehydrate(stored), replayed: true });
  const org = store.organizations.get(draft.organizationId);
  if (org === undefined) return err(OrderErrors.StorefrontClosed());
  const branchId = branchFor(org, draft);
  if (branchId === 'unknown') return err(OrderErrors.BranchNotFound({ branchId: draft.branchId }));
  const settings =
    store.settings.get(draft.organizationId) ?? defaultOrderSettings(draft.organizationId);
  const capacity = settings.slots.capacity;
  if (draft.deliverySlot !== null && capacity !== null && slotTaken(store, draft) >= capacity) {
    return err(OrderErrors.SlotFull({ ...draft.deliverySlot }));
  }
  if (draft.lines.length === 0) return err(CommonErrors.ValidationFailed({ reason: 'no lines' }));
  const fiscalYear = fiscalYearOf(meta.now, org.timezone, org.fiscalYearStartMonth);
  const sequenceKey = `${draft.organizationId}:${fiscalYear}`;
  const sequence = (store.sequences.get(sequenceKey) ?? 0) + 1;
  store.sequences.set(sequenceKey, sequence);
  const id: OrderId = context.ids.next<'OrderId'>();
  const order = Order.place(
    { ...draft, branchId },
    {
      id,
      number: orderNumber(fiscalYear, sequence),
      customerId: customerFor(store, context, draft),
      lineIds: draft.lines.map(() => context.ids.next<'OrderLineId'>()),
      placedAt: meta.now,
    },
  );
  store.orders.set(id, order.props);
  store.idempotency.set(replayKey, id);
  storeHistory(
    store,
    context,
    order.props,
    historyDraft('status', meta.actor, meta.now, { toStatus: 'placed', note: draft.notes }),
  );
  await publishPending(context, draft.organizationId, meta, order.pullEvents());
  return ok({ order, replayed: false });
}
