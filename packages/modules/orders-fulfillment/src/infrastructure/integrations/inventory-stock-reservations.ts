import { issueStock, returnStock, type InventoryDeps, type OperationMeta } from '@pravah/inventory';
import {
  ok,
  type AsyncResult,
  type BranchId,
  type Clock,
  type OrganizationId,
} from '@pravah/kernel';
import { type StockLine, type StockReservations } from '../../domain/ports';
import { type OrderId, type ReturnRequestId } from '../../domain/types';

type Inventory = Pick<InventoryDeps, 'stock' | 'publisher' | 'ids'>;

/**
 * `StockReservations` over the inventory module (its in-memory engine in tests and demos), making
 * the same calls `orders_transition` makes in SQL (ADR-0064): reserve the order's lines, release
 * them, issue what is reserved, return lines against the order's issue.
 */
export class InventoryStockReservations implements StockReservations {
  constructor(
    private readonly inventory: Inventory,
    private readonly clock: Clock,
  ) {}

  async reserve(
    organizationId: OrganizationId,
    orderId: OrderId,
    branchId: BranchId | null,
    lines: readonly StockLine[],
  ): AsyncResult<void> {
    const reserved = await this.inventory.stock.reserve(
      {
        organizationId,
        locationId: branchId,
        reference: { type: 'order', id: orderId },
        lines: lines.map((l) => ({
          variantId: l.variantId,
          productId: null,
          quantity: l.quantity.scaled,
        })),
        allowNegative: null,
      },
      this.meta(orderId),
    );
    return reserved.ok ? ok() : reserved;
  }

  async release(organizationId: OrganizationId, orderId: OrderId): AsyncResult<void> {
    const released = await this.inventory.stock.release(
      { organizationId, reference: { type: 'order', id: orderId } },
      this.meta(orderId),
    );
    return released.ok ? ok() : released;
  }

  async issue(
    organizationId: OrganizationId,
    orderId: OrderId,
    branchId: BranchId | null,
  ): AsyncResult<void> {
    const issued = await issueStock(
      this.inventory,
      {
        organizationId,
        locationId: branchId,
        reference: { type: 'order', id: orderId },
        lines: null,
        allowNegative: null,
      },
      this.meta(orderId),
    );
    return issued.ok ? ok() : issued;
  }

  async returnStock(
    organizationId: OrganizationId,
    returnId: ReturnRequestId,
    orderId: OrderId,
    lines: readonly StockLine[],
  ): AsyncResult<void> {
    const back = await returnStock(
      this.inventory,
      {
        organizationId,
        locationId: null,
        reference: { type: 'order_return', id: returnId },
        original: { type: 'order', id: orderId },
        lines: lines.map((l) => ({
          variantId: l.variantId,
          productId: null,
          quantity: l.quantity.scaled,
          serialNumbers: [],
        })),
      },
      this.meta(returnId),
    );
    return back.ok ? ok() : back;
  }

  private meta(reference: string): OperationMeta {
    return {
      actorId: null,
      correlationId: `orders:${reference}`,
      causationId: null,
      now: this.clock.now(),
    };
  }
}
