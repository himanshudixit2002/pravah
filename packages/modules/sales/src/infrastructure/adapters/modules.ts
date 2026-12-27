import {
  type BarcodeLookup,
  type ProductRepository,
  type ProductSearch,
  type ProductSnapshot,
} from '@pravah/catalog';
import { type AddressRepository, type CustomerRepository } from '@pravah/customers';
import { type OperationMeta, type StockRepository } from '@pravah/inventory';
import {
  asId,
  ok,
  type AsyncResult,
  type BranchId,
  type CustomerId,
  type OrganizationId,
} from '@pravah/kernel';
import { type LineSnapshot } from '../../domain/line';
import {
  type CustomerDirectory,
  type CustomerRecord,
  type ProductCatalog,
  type ProductHit,
  type StockGateway,
  type StockLine,
  type WriteMeta,
} from '../../domain/ports';

/** The catalog's `ProductSnapshot` as the line snapshot sales stores. */
export function toLineSnapshot(s: ProductSnapshot): LineSnapshot {
  const p = s.props;
  return {
    productId: p.productId,
    variantId: p.variantId,
    productType: p.type,
    name: p.name,
    variantName: p.variantName,
    sku: p.sku,
    barcode: p.barcode,
    hsnSac: p.hsnSac,
    unit: p.unit,
    taxRateBasisPoints: p.taxRateBasisPoints,
    cessBasisPoints: p.cessBasisPoints,
    isTaxInclusive: p.isTaxInclusive,
    sellingPrice: p.sellingPrice.toJSON(),
    mrp: p.mrp?.toJSON() ?? null,
    categoryId: p.categoryId,
    categoryPath: p.categoryPath,
  };
}

/** `ProductCatalog` over the catalog module's repositories (in-memory or Supabase alike). */
export class CatalogProductCatalog implements ProductCatalog {
  constructor(
    private readonly catalog: {
      readonly products: Pick<ProductRepository, 'snapshots' | 'findByIds'>;
      readonly search: ProductSearch;
      readonly barcodes: BarcodeLookup;
    },
  ) {}

  async snapshots(org: OrganizationId, variantIds: readonly string[]): AsyncResult<LineSnapshot[]> {
    if (variantIds.length === 0) return ok([]);
    const found = await this.catalog.products.snapshots(org, variantIds.map((id) => asId<'VariantId'>(id)));
    return found.ok ? ok(found.value.map(toLineSnapshot)) : found;
  }

  async productSnapshots(org: OrganizationId, productIds: readonly string[]): AsyncResult<LineSnapshot[]> {
    if (productIds.length === 0) return ok([]);
    const products = await this.catalog.products.findByIds(org, productIds.map((id) => asId<'ProductId'>(id)));
    if (!products.ok) return products;
    const variantIds = products.value.flatMap((p) => (p.defaultVariant === null ? [] : [p.defaultVariant.id]));
    return this.snapshots(org, variantIds);
  }

  async search(org: OrganizationId, query: string, limit: number): AsyncResult<ProductHit[]> {
    const hits = await this.catalog.search.search(org, query, { limit });
    if (!hits.ok) return hits;
    return ok(
      hits.value.map((h) => ({
        productId: h.productId,
        variantId: h.variantId,
        name: h.name,
        variantName: h.variantName,
        sku: h.sku,
        barcode: h.barcode,
        unit: h.unit,
        sellingPrice: h.sellingPrice,
        score: h.score,
      })),
    );
  }

  async lookupCode(org: OrganizationId, code: string): AsyncResult<LineSnapshot | null> {
    const found = await this.catalog.barcodes.lookup(org, code);
    if (!found.ok) return found;
    return ok(found.value === null ? null : toLineSnapshot(found.value));
  }
}

/** `CustomerDirectory` over the customers module's repositories: profile plus default address. */
export class CustomersModuleDirectory implements CustomerDirectory {
  constructor(
    private readonly customers: Pick<CustomerRepository, 'findById'>,
    private readonly addresses: Pick<AddressRepository, 'listForCustomer'>,
  ) {}

  async find(org: OrganizationId, customerId: CustomerId): AsyncResult<CustomerRecord | null> {
    const found = await this.customers.findById(org, customerId);
    if (!found.ok) return found;
    if (found.value === null) return ok(null);
    const addresses = await this.addresses.listForCustomer(org, customerId);
    if (!addresses.ok) return addresses;
    const address = addresses.value.find((a) => a.isDefault) ?? addresses.value[0] ?? null;
    const profile = found.value.profile();
    return ok({
      id: found.value.id,
      isActive: found.value.isActive(),
      snapshot: {
        name: profile.displayName,
        phone: profile.phone,
        email: profile.email,
        gstin: profile.gstin,
        address:
          address === null
            ? null
            : {
                line1: address.line1,
                line2: address.line2,
                city: address.city,
                stateCode: address.stateCode,
                pincode: address.pincode,
                country: address.country,
              },
      },
    });
  }
}

/**
 * `StockGateway` over inventory's `StockRepository`, for in-memory compositions that wire the real
 * inventory module. Production never uses it: the sales SQL functions call `inventory_issue` and
 * `inventory_return` inside their own transaction (ADR-0064).
 */
export class InventoryStockGateway implements StockGateway {
  constructor(private readonly stock: Pick<StockRepository, 'issue' | 'returnStock'>) {}

  private meta(meta: WriteMeta): OperationMeta {
    return { actorId: meta.actorId, correlationId: meta.correlationId, causationId: null, now: meta.now };
  }

  private items(lines: readonly StockLine[]) {
    return lines.map((l) => ({
      variantId: l.variantId === null ? null : asId<'VariantId'>(l.variantId),
      productId: l.variantId === null && l.productId !== null ? asId<'ProductId'>(l.productId) : null,
      quantity: l.quantity.scaled,
      serialNumbers: [] as string[],
    }));
  }

  async issue(
    command: { organizationId: OrganizationId; branchId: BranchId | null; invoiceId: string; lines: readonly StockLine[] },
    meta: WriteMeta,
  ): AsyncResult<void> {
    const issued = await this.stock.issue(
      {
        organizationId: command.organizationId,
        locationId: command.branchId,
        reference: { type: 'invoice', id: command.invoiceId },
        lines: this.items(command.lines).map((l) => ({ ...l, batchId: null })),
        allowNegative: null,
      },
      this.meta(meta),
    );
    return issued.ok ? ok() : issued;
  }

  async returnStock(
    command: {
      organizationId: OrganizationId;
      referenceType: 'credit_note' | 'invoice_void';
      referenceId: string;
      invoiceId: string;
      lines: readonly StockLine[] | null;
    },
    meta: WriteMeta,
  ): AsyncResult<void> {
    const returned = await this.stock.returnStock(
      {
        organizationId: command.organizationId,
        locationId: null,
        reference: { type: command.referenceType, id: command.referenceId },
        original: { type: 'invoice', id: command.invoiceId },
        lines: command.lines === null ? null : this.items(command.lines),
      },
      this.meta(meta),
    );
    return returned.ok ? ok() : returned;
  }
}
