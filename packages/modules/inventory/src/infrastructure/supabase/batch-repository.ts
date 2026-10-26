import { asId, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import { type Batch } from '../../domain/batch';
import { type BatchRepository } from '../../domain/ports';
import { type ExpiringBatchQuery, type ExpiringBatchView } from '../../domain/read-models';
import { type BatchId, type VariantId } from '../../domain/types';
import { call, many, one, type InventoryClientLike } from './client';
import { Big, Timestamp, Unit, Uuid, ids } from './results';

/** `batches` rows as PostgREST returns them (RLS: `inventory.view`). */
export const BatchRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  variant_id: Uuid,
  batch_number: z.string(),
  expiry_date: z.string().nullable(),
  manufactured_date: z.string().nullable(),
  cost_minor: Big.nullable(),
  created_at: Timestamp,
});

export function toBatch(row: z.output<typeof BatchRowSchema>): Batch {
  return {
    id: asId<'BatchId'>(row.id),
    organizationId: ids.org(row.organization_id),
    variantId: ids.variant(row.variant_id),
    batchNumber: row.batch_number,
    expiryDate: row.expiry_date,
    manufacturedDate: row.manufactured_date,
    unitCost: row.cost_minor,
    createdAt: row.created_at,
  };
}

const ExpiringJson = z.array(
  z.object({
    batchId: Uuid,
    batchNumber: z.string(),
    variantId: Uuid,
    productId: Uuid,
    productName: z.string(),
    variantName: z.string().nullable(),
    locationId: Uuid,
    unit: Unit,
    quantityScaled: Big,
    expiryDate: z.string(),
    daysToExpiry: z.number().int(),
  }),
);

export class SupabaseBatchRepository implements BatchRepository {
  constructor(private readonly client: InventoryClientLike) {}

  async findById(organizationId: OrganizationId, id: BatchId): AsyncResult<Batch | null> {
    const row = await one(
      this.client
        .from('batches')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('id', id)
        .maybeSingle(),
      BatchRowSchema,
    );
    return row.ok ? ok(row.value === null ? null : toBatch(row.value)) : row;
  }

  async listForVariant(organizationId: OrganizationId, variantId: VariantId): AsyncResult<Batch[]> {
    const rows = await many(
      this.client
        .from('batches')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('variant_id', variantId)
        .order('batch_number'),
      BatchRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toBatch)) : rows;
  }

  async expiring(query: ExpiringBatchQuery): AsyncResult<ExpiringBatchView[]> {
    const result = await call(
      this.client,
      'inventory_expiring_batches',
      {
        p_org: query.organizationId,
        p_days: query.days,
        p_location: query.locationId,
      },
      ExpiringJson,
    );
    if (!result.ok) return result;
    return ok(
      result.value.map((b) => ({
        batchId: asId<'BatchId'>(b.batchId),
        batchNumber: b.batchNumber,
        variantId: ids.variant(b.variantId),
        productId: ids.product(b.productId),
        productName: b.productName,
        variantName: b.variantName,
        locationId: ids.location(b.locationId),
        unit: b.unit,
        quantity: b.quantityScaled,
        expiryDate: b.expiryDate,
        daysToExpiry: b.daysToExpiry,
      })),
    );
  }
}
