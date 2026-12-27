'use server';

import type { ProductDto } from '@pravah/catalog';
import type { HsnEntryDto } from '@pravah/tax';
import { ok, type AsyncResult } from '@pravah/kernel';
import { z } from 'zod';
import { defineAction } from '@/server/action';
import { OrgScope } from '../shared/org-slug';
import { publicUrlsFor } from './media-urls';

/** HSN/SAC suggestions by code or description, for the editor's tax field. */
export const suggestHsnAction = defineAction(
  OrgScope.extend({ query: z.string().trim().min(1).max(100) }),
  async ({ orgSlug, query }, { orgActor, container }): AsyncResult<readonly HsnEntryDto[]> => {
    const [actor, { tax }] = await Promise.all([orgActor(orgSlug), container()]);
    return tax.queries.suggestHsn.execute({ query, limit: 8 }, actor.ctx);
  },
  { name: 'catalog.suggestHsn' },
);

/** A product as pickers show it. */
export interface PickedProduct {
  readonly id: string;
  readonly name: string;
  readonly sku: string | null;
  /** `null` when the source does not say (search hits). */
  readonly status: ProductDto['status'] | null;
  readonly thumbnailUrl: string | null;
}

/** Products matching a search (name, SKU or barcode), one entry per product, drafts included. */
export const searchProductsAction = defineAction(
  OrgScope.extend({ query: z.string().trim().min(1).max(200) }),
  async ({ orgSlug, query }, { orgActor, container }): AsyncResult<PickedProduct[]> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const hits = await catalog.searchProducts.execute(
      { query, limit: 30, includeDraft: true },
      actor.ctx,
    );
    if (!hits.ok) return hits;
    const unique = [...new Map(hits.value.map((hit) => [hit.productId, hit])).values()];
    const urls = await publicUrlsFor(unique.map((hit) => hit.primaryImageFileId));
    return ok(
      unique.map((hit) => ({
        id: hit.productId,
        name: hit.name,
        sku: hit.sku,
        status: null,
        thumbnailUrl: hit.primaryImageFileId === null ? null : (urls[hit.primaryImageFileId] ?? null),
      })),
    );
  },
  { name: 'catalog.searchProducts' },
);

/** A collection holds at most 500 products: five pages of a hundred. */
const COLLECTION_PAGE = 100;
const COLLECTION_MAX_PAGES = 5;

/** The products of a collection in the collection's own order, for its editor. */
export const collectionProductsAction = defineAction(
  OrgScope.extend({ collectionId: z.uuid() }),
  async ({ orgSlug, collectionId }, { orgActor, container }): AsyncResult<PickedProduct[]> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const collection = await catalog.getCollection.execute({ collectionId }, actor.ctx);
    if (!collection.ok) return collection;
    const products: ProductDto[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < COLLECTION_MAX_PAGES; page += 1) {
      const result = await catalog.listProducts.execute(
        {
          filter: { collectionId, status: 'all' },
          limit: COLLECTION_PAGE,
          ...(cursor === undefined ? {} : { cursor }),
        },
        actor.ctx,
      );
      if (!result.ok) return result;
      products.push(...result.value.items);
      if (result.value.nextCursor === null) break;
      cursor = result.value.nextCursor;
    }
    const urls = await publicUrlsFor(products.map((product) => product.primaryImageFileId));
    const byId = new Map(products.map((product) => [product.id, product]));
    return ok(
      collection.value.productIds.flatMap((id) => {
        const product = byId.get(id);
        if (!product) return [];
        const variant = product.variants.find((v) => v.isDefault && v.isActive);
        return [
          {
            id: product.id,
            name: product.name,
            sku: variant?.sku ?? null,
            status: product.status,
            thumbnailUrl:
              product.primaryImageFileId === null ? null : (urls[product.primaryImageFileId] ?? null),
          },
        ];
      }),
    );
  },
  { name: 'catalog.collectionProducts' },
);
