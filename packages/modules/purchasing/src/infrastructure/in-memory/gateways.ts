import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import {
  type BusinessProfile,
  type BusinessProfileSource,
  type InventoryGateway,
  type ProductCatalog,
  type ProductFacts,
  type StockMovementLine,
  type WriteMeta,
} from '../../domain/ports';
import { type DebitNoteId, type GoodsReceiptId, type VariantId } from '../../domain/types';

/** Catalog facts registered per organization (tests and demos). */
export class InMemoryProductCatalog implements ProductCatalog {
  private readonly facts = new Map<string, ProductFacts>();

  register(organizationId: OrganizationId, ...facts: readonly ProductFacts[]): void {
    for (const f of facts) this.facts.set(`${organizationId}|${f.variantId}`, f);
  }

  snapshots(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<readonly ProductFacts[]> {
    return Promise.resolve(
      ok(
        variantIds.flatMap((id) => {
          const found = this.facts.get(`${organizationId}|${id}`);
          return found === undefined ? [] : [found];
        }),
      ),
    );
  }
}

/** Business profiles set per organization; unknown organizations have no state and no branch. */
export class InMemoryBusinessProfiles implements BusinessProfileSource {
  private readonly profiles = new Map<string, BusinessProfile>();

  set(organizationId: OrganizationId, profile: BusinessProfile): void {
    this.profiles.set(organizationId, profile);
  }

  profile(organizationId: OrganizationId): AsyncResult<BusinessProfile> {
    return Promise.resolve(
      ok(this.profiles.get(organizationId) ?? { stateCode: null, defaultLocationId: null }),
    );
  }
}

export interface RecordedStockMovement {
  readonly kind: 'receipt' | 'return_to_vendor';
  readonly organizationId: OrganizationId;
  readonly reference: string;
  readonly reason: string | null;
  readonly lines: readonly StockMovementLine[];
}

/**
 * Stand-in for inventory in memory: records each movement once per document (inventory's own
 * functions are idempotent by reference too), so tests can assert what stock would do.
 */
export class RecordingInventoryGateway implements InventoryGateway {
  readonly movements: RecordedStockMovement[] = [];

  receive(
    organizationId: OrganizationId,
    receiptId: GoodsReceiptId,
    lines: readonly StockMovementLine[],
    _meta: WriteMeta,
  ): AsyncResult<void> {
    this.add({ kind: 'receipt', organizationId, reference: receiptId, reason: null, lines });
    return Promise.resolve(ok());
  }

  returnToVendor(
    organizationId: OrganizationId,
    debitNoteId: DebitNoteId,
    reason: string,
    lines: readonly StockMovementLine[],
    _meta: WriteMeta,
  ): AsyncResult<void> {
    this.add({ kind: 'return_to_vendor', organizationId, reference: debitNoteId, reason, lines });
    return Promise.resolve(ok());
  }

  /** Signed stock change per variant and location so far (receipts in, returns out). */
  onHand(variantId: string, locationId: string): bigint {
    let total = 0n;
    for (const movement of this.movements) {
      for (const line of movement.lines) {
        if (line.variantId !== variantId || line.locationId !== locationId) continue;
        total += movement.kind === 'receipt' ? line.quantity.scaled : -line.quantity.scaled;
      }
    }
    return total;
  }

  private add(movement: RecordedStockMovement): void {
    if (this.movements.some((m) => m.kind === movement.kind && m.reference === movement.reference))
      return;
    this.movements.push(movement);
  }
}
