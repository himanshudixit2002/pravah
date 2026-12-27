'use server';

import type { CollectionDto } from '@pravah/catalog';
import {
  CreateCollectionInputSchema,
  DeleteCollectionInputSchema,
  ScheduleCollectionInputSchema,
  UpdateCollectionInputSchema,
} from '@pravah/catalog';
import { ok, type AsyncResult } from '@pravah/kernel';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '@/server/action';
import { cacheTags, expireTags } from '@/server/cache-tags';
import { OrgScope } from '../shared/org-slug';

/** Collections are storefront content: a change expires the business's storefront pages. */
function changed(orgSlug: string): void {
  expireTags(cacheTags.storefront(orgSlug));
  refresh();
}

/** Creates a collection with its window and ordered products (needs `marketplace.showcase`). */
export const createCollectionAction = defineAction(
  OrgScope.extend(CreateCollectionInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor, container }): AsyncResult<CollectionDto> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const result = await catalog.createCollection.execute(input, actor.ctx);
    if (result.ok) changed(orgSlug);
    return result;
  },
  { name: 'catalog.createCollection' },
);

const WindowSchema = ScheduleCollectionInputSchema.pick({ visibleFrom: true, visibleUntil: true });

/**
 * Saves a collection: its details and products (`UpdateCollection`), then its visibility window
 * (`ScheduleCollection`) with the version the first step returned. Either part may be left out.
 */
export const saveCollectionAction = defineAction(
  OrgScope.extend({
    collectionId: z.uuid(),
    expectedVersion: z.number().int().positive(),
    details: UpdateCollectionInputSchema.omit({ collectionId: true, expectedVersion: true }).optional(),
    window: WindowSchema.optional(),
  }),
  async (
    { orgSlug, collectionId, expectedVersion, details, window },
    { orgActor, container },
  ): AsyncResult<CollectionDto> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    let version = expectedVersion;
    let saved: CollectionDto | null = null;
    if (details) {
      const updated = await catalog.updateCollection.execute(
        { collectionId, expectedVersion: version, ...details },
        actor.ctx,
      );
      if (!updated.ok) return updated;
      saved = updated.value;
      version = updated.value.version;
    }
    if (window) {
      const scheduled = await catalog.scheduleCollection.execute(
        { collectionId, expectedVersion: version, ...window },
        actor.ctx,
      );
      if (!scheduled.ok) return scheduled;
      saved = scheduled.value;
    }
    if (saved === null) {
      const current = await catalog.getCollection.execute({ collectionId }, actor.ctx);
      if (!current.ok) return current;
      return ok(current.value);
    }
    changed(orgSlug);
    return ok(saved);
  },
  { name: 'catalog.saveCollection' },
);

/** Deletes a collection (its products stay in the catalog). */
export const deleteCollectionAction = defineAction(
  OrgScope.extend(DeleteCollectionInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor, container }): AsyncResult<CollectionDto> => {
    const [actor, { catalog }] = await Promise.all([orgActor(orgSlug), container()]);
    const result = await catalog.deleteCollection.execute(input, actor.ctx);
    if (result.ok) changed(orgSlug);
    return result;
  },
  { name: 'catalog.deleteCollection' },
);
