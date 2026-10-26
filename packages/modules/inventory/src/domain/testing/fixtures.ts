import { asId, type OrganizationId, type UserId } from '@pravah/kernel';
import { type VariantFacts } from '../read-models';
import { newPosition, type StockPosition } from '../stock-level';
import { type BatchId, type LocationId, type ProductId, type VariantId } from '../types';
import { type LayerSeed } from '../valuation';

/**
 * Deterministic ids and builders for the tests of this module and of modules that depend on it
 * (sales, purchasing, orders seed stock through the in-memory adapters with these).
 */
export const FIXTURE_ORG = asId<'OrganizationId'>(
  '11111111-1111-4111-8111-111111111111',
) as OrganizationId;
export const FIXTURE_OTHER_ORG = asId<'OrganizationId'>(
  '22222222-2222-4222-8222-222222222222',
) as OrganizationId;
export const FIXTURE_ACTOR = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001') as UserId;
export const FIXTURE_NOW = new Date('2026-04-01T09:00:00.000Z');

export const LOCATION_MAIN = asId<'BranchId'>('aaaaaaaa-0000-4000-8000-00000000b001') as LocationId;
export const LOCATION_WAREHOUSE = asId<'BranchId'>(
  'aaaaaaaa-0000-4000-8000-00000000b002',
) as LocationId;
export const LOCATION_OTHER_ORG = asId<'BranchId'>(
  'bbbbbbbb-0000-4000-8000-00000000b001',
) as LocationId;

export const PRODUCT_TEA = asId<'ProductId'>('cccccccc-0000-4000-8000-0000000000a1') as ProductId;
export const VARIANT_TEA = asId<'VariantId'>('cccccccc-0000-4000-8000-0000000000b1') as VariantId;
export const PRODUCT_RICE = asId<'ProductId'>('cccccccc-0000-4000-8000-0000000000a2') as ProductId;
export const VARIANT_RICE = asId<'VariantId'>('cccccccc-0000-4000-8000-0000000000b2') as VariantId;
export const PRODUCT_SERVICE = asId<'ProductId'>(
  'cccccccc-0000-4000-8000-0000000000a3',
) as ProductId;
export const VARIANT_SERVICE = asId<'VariantId'>(
  'cccccccc-0000-4000-8000-0000000000b3',
) as VariantId;
export const PRODUCT_PHONE = asId<'ProductId'>('cccccccc-0000-4000-8000-0000000000a4') as ProductId;
export const VARIANT_PHONE = asId<'VariantId'>('cccccccc-0000-4000-8000-0000000000b4') as VariantId;

export const BATCH_EARLY = asId<'BatchId'>('dddddddd-0000-4000-8000-000000000001') as BatchId;
export const BATCH_LATE = asId<'BatchId'>('dddddddd-0000-4000-8000-000000000002') as BatchId;

/** Whole units in scaled form: `units(3)` is 3.000. */
export const units = (n: number | bigint): bigint => BigInt(n) * 1000n;

export function aFacts(overrides: Partial<VariantFacts> = {}): VariantFacts {
  return {
    organizationId: FIXTURE_ORG,
    variantId: VARIANT_TEA,
    productId: PRODUCT_TEA,
    productName: 'Masala Chai',
    variantName: null,
    sku: 'CHAI-250',
    barcode: '8901234567890',
    unit: 'pcs',
    tracked: true,
    isDefault: true,
    isActive: true,
    reorderLevel: null,
    costPrice: 6000n,
    currency: 'INR',
    isPublished: true,
    ...overrides,
  };
}

export function aPosition(overrides: Partial<StockPosition> = {}): StockPosition {
  return {
    ...newPosition({
      organizationId: FIXTURE_ORG,
      variantId: VARIANT_TEA,
      productId: PRODUCT_TEA,
      locationId: LOCATION_MAIN,
      unit: 'pcs',
      currency: 'INR',
      at: FIXTURE_NOW,
    }),
    ...overrides,
  };
}

let layerCounter = 0;

/** A fresh layer identity; `receivedAt` defaults to a minute later each call (FIFO order). */
export function aLayerSeed(receivedAt?: Date): LayerSeed {
  layerCounter += 1;
  const suffix = layerCounter.toString(16).padStart(12, '0');
  return {
    id: asId<'CostLayerId'>(`eeeeeeee-0000-4000-8000-${suffix}`),
    receivedAt: receivedAt ?? new Date(FIXTURE_NOW.getTime() + layerCounter * 60_000),
    sequence: layerCounter,
    movementId: asId<'StockMovementId'>(`ffffffff-0000-4000-8000-${suffix}`),
  };
}
