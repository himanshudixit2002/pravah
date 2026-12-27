import { type InvoiceSummary, type OrderSummary } from '../data/purchases';

/** One row of the purchases hub: a bill or a storefront order, from any linked business. */
export type PurchaseEntry =
  | { readonly kind: 'invoice'; readonly id: string; readonly at: string; readonly invoice: InvoiceSummary }
  | { readonly kind: 'order'; readonly id: string; readonly at: string; readonly order: OrderSummary };

export interface PagedList<T> {
  readonly items: readonly T[];
  /** More pages exist on the server. */
  readonly hasMore: boolean;
}

function epoch(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Merges the invoice and order lists (each newest first, paged separately) into one timeline.
 * A list with more pages may still hold entries newer than another list's older ones, so entries
 * are shown only down to the "frontier": the oldest loaded entry of any list that has more pages.
 * Loading the next page moves the frontier back; nothing ever appears out of order.
 *
 * An invoice raised for an order is shown once, on the order (the order row links to it).
 */
export function mergePurchases(
  invoices: PagedList<InvoiceSummary>,
  orders: PagedList<OrderSummary>,
): PurchaseEntry[] {
  const orderIds = new Set(orders.items.map((order) => order.id));
  const entries: PurchaseEntry[] = [
    ...invoices.items
      .filter((invoice) => invoice.orderId === null || !orderIds.has(invoice.orderId))
      .map((invoice) => ({
        kind: 'invoice' as const,
        id: `invoice:${invoice.id}`,
        at: invoice.issuedAt,
        invoice,
      })),
    ...orders.items.map((order) => ({
      kind: 'order' as const,
      id: `order:${order.id}`,
      at: order.placedAt,
      order,
    })),
  ];
  const frontiers = [
    invoices.hasMore ? invoices.items[invoices.items.length - 1]?.issuedAt : undefined,
    orders.hasMore ? orders.items[orders.items.length - 1]?.placedAt : undefined,
  ]
    .filter((iso): iso is string => iso !== undefined)
    .map(epoch);
  const frontier = frontiers.length === 0 ? Number.NEGATIVE_INFINITY : Math.max(...frontiers);
  return entries
    .filter((entry) => epoch(entry.at) >= frontier)
    .sort((a, b) => epoch(b.at) - epoch(a.at) || a.id.localeCompare(b.id));
}
