import { type OrderProps } from '../../domain/order';
import { type HistoryDraft, type HistoryEntry } from '../../domain/timeline';
import { type InMemoryContext, type InMemoryOrdersStore } from './store';

/** Gives a timeline draft its id and order and appends it (an `order_status_history` insert). */
export function storeHistory(
  store: InMemoryOrdersStore,
  context: InMemoryContext,
  order: Pick<OrderProps, 'id' | 'organizationId'>,
  draft: HistoryDraft,
): HistoryEntry {
  const entry: HistoryEntry = {
    ...draft,
    id: context.ids.next<'OrderHistoryId'>(),
    orderId: order.id,
    organizationId: order.organizationId,
  };
  store.appendHistory(entry);
  return entry;
}
