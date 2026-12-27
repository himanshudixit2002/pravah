'use server';

import type { ProductDto } from '@pravah/catalog';
import {
  ExpectedVersionSchema,
  ProductInputSchema,
  ProductRefInputSchema,
  SetVariantsInputSchema,
  UpdateProductInputSchema,
  UploadMediaInputSchema,
} from '@pravah/catalog';
import { ok, type AsyncResult } from '@pravah/kernel';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '@/server/action';
import { cacheTags, expireTags } from '@/server/cache-tags';
import { OrgScope } from '../shared/org-slug';
import { readProductListParams, toProductFilter } from '../products/list-filters';
import type { ProductRow } from '../products/product-row';
import { PRODUCT_PAGE_SIZE, toProductRows } from './load';
import { publicUrlsFor } from './media-urls';
import {
  createProductWithExtras,
  saveProductChanges,
  type StepFailure,
} from './save-product';

const ShowcaseSchema = z.object({ published: z.boolean(), featured: z.boolean() });
const CollectionChangeSchema = z.object({
  add: z.array(z.uuid()).max(100),
  remove: z.array(z.uuid()).max(100),
});

/** What the editor gets back from a save: the stored product and a later step that failed. */
export interface ProductSaveResult {
  readonly product: ProductDto;
  readonly failed: StepFailure | null;
}

/** Storefront pages show published products; they are expired when one changes. */
function invalidate(orgSlug: string, product: ProductDto, showcaseChanged: boolean): void {
  expireTags(cacheTags.product(product.id));
  if (showcaseChanged || product.isPublished) expireTags(cacheTags.storefront(orgSlug));
}

/** Creates a product (variants, prices, media) and optionally publishes it and adds it to collections. */
export const createProductAction = defineAction(
  OrgScope.extend({
    product: ProductInputSchema,
    showcase: ShowcaseSchema.optional(),
    collections: CollectionChangeSchema.optional(),
  }),
  async (
    { orgSlug, product, showcase, collections },
    { orgActor, container },
  ): AsyncResult<ProductSaveResult> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const result = await createProductWithExtras(catalog, actor.ctx, {
      product,
      showcase,
      collections,
    });
    if (!result.ok) return result;
    invalidate(orgSlug, result.value.product, showcase?.published === true);
    return ok({ product: result.value.product, failed: result.value.failed });
  },
  { name: 'catalog.createProduct' },
);

/**
 * Saves the changed parts of a product (see `saveProductChanges`). The page refreshes only when
 * every part saved; after a partial save the editor keeps the unsaved parts for a retry.
 */
export const saveProductAction = defineAction(
  OrgScope.extend({
    productId: z.uuid(),
    expectedVersion: ExpectedVersionSchema,
    details: UpdateProductInputSchema.omit({ productId: true, expectedVersion: true }).optional(),
    structure: SetVariantsInputSchema.omit({ productId: true, expectedVersion: true }).optional(),
    media: UploadMediaInputSchema.shape.media.optional(),
    showcase: ShowcaseSchema.optional(),
    collections: CollectionChangeSchema.optional(),
  }),
  async (
    { orgSlug, productId, expectedVersion, ...changes },
    { orgActor, container },
  ): AsyncResult<ProductSaveResult> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const result = await saveProductChanges(catalog, actor.ctx, {
      productId,
      expectedVersion,
      changes,
    });
    if (!result.ok) return result;
    invalidate(orgSlug, result.value.product, changes.showcase !== undefined);
    if (result.value.failed === null) refresh();
    return ok({ product: result.value.product, failed: result.value.failed });
  },
  { name: 'catalog.saveProduct' },
);

/** Archives a product (it leaves the marketplace and stops counting against the plan). */
export const archiveProductAction = defineAction(
  OrgScope.extend(ProductRefInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor, container }): AsyncResult<{ version: number }> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const result = await catalog.archiveProduct.execute(input, actor.ctx);
    if (!result.ok) return result;
    invalidate(orgSlug, result.value, true);
    refresh();
    return ok({ version: result.value.version });
  },
  { name: 'catalog.archiveProduct' },
);

/** Brings an archived product back as a draft (the plan's product limit is checked again). */
export const restoreProductAction = defineAction(
  OrgScope.extend(ProductRefInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor, container }): AsyncResult<{ version: number }> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const result = await catalog.restoreProduct.execute(input, actor.ctx);
    if (!result.ok) return result;
    invalidate(orgSlug, result.value, false);
    refresh();
    return ok({ version: result.value.version });
  },
  { name: 'catalog.restoreProduct' },
);

export interface ProductPage {
  readonly rows: ProductRow[];
  readonly nextCursor: string | null;
}

/** The next page of the product list for the filters in `query` (the list's URL query string). */
export const loadMoreProductsAction = defineAction(
  OrgScope.extend({ query: z.string().max(2000), cursor: z.string().min(1).max(500) }),
  async ({ orgSlug, query, cursor }, { orgActor, container }): AsyncResult<ProductPage> => {
    const [actor, scope] = await Promise.all([orgActor(orgSlug), container()]);
    const params = readProductListParams(Object.fromEntries(new URLSearchParams(query)));
    const [page, categories] = await Promise.all([
      scope.catalog.listProducts.execute(
        { filter: toProductFilter(params), sort: params.sort, limit: PRODUCT_PAGE_SIZE, cursor },
        actor.ctx,
      ),
      scope.catalog.listCategories.execute({}, actor.ctx),
    ]);
    if (!page.ok) return page;
    if (!categories.ok) return categories;
    const rows = await toProductRows(actor, scope, page.value.items, categories.value);
    return ok({ rows, nextCursor: page.value.nextCursor });
  },
  { name: 'catalog.loadMoreProducts' },
);

/** Preview URLs for media just uploaded in the editor (product images are public files). */
export const mediaPreviewUrlsAction = defineAction(
  OrgScope.extend({ fileIds: z.array(z.uuid()).min(1).max(12) }),
  async ({ orgSlug, fileIds }, { orgActor }): AsyncResult<Record<string, string | null>> => {
    await orgActor(orgSlug);
    return ok(await publicUrlsFor(fileIds));
  },
  { name: 'catalog.mediaPreviewUrls' },
);
