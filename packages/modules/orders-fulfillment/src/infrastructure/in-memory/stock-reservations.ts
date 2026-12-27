import { ok, type AsyncResult, type BranchId, type OrganizationId } from '@pravah/kernel';
import { type StockLine, type StockReservations } from '../../domain/ports';
import { type OrderId, type ReturnRequestId } from '../../domain/types';

export type ReservationState = 'active' | 'released' | 'consumed';

/**
 * A recording stand-in for inventory: which orders hold reservations, what was issued and
 * returned. Idempotent per reference like the inventory functions. `InventoryStockReservations`
 * replaces it with the real inventory module.
 */
export class RecordingStockReservations implements StockReservations {
  readonly reservations = new Map<
    string,
    { state: ReservationState; lines: readonly StockLine[]; branchId: BranchId | null }
  >();
  readonly returns = new Map<string, readonly StockLine[]>();

  reserve(
    _org: OrganizationId,
    orderId: OrderId,
    branchId: BranchId | null,
    lines: readonly StockLine[],
  ): AsyncResult<void> {
    if (!this.reservations.has(orderId))
      this.reservations.set(orderId, { state: 'active', lines, branchId });
    return Promise.resolve(ok());
  }

  release(_org: OrganizationId, orderId: OrderId): AsyncResult<void> {
    const current = this.reservations.get(orderId);
    if (current?.state === 'active')
      this.reservations.set(orderId, { ...current, state: 'released' });
    return Promise.resolve(ok());
  }

  issue(_org: OrganizationId, orderId: OrderId, branchId: BranchId | null): AsyncResult<void> {
    const current = this.reservations.get(orderId);
    this.reservations.set(orderId, {
      lines: current?.lines ?? [],
      branchId: current?.branchId ?? branchId,
      state: 'consumed',
    });
    return Promise.resolve(ok());
  }

  returnStock(
    _org: OrganizationId,
    returnId: ReturnRequestId,
    _orderId: OrderId,
    lines: readonly StockLine[],
  ): AsyncResult<void> {
    if (!this.returns.has(returnId)) this.returns.set(returnId, lines);
    return Promise.resolve(ok());
  }

  stateOf(orderId: string): ReservationState | null {
    return this.reservations.get(orderId)?.state ?? null;
  }
}
