import {
  type CurrencyCode,
  type OrganizationId,
  type PageRequest,
  type UnitCode,
} from '@pravah/kernel';
import { type LowStockAlert } from './low-stock';
import { type SerialRecord } from './serial';
import {
  type BatchId,
  type LocationId,
  type MovementType,
  type ProductId,
  type StockReference,
  type TransferStatus,
  type ValuationMethod,
  type VariantId,
} from './types';

/**
 * The catalog facts inventory needs about a variant. Read through `VariantCatalog` (in-memory
 * adapters) or joined from `products`/`product_variants` inside the SQL functions.
 */
export interface VariantFacts {
  readonly organizationId: OrganizationId;
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly productName: string;
  readonly variantName: string | null;
  readonly sku: string | null;
  readonly barcode: string | null;
  readonly unit: UnitCode;
  /** Stock is tracked: a product (not a service) whose variant has `track_inventory`. */
  readonly tracked: boolean;
  readonly isDefault: boolean;
  readonly isActive: boolean;
  /** The catalog's reorder level (scaled); a location override in inventory wins. */
  readonly reorderLevel: bigint | null;
  readonly costPrice: bigint | null;
  readonly currency: CurrencyCode;
  /** Listed on the marketplace (active and published): public availability needs it. */
  readonly isPublished: boolean;
}

/** One row of the stock list: a variant at a location with its catalog names. */
export interface StockLevelView {
  readonly organizationId: OrganizationId;
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly locationId: LocationId;
  readonly productName: string;
  readonly variantName: string | null;
  readonly sku: string | null;
  readonly barcode: string | null;
  readonly unit: UnitCode;
  readonly currency: CurrencyCode;
  readonly onHand: bigint;
  readonly reserved: bigint;
  readonly available: bigint;
  readonly incoming: bigint;
  readonly value: bigint;
  readonly averageCost: bigint;
  /** Effective level: the location override, else the catalog's. */
  readonly reorderLevel: bigint | null;
  readonly reorderLevelOverride: bigint | null;
  readonly isLow: boolean;
  readonly updatedAt: Date;
}

/** `branchIds` mirrors RLS for the in-memory adapters: null means every branch. */
export interface BranchScope {
  readonly branchIds: readonly LocationId[] | null;
}

export interface StockLevelQuery extends BranchScope {
  readonly organizationId: OrganizationId;
  readonly locationId: LocationId | null;
  /** Case-insensitive match on product name, variant name, SKU or barcode. */
  readonly search: string | null;
  readonly lowOnly: boolean;
  readonly variantIds: readonly VariantId[] | null;
  readonly page: PageRequest;
}

export interface MovementQuery extends BranchScope {
  readonly organizationId: OrganizationId;
  readonly locationId: LocationId | null;
  readonly variantId: VariantId | null;
  readonly type: MovementType | null;
  readonly reference: StockReference | null;
  readonly batchId: BatchId | null;
  readonly from: Date | null;
  readonly to: Date | null;
  readonly page: PageRequest;
}

export interface TransferQuery extends BranchScope {
  readonly organizationId: OrganizationId;
  readonly status: TransferStatus | null;
  /** Transfers leaving or entering this location. */
  readonly locationId: LocationId | null;
  readonly page: PageRequest;
}

export interface ValuationRow {
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly locationId: LocationId;
  readonly productName: string;
  readonly variantName: string | null;
  readonly sku: string | null;
  readonly unit: UnitCode;
  readonly onHand: bigint;
  readonly value: bigint;
  readonly averageCost: bigint;
}

export interface ValuationReport {
  readonly organizationId: OrganizationId;
  readonly method: ValuationMethod;
  readonly currency: CurrencyCode;
  readonly locationId: LocationId | null;
  readonly rows: readonly ValuationRow[];
  readonly totalValue: bigint;
}

export interface ExpiringBatchView {
  readonly batchId: BatchId;
  readonly batchNumber: string;
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly productName: string;
  readonly variantName: string | null;
  readonly locationId: LocationId;
  readonly unit: UnitCode;
  readonly quantity: bigint;
  readonly expiryDate: string;
  /** Negative once expired. */
  readonly daysToExpiry: number;
}

export interface ExpiringBatchQuery extends BranchScope {
  readonly organizationId: OrganizationId;
  readonly days: number;
  readonly locationId: LocationId | null;
  readonly today: string;
}

export interface SerialView extends SerialRecord {
  readonly productId: ProductId;
  readonly productName: string;
  readonly variantName: string | null;
}

export interface LowStockAlertView extends LowStockAlert {
  readonly productName: string;
  readonly variantName: string | null;
  readonly sku: string | null;
  readonly onHand: bigint;
  readonly reorderLevel: bigint | null;
}

/** What anyone may see: whether a listed variant can be bought, never how many are left. */
export interface AvailabilityView {
  readonly variantId: VariantId;
  readonly inStock: boolean;
}
