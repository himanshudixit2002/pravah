/**
 * Last-writer-wins by event time for state-like read models (an order's status, a campaign's
 * status, a stock snapshot). Delivery order is not event order, so the stored state only moves
 * to a strictly newer fact; equal times are broken by a rank (the later lifecycle step wins), so
 * every delivery order converges on the same state and a redelivery changes nothing.
 */
export interface Stamped {
  readonly at: Date;
  readonly rank: number;
}

export function supersedes(incoming: Stamped, current: Stamped | null): boolean {
  if (current === null) return true;
  const a = incoming.at.getTime();
  const b = current.at.getTime();
  return a > b || (a === b && incoming.rank > current.rank);
}

/** Earliest of two optional instants. */
export function earliest(a: Date | null, b: Date | null): Date | null {
  if (a === null) return b;
  if (b === null) return a;
  return a.getTime() <= b.getTime() ? a : b;
}
