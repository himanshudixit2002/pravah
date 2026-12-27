import { asId, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import { type CatalogItem } from '../../domain/order-draft';
import {
  type InvoiceSourceLookup,
  type OrderCatalog,
  type StockAvailability,
  type StorefrontOrderingSource,
} from '../../domain/ports';
import { type StorefrontOrdering } from '../../domain/storefront';
import { type InvoiceId, type OrderId, type VariantId } from '../../domain/types';
import { FUNCTIONS, call, type OrdersClientLike } from './client';
import { toCatalogItem, toStorefront } from './mapping';
import { CatalogItemRow, StorefrontRow, Uuid } from './rows';

/** The marketplace storefront's ordering settings through `orders_storefront`. */
export class SupabaseStorefrontOrderingSource implements StorefrontOrderingSource {
  constructor(private readonly client: OrdersClientLike) {}

  async get(organizationId: OrganizationId): AsyncResult<StorefrontOrdering | null> {
    const row = await call(
      this.client,
      FUNCTIONS.storefront,
      { p_org: organizationId },
      StorefrontRow.nullable(),
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toStorefront(row.value));
  }
}

/** Published, active variants as line snapshots (`orders_storefront_items`, never cost prices). */
export class SupabaseOrderCatalog implements OrderCatalog {
  constructor(private readonly client: OrdersClientLike) {}

  async items(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<CatalogItem[]> {
    if (variantIds.length === 0) return ok([]);
    const rows = await call(
      this.client,
      FUNCTIONS.storefrontItems,
      { p_org: organizationId, p_variant_ids: variantIds },
      z.array(CatalogItemRow),
    );
    return rows.ok ? ok(rows.value.map(toCatalogItem)) : rows;
  }
}

/** Inventory's public availability (`inventory_public_availability`); unknown variants read as out. */
export class SupabaseStockAvailability implements StockAvailability {
  constructor(private readonly client: OrdersClientLike) {}

  async inStock(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<ReadonlyMap<string, boolean>> {
    if (variantIds.length === 0) return ok(new Map());
    const rows = await call(
      this.client,
      FUNCTIONS.availability,
      { p_org: organizationId, p_variant_ids: variantIds },
      z.array(z.object({ variantId: Uuid, inStock: z.boolean() })),
    );
    if (!rows.ok) return rows;
    const known = new Map(rows.value.map((r) => [r.variantId, r.inStock]));
    return ok(new Map(variantIds.map((id) => [id, known.get(id) ?? false])));
  }
}

/** Which order an invoice was raised for (`orders_invoice_order`, server side). */
export class SupabaseInvoiceSourceLookup implements InvoiceSourceLookup {
  constructor(private readonly serviceClient: OrdersClientLike) {}

  orderOf(_organizationId: OrganizationId, invoiceId: InvoiceId): AsyncResult<OrderId | null> {
    return call(
      this.serviceClient,
      FUNCTIONS.invoiceOrder,
      { p_invoice_id: invoiceId },
      Uuid.nullable().transform((id) => (id === null ? null : asId<'OrderId'>(id))),
    );
  }
}
