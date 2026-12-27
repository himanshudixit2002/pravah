import { type LedgerEntryId } from '../ids';

/**
 * A credit of points that can still be spent or expire, identified by the ledger entry that created it.
 * The ledger is immutable; lots are the mutable "what is left of each credit" view that makes expiry
 * FIFO possible without rewriting history (ADR-0111). Invariant: the remaining points of an account's
 * lots add up to its balance when positive, and to zero when the balance is negative.
 */
export interface PointsLot {
  readonly id: LedgerEntryId;
  readonly points: number;
  readonly remaining: number;
  readonly expiresAt: Date | null;
  readonly createdAt: Date;
}

export interface Consumption {
  readonly lotId: LedgerEntryId;
  readonly points: number;
}

export interface ConsumeResult {
  readonly lots: PointsLot[];
  readonly consumed: Consumption[];
  /** Points that no lot could cover. */
  readonly shortfall: number;
}

/** Spend order: soonest expiry first (never-expiring last), then oldest, then id. */
export function fifoOrder(lots: readonly PointsLot[]): PointsLot[] {
  return [...lots].sort((a, b) => {
    const ea = a.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
    const eb = b.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
    if (ea !== eb) return ea - eb;
    const ca = a.createdAt.getTime();
    const cb = b.createdAt.getTime();
    if (ca !== cb) return ca - cb;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/**
 * Takes `points` from the lots: the targeted lot first (a reversal takes back its own invoice's points),
 * then in FIFO order. Pure: returns new lots.
 */
export function consume(
  lots: readonly PointsLot[],
  points: number,
  targetLotId: LedgerEntryId | null = null,
): ConsumeResult {
  const byId = new Map(lots.map((l) => [l.id, { ...l }]));
  const order = fifoOrder(lots).map((l) => l.id);
  if (targetLotId !== null && byId.has(targetLotId)) {
    order.splice(order.indexOf(targetLotId), 1);
    order.unshift(targetLotId);
  }
  let left = points;
  const consumed: Consumption[] = [];
  for (const id of order) {
    if (left === 0) break;
    const lot = byId.get(id);
    if (!lot || lot.remaining === 0) continue;
    const take = Math.min(lot.remaining, left);
    byId.set(id, { ...lot, remaining: lot.remaining - take });
    consumed.push({ lotId: id, points: take });
    left -= take;
  }
  return { lots: lots.map((l) => byId.get(l.id) ?? l), consumed, shortfall: left };
}

/** Lots whose expiry has passed with points still on them, in FIFO order. */
export function expiredLots(lots: readonly PointsLot[], now: Date): PointsLot[] {
  return fifoOrder(lots).filter(
    (l) => l.remaining > 0 && l.expiresAt !== null && l.expiresAt.getTime() <= now.getTime(),
  );
}

export function remainingTotal(lots: readonly PointsLot[]): number {
  return lots.reduce((sum, l) => sum + l.remaining, 0);
}

/** Points expiring within the window (the summary shows "250 points expire on 31 Mar"). */
export function expiringSoon(lots: readonly PointsLot[], now: Date, until: Date): PointsLot[] {
  return fifoOrder(lots).filter(
    (l) =>
      l.remaining > 0 &&
      l.expiresAt !== null &&
      l.expiresAt.getTime() > now.getTime() &&
      l.expiresAt.getTime() <= until.getTime(),
  );
}
