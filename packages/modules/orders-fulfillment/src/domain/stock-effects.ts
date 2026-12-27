import { type StatusChange } from './order';
import { type StockIssuer } from './types';

/** What a status change does to inventory (`app.orders_apply_stock` mirrors this table). */
export type StockEffect = 'reserve' | 'release' | 'issue';

/**
 * Stock leaves through exactly one door:
 * - confirming reserves the lines (nothing leaves yet; placing an order reserves nothing);
 * - cancelling releases the reservation;
 * - delivering issues the reserved stock against the order, unless the order's invoice already
 *   issued it (a paid online order is invoiced on confirmation), in which case it only releases.
 * Returns are not a transition effect: completing a return brings back exactly the returned lines.
 */
export function stockEffectOf(
  change: Pick<StatusChange, 'to'>,
  stockIssuedBy: StockIssuer | null,
): StockEffect | null {
  switch (change.to) {
    case 'confirmed':
      return stockIssuedBy === null ? 'reserve' : null;
    case 'cancelled':
      return 'release';
    case 'delivered':
      return stockIssuedBy === null ? 'issue' : 'release';
    case 'placed':
    case 'packed':
    case 'shipped':
    case 'out_for_delivery':
    case 'returned':
      return null;
  }
}
