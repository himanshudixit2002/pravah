import { asId, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { addDays, daysBetween, type Batch } from '../../domain/batch';
import { type BatchRepository } from '../../domain/ports';
import { type ExpiringBatchQuery, type ExpiringBatchView } from '../../domain/read-models';
import { type BatchId, type LocationId, type VariantId } from '../../domain/types';
import { type InMemoryInventoryDatabase } from './database';
import { inScope } from './views';

export class InMemoryBatchRepository implements BatchRepository {
  constructor(private readonly db: InMemoryInventoryDatabase) {}

  findById(organizationId: OrganizationId, id: BatchId): AsyncResult<Batch | null> {
    const batch = this.db.batches.get(id);
    return Promise.resolve(ok(batch?.organizationId === organizationId ? batch : null));
  }

  listForVariant(organizationId: OrganizationId, variantId: VariantId): AsyncResult<Batch[]> {
    return Promise.resolve(
      ok(
        [...this.db.batches.values()]
          .filter((b) => b.organizationId === organizationId && b.variantId === variantId)
          .sort((a, b) => (a.batchNumber < b.batchNumber ? -1 : 1)),
      ),
    );
  }

  async expiring(query: ExpiringBatchQuery): AsyncResult<ExpiringBatchView[]> {
    const until = addDays(query.today, query.days);
    const rows: { batch: Batch; locationId: LocationId; quantity: bigint }[] = [];
    for (const [key, quantity] of this.db.batchStock) {
      const [rawBatch = '', rawLocation = ''] = key.split('|');
      const batch = this.db.batches.get(asId<'BatchId'>(rawBatch));
      const locationId = asId<'BranchId'>(rawLocation);
      if (
        batch?.organizationId !== query.organizationId ||
        quantity <= 0n ||
        batch.expiryDate === null ||
        batch.expiryDate > until ||
        (query.locationId !== null && locationId !== query.locationId) ||
        !inScope(query.branchIds, locationId)
      ) {
        continue;
      }
      rows.push({ batch, locationId, quantity });
    }
    const facts = await this.db.catalog.findVariants(query.organizationId, [
      ...new Set(rows.map((r) => r.batch.variantId)),
    ]);
    if (!facts.ok) return facts;
    const byVariant = new Map(facts.value.map((f) => [f.variantId, f]));
    return ok(
      rows
        .flatMap(({ batch, locationId, quantity }) => {
          const f = byVariant.get(batch.variantId);
          const expiryDate = batch.expiryDate;
          if (f === undefined || expiryDate === null) return [];
          return [
            {
              batchId: batch.id,
              batchNumber: batch.batchNumber,
              variantId: batch.variantId,
              productId: f.productId,
              productName: f.productName,
              variantName: f.variantName,
              locationId,
              unit: f.unit,
              quantity,
              expiryDate,
              daysToExpiry: daysBetween(query.today, expiryDate),
            },
          ];
        })
        .sort((a, b) =>
          a.expiryDate !== b.expiryDate
            ? a.expiryDate < b.expiryDate
              ? -1
              : 1
            : a.batchNumber < b.batchNumber
              ? -1
              : 1,
        ),
    );
  }
}
