'use server';

import { type ProductSnapshotDto } from '@pravah/catalog';
import { ok, type AsyncResult } from '@pravah/kernel';
import { TaxInputDtoSchema, type TaxResultDto } from '@pravah/tax';
import { z } from 'zod';
import { defineAction } from '@/server/action';
import { type ProductOption } from '../model/product-option';

/**
 * Lookups the invoice editor and the POS run while composing a document. They use modules that
 * are wired already (catalog, tax), so composing works before the sales module is connected.
 */
const OrgSlug = z.string().trim().min(1).max(60);

function toProductOption(snapshot: ProductSnapshotDto): ProductOption {
  return {
    productId: snapshot.productId,
    variantId: snapshot.variantId,
    type: snapshot.type,
    name: snapshot.name,
    variantName: snapshot.variantName,
    displayName: snapshot.displayName,
    sku: snapshot.sku,
    barcode: snapshot.barcode,
    hsnSac: snapshot.hsnSac,
    unit: snapshot.unit,
    unitPrice: snapshot.sellingPrice,
    mrp: snapshot.mrp,
    priceIncludesTax: snapshot.isTaxInclusive,
    taxRateBasisPoints: snapshot.taxRateBasisPoints,
    cessBasisPoints: snapshot.cessBasisPoints,
    categoryId: snapshot.categoryId,
  };
}

const SEARCH_LIMIT = 12;

/**
 * Debounced product search (name, SKU, barcode), returned as line-ready snapshots in the search's
 * relevance order: one search plus one snapshot read, so picking a result needs no further call.
 */
export const searchProductsAction = defineAction(
  z.object({ orgSlug: OrgSlug, query: z.string().trim().min(1).max(200) }),
  async ({ orgSlug, query }, { orgActor, container }): AsyncResult<ProductOption[]> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const hits = await catalog.searchProducts.execute({ query, limit: SEARCH_LIMIT }, actor.ctx);
    if (!hits.ok) return hits;
    if (hits.value.length === 0) return ok([]);
    const snapshots = await catalog.getSnapshots.execute(
      { variantIds: hits.value.map((hit) => hit.variantId) },
      actor.ctx,
    );
    if (!snapshots.ok) return snapshots;
    const byVariant = new Map(snapshots.value.map((snapshot) => [snapshot.variantId, snapshot]));
    return ok(
      hits.value.flatMap((hit) => {
        const snapshot = byVariant.get(hit.variantId);
        return snapshot ? [toProductOption(snapshot)] : [];
      }),
    );
  },
  { name: 'sales.searchProducts' },
);

/** Exact barcode or SKU match (scanner, camera or typed code); `null` when nothing matches. */
export const lookupBarcodeAction = defineAction(
  z.object({ orgSlug: OrgSlug, code: z.string().trim().min(1).max(64) }),
  async ({ orgSlug, code }, { orgActor, container }): AsyncResult<ProductOption | null> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const found = await catalog.lookupByBarcode.execute({ code }, actor.ctx);
    if (!found.ok) return found;
    return ok(found.value === null ? null : toProductOption(found.value));
  },
  { name: 'sales.lookupBarcode' },
);

/** Snapshots for variants already on a document (an existing draft opened in the editor). */
export const productOptionsAction = defineAction(
  z.object({ orgSlug: OrgSlug, variantIds: z.array(z.uuid()).min(1).max(200) }),
  async ({ orgSlug, variantIds }, { orgActor, container }): AsyncResult<ProductOption[]> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const snapshots = await catalog.getSnapshots.execute({ variantIds }, actor.ctx);
    return snapshots.ok ? ok(snapshots.value.map(toProductOption)) : snapshots;
  },
  { name: 'sales.productOptions' },
);

/**
 * The live GST preview of a document being composed: the tax module computes CGST/SGST (or IGST),
 * cess, round-off and the amount in words. Nothing is stored.
 */
export const previewDocumentTaxAction = defineAction(
  z.object({ orgSlug: OrgSlug, input: TaxInputDtoSchema }),
  async ({ orgSlug, input }, { orgActor, container }): AsyncResult<TaxResultDto> => {
    const [actor, { tax }] = await Promise.all([orgActor(orgSlug), container()]);
    return tax.useCases.calculateTaxPreview.execute(input, actor.ctx);
  },
  { name: 'sales.previewTax' },
);
