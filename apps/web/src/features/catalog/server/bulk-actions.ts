'use server';

import { BulkEditPatchSchema, CATALOG_LIMITS } from '@pravah/catalog';
import { ok, type AsyncResult } from '@pravah/kernel';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '@/server/action';
import { cacheTags, expireTags } from '@/server/cache-tags';
import { OrgScope } from '../shared/org-slug';

/** One product's result: `reason` is an error code when the product was skipped. */
export interface BulkOutcome {
  readonly productId: string;
  readonly status: 'updated' | 'skipped';
  readonly reason: string | null;
}

export interface BulkResult {
  readonly updated: number;
  readonly skipped: number;
  readonly outcomes: BulkOutcome[];
}

type BulkPatch = z.output<typeof BulkEditPatchSchema>;

/** True when the patch changes something besides the marketplace switch. */
function hasEdits(patch: BulkPatch): boolean {
  return (
    patch.price !== undefined ||
    patch.tax !== undefined ||
    patch.categoryId !== undefined ||
    (patch.addTags?.length ?? 0) > 0 ||
    (patch.removeTags?.length ?? 0) > 0 ||
    patch.status !== undefined
  );
}

/** Publishing runs per product; a few at a time keeps the database calm on big selections. */
const PUBLISH_CONCURRENCY = 8;

async function inBatches<T, R>(
  items: readonly T[],
  size: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let index = 0; index < items.length; index += size) {
    results.push(...(await Promise.all(items.slice(index, index + size).map(run))));
  }
  return results;
}

/**
 * Bulk edit over a selection: price by a percentage, tax, category, tags and status in one
 * catalog call (each product saved on its own, so one invalid product is skipped, not the batch),
 * then publish or unpublish each product when asked. Outcomes are merged per product.
 */
export const bulkEditProductsAction = defineAction(
  OrgScope.extend({
    productIds: z.array(z.uuid()).min(1).max(CATALOG_LIMITS.maxBulkEditIds),
    patch: BulkEditPatchSchema,
    marketplace: z.enum(['publish', 'unpublish']).optional(),
  }),
  async (
    { orgSlug, productIds, patch, marketplace },
    { orgActor, container },
  ): AsyncResult<BulkResult> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const outcomes = new Map<string, BulkOutcome>(
      productIds.map((productId) => [productId, { productId, status: 'skipped', reason: null }]),
    );
    if (hasEdits(patch)) {
      const edited = await catalog.bulkEdit.execute({ productIds, patch }, actor.ctx);
      if (!edited.ok) return edited;
      for (const outcome of edited.value.outcomes) outcomes.set(outcome.productId, outcome);
    }
    if (marketplace !== undefined) {
      const published = await inBatches(productIds, PUBLISH_CONCURRENCY, async (productId) => {
        const result =
          marketplace === 'publish'
            ? await catalog.publishToMarketplace.execute({ productId, featured: false }, actor.ctx)
            : await catalog.unpublishProduct.execute({ productId }, actor.ctx);
        return { productId, error: result.ok ? null : result.error.code };
      });
      for (const { productId, error } of published) {
        const previous = outcomes.get(productId);
        if (error !== null) {
          outcomes.set(productId, { productId, status: 'skipped', reason: previous?.reason ?? error });
        } else if (previous?.reason === null || previous === undefined) {
          outcomes.set(productId, { productId, status: 'updated', reason: null });
        }
      }
    }
    for (const productId of productIds) expireTags(cacheTags.product(productId));
    if (marketplace !== undefined) expireTags(cacheTags.storefront(orgSlug));
    refresh();
    const list = [...outcomes.values()];
    return ok({
      updated: list.filter((outcome) => outcome.status === 'updated').length,
      skipped: list.filter((outcome) => outcome.status === 'skipped').length,
      outcomes: list,
    });
  },
  { name: 'catalog.bulkEdit' },
);
